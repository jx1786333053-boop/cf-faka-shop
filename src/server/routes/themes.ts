/**
 * 后台：主题管理（挂载在 /api/admin/themes，受后台鉴权保护）
 */
import { Hono, type Context } from "hono";
import { strFromU8, strToU8 } from "fflate";
import type { AppEnv } from "../platform";
import { getSettings, setInternalSetting } from "../services/settings";
import { toInt } from "../services/util";
import { checkSyntax, loadTheme, type ThemeData } from "../theme/engine";
import {
  allFiles, cleanPath, deleteTheme, exportZip, finishPackage, installTheme, isTextAsset, LIMITS, readFile, readZip, removeFile,
  ThemeError, themeInfo, touchTheme, writeFile,
} from "../theme/package";
import { STARTER_THEME } from "../theme/starter";
import { previewToken } from "../theme/storefront";

export const themes = new Hono<AppEnv>();

const REQUIRED = ["layout/theme.liquid", "templates/index.liquid"];

function themeError(c: Context, e: unknown) {
  if (e instanceof ThemeError) return c.json({ error: e.message, details: e.details }, 400);
  throw e;
}

async function getTheme(c: Context<AppEnv>) {
  return c.get("platform").db.first<any>(`SELECT * FROM themes WHERE id=?`, [toInt(c.req.param("id"))]);
}

themes.get("/", async (c) => {
  const db = c.get("platform").db;
  const s = await getSettings(db);
  const rows = await db.all<any>(
    `SELECT t.id, t.name, t.version, t.author, t.created_at, t.updated_at, COUNT(f.path) AS files, COALESCE(SUM(f.size), 0) AS size
     FROM themes t LEFT JOIN theme_files f ON f.theme_id = t.id GROUP BY t.id ORDER BY t.id DESC`,
  );
  return c.json({ active: toInt(s.active_theme), themes: rows });
});

themes.post("/upload", async (c) => {
  const form = await c.req.formData();
  const file = form.get("file");
  if (!file || typeof file === "string") return c.json({ error: "未选择文件" }, 400);
  if (file.size > LIMITS.totalBytes) return c.json({ error: `主题包不能超过 ${LIMITS.totalBytes / 1024 / 1024}MB` }, 400);
  try {
    const pkg = readZip(new Uint8Array(await file.arrayBuffer()), file.name.replace(/\.zip$/i, ""));
    const id = await installTheme(c.get("platform"), pkg);
    return c.json({ id, name: pkg.name, warnings: pkg.warnings });
  } catch (e) {
    return themeError(c, e);
  }
});

/** 安装内置的示例主题，可作为开发新主题的起点 */
themes.post("/starter", async (c) => {
  try {
    const files = Object.entries(STARTER_THEME).map(([path, text]) => ({ path, text }));
    const data = files.find((f) => f.path === "config/settings_data.json")?.text;
    const pkg = finishPackage(files.filter((f) => f.path !== "config/settings_data.json"), data, "Starter");
    const id = await installTheme(c.get("platform"), pkg);
    return c.json({ id, name: pkg.name });
  } catch (e) {
    return themeError(c, e);
  }
});

/** 启用主题；id 为 0 时恢复内置前台 */
themes.post("/:id/publish", async (c) => {
  const id = toInt(c.req.param("id"));
  if (id && !(await getTheme(c))) return c.json({ error: "主题不存在" }, 404);
  await setInternalSetting(c.get("platform").db, "active_theme", String(id));
  return c.json({ ok: true });
});

themes.get("/:id/preview", async (c) => {
  const id = toInt(c.req.param("id"));
  if (id && !(await getTheme(c))) return c.json({ error: "主题不存在" }, 404);
  const s = await getSettings(c.get("platform").db);
  const token = await previewToken(id, s.jwt_secret, c.req.query("embed") === "1");
  const raw = c.req.query("path") || "/";
  // 只允许站内路径
  const path = /^\/(?![\/\\])/.test(raw) ? raw : "/";
  return c.json({ url: `${path}${path.includes("?") ? "&" : "?"}_preview_theme=${encodeURIComponent(token)}` });
});

