/**
 * 下单 / 支付 / 订单查询：JSON API（/api）与主题表单（/checkout、/query）共用
 */
import type { DB, Platform } from "../platform";
import { DRIVERS } from "../payments";
import type { PayAction } from "../payments/types";
import { orderToken } from "./auth";
import { resolveSelection } from "./catalog";
import { markPaid } from "./order";
import { watchPayments } from "./paywatch";
import { hashQueryPassword, hit, keyOf, lockedFor, lockMessage, reset, rules, verifyQueryPassword } from "./ratelimit";
import { getSettings } from "./settings";
import { turnstileEnabled, verifyTurnstile } from "./turnstile";
import { genOrderNo, isEmail, now, toInt } from "./util";

export interface ReqCtx {
  platform: Platform;
  ip: string;
  /** 请求来源（协议 + 主机），用于生成回调地址 */
  origin: string;
}

export type Fail = { error: string; status: 400 | 404 | 429 | 500; code?: string; retryAfter?: number };

export interface OrderInput {
  product_id: unknown;
  quantity?: unknown;
  contact?: unknown;
  query_password?: unknown;
  buyer_input?: unknown;
  channel_id?: unknown;
  option_id?: unknown;
  addon_ids?: unknown;
  coupon?: unknown;
  turnstile_token?: unknown;
}

const rateLimited = (seconds: number): Fail => ({ error: lockMessage(seconds), status: 429, code: "rate_limited", retryAfter: seconds });

async function siteBase(ctx: ReqCtx) {
  const s = await getSettings(ctx.platform.db);
  return (s.site_url || ctx.origin).replace(/\/+$/, "");
}

export async function findCoupon(db: DB, code: string, productId: number) {
  if (!code) return null;
  const coupon = await db.first<any>(`SELECT * FROM coupons WHERE code=? AND enabled=1`, [code.trim()]);
  if (!coupon) return null;
  if (coupon.remaining === 0) return null;
  if (coupon.expires_at && coupon.expires_at < now()) return null;
  if (coupon.product_ids) {
    const ids = String(coupon.product_ids).split(",").map((x) => toInt(x));
    if (!ids.includes(productId)) return null;
  }
  return coupon;
}

/** 校验优惠码（失败计入防爆破） */
export async function checkCoupon(ctx: ReqCtx, code: string, productId: number): Promise<{ type: string; value: number } | Fail> {
  const db = ctx.platform.db;
  const ipKey = `cp:ip:${ctx.ip}`;
  const wait = await lockedFor(db, [ipKey]);
  if (wait) return rateLimited(wait);
  const coupon = await findCoupon(db, code, productId);
  if (!coupon) {
    await hit(db, ipKey, rules(await getSettings(db)).couponFails);
    return { error: "优惠码无效或已用完", status: 400 };
  }
  return { type: coupon.type, value: coupon.value };
}

