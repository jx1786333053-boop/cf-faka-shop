import { createApp } from "./app";
import { ensureSchema, normalizeParam } from "./db";
import type { DB, Platform } from "./platform";
import { expireOrders } from "./services/order";
import { cleanupRateLimits } from "./services/ratelimit";
import { processUpstreamQueue } from "./services/fulfill";
import { syncDueSources } from "./services/upstream";
import { watchPayments } from "./services/paywatch";

interface Env {
  DB: D1Database;
  KV: KVNamespace;
  ASSETS: Fetcher;
}

function d1(db: D1Database): DB {
  const prep = (sql: string, params: unknown[] = []) => db.prepare(sql).bind(...params.map(normalizeParam));
  return {
    async all(sql, params) {
      return (await prep(sql, params).all()).results as any[];
    },
    async first(sql, params) {
      return (await prep(sql, params).first()) as any;
    },
    async run(sql, params) {
      const r = await prep(sql, params).run();
      return { changes: r.meta.changes ?? 0, lastId: Number(r.meta.last_row_id ?? 0) };
    },
    async batch(stmts) {
      if (!stmts.length) return;
      await db.batch(stmts.map((s) => prep(s.sql, s.params)));
    },
  };
}

function makePlatform(env: Env, ctx: ExecutionContext): Platform {
  return {
    name: "cloudflare",
    db: d1(env.DB),
    storage: {
      async put(key, data, contentType) {
        await env.KV.put(`upload:${key}`, data, { metadata: { contentType } });
      },
      async get(key) {
        const r = await env.KV.getWithMetadata<{ contentType: string }>(`upload:${key}`, "arrayBuffer");
        if (!r.value) return null;
        return { body: r.value, contentType: r.metadata?.contentType || "application/octet-stream" };
      },
      async delete(key) {
        await env.KV.delete(`upload:${key}`);
      },
    },
    async sendMail(smtp, msg) { const { WorkerMailer } = await import("worker-mailer");
      await WorkerMailer.send(
        {
          host: smtp.host,
          port: smtp.port,
          secure: smtp.secure,
          startTls: !smtp.secure,
          credentials: { username: smtp.user, password: smtp.pass },
          authType: ["plain", "login"],
        },
        { from: smtp.from, to: msg.to, subject: msg.subject, html: msg.html },
      );
    },
    waitUntil: (p) => ctx.waitUntil(p),
    // CF-Connecting-IP 由 Cloudflare 设置，客户端无法伪造
    clientIp: (c) => c.req.header("cf-connecting-ip") || "",
  };
}

const app = createApp(
  (c) => makePlatform(c.env, c.executionCtx),
  (c) => c.env.DB,
);
// 其余请求交给静态资源（内置 React 前台，SPA 回退由 assets.not_found_handling 处理）
app.all("*", (c) => (c.env as Env).ASSETS.fetch(c.req.raw));

export default {
  async fetch(req, env, ctx) { if (new URL(req.url).pathname === "/__health") return new Response("ok"); try { return await app.fetch(req, env, ctx); } catch (e) { return new Response(String((e as any)?.stack || e), { status: 500 }); } },
  async scheduled(_event, env, ctx) { const startedAt = Date.now();
    const platform = makePlatform(env, ctx);
    await ensureSchema(platform.db, env.DB);
    await watchPayments(platform).catch((e) => console.error(e));
    await expireOrders(platform.db);
    await cleanupRateLimits(platform.db);
    await processUpstreamQueue(platform);
    await syncDueSources(platform); const waitMs = 30000 - (Date.now() - startedAt); if (waitMs > 0) { await new Promise((r) => setTimeout(r, waitMs)); await syncDueSources(platform); }
  },
} satisfies ExportedHandler<Env>;
