import { rsaSign, rsaVerify } from "./crypto";
import type { PaymentDriver } from "./types";

/**
 * 微信支付官方 Native 扫码（APIv3）
 * 下单：POST /v3/pay/transactions/native，返回 code_url 供前端生成二维码
 * 回调：平台证书验签（Wechatpay-* 头）+ AES-256-GCM 解密 resource
 * 查单：GET /v3/pay/transactions/out-trade-no/{out_trade_no}（watch 主动兜底）
 * 验签公钥来源：优先配置的微信支付公钥（新商户），否则自动拉取平台证书并缓存。
 */

const API = "https://api.mch.weixin.qq.com";

function nonceStr() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function b64ToBytes(b64: string) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** 按字节截断（微信 description 上限 127 字节） */
function truncateBytes(s: string, max: number) {
  const enc = new TextEncoder();
  if (enc.encode(s).length <= max) return s;
  let out = s;
  while (enc.encode(out).length > max) out = out.slice(0, -1);
  return out;
}

/** RFC3339 北京时间，如 2026-12-19T17:30:00+08:00 */
function rfc3339Beijing(ts: number) {
  return new Date(ts + 8 * 3600_000).toISOString().slice(0, 19) + "+08:00";
}

async function authHeader(cfg: Record<string, string>, method: string, urlPath: string, body: string) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce = nonceStr();
  const message = `${method}\n${urlPath}\n${timestamp}\n${nonce}\n${body}\n`;
  const signature = await rsaSign(cfg.private_key, message);
  return (
    `WECHATPAY2-SHA256-RSA2048 mchid="${cfg.mchid}",nonce_str="${nonce}",` +
    `timestamp="${timestamp}",serial_no="${cfg.serial_no}",signature="${signature}"`
  );
}

async function wxFetch(cfg: Record<string, string>, method: string, urlPath: string, bodyObj?: unknown) {
  const body = bodyObj === undefined ? "" : JSON.stringify(bodyObj);
  const res = await fetch(API + urlPath, {
    method,
    headers: {
      Authorization: await authHeader(cfg, method, urlPath, body),
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body || undefined,
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return { status: res.status, data };
}

/** AES-256-GCM 解密（回调 resource / 平台证书 encrypt_certificate 共用） */
async function aesGcmDecrypt(apiV3Key: string, nonce: string, associatedData: string, ciphertextB64: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(apiV3Key), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: new TextEncoder().encode(nonce),
      additionalData: new TextEncoder().encode(associatedData || ""),
    },
    key,
    b64ToBytes(ciphertextB64),
  );
  return new TextDecoder().decode(plain);
}

/** 从 X.509 证书 PEM 中抽取 SubjectPublicKeyInfo 的 DER（WebCrypto 不能直接导入证书） */
export function spkiFromCertPem(pem: string): Uint8Array {
  const der = b64ToBytes(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""));
  // 最小 DER 读取：返回 [tag, 内容起始, 元素总长]
  const read = (buf: Uint8Array, off: number): [number, number, number] => {
    const tag = buf[off];
    let len = buf[off + 1];
    let head = 2;
    if (len & 0x80) {
      const n = len & 0x7f;
      len = 0;
      for (let i = 0; i < n; i++) len = (len << 8) | buf[off + 2 + i];
      head = 2 + n;
    }
    return [tag, off + head, head + len];
  };
  // Certificate SEQUENCE -> tbsCertificate SEQUENCE
  const [, certBody] = read(der, 0);
  const [, tbsBody, tbsLen] = read(der, certBody);
  let off = tbsBody;
  const end = certBody + tbsLen;
  // tbs 字段顺序：[0] version(可选), serial, signature, issuer, validity, subject, spki, ...
  const fields: number[] = [];
  while (off < end && fields.length < 8) {
    fields.push(off);
    off += read(der, off)[2];
  }
  const hasVersion = der[fields[0]] === 0xa0;
  const spkiOff = fields[hasVersion ? 6 : 5];
  const spkiLen = read(der, spkiOff)[2];
  return der.slice(spkiOff, spkiOff + spkiLen);
}

function bytesToB64(bytes: Uint8Array) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

// 平台证书缓存：serial -> { 公钥 PEM, 过期时间 }。Workers isolate 内复用，过期自动重拉。
const certCache = new Map<string, { pem: string; expiresAt: number }>();

async function platformCertPem(cfg: Record<string, string>, serial: string): Promise<string | null> {
  const hit = certCache.get(serial);
  if (hit && hit.expiresAt > Date.now()) return hit.pem;
  const { status, data } = await wxFetch(cfg, "GET", "/v3/certificates");
  if (status !== 200 || !Array.isArray(data.data)) return null;
  for (const item of data.data) {
    const enc = item.encrypt_certificate;
    if (!enc) continue;
    try {
      const pem = await aesGcmDecrypt(cfg.api_v3_key, enc.nonce, enc.associated_data, enc.ciphertext);
      const expiresAt = item.expire_time ? Date.parse(item.expire_time) : Date.now() + 12 * 3600_000;
      certCache.set(item.serial_no, { pem, expiresAt });
    } catch {
      // 单张证书解密失败不影响其他证书
    }
  }
  return certCache.get(serial)?.pem ?? null;
}

const SUCCESS = JSON.stringify({ code: "SUCCESS", message: "成功" });
const fail = (message: string) => ({
  ok: false,
  reply: JSON.stringify({ code: "FAIL", message }),
  replyStatus: 400,
  replyContentType: "application/json",
});

