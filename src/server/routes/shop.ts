import { Hono, type Context } from "hono";
import type { AppEnv } from "../platform";
import { DRIVERS } from "../payments";
import { orderToken, timingSafeEqual } from "../services/auth";
import { markPaid } from "../services/order";
import { describeProduct, loadOptions, stockIndex } from "../services/catalog";
import {
  checkCoupon, isFail, placeOrder, publicOrder, queryOrders, refreshPending, startPayment, type Fail, type OrderInput, type ReqCtx,
} from "../services/checkout";
import { getSettings, PUBLIC_KEYS } from "../services/settings";
import { turnstileEnabled } from "../services/turnstile";
import { getPlugin, pluginContext } from "../upstream";
import { fulfillParts } from "../services/fulfill";
import { watchPayments } from "../services/paywatch";
import { parseWholesale, toInt } from "../services/util";
import { RUNTIME_JS } from "../theme/runtime";

export function clientIp(c: Context<any>) {
  return (c.get("platform") as AppEnv["Variables"]["platform"]).clientIp(c);
}

export function requestOrigin(c: Context) {
  const url = new URL(c.req.url);
  const proto = c.req.header("x-forwarded-proto") || url.protocol.replace(":", "");
  const host = c.req.header("x-forwarded-host") || c.req.header("host") || url.host;
  return `${proto}://${host}`;
}

export const shop = new Hono<AppEnv>();

shop.get("/site", async (c) => {
  const db = c.get("platform").db;
  const s = await getSettings(db);
  const site: Record<string, string> = {};
  for (const k of PUBLIC_KEYS) site[k] = s[k];
  site.turnstile_enabled = turnstileEnabled(s) ? "1" : "0";
  const channels = await db.all(`SELECT id, name, driver FROM payment_channels WHERE enabled=1 ORDER BY sort DESC, id`);
  return c.json({ site, channels });
});

