/**
 * 主题前台：启用自定义主题后，由服务端用 Liquid 渲染商城页面。
 * 主题缺少某个页面模板时，该页面回退到内置的 React 前台。
 */
import { Hono, type Context, type Next } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { sign, verify } from "hono/jwt";
import type { AppEnv, DB } from "../platform";
import { clientIp, requestOrigin } from "../routes/shop";
import { orderToken, timingSafeEqual } from "../services/auth";
import { describeProduct, loadOptions, stockIndex, UNLIMITED } from "../services/catalog";
import { isFail, placeOrder, publicOrder, queryOrders, refreshPending, startPayment, type ReqCtx } from "../services/checkout";
import { getSettings, type Settings } from "../services/settings";
import { turnstileEnabled } from "../services/turnstile";
import { escapeHtml, parseWholesale, toInt } from "../services/util";
import {
  defaultBlocks, defaultsOf, loadTheme, renderTheme, STATE_KEY,
  type LoadedTheme, type PageState, type RenderState, type SettingDef,
} from "./engine";
import { RUNTIME_VERSION } from "./runtime";

export const storefront = new Hono<AppEnv>();

const PREVIEW_PARAM = "_preview_theme";
const PREVIEW_COOKIE = "faka_theme_preview";

/* ------------------------------ 预览 ------------------------------ */

/** 后台生成的预览令牌（2 小时有效） */
export async function previewToken(themeId: number, secret: string, embed: boolean) {
  return sign({ role: "theme-preview", tid: themeId, embed: embed ? 1 : 0, exp: Math.floor(Date.now() / 1000) + 7200 }, secret, "HS256");
}

async function readPreview(token: string, secret: string) {
  try {
    const p = await verify(token, secret, "HS256");
    if (p.role !== "theme-preview") return null;
    return { id: Number(p.tid), embed: !!p.embed };
  } catch {
    return null;
  }
}

// ?_preview_theme=<令牌> 进入预览（写入 Cookie 后跳转回干净的地址），?_preview_theme=exit 退出。
// 后台「自定义」里嵌入的预览不写 Cookie（以免影响管理员正常浏览前台），令牌一直带在地址上。
storefront.use("*", async (c, next) => {
  const tok = c.req.method === "GET" ? c.req.query(PREVIEW_PARAM) : undefined;
  if (tok === undefined) return next();
  const url = new URL(c.req.url);
  url.searchParams.delete(PREVIEW_PARAM);
  if (tok === "exit") {
    deleteCookie(c, PREVIEW_COOKIE, { path: "/" });
  } else {
    const s = await getSettings(c.get("platform").db);
    const p = await readPreview(tok, s.jwt_secret);
    if (p?.embed) return next();
    if (p) setCookie(c, PREVIEW_COOKIE, tok, { path: "/", httpOnly: true, sameSite: "Lax", maxAge: 7200, secure: url.protocol === "https:" });
  }
  // 去掉多余的前导斜杠，防止 //evil.com 形式的开放跳转
  return c.redirect("/" + url.pathname.replace(/^\/+/, "") + url.search, 302);
});

interface Active {
  theme: LoadedTheme;
  settings: Settings;
  preview: null | { embed: boolean; token: string };
}

const resolved = new WeakMap<Request, Promise<Active | null>>();

/** 当前请求使用的主题；返回 null 表示使用内置前台（同一请求内只解析一次） */
function activeTheme(c: Context<AppEnv>): Promise<Active | null> {
  let p = resolved.get(c.req.raw);
  if (!p) resolved.set(c.req.raw, (p = resolveActive(c)));
  return p;
}

async function resolveActive(c: Context<AppEnv>): Promise<Active | null> {
  // 内置前台的可视化装修预览（/?__preview=1）始终使用内置前台
  if (c.req.query("__preview") !== undefined) return null;
  const db = c.get("platform").db;
  const s = await getSettings(db);
  let id = toInt(s.active_theme);
  let preview: Active["preview"] = null;
  const tok = c.req.query(PREVIEW_PARAM) || getCookie(c, PREVIEW_COOKIE);
  if (tok) {
    const p = await readPreview(tok, s.jwt_secret);
    if (p) {
      id = p.id;
      preview = { embed: p.embed, token: tok };
    }
  }
  if (!id) return null;
  const theme = await loadTheme(db, id).catch((e) => {
    console.error("load theme failed", e);
    return null;
  });
  return theme ? { theme, settings: s, preview } : null;
}