export const wechatPay: PaymentDriver = {
  id: "wechatpay",
  name: "微信支付（官方 Native 扫码）",
  fields: [
    { key: "mchid", label: "商户号", required: true, placeholder: "如 1900000001" },
    { key: "appid", label: "AppID", required: true, help: "与商户号绑定的公众号/小程序/开放平台 AppID" },
    { key: "api_v3_key", label: "APIv3 密钥", type: "password", required: true, help: "商户平台设置的 32 位 APIv3 密钥" },
    { key: "serial_no", label: "商户证书序列号", required: true, help: "商户 API 证书的序列号" },
    { key: "private_key", label: "商户私钥（PEM）", type: "textarea", required: true, help: "apiclient_key.pem 内容，PKCS8 格式" },
    {
      key: "wechatpay_public_key",
      label: "微信支付公钥（可选）",
      type: "textarea",
      help: "新商户在商户平台下载的微信支付公钥；填了则用它验签，不填自动拉平台证书",
    },
    { key: "wechatpay_public_key_id", label: "微信支付公钥 ID（可选）", help: "与上面公钥配套的 pub_key_id" },
  ],
  validate(cfg) {
    for (const k of ["mchid", "appid", "api_v3_key", "serial_no", "private_key"]) {
      if (!cfg[k]?.trim()) throw new Error(`缺少配置：${k}`);
    }
    if (cfg.api_v3_key.length !== 32) throw new Error("APIv3 密钥必须是 32 位");
    if (!cfg.private_key.includes("PRIVATE KEY")) throw new Error("商户私钥应为 PEM 格式（apiclient_key.pem）");
  },
  async create(cfg, ctx) {
    const payload: Record<string, unknown> = {
      appid: cfg.appid,
      mchid: cfg.mchid,
      description: truncateBytes(ctx.subject || ctx.siteName || "订单", 127),
      out_trade_no: ctx.orderNo,
      notify_url: ctx.notifyUrl,
      amount: { total: ctx.amount, currency: "CNY" },
    };
    if (ctx.expiresAt > Date.now()) payload.time_expire = rfc3339Beijing(ctx.expiresAt);
    const { status, data } = await wxFetch(cfg, "POST", "/v3/pay/transactions/native", payload);
    if (status !== 200 || !data.code_url) {
      throw new Error(`微信下单失败：${data.message || data.code || `HTTP ${status}`}`);
    }
    return { type: "qrcode", content: data.code_url, url: data.code_url };
  },
  async notify(cfg, req) {
    const timestamp = req.headers.get("wechatpay-timestamp") || "";
    const nonce = req.headers.get("wechatpay-nonce") || "";
    const signature = req.headers.get("wechatpay-signature") || "";
    const serial = req.headers.get("wechatpay-serial") || "";
    const body = await req.text();
    if (!timestamp || !nonce || !signature || !serial) return fail("缺少验签头");
    // 防重放：通知时间与当前时间相差超过 5 分钟拒绝
    if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return fail("通知已过期");

    let publicKeyPem: string | null = null;
    if (cfg.wechatpay_public_key && cfg.wechatpay_public_key_id === serial) {
      publicKeyPem = cfg.wechatpay_public_key;
    } else {
      const certPem = await platformCertPem(cfg, serial).catch(() => null);
      if (certPem) {
        try {
          publicKeyPem = `-----BEGIN PUBLIC KEY-----\n${bytesToB64(spkiFromCertPem(certPem))}\n-----END PUBLIC KEY-----`;
        } catch {
          publicKeyPem = null;
        }
      }
    }
    if (!publicKeyPem) return fail("找不到验签公钥");
    const verified = await rsaVerify(publicKeyPem, `${timestamp}\n${nonce}\n${body}\n`, signature);
    if (!verified) return fail("验签失败");

    let parsed: any;
    try {
      parsed = JSON.parse(body);
    } catch {
      return fail("通知格式错误");
    }
    if (parsed.event_type !== "TRANSACTION.SUCCESS") {
      return { ok: false, reply: SUCCESS, replyContentType: "application/json" };
    }
    const r = parsed.resource || {};
    let tx: any;
    try {
      tx = JSON.parse(await aesGcmDecrypt(cfg.api_v3_key, r.nonce, r.associated_data, r.ciphertext));
    } catch {
      return fail("解密失败");
    }
    if (tx.mchid !== cfg.mchid) return fail("商户号不匹配");
    if (tx.trade_state !== "SUCCESS") return { ok: false, reply: SUCCESS, replyContentType: "application/json" };
    return {
      ok: true,
      orderNo: tx.out_trade_no,
      tradeNo: tx.transaction_id,
      amount: tx.amount?.total,
      reply: SUCCESS,
      replyContentType: "application/json",
    };
  },
  /** 主动查单兜底：回调丢失时靠定时任务/订单页轮询确认到账 */
  async watch(cfg, ctx) {
    const orders = await ctx.db.all<any>(
      `SELECT order_no, total FROM orders WHERE channel_id=? AND status='pending' AND created_at > ? ORDER BY id ASC LIMIT 20`,
      [ctx.channelId, Date.now() - 2 * 3600_000],
    );
    let confirmed = 0;
    for (const order of orders) {
      const path = `/v3/pay/transactions/out-trade-no/${encodeURIComponent(order.order_no)}?mchid=${encodeURIComponent(cfg.mchid)}`;
      const { status, data } = await wxFetch(cfg, "GET", path).catch(() => ({ status: 0, data: {} as any }));
      if (status !== 200) continue; // ORDER_NOT_EXIST / 网络错误等，下轮再查
      if (data.trade_state === "SUCCESS" && data.amount?.total >= order.total) {
        await ctx.paid(order.order_no, data.transaction_id || "");
        confirmed++;
      }
    }
    return confirmed;
  },
};