shop.get("/theme/runtime.js", (c) =>
  c.body(RUNTIME_JS, 200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=86400" }),
);

shop.get("/catalog", async (c) => {
  const db = c.get("platform").db;
  const [categories, products, stockOf, options] = await Promise.all([
    db.all(`SELECT id, name, icon FROM categories WHERE enabled=1 ORDER BY sort DESC, id`),
    db.all<any>(
      `SELECT id, category_id, name, summary, cover, price, original_price, delivery_type, manual_stock, sales, wholesale
       FROM products WHERE enabled=1 ORDER BY sort DESC, id`,
    ),
    stockIndex(db),
    loadOptions(db),
  ]);
  return c.json({
    categories,
    products: products.map(({ manual_stock, wholesale, ...p }) => {
      const d = describeProduct({ ...p, manual_stock }, options.get(p.id) || [], stockOf);
      return {
        ...p,
        delivery_type: p.delivery_type === "manual" ? "manual" : "auto",
        has_wholesale: !!wholesale,
        has_options: d.singles.length + d.addons.length > 0,
        price: d.price_from,
        price_to: d.price_to,
        stock: d.stock,
      };
    }),
  });
});

shop.get("/products/:id", async (c) => {
  const db = c.get("platform").db;
  const p = await db.first<any>(`SELECT * FROM products WHERE id=? AND enabled=1`, [toInt(c.req.param("id"))]);
  if (!p) return c.json({ error: "商品不存在或已下架" }, 404);
  const [stockOf, options] = await Promise.all([stockIndex(db), loadOptions(db, [p.id])]);
  const d = describeProduct(p, options.get(p.id) || [], stockOf);
  const { manual_stock, enabled, created_at, updated_at, upstream_id, upstream_ref, upstream_cost, upstream_stock, upstream_meta, ...rest } = p;
  return c.json({
    ...rest,
    // 对买家隐藏货源细节：上游发货显示为自动发货
    delivery_type: p.delivery_type === "manual" ? "manual" : "auto",
    stock: d.stock,
    wholesale: parseWholesale(p.wholesale),
    options: d.singles.map((o) => ({ ...o, delivery_type: o.delivery_type === "manual" ? "manual" : "auto" })),
    addons: d.addons.map((o) => ({ ...o, delivery_type: o.delivery_type === "manual" ? "manual" : "auto" })),
  });
});

const reqCtx = (c: Context<AppEnv>): ReqCtx => ({ platform: c.get("platform"), ip: clientIp(c), origin: requestOrigin(c) });

function fail(c: Context, f: Fail) {
  if (f.retryAfter) c.header("Retry-After", String(f.retryAfter));
  return c.json({ error: f.error, code: f.code, retry_after: f.retryAfter }, f.status);
}

shop.post("/coupons/check", async (c) => {
  const { code, product_id } = await c.req.json<{ code: string; product_id: number }>();
  const r = await checkCoupon(reqCtx(c), String(code || ""), toInt(product_id));
  return isFail(r) ? fail(c, r) : c.json(r);
});

shop.post("/orders", async (c) => {
  const r = await placeOrder(reqCtx(c), await c.req.json<OrderInput>());
  return isFail(r) ? fail(c, r) : c.json({ order_no: r.order_no, token: r.token });
});

shop.get("/orders/:no", async (c) => {
  const db = c.get("platform").db;
  const s = await getSettings(db);
  let order = await db.first<any>(`SELECT * FROM orders WHERE order_no=?`, [c.req.param("no")]);
  if (!order) return c.json({ error: "订单不存在" }, 404);
  order = await refreshPending(c.get("platform"), order, requestOrigin(c));
  const token = c.req.query("token") || "";
  const ok = token && timingSafeEqual(token, await orderToken(order.order_no, s.jwt_secret));
  return c.json(await publicOrder(db, order, !!ok));
});

shop.post("/orders/:no/pay", async (c) => {
  const body = await c.req.json<any>().catch(() => ({}));
  const r = await startPayment(reqCtx(c), c.req.param("no"), body.channel_id);
  return isFail(r) ? fail(c, r) : c.json(r);
});

shop.post("/orders/query", async (c) => {
  const { keyword, password } = await c.req.json<{ keyword: string; password?: string }>();
  const r = await queryOrders(reqCtx(c), keyword, password);
  return isFail(r) ? fail(c, r) : c.json(r);
});

/**
 * 货源插件的上游回调：由插件校验签名并给出上游订单号；系统不直接信任回调内容，而是立即向上游查询订单再发货。
 */
shop.post("/upstream/callback/:sourceId", async (c) => {
  const platform = c.get("platform");
  const db = platform.db;
  const src = await db.first<any>(`SELECT * FROM upstream_sources WHERE id=?`, [toInt(c.req.param("sourceId"))]);
  const plugin = src && getPlugin(src.type);
  if (!src || !plugin?.callback) return c.json({ ok: false }, 404);
  const raw = await c.req.text();
  const r = await plugin.callback(pluginContext(src), { header: (n: string) => c.req.header(n), body: raw }).catch(() => null);
  if (!r) return c.json({ ok: false, error: "invalid signature" }, 401);
  const part = await db.first<any>(
    `SELECT p.* FROM order_parts p JOIN upstream_bindings b ON b.id = p.binding_id WHERE b.source_id=? AND p.remote=?`,
    [src.id, r.remote],
  );
  if (part && part.status === "pending") {
    await db.run(`UPDATE order_parts SET next_at=0 WHERE id=?`, [part.id]);
    const order = await db.first<any>(`SELECT * FROM orders WHERE id=?`, [part.order_id]);
    if (order?.status === "paid") platform.waitUntil(fulfillParts(platform, order, null, requestOrigin(c)));
  }
  return c.json(r.reply ?? { ok: true });
});

/** 支付回调（异步通知） */
shop.all("/pay/notify/:channelId", async (c) => {
  const platform = c.get("platform");
  const db = platform.db;
  const channel = await db.first<any>(`SELECT * FROM payment_channels WHERE id=?`, [toInt(c.req.param("channelId"))]);
  if (!channel) return c.text("channel not found", 404);
  const driver = DRIVERS[channel.driver];
  if (!driver) return c.text("driver not found", 404);
  // 纯监听型通道（链上收款）没有平台回调：请求回调地址只会触发一次到账查询。
  // 同时有 notify 和 watch 的通道（微信）走回调，watch 只作主动查单兜底。
  if (driver.watch && !driver.notify) {
    const n = await watchPayments(platform, requestOrigin(c), { channelId: channel.id, interval: 5_000 });
    return c.json({ ok: true, confirmed: n });
  }
  if (!driver.notify) return c.text("notify not supported", 404);
  const result = await driver.notify(JSON.parse(channel.config || "{}"), c.req.raw);
  const reply = (body: string, status = result.replyStatus ?? 200) =>
    c.body(body, status as any, { "content-type": result.replyContentType || "text/plain; charset=utf-8" });
  const failReply = (msg: string, status: number) =>
    reply(result.replyContentType?.includes("json") ? JSON.stringify({ code: "FAIL", message: msg }) : msg, status);
  if (!result.ok || !result.orderNo) return reply(result.reply);
  const order = await db.first<any>(`SELECT * FROM orders WHERE order_no=?`, [result.orderNo]);
  if (!order) return failReply("order not found", 404);
  if (result.amount !== undefined && result.amount + 1 < order.total) {
    console.error(`amount mismatch for ${order.order_no}: paid ${result.amount}, expect ${order.total}`);
    return failReply("amount mismatch", 400);
  }
  await markPaid(platform, order.order_no, result.tradeNo || "", requestOrigin(c));
  return reply(result.reply);
});
