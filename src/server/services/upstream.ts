import type { Platform } from "../platform";
import { adapterFor } from "../upstream";
import type { UpstreamItem } from "../upstream/types";
import { now } from "./util";

export interface SourceRow {
  id: number; name: string; type: string; base_url: string; credentials: string; markup_type: string; markup_value: number;
  enabled: number; balance: string; last_sync_at: number | null; last_error: string; created_at: number;
}

/** 按货源的加价规则计算售价：percent = 进价 ×(1+x%)，fixed = 进价 + x 分 */
/**
 * 手动定价商品（爸爸定价，同步不得覆盖）：Muse 10亿 ¥5/个、20亿 ¥7/个，可买 1 个，
 * 发货走本地卡密池（采购按上游最低量拿够、余量入池，见 fulfill.ts）。
 * 改价改这里并重新部署；同步每轮会把价格/最低量/关自动跟价校正回来。
 */
export const MANUAL_PRICE: { match: RegExp; price: number }[] = [
  { match: /MUSE AI 10亿/i, price: 500 },
  { match: /MUSE AI 20亿/i, price: 700 },
];
export const manualPriceFor = (name: string) => MANUAL_PRICE.find((m) => m.match.test(name))?.price;

export function markupPrice(src: Pick<SourceRow, "markup_type" | "markup_value">, cost: number) {
  return src.markup_type === "fixed" ? cost + src.markup_value : Math.round((cost * (100 + src.markup_value)) / 100);
}

export async function testSource(platform: Platform, src: SourceRow) {
  const r = await adapterFor(src).test();
  await platform.db.run(`UPDATE upstream_sources SET balance=?, last_error='' WHERE id=?`, [r.balance, src.id]);
  return r;
}

/**
 * 同步：刷新该货源下所有绑定的进价、库存、可用状态；开启「跟随进价」的绑定会按加价规则更新售价
 */
export async function syncSource(platform: Platform, src: SourceRow) {
  const db = platform.db;
  let items: UpstreamItem[];
  try {
    items = await adapterFor(src).catalog();
  } catch (e: any) {
    await db.run(`UPDATE upstream_sources SET last_error=?, last_sync_at=? WHERE id=?`, [String(e?.message || e).slice(0, 300), now(), src.id]);
    throw e;
  }
  const byRef = new Map(items.map((i) => [i.ref, i]));
  // 带上当前售价：只写有变化的行。30 秒同步一次时全量更新会超 D1 免费写额度（10 万行/天），
  // 差异更新后无变化时整次同步只写货源行本身。
  const binds = await db.all<any>(
    `SELECT b.*, COALESCE(o.price, p.price) AS cur_price, p.enabled AS product_enabled, p.name AS product_name, p.price AS product_price, p.min_qty AS product_min_qty FROM upstream_bindings b
     LEFT JOIN products p ON p.id=b.product_id LEFT JOIN product_options o ON o.id=b.option_id
     WHERE b.source_id=?`,
    [src.id],
  );
  const stmts: { sql: string; params: any[] }[] = [];
  let missing = 0;
  for (const b of binds) {
    const it = byRef.get(b.ref);
    if (!it) {
      missing++;
      if (b.available !== 0 || b.stock !== 0)
        stmts.push({ sql: `UPDATE upstream_bindings SET available=0, stock=0, updated_at=? WHERE id=?`, params: [now(), b.id] });
      // 上游下架 -> 本站自动下架（仅整品绑定；规格绑定不整品下架）
      if (!b.option_id && b.product_enabled)
        stmts.push({ sql: `UPDATE products SET enabled=0, updated_at=? WHERE id=?`, params: [now(), b.product_id] });
      continue;
    }
    // 上游重新上架 -> 本站自动恢复上架（只恢复因上游消失被下架的，手动下架的不动）
    if (!b.option_id && !b.product_enabled && b.available === 0)
      stmts.push({ sql: `UPDATE products SET enabled=1, updated_at=? WHERE id=?`, params: [now(), b.product_id] });
    const meta = JSON.stringify(it.meta);
    const available = it.available ? 1 : 0;
    if (b.name !== it.name || b.cost !== it.cost || b.stock !== it.stock || b.available !== available || b.meta !== meta)
      stmts.push({
        sql: `UPDATE upstream_bindings SET name=?, cost=?, stock=?, available=?, meta=?, updated_at=? WHERE id=?`,
        params: [it.name, it.cost, it.stock, available, meta, now(), b.id],
      });
    const manual = manualPriceFor(b.product_name || it.name);
    if (manual != null && !b.option_id) {
      // 手动定价：关自动跟价、固定售价、允许买 1 个（卡密池兜底采购最低量）
      if (b.auto_price) stmts.push({ sql: `UPDATE upstream_bindings SET auto_price=0, updated_at=? WHERE id=?`, params: [now(), b.id] });
      if (b.product_price !== manual || b.product_min_qty !== 1)
        stmts.push({ sql: `UPDATE products SET price=?, min_qty=1, updated_at=? WHERE id=?`, params: [manual, now(), b.product_id] });
    } else if (b.auto_price && it.cost > 0) {
      const price = markupPrice(src, it.cost);
      // 与当前售价比对：进价没变但加价规则改过时也能靠手动同步重算
      if (b.cur_price !== price)
        stmts.push(
          b.option_id
            ? { sql: `UPDATE product_options SET price=? WHERE id=?`, params: [price, b.option_id] }
            : { sql: `UPDATE products SET price=?, updated_at=? WHERE id=?`, params: [price, now(), b.product_id] },
        );
    }
  }
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  // 上游新品 -> 自动导入上架（按上游分类名归类，没有的分类自动创建；每轮最多20个，余下下轮）
  const boundRefs = new Set(binds.filter((b) => !b.option_id).map((b) => b.ref));
  const fresh = items.filter((i) => !boundRefs.has(i.ref) && i.available && (i as any).delivery !== "manual").slice(0, 20);
  let imported = 0;
  for (const it of fresh) {
    let cat = (await db.all<any>(`SELECT id, icon FROM categories WHERE name=?`, [it.category || "其他"]))[0];
    if (!cat) {
      const r = await db.run(`INSERT INTO categories (name, icon, sort, enabled, created_at) VALUES (?, '', 0, 1, ?)`, [it.category || "其他", now()]);
      cat = { id: r.lastId };
    }
    const manual = manualPriceFor(it.name);
    const minQty = manual != null ? 1 : Math.max(it.min_qty || 1, it.cost > 0 && it.cost < 100 ? Math.ceil(100 / it.cost) : 1);
    const ts = now();
    const r = await db.run(
      `INSERT INTO products (category_id, name, summary, description, cover, price, original_price, delivery_type, min_qty, max_qty, input_label, sort, enabled, created_at, updated_at)
       VALUES (?,?,?,?,?,?,0,'upstream',?,?,?,0,1,?,?)`,
      [cat.id, it.name, it.summary, it.description, cat.icon || "", manual ?? markupPrice(src, it.cost), minQty, it.max_qty, it.input_label, ts, ts],
    );
    try {
      await db.run(
        `INSERT INTO upstream_bindings (product_id, option_id, source_id, ref, name, meta, cost, stock, priority, auto_price, enabled, available, updated_at)
         VALUES (?,0,?,?,?,?,?,?,0,?,1,?,?)`,
        [r.lastId, src.id, it.ref, it.name, JSON.stringify(it.meta), it.cost, it.stock, manual != null ? 0 : 1, it.available ? 1 : 0, ts],
      );
    } catch (e) {
      // 绑定写失败必须回滚刚建的商品，否则下一轮同步会把同一新品再导入一遍，孤儿商品无限累积
      await db.run(`DELETE FROM products WHERE id=?`, [r.lastId]).catch(() => {});
      throw e;
    }
    imported++;
  }
  let balance = src.balance;
  try {
    balance = (await adapterFor(src).test()).balance;
  } catch {}
  await db.run(`UPDATE upstream_sources SET last_sync_at=?, last_error='', balance=? WHERE id=?`, [now(), balance, src.id]);
  return { items: items.length, bindings: binds.length, missing, imported, changed: stmts.length };
}