/* ------------------------------ 数据对象 ------------------------------ */

const esc = (v: unknown) => escapeHtml(String(v ?? ""));
const deliveryLabel = (t: string) => (t === "manual" ? "manual" : "auto");

function productDrop(p: any, d: ReturnType<typeof describeProduct>, category: any) {
  const opt = (o: any) => ({ id: o.id, name: o.name, price: o.price, stock: o.stock, available: o.stock > 0, delivery_type: deliveryLabel(o.delivery_type) });
  return {
    id: p.id,
    handle: String(p.id),
    name: p.name,
    title: p.name,
    url: `/product/${p.id}`,
    summary: p.summary || "",
    description: p.description ?? "",
    cover: p.cover || "",
    image: p.cover || "",
    featured_image: p.cover || "",
    price: d.price_from,
    price_min: d.price_from,
    price_max: d.price_to,
    price_varies: d.price_from !== d.price_to,
    /** 未选规格时的基础单价（批发价按它计算） */
    price_base: p.price,
    compare_at_price: p.original_price > d.price_from ? p.original_price : 0,
    on_sale: p.original_price > d.price_from,
    stock: d.stock,
    unlimited: d.stock >= UNLIMITED,
    available: d.stock > 0,
    sales: p.sales || 0,
    delivery_type: deliveryLabel(p.delivery_type),
    category_id: p.category_id,
    category: category ? { id: category.id, name: category.name, url: `/category/${category.id}` } : null,
    has_options: d.singles.length + d.addons.length > 0,
    options: d.singles.map(opt),
    addons: d.addons.map(opt),
    wholesale: parseWholesale(p.wholesale || ""),
    min_qty: Math.max(1, p.min_qty || 1),
    max_qty: p.max_qty || 0,
    input_label: p.input_label || "",
    buy_prompt: p.buy_prompt || "",
  };
}

type ProductDrop = ReturnType<typeof productDrop>;

interface Catalog {
  categories: any[];
  products: ProductDrop[];
  productById: Map<number, ProductDrop>;
  categoryById: Map<number, any>;
}

async function loadCatalog(db: DB): Promise<Catalog> {
  const [cats, rows, stockOf, options] = await Promise.all([
    db.all<any>(`SELECT id, name, icon FROM categories WHERE enabled=1 ORDER BY sort DESC, id`),
    db.all<any>(
      `SELECT id, category_id, name, summary, cover, price, original_price, delivery_type, manual_stock, sales, wholesale,
              min_qty, max_qty, input_label, buy_prompt
       FROM products WHERE enabled=1 ORDER BY sort DESC, id`,
    ),
    stockIndex(db),
    loadOptions(db),
  ]);
  const categoryById = new Map<number, any>();
  const categories = cats.map((c) => {
    const cat = { id: c.id, name: c.name, icon: c.icon, handle: String(c.id), url: `/category/${c.id}`, products: [] as ProductDrop[], products_count: 0 };
    categoryById.set(c.id, cat);
    return cat;
  });
  const products: ProductDrop[] = [];
  for (const p of rows) {
    const cat = categoryById.get(p.category_id);
    const drop = productDrop(p, describeProduct(p, options.get(p.id) || [], stockOf), cat);
    // 分类被停用的商品不在前台展示
    if (!cat) continue;
    cat.products.push(drop);
    products.push(drop);
  }
  for (const c of categories) c.products_count = c.products.length;
  return { categories, products, productById: new Map(products.map((p) => [p.id, p])), categoryById };
}

function resolveSetting(def: SettingDef, v: unknown, cat: Catalog): unknown {
  const ids = (x: unknown) => (Array.isArray(x) ? x : String(x ?? "").split(",")).map((i) => toInt(i)).filter(Boolean);
  switch (def.type) {
    case "checkbox":
      return v === true || v === "true" || v === 1 || v === "1";
    case "number":
    case "range":
      return Number(v) || 0;
    case "product":
      return cat.productById.get(toInt(v)) ?? null;
    case "product_list":
      return ids(v).map((i) => cat.productById.get(i)).filter(Boolean);
    case "collection":
    case "category":
      return cat.categoryById.get(toInt(v)) ?? null;
    case "collection_list":
    case "category_list":
      return ids(v).map((i) => cat.categoryById.get(i)).filter(Boolean);
    default:
      return v ?? "";
  }
}