themes.patch("/:id", async (c) => {
  const t = await getTheme(c);
  if (!t) return c.json({ error: "主题不存在" }, 404);
  const { name } = await c.req.json<{ name: string }>();
  const n = String(name || "").trim().slice(0, 60);
  if (!n) return c.json({ error: "名称不能为空" }, 400);
  await c.get("platform").db.run(`UPDATE themes SET name=? WHERE id=?`, [n, t.id]);
  await touchTheme(c.get("platform"), t.id);
  return c.json({ ok: true });
});

themes.delete("/:id", async (c) => {
  const t = await getTheme(c);
  if (!t) return c.json({ error: "主题不存在" }, 404);
  const s = await getSettings(c.get("platform").db);
  if (toInt(s.active_theme) === t.id) return c.json({ error: "不能删除正在使用的主题，请先启用其他主题" }, 400);
  await deleteTheme(c.get("platform"), t.id);
  return c.json({ ok: true });
});

themes.post("/:id/duplicate", async (c) => {
  const t = await getTheme(c);
  if (!t) return c.json({ error: "主题不存在" }, 404);
  const platform = c.get("platform");
  const files = await allFiles(platform, t.id);
  const id = await installTheme(platform, { name: `${t.name} 副本`.slice(0, 60), version: t.version, author: t.author, data: JSON.parse(t.settings || "{}"), files, warnings: [] });
  return c.json({ id });
});

themes.get("/:id/export", async (c) => {
  const r = await exportZip(c.get("platform"), toInt(c.req.param("id")));
  if (!r) return c.json({ error: "主题不存在" }, 404);
  const filename = encodeURIComponent(`${r.name}.zip`);
  return c.body(r.zip.slice().buffer as ArrayBuffer, 200, {
    "content-type": "application/zip",
    "content-disposition": `attachment; filename="theme.zip"; filename*=UTF-8''${filename}`,
  });
});

/* ---------------- 代码编辑 ---------------- */

themes.get("/:id/files", async (c) => {
  const t = await getTheme(c);
  if (!t) return c.json({ error: "主题不存在" }, 404);
  const rows = await c.get("platform").db.all<any>(
    `SELECT path, size, content_type, updated_at, content IS NULL AS asset FROM theme_files WHERE theme_id=? ORDER BY path`,
    [t.id],
  );
  return c.json({
    theme: { id: t.id, name: t.name, version: t.version, author: t.author, updated_at: t.updated_at },
    files: rows.map((r) => ({ path: r.path, size: r.size, updated_at: r.updated_at, editable: !r.asset || isTextAsset(r.path) })),
  });
});

themes.get("/:id/file", async (c) => {
  const id = toInt(c.req.param("id"));
  const path = cleanPath(c.req.query("path") || "");
  if (!path) return c.json({ error: "文件路径不合法" }, 400);
  const f = await readFile(c.get("platform"), id, path);
  if (!f) return c.json({ error: "文件不存在" }, 404);
  if (f.text != null) return c.json({ path, content: f.text });
  if (isTextAsset(path)) return c.json({ path, content: strFromU8(f.data ?? new Uint8Array()) });
  const t = await getTheme(c);
  return c.json({ path, binary: true, url: `/uploads/themes/${id}/${path}?v=${t?.updated_at ?? 0}` });
});

themes.put("/:id/file", async (c) => {
  const t = await getTheme(c);
  if (!t) return c.json({ error: "主题不存在" }, 404);
  const { path: raw, content } = await c.req.json<{ path: string; content: string }>();
  const path = cleanPath(String(raw || ""));
  if (!path) return c.json({ error: "文件路径不合法：只能放在 layout / templates / sections / snippets / config / locales / assets 目录下，模板须为 .liquid 或 .json" }, 400);
  if (path === "config/settings_data.json") return c.json({ error: "主题设置请在「自定义」中修改" }, 400);
  const text = String(content ?? "");
  if (strToU8(text).length > (path.startsWith("assets/") ? LIMITS.assetBytes : LIMITS.textBytes)) return c.json({ error: "文件过大" }, 400);
  if (path.startsWith("assets/") && !isTextAsset(path)) return c.json({ error: "该类型的资源请通过上传替换" }, 400);
  if (!path.startsWith("assets/")) {
    const errors = checkSyntax(new Map([[path, text]]));
    if (errors.length) return c.json({ error: errors[0].message, details: errors }, 400);
  }
  const platform = c.get("platform");
  await writeFile(platform, t.id, { path, text });
  if (path === "config/settings_schema.json") {
    const info = themeInfo(text);
    if (info.version || info.author) await platform.db.run(`UPDATE themes SET version=?, author=? WHERE id=?`, [info.version.slice(0, 30), info.author.slice(0, 60), t.id]);
  }
  await touchTheme(platform, t.id);
  return c.json({ ok: true });
});