/**
 * 定时任务：同步所有到期的货源（每 30 秒一轮；到期阈值取 25 秒留执行耗时余量，
 * 否则第二轮会因 last_sync_at 差几百毫秒未到期被跳过。一次同步每货源只有 2 个上游请求）。
 * 先原子认领（条件更新 last_sync_at）再同步，避免 cron 重叠时同一货源并发同步；
 * 失败时 syncSource 也会写 last_sync_at，下次到期才重试，不会重试风暴。
 */
export async function syncDueSources(platform: Platform, intervalMs = 25_000) {
  const cutoff = now() - intervalMs;
  const due = await platform.db.all<SourceRow>(
    `SELECT * FROM upstream_sources WHERE enabled=1 AND (last_sync_at IS NULL OR last_sync_at < ?) ORDER BY COALESCE(last_sync_at, 0)`,
    [cutoff],
  );
  for (const src of due) {
    const claim = await platform.db.run(
      `UPDATE upstream_sources SET last_sync_at=? WHERE id=? AND enabled=1 AND (last_sync_at IS NULL OR last_sync_at < ?)`,
      [now(), src.id, cutoff],
    );
    if (!claim.changes) continue; // 已被另一轮同步认领
    await syncSource(platform, src).catch((e) => console.error("sync source failed", src.name, e?.message));
  }
}

/**
 * 一键导入：为选中的上游条目创建本地商品并绑定（售价按加价规则，之后跟随进价）
 */
export async function importItems(platform: Platform, src: SourceRow, refs: string[], categoryId: number) {
  const db = platform.db;
  const items = await adapterFor(src).catalog();
  const byRef = new Map(items.map((i) => [i.ref, i]));
  const exists = new Set(
    (await db.all<{ ref: string }>(`SELECT ref FROM upstream_bindings WHERE source_id=? AND option_id=0`, [src.id])).map((r) => r.ref),
  );
  let created = 0;
  const skipped: string[] = [];
  for (const ref of refs) {
    const it = byRef.get(ref);
    if (!it) {
      skipped.push(`${ref}（上游不存在）`);
      continue;
    }
    if (exists.has(ref)) {
      skipped.push(`${it.name}（已导入）`);
      continue;
    }
    const ts = now();
    const manual = manualPriceFor(it.name);
    const r = await db.run(
      `INSERT INTO products (category_id, name, summary, description, cover, price, original_price, delivery_type, min_qty, max_qty, input_label, sort, enabled, created_at, updated_at)
       VALUES (?,?,?,?,?,?,0,'upstream',?,?,?,0,1,?,?)`,
      [categoryId, it.name, it.summary, it.description, it.cover, manual ?? markupPrice(src, it.cost), manual != null ? 1 : it.min_qty, it.max_qty, it.input_label, ts, ts],
    );
    await db.run(
      `INSERT INTO upstream_bindings (product_id, option_id, source_id, ref, name, meta, cost, stock, priority, auto_price, enabled, available, updated_at)
       VALUES (?,0,?,?,?,?,?,?,0,?,1,?,?)`,
      [r.lastId, src.id, it.ref, it.name, JSON.stringify(it.meta), it.cost, it.stock, manual != null ? 0 : 1, it.available ? 1 : 0, ts],
    );
    created++;
  }
  return { created, skipped };
}