/** 创建订单；金额为 0 时直接完成支付 */
export async function placeOrder(ctx: ReqCtx, body: OrderInput): Promise<{ order_no: string; token: string; total: number; channel_id: number | null } | Fail> {
  const { platform, ip } = ctx;
  const db = platform.db;
  const s = await getSettings(db);
  const productId = toInt(body.product_id);
  const quantity = toInt(body.quantity, 1);
  const contact = String(body.contact || "").trim();
  const queryPassword = String(body.query_password || "").trim();
  const buyerInput = String(body.buyer_input || "").trim().slice(0, 1000);
  const channelId = toInt(body.channel_id);

  if (turnstileEnabled(s)) {
    const v = await verifyTurnstile(s.turnstile_secret_key, String(body.turnstile_token || ""), ip);
    if (!v.ok) return { error: "人机验证失败，请重新验证", status: 400, code: "turnstile_failed" };
  }

  const p = await db.first<any>(`SELECT * FROM products WHERE id=? AND enabled=1`, [productId]);
  if (!p) return { error: "商品不存在或已下架", status: 400 };
  if (!contact) return { error: "请填写联系方式", status: 400 };
  if (s.contact_type === "email" && !isEmail(contact)) return { error: "请填写正确的邮箱地址", status: 400 };
  if (contact.length > 120) return { error: "联系方式过长", status: 400 };
  if (p.input_label && !buyerInput) return { error: `请填写${p.input_label}`, status: 400 };
  if (quantity < Math.max(1, p.min_qty)) return { error: `最少购买 ${Math.max(1, p.min_qty)} 件`, status: 400 };
  if (p.max_qty > 0 && quantity > p.max_qty) return { error: `最多购买 ${p.max_qty} 件`, status: 400 };
  const sel = await resolveSelection(db, p, body.option_id, body.addon_ids, quantity);
  if ("error" in sel) return { error: sel.error, status: 400 };

  const unit = sel.unit;
  const subtotal = unit * quantity;
  let discount = 0;
  let couponId: number | null = null;
  let couponCode = "";
  if (body.coupon) {
    const ipKey = `cp:ip:${ip}`;
    const wait = await lockedFor(db, [ipKey]);
    if (wait) return rateLimited(wait);
    const coupon = await findCoupon(db, String(body.coupon), productId);
    if (!coupon) {
      await hit(db, ipKey, rules(s).couponFails);
      return { error: "优惠码无效或已用完", status: 400 };
    }
    discount = coupon.type === "percent" ? Math.floor((subtotal * coupon.value) / 100) : coupon.value;
    discount = Math.min(discount, subtotal);
    if (coupon.remaining > 0) {
      const r = await db.run(`UPDATE coupons SET remaining = remaining - 1 WHERE id=? AND remaining > 0`, [coupon.id]);
      if (r.changes !== 1) return { error: "优惠码已用完", status: 400 };
    }
    couponId = coupon.id;
    couponCode = coupon.code;
  }
  const total = subtotal - discount;

  let channel: any = null;
  if (total > 0) {
    channel = await db.first<any>(`SELECT id, name FROM payment_channels WHERE id=? AND enabled=1`, [channelId]);
    if (!channel) return { error: "请选择支付方式", status: 400 };
  }

  const orderNo = genOrderNo();
  const expireMin = Math.max(1, toInt(s.order_expire_minutes, 15));
  await db.run(
    `INSERT INTO orders (order_no, product_id, product_name, quantity, unit_price, discount, total, coupon_id, coupon_code,
      contact, query_password, buyer_input, channel_id, channel_name, status, ip, created_at, expires_at, options)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'pending', ?, ?, ?, ?)`,
    [
      orderNo, p.id, sel.label, quantity, unit, discount, total, couponId, couponCode,
      contact, await hashQueryPassword(queryPassword, s.jwt_secret), buyerInput, channel?.id ?? null, channel?.name ?? "",
      ip, now(), now() + expireMin * 60_000, sel.snapshot,
    ],
  );
  if (total === 0) await markPaid(platform, orderNo, "FREE", ctx.origin);
  return { order_no: orderNo, token: await orderToken(orderNo, s.jwt_secret), total, channel_id: channel?.id ?? null };
}

/** 为待支付订单发起支付（可切换支付通道） */
export async function startPayment(ctx: ReqCtx, orderNo: string, channelId?: unknown): Promise<{ action: PayAction } | Fail> {
  const db = ctx.platform.db;
  const s = await getSettings(db);
  const order = await db.first<any>(`SELECT * FROM orders WHERE order_no=?`, [orderNo]);
  if (!order) return { error: "订单不存在", status: 404 };
  if (order.status !== "pending") return { action: { type: "paid" } };
  if (order.expires_at && order.expires_at < now()) return { error: "订单已过期，请重新下单", status: 400 };
  if (channelId && toInt(channelId) !== order.channel_id) {
    const ch = await db.first<any>(`SELECT id, name FROM payment_channels WHERE id=? AND enabled=1`, [toInt(channelId)]);
    if (ch) {
      await db.run(`UPDATE orders SET channel_id=?, channel_name=? WHERE id=?`, [ch.id, ch.name, order.id]);
      order.channel_id = ch.id;
    }
  }
  const channel = await db.first<any>(`SELECT * FROM payment_channels WHERE id=? AND enabled=1`, [order.channel_id]);
  if (!channel) return { error: "支付方式不可用", status: 400 };
  const driver = DRIVERS[channel.driver];
  if (!driver) return { error: "不支持的支付方式", status: 400 };
  const base = await siteBase(ctx);
  const token = await orderToken(order.order_no, s.jwt_secret);
  try {
    const action = await driver.create(JSON.parse(channel.config || "{}"), {
      orderNo: order.order_no,
      amount: order.total,
      subject: `${order.product_name} x${order.quantity}`,
      notifyUrl: `${base}/api/pay/notify/${channel.id}`,
      returnUrl: `${base}/order/${order.order_no}?token=${token}`,
      ip: ctx.ip,
      siteName: s.site_name,
      db,
      channelId: channel.id,
      expiresAt: order.expires_at,
    });
    return { action };
  } catch (e: any) {
    console.error("create payment failed", e);
    return { error: e?.message || "创建支付失败", status: 500 };
  }
}