function resolveAll(defs: SettingDef[] | undefined, values: Record<string, unknown>, cat: Catalog) {
  const out: Record<string, unknown> = { ...values };
  for (const d of defs || []) if (d.id) out[d.id] = resolveSetting(d, values[d.id], cat);
  return out;
}

function sectionResolver(theme: LoadedTheme, cat: Catalog) {
  const memo = new Map<string, unknown>();
  return (name: string) => {
    if (memo.has(name)) return memo.get(name);
    const schema = theme.sections.get(name) || {};
    const data = theme.data.sections?.[name] || {};
    const settings = resolveAll(schema.settings, { ...defaultsOf(schema.settings), ...schema.default?.settings, ...schema.presets?.[0]?.settings, ...data.settings }, cat);
    const blocks = (data.blocks ?? defaultBlocks(schema))
      .filter((b: any) => !b.disabled)
      .map((b: any, i: number) => {
        const def = schema.blocks?.find((x) => x.type === b.type);
        return { id: b.id || `${name}-${i}`, type: b.type, settings: resolveAll(def?.settings, { ...defaultsOf(def?.settings), ...b.settings }, cat), shopify_attributes: "" };
      });
    const section = { id: name, name: schema.name || name, settings, blocks };
    memo.set(name, section);
    return section;
  };
}

const STATUS_LABEL: Record<string, string> = { pending: "待支付", paid: "处理中", delivered: "已完成", expired: "已过期", failed: "失败" };

function orderDrop(o: Awaited<ReturnType<typeof publicOrder>>) {
  const authorized = !!o.token;
  const delivery = String(o.delivery || "");
  return {
    order_no: o.order_no,
    number: o.order_no,
    url: `/order/${o.order_no}${o.token ? `?token=${o.token}` : ""}`,
    token: o.token || "",
    authorized,
    product_id: o.product_id,
    product_url: `/product/${o.product_id}`,
    product_name: esc(o.product_name),
    quantity: o.quantity,
    unit_price: o.unit_price,
    discount: o.discount,
    total: o.total,
    // 买家填写或上游返回的内容，已做 HTML 转义
    contact: esc(o.contact),
    buyer_input: esc(o.buyer_input),
    delivery: esc(delivery),
    cards: delivery.split("\n").filter(Boolean).map(esc),
    channel_id: o.channel_id,
    channel_name: esc(o.channel_name),
    status: o.status,
    status_label: STATUS_LABEL[o.status] || o.status,
    pending: o.status === "pending",
    paid: o.status === "paid",
    delivered: o.status === "delivered",
    expired: o.status === "expired",
    created_at: o.created_at,
    paid_at: o.paid_at,
    expires_at: o.expires_at,
  };
}

/* ------------------------------ 渲染 ------------------------------ */

interface PageOpts {
  type: string;
  template: string;
  vars?: Record<string, unknown>;
  forms?: PageState["forms"];
  status?: number;
  title?: string;
  catalog?: Catalog;
}

const hasTpl = (t: LoadedTheme, name: string) => t.files.has(`templates/${name}.liquid`);

/** 按优先级选出主题里存在的模板；支持 ?view=xxx 选择 templates/<page>.xxx.liquid */
function pickTemplate(c: Context, theme: LoadedTheme, ...names: string[]) {
  const view = (c.req.query("view") || "").replace(/[^a-z0-9_-]/gi, "");
  for (const n of names) {
    if (view && hasTpl(theme, `${n}.${view}`)) return `${n}.${view}`;
    if (hasTpl(theme, n)) return n;
  }
  return null;
}