/** 上传 / 替换资源文件（图片、字体等） */
themes.post("/:id/asset", async (c) => {
  const t = await getTheme(c);
  if (!t) return c.json({ error: "主题不存在" }, 404);
  const form = await c.req.formData();
  const file = form.get("file");
  if (!file || typeof file === "string") return c.json({ error: "未选择文件" }, 400);
  if (file.size > LIMITS.assetBytes) return c.json({ error: `资源文件不能超过 ${LIMITS.assetBytes / 1024 / 1024}MB` }, 400);
  const path = cleanPath(`assets/${String(form.get("name") || file.name).replace(/^assets\//, "")}`);
  if (!path) return c.json({ error: "文件名不合法" }, 400);
  const platform = c.get("platform");
  await writeFile(platform, t.id, { path, data: new Uint8Array(await file.arrayBuffer()) });
  await touchTheme(platform, t.id);
  return c.json({ ok: true, path });
});

themes.delete("/:id/file", async (c) => {
  const t = await getTheme(c);
  if (!t) return c.json({ error: "主题不存在" }, 404);
  const path = cleanPath(c.req.query("path") || "");
  if (!path) return c.json({ error: "文件路径不合法" }, 400);
  if (REQUIRED.includes(path)) return c.json({ error: "这是主题必需的文件，不能删除" }, 400);
  await removeFile(c.get("platform"), t.id, path);
  await touchTheme(c.get("platform"), t.id);
  return c.json({ ok: true });
});

/* ---------------- 主题设置（自定义） ---------------- */

themes.get("/:id/settings", async (c) => {
  const platform = c.get("platform");
  const theme = await loadTheme(platform.db, toInt(c.req.param("id")));
  if (!theme) return c.json({ error: "主题不存在" }, 404);
  const used = new Set<string>();
  for (const src of theme.files.values()) for (const m of src.matchAll(/\{%-?\s*section\s+['"]([^'"]+)['"]/g)) used.add(m[1]);
  const sections = [...theme.sections.entries()]
    .map(([id, s]) => ({ id, name: s.name || id, settings: s.settings || [], blocks: s.blocks || [], max_blocks: s.max_blocks ?? 0, default_blocks: s.default?.blocks ?? s.presets?.[0]?.blocks ?? [], used: used.has(id) }))
    .filter((s) => s.settings.length || s.blocks.length)
    .sort((a, b) => Number(b.used) - Number(a.used));
  const [products, categories] = await Promise.all([
    platform.db.all(`SELECT id, name FROM products WHERE enabled=1 ORDER BY sort DESC, id`),
    platform.db.all(`SELECT id, name FROM categories WHERE enabled=1 ORDER BY sort DESC, id`),
  ]);
  return c.json({
    theme: { id: theme.id, name: theme.name },
    groups: theme.schema.filter((g) => g?.name !== "theme_info" && g?.settings?.length),
    sections,
    data: theme.data,
    products,
    categories,
  });
});

themes.put("/:id/settings", async (c) => {
  const t = await getTheme(c);
  if (!t) return c.json({ error: "主题不存在" }, 404);
  const { data } = await c.req.json<{ data: ThemeData }>();
  if (!data || typeof data !== "object" || Array.isArray(data)) return c.json({ error: "设置格式错误" }, 400);
  const json = JSON.stringify(data);
  if (json.length > 512 * 1024) return c.json({ error: "设置内容过大" }, 400);
  await c.get("platform").db.run(`UPDATE themes SET settings=? WHERE id=?`, [json, t.id]);
  await touchTheme(c.get("platform"), t.id);
  return c.json({ ok: true });
});