/** 链上收款等本地监听型通道：买家停留在订单页轮询时顺带查询到账（按通道节流） */
export async function refreshPending(platform: Platform, order: any, origin: string) {
  if (order.status !== "pending" || !order.channel_id) return order;
  const db = platform.db;
  const ch = await db.first<any>(`SELECT driver FROM payment_channels WHERE id=?`, [order.channel_id]);
  if (!ch || !DRIVERS[ch.driver]?.watch) return order;
  const n = await watchPayments(platform, origin, { channelId: order.channel_id }).catch(() => 0);
  if (!n) return order;
  return (await db.first<any>(`SELECT * FROM orders WHERE id=?`, [order.id])) ?? order;
}

export function maskContact(s: string) {
  const [local, domain] = s.split("@");
  const head = local.slice(0, Math.min(3, Math.ceil(local.length / 3)));
  return `${head}***${domain ? "@" + domain : ""}`;
}

/** 对外展示的订单信息：未通过验证时隐藏卡密与联系方式 */
export async function publicOrder(db: DB, order: any, withSecret: boolean) {
  const s = await getSettings(db);
  return {
    order_no: order.order_no,
    product_id: order.product_id,
    product_name: order.product_name,
    quantity: order.quantity,
    unit_price: order.unit_price,
    discount: order.discount,
    total: order.total,
    contact: withSecret ? order.contact : maskContact(order.contact),
    channel_id: order.channel_id,
    channel_name: order.channel_name,
    status: order.status,
    created_at: order.created_at,
    paid_at: order.paid_at,
    expires_at: order.expires_at,
    delivery: withSecret ? order.delivery : "",
    buyer_input: withSecret ? order.buyer_input : "",
    options: order.options ? JSON.parse(order.options) : null,
    token: withSecret ? await orderToken(order.order_no, s.jwt_secret) : undefined,
  };
}

/** 按订单号或联系方式查询订单（带频率限制与失败锁定） */
export async function queryOrders(ctx: ReqCtx, keyword: unknown, password: unknown): Promise<{ orders: any[]; need_password: number } | Fail> {
  const db = ctx.platform.db;
  const s = await getSettings(db);
  const r = rules(s);
  const kw = String(keyword || "").trim().slice(0, 200);
  if (!kw) return { error: "请输入订单号或联系方式", status: 400 };
  const ip = ctx.ip;
  const ipKey = `qf:ip:${ip}`;
  const kwKey = await keyOf("qf:kw", kw);

  // ① 请求频率（无论成功失败都计数）
  if (await hit(db, `qr:ip:${ip}`, r.queryRequests)) return rateLimited(await lockedFor(db, [`qr:ip:${ip}`]));
  // ② 失败锁定：按 IP，以及按查询的订单号/联系方式（防止分布式爆破同一个订单）
  const wait = await lockedFor(db, [ipKey, kwKey]);
  if (wait) return rateLimited(wait);

  const rows = await db.all<any>(`SELECT * FROM orders WHERE order_no=? OR contact=? ORDER BY id DESC LIMIT 20`, [kw, kw]);
  const pwd = String(password || "");
  const authorized: any[] = [];
  let needPassword = 0;
  let wrongPassword = false;
  for (const o of rows) {
    if (o.query_password) {
      if (await verifyQueryPassword(o.query_password, pwd, s.jwt_secret)) authorized.push(o);
      else {
        needPassword++;
        if (pwd) wrongPassword = true;
      }
    } else {
      authorized.push(o);
    }
  }

  // 没找到、全部未通过、或密码错误都算一次失败（即使同一联系方式下有无需密码的订单，猜密码也会被计数）
  const failed = rows.length === 0 || authorized.length === 0 || wrongPassword;
  if (failed) {
    const lockedIp = await hit(db, ipKey, r.queryFails);
    const lockedKw = await hit(db, kwKey, r.queryFails);
    if ((lockedIp || lockedKw) && !authorized.length) return rateLimited(await lockedFor(db, [ipKey, kwKey]));
  } else {
    await reset(db, kwKey);
  }

  const orders = [];
  for (const o of authorized) orders.push(await publicOrder(db, o, true));
  // 未通过验证的订单不返回任何详情，只告诉买家有几个订单需要密码
  return { orders, need_password: needPassword };
}

export const isFail = (r: unknown): r is Fail => !!r && typeof r === "object" && "error" in r && "status" in r;