async function render(c: Context<AppEnv>, next: Next, a: Active, opts: PageOpts) {
  const { theme, settings: s } = a;
  const db = c.get("platform").db;
  try {
    const [catalog, channels] = await Promise.all([
      opts.catalog ?? loadCatalog(db),
      db.all<any>(`SELECT id, name, driver FROM payment_channels WHERE enabled=1 ORDER BY sort DESC, id`),
    ]);
    const turnstile = turnstileEnabled(s);
    const url = new URL(c.req.url);
    const query: Record<string, string> = {};
    url.searchParams.forEach((v, k) => (query[k] = esc(v)));
    const head = [
      `<meta name="generator" content="CF-Faka">`,
      `<script src="/api/theme/runtime.js?v=${RUNTIME_VERSION}" defer></script>`,
      turnstile && opts.type === "product" ? `<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>` : "",
    ].filter(Boolean).join("\n");
    const state: RenderState = {
      page: { forms: opts.forms, turnstileSiteKey: turnstile ? s.turnstile_site_key : "" },
      section: sectionResolver(theme, catalog),
    };
    const globalDefs = theme.schema.flatMap((g) => g.settings || []);
    const { sections: _ignored, ...globalValues } = theme.data;
    const globals: Record<string, unknown> = {
      shop: {
        name: s.site_name,
        description: s.site_description,
        notice: s.site_notice,
        footer: s.site_footer,
        logo: s.logo,
        url: (s.site_url || requestOrigin(c)).replace(/\/+$/, ""),
        contact_type: s.contact_type,
        contact_is_email: s.contact_type === "email",
        order_expire_minutes: toInt(s.order_expire_minutes, 15),
        turnstile_enabled: turnstile,
        payment_channels: channels,
      },
      settings: resolveAll(globalDefs, { ...defaultsOf(globalDefs), ...globalValues }, catalog),
      theme: { id: theme.id, name: theme.name, version: theme.version, author: theme.author },
      categories: catalog.categories,
      collections: catalog.categories,
      products: catalog.products,
      payment_channels: channels,
      request: { path: url.pathname, page_type: opts.type, origin: url.origin, query, preview: !!a.preview },
      template: opts.template,
      page_title: opts.title || s.site_name,
      page_description: s.site_description,
      content_for_header: head,
      ...opts.vars,
      [STATE_KEY]: state,
    };
    let html = await renderTheme(theme, opts.template, globals);
    if (a.preview) html = a.preview.embed ? injectEmbedLinks(html, a.preview.token) : injectBanner(html, theme.name);
    return c.html(html, (opts.status ?? 200) as 200, { "cache-control": "no-store" });
  } catch (e: any) {
    console.error(`theme ${theme.id} render ${opts.template} failed`, e);
    // 预览时直接显示错误，方便调试；正式启用的主题出错时回退到内置前台，保证商城可用
    if (a.preview) return c.html(errorPage(theme.name, opts.template, String(e?.message || e)), 500, { "cache-control": "no-store" });
    return fallback(c, next);
  }
}

function fallback(c: Context<AppEnv>, next: Next) {
  c.set("themeFallback", true);
  return next();
}

function injectBanner(html: string, name: string) {
  const bar = `<div style="position:fixed;z-index:2147483647;left:50%;bottom:16px;transform:translateX(-50%);background:#111;color:#fff;font:13px/1.4 system-ui,sans-serif;padding:8px 14px;border-radius:999px;box-shadow:0 4px 16px rgba(0,0,0,.25);display:flex;gap:12px;align-items:center">正在预览主题「${esc(name)}」<a href="?${PREVIEW_PARAM}=exit" style="color:#93c5fd">退出预览</a></div>`;
  return html.includes("</body>") ? html.replace(/<\/body>(?![\s\S]*<\/body>)/, () => `${bar}</body>`) : html + bar;
}

/** 嵌入预览：站内链接与表单自动带上预览令牌，保证在预览框内点击仍是同一个主题 */
function injectEmbedLinks(html: string, token: string) {
  const js = `<script>(function(){var K=${JSON.stringify(PREVIEW_PARAM)},T=${JSON.stringify(token)};
function fix(u){try{var x=new URL(u,location.href);if(x.origin!==location.origin||/^\\/(admin|api|uploads)\\b/.test(x.pathname))return null;x.searchParams.set(K,T);return x.pathname+x.search+x.hash}catch(e){return null}}
document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(!a||a.target==="_blank")return;var h=fix(a.getAttribute("href"));if(h)a.setAttribute("href",h)},true);
document.addEventListener("submit",function(e){var f=e.target;if((f.method||"get").toLowerCase()==="get"){if(!f.querySelector("input[name="+K+"]")){var i=document.createElement("input");i.type="hidden";i.name=K;i.value=T;f.appendChild(i)}}else{var h=fix(f.getAttribute("action")||location.href);if(h)f.setAttribute("action",h)}},true);})();</script>`;
  return html.includes("</body>") ? html.replace(/<\/body>(?![\s\S]*<\/body>)/, () => `${js}</body>`) : html + js;
}

function errorPage(theme: string, template: string, message: string) {
  return `<!doctype html><meta charset="utf-8"><title>主题渲染出错</title><body style="font:14px/1.6 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 16px"><h2>主题「${esc(theme)}」渲染 ${esc(template)} 时出错</h2><pre style="white-space:pre-wrap;background:#f4f4f5;padding:16px;border-radius:8px">${esc(message)}</pre><p style="color:#71717a">此信息仅在预览时显示。正式启用的主题出错时，买家会看到内置前台。</p><p><a href="?${PREVIEW_PARAM}=exit">退出预览</a></p></body>`;
}

async function notFound(c: Context<AppEnv>, next: Next, a: Active) {
  const tpl = pickTemplate(c, a.theme, "404");
  if (!tpl) return fallback(c, next);
  return render(c, next, a, { type: "404", template: tpl, status: 404, title: "页面不存在" });
}

const reqCtx = (c: Context<AppEnv>): ReqCtx => ({ platform: c.get("platform"), ip: clientIp(c), origin: requestOrigin(c) });

/* ------------------------------ 路由 ------------------------------ */

storefront.get("/", async (c, next) => {
  const a = await activeTheme(c);
  if (!a) return next();
  const tpl = pickTemplate(c, a.theme, "index");
  if (!tpl) return fallback(c, next);
  return render(c, next, a, { type: "index", template: tpl });
});

async function productPage(c: Context<AppEnv>, next: Next, a: Active, id: number, forms?: PageState["forms"], status?: number) {
  const tpl = pickTemplate(c, a.theme, "product");
  if (!tpl) return fallback(c, next);
  const db = c.get("platform").db;
  const catalog = await loadCatalog(db);
  const product = catalog.productById.get(id);
  if (!product) return notFound(c, next, a);
  const row = await db.first<{ description: string }>(`SELECT description FROM products WHERE id=?`, [id]);
  const full = { ...product, description: row?.description || "" };
  return render(c, next, a, { type: "product", template: tpl, vars: { product: full }, forms, status, title: product.name, catalog });
}

storefront.get("/product/:id", async (c, next) => {
  const a = await activeTheme(c);
  if (!a) return next();
  return productPage(c, next, a, toInt(c.req.param("id")));
});

/** 主题的下单表单：{% form 'checkout', product %} */
storefront.post("/checkout", async (c, next) => {
  const a = await activeTheme(c);
  if (!a) return next();
  const form = await c.req.formData();
  const get = (k: string) => String(form.get(k) ?? "");
  const addonIds = form.getAll("addon_ids").map(String).filter(Boolean);
  const r = await placeOrder(reqCtx(c), {
    product_id: get("product_id"),
    quantity: get("quantity") || 1,
    contact: get("contact"),
    query_password: get("query_password"),
    buyer_input: get("buyer_input"),
    channel_id: get("channel_id"),
    option_id: get("option_id"),
    addon_ids: addonIds,
    coupon: get("coupon"),
    turnstile_token: get("cf-turnstile-response") || get("turnstile_token"),
  });
  if (isFail(r)) {
    if (r.retryAfter) c.header("Retry-After", String(r.retryAfter));
    const values: Record<string, string> = {};
    for (const k of ["quantity", "contact", "buyer_input", "coupon", "option_id", "channel_id"]) values[k] = esc(get(k));
    values.addon_ids = esc(addonIds.join(","));
    return productPage(c, next, a, toInt(get("product_id")), { checkout: { errors: [r.error], values } }, r.status);
  }
  return c.redirect(`/order/${r.order_no}?token=${r.token}${r.total > 0 ? "&pay=1" : ""}`, 303);
});

storefront.get("/category/:id", async (c, next) => {
  const a = await activeTheme(c);
  if (!a) return next();
  const tpl = pickTemplate(c, a.theme, "category", "collection");
  if (!tpl) return fallback(c, next);
  const catalog = await loadCatalog(c.get("platform").db);
  const category = catalog.categoryById.get(toInt(c.req.param("id")));
  if (!category) return notFound(c, next, a);
  return render(c, next, a, { type: "category", template: tpl, vars: { category, collection: category }, title: category.name, catalog });
});

storefront.get("/search", async (c, next) => {
  const a = await activeTheme(c);
  if (!a) return next();
  const tpl = pickTemplate(c, a.theme, "search");
  if (!tpl) return fallback(c, next);
  const catalog = await loadCatalog(c.get("platform").db);
  const q = (c.req.query("q") || "").trim().slice(0, 100);
  const kw = q.toLowerCase();
  const results = kw ? catalog.products.filter((p) => p.name.toLowerCase().includes(kw) || p.summary.toLowerCase().includes(kw)) : [];
  return render(c, next, a, {
    type: "search",
    template: tpl,
    vars: { search: { terms: esc(q), performed: !!kw, results, results_count: results.length } },
    title: q ? `搜索：${q}` : "搜索",
    catalog,
  });
});

storefront.get("/order/:no", async (c, next) => {
  const a = await activeTheme(c);
  if (!a) return next();
  const tpl = pickTemplate(c, a.theme, "order");
  if (!tpl) return fallback(c, next);
  const platform = c.get("platform");
  const db = platform.db;
  let row = await db.first<any>(`SELECT * FROM orders WHERE order_no=?`, [c.req.param("no")]);
  if (!row) return notFound(c, next, a);
  row = await refreshPending(platform, row, requestOrigin(c));
  const token = c.req.query("token") || "";
  const ok = !!token && timingSafeEqual(token, await orderToken(row.order_no, a.settings.jwt_secret));
  const order = orderDrop(await publicOrder(db, row, ok));

  // ?pay=1 发起支付（可带 channel_id 切换通道）：跳转型直接跳走，扫码 / 链上转账在页面上展示
  let payment: Record<string, unknown> | null = null;
  let paymentError = "";
  if (ok && order.pending && c.req.query("pay")) {
    const r = await startPayment(reqCtx(c), row.order_no, c.req.query("channel_id"));
    if (isFail(r)) paymentError = r.error;
    else if (r.action.type === "redirect") return c.redirect(r.action.url, 302);
    else if (r.action.type === "paid") return c.redirect(order.url, 303);
    else payment = { ...r.action, qr_content: r.action.type === "crypto" ? r.action.address : r.action.content };
  }
  return render(c, next, a, {
    type: "order",
    template: tpl,
    vars: { order, payment, payment_error: esc(paymentError) },
    title: `订单 ${order.order_no}`,
  });
});

async function queryPage(c: Context<AppEnv>, next: Next) {
  const a = await activeTheme(c);
  if (!a) return next();
  const tpl = pickTemplate(c, a.theme, "query");
  if (!tpl) return fallback(c, next);
  const query: Record<string, unknown> = { performed: false, keyword: "", orders: [], need_password: 0, error: "" };
  let status = 200;
  if (c.req.method === "POST") {
    const form = await c.req.formData();
    const keyword = String(form.get("keyword") ?? "");
    const r = await queryOrders(reqCtx(c), keyword, String(form.get("password") ?? ""));
    query.performed = true;
    query.keyword = esc(keyword);
    if (isFail(r)) {
      if (r.retryAfter) c.header("Retry-After", String(r.retryAfter));
      query.error = esc(r.error);
      status = r.status;
    } else {
      query.orders = r.orders.map(orderDrop);
      query.need_password = r.need_password;
    }
  }
  return render(c, next, a, {
    type: "query",
    template: tpl,
    vars: { query },
    forms: { query: { errors: query.error ? [String(query.error)] : [], values: { keyword: String(query.keyword) } } },
    status,
    title: "订单查询",
  });
}

storefront.get("/query", queryPage);
storefront.post("/query", queryPage);

storefront.get("/pages/:handle", async (c, next) => {
  const a = await activeTheme(c);
  if (!a) return next();
  const handle = c.req.param("handle").replace(/[^a-z0-9_-]/gi, "");
  const tpl = handle ? pickTemplate(c, a.theme, `page.${handle}`) : null;
  if (!tpl) return notFound(c, next, a);
  return render(c, next, a, { type: "page", template: tpl, vars: { page: { handle } } });
});

// 其余前台地址：主题有 404 模板时渲染之，否则交给内置前台
storefront.get("*", async (c, next) => {
  const p = c.req.path;
  if (c.get("themeFallback") || /^\/(api|admin|uploads|assets)(\/|$)/.test(p) || /\.[a-z0-9]+$/i.test(p)) return next();
  const a = await activeTheme(c);
  if (!a) return next();
  return notFound(c, next, a);
});
