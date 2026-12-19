/**
 * 主题包：zip 导入 / 导出、文件读写
 */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { Platform, Stmt } from "../platform";
import { now } from "../services/util";
import { checkSyntax, forgetTheme, parseJson, readSettingsData, THEME_DIRS, type SettingsGroup, type ThemeData } from "./engine";

export const LIMITS = {
  files: 1000,
  textBytes: 512 * 1024,
  assetBytes: 5 * 1024 * 1024,
  totalBytes: 30 * 1024 * 1024,
};

const MIME: Record<string, string> = {
  css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", json: "application/json",
  txt: "text/plain; charset=utf-8", map: "application/json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
  gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf",
  otf: "font/otf", mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg",
};
export const mimeOf = (path: string) => MIME[path.split(".").pop()?.toLowerCase() || ""] || "application/octet-stream";
/** 可以在线编辑的资源文件 */
export const isTextAsset = (path: string) => /\.(css|js|mjs|json|txt|svg|map)$/i.test(path);

export interface ThemeFile {
  path: string;
  text?: string;
  data?: Uint8Array;
}

export interface ThemePackage {
  name: string;
  version: string;
  author: string;
  data: ThemeData;
  files: ThemeFile[];
  warnings: string[];
}

export class ThemeError extends Error {
  constructor(message: string, public details: { file: string; message: string }[] = []) {
    super(message);
  }
}

/** 校验并规范化文件路径；不合法时返回 null */
export function cleanPath(raw: string): string | null {
  const p = raw.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!p || p.length > 200 || p.endsWith("/")) return null;
  const segs = p.split("/");
  if (segs.some((s) => !s || s === "." || s === ".." || s.startsWith(".") || /[<>:"|?*\x00-\x1f]/.test(s))) return null;
  if (!THEME_DIRS.includes(segs[0]) || segs.length < 2) return null;
  // 模板类目录不允许再分子目录（与 Shopify 一致）
  if (segs[0] !== "assets" && segs.length !== 2) return null;
  if (segs[0] !== "assets" && !/\.(liquid|json)$/.test(p)) return null;
  return p;
}

const decoder = new TextDecoder("utf-8", { fatal: true });

export function themeInfo(schemaText: string | undefined) {
  const schema = parseJson<SettingsGroup[]>(schemaText, []);
  const info = Array.isArray(schema) ? schema.find((g) => g?.name === "theme_info") : undefined;
  return { name: info?.theme_name || "", version: info?.theme_version || "", author: info?.theme_author || "" };
}

/** 解析上传的 zip 主题包 */
export function readZip(buf: Uint8Array, fallbackName: string): ThemePackage {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(buf, { filter: (f) => !f.name.endsWith("/") && !/(^|\/)(__MACOSX|\.DS_Store)/.test(f.name) });
  } catch {
    throw new ThemeError("无法读取压缩包，请上传 zip 格式的主题");
  }
  let names = Object.keys(entries);
  // 压缩包内多了一层目录（如 my-theme/layout/theme.liquid）时去掉
  if (!names.some((n) => n.startsWith("layout/"))) {
    const first = names[0]?.split("/")[0];
    if (first && names.every((n) => n.startsWith(first + "/"))) {
      const strip = first.length + 1;
      entries = Object.fromEntries(Object.entries(entries).map(([k, v]) => [k.slice(strip), v]));
      names = Object.keys(entries);
    }
  }
  const warnings: string[] = [];
  const files: ThemeFile[] = [];
  let total = 0;
  let settingsData: string | undefined;
  for (const raw of names) {
    const path = cleanPath(raw);
    if (!path) {
      warnings.push(`已忽略：${raw}`);
      continue;
    }
    const data = entries[raw];
    total += data.length;
    if (path === "config/settings_data.json") {
      settingsData = strFromU8(data);
      continue;
    }
    if (path.startsWith("assets/")) {
      if (data.length > LIMITS.assetBytes) throw new ThemeError(`${path} 超过 ${LIMITS.assetBytes / 1024 / 1024}MB`);
      files.push({ path, data });
    } else {
      if (data.length > LIMITS.textBytes) throw new ThemeError(`${path} 超过 ${LIMITS.textBytes / 1024}KB`);
      try {
        files.push({ path, text: decoder.decode(data).replace(/^﻿/, "") });
      } catch {
        throw new ThemeError(`${path} 不是 UTF-8 文本`);
      }
    }
  }
  if (files.length > LIMITS.files) throw new ThemeError(`文件数量超过 ${LIMITS.files} 个`);
  if (total > LIMITS.totalBytes) throw new ThemeError(`主题总大小超过 ${LIMITS.totalBytes / 1024 / 1024}MB`);
  return finishPackage(files, settingsData, fallbackName, warnings);
}

/** 从文件列表组装主题包并校验 */
export function finishPackage(files: ThemeFile[], settingsData: string | undefined, fallbackName: string, warnings: string[] = []): ThemePackage {
  const has = (p: string) => files.some((f) => f.path === p);
  const missing = ["layout/theme.liquid", "templates/index.liquid"].filter((p) => !has(p));
  if (missing.length) throw new ThemeError(`主题缺少必需文件：${missing.join("、")}`);
  const texts = new Map(files.filter((f) => f.text != null).map((f) => [f.path, f.text!]));
  const errors = checkSyntax(texts);
  if (errors.length) throw new ThemeError(`主题有 ${errors.length} 处错误`, errors);
  const info = themeInfo(texts.get("config/settings_schema.json"));
  return {
    name: (info.name || fallbackName || "未命名主题").slice(0, 60),
    version: info.version.slice(0, 30),
    author: info.author.slice(0, 60),
    data: readSettingsData(settingsData),
    files,
    warnings,
  };
}

/* ------------------------------ 存储 ------------------------------ */

const assetKey = (themeId: number, path: string) => `themes/${themeId}/${path}`;

export async function writeFile(platform: Platform, themeId: number, f: ThemeFile, ts = now()) {
  if (f.path.startsWith("assets/")) {
    const data = f.data ?? strToU8(f.text ?? "");
    await platform.storage.put(assetKey(themeId, f.path), data.slice().buffer as ArrayBuffer, mimeOf(f.path));
    await platform.db.run(
      `INSERT INTO theme_files (theme_id, path, content, size, content_type, updated_at) VALUES (?, ?, NULL, ?, ?, ?)
       ON CONFLICT(theme_id, path) DO UPDATE SET content=NULL, size=excluded.size, content_type=excluded.content_type, updated_at=excluded.updated_at`,
      [themeId, f.path, data.length, mimeOf(f.path), ts],
    );
  } else {
    const text = f.text ?? "";
    await platform.db.run(
      `INSERT INTO theme_files (theme_id, path, content, size, content_type, updated_at) VALUES (?, ?, ?, ?, '', ?)
       ON CONFLICT(theme_id, path) DO UPDATE SET content=excluded.content, size=excluded.size, updated_at=excluded.updated_at`,
      [themeId, f.path, text, strToU8(text).length, ts],
    );
  }
}

export async function readFile(platform: Platform, themeId: number, path: string): Promise<ThemeFile | null> {
  const row = await platform.db.first<{ content: string | null }>(`SELECT content FROM theme_files WHERE theme_id=? AND path=?`, [themeId, path]);
  if (!row) return null;
  if (row.content != null) return { path, text: row.content };
  const obj = await platform.storage.get(assetKey(themeId, path));
  if (!obj) return { path, data: new Uint8Array() };
  const body = obj.body instanceof Uint8Array ? obj.body : obj.body instanceof ArrayBuffer ? new Uint8Array(obj.body) : new Uint8Array(await new Response(obj.body).arrayBuffer());
  return { path, data: body };
}

export async function removeFile(platform: Platform, themeId: number, path: string) {
  if (path.startsWith("assets/")) await platform.storage.delete(assetKey(themeId, path)).catch(() => {});
  await platform.db.run(`DELETE FROM theme_files WHERE theme_id=? AND path=?`, [themeId, path]);
}

/** 文件改动后刷新版本号：清除渲染缓存，并让资源地址的 ?v= 变化 */
export async function touchTheme(platform: Platform, themeId: number) {
  await platform.db.run(`UPDATE themes SET updated_at=MAX(updated_at + 1, ?) WHERE id=?`, [now(), themeId]);
  forgetTheme(themeId);
}

export async function installTheme(platform: Platform, pkg: ThemePackage) {
  const ts = now();
  const r = await platform.db.run(
    `INSERT INTO themes (name, version, author, settings, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
    [pkg.name, pkg.version, pkg.author, JSON.stringify(pkg.data), ts, ts],
  );
  const id = r.lastId;
  try {
    // 文本按约 1MB 分批，避免单次请求过大
    let chunk: Stmt[] = [];
    let bytes = 0;
    for (const f of pkg.files) {
      if (f.path.startsWith("assets/")) continue;
      const size = strToU8(f.text ?? "").length;
      if (chunk.length && bytes + size > 1024 * 1024) {
        await platform.db.batch(chunk);
        chunk = [];
        bytes = 0;
      }
      chunk.push({
        sql: `INSERT INTO theme_files (theme_id, path, content, size, content_type, updated_at) VALUES (?, ?, ?, ?, '', ?)`,
        params: [id, f.path, f.text ?? "", size, ts],
      });
      bytes += size;
    }
    if (chunk.length) await platform.db.batch(chunk);
    for (const f of pkg.files) if (f.path.startsWith("assets/")) await writeFile(platform, id, f, ts);
  } catch (e) {
    await deleteTheme(platform, id).catch(() => {});
    throw e;
  }
  return id;
}

export async function deleteTheme(platform: Platform, themeId: number) {
  const assets = await platform.db.all<{ path: string }>(`SELECT path FROM theme_files WHERE theme_id=? AND content IS NULL`, [themeId]);
  for (const a of assets) await platform.storage.delete(assetKey(themeId, a.path)).catch(() => {});
  await platform.db.batch([
    { sql: `DELETE FROM theme_files WHERE theme_id=?`, params: [themeId] },
    { sql: `DELETE FROM themes WHERE id=?`, params: [themeId] },
  ]);
  forgetTheme(themeId);
}

/** 读出主题的全部文件（导出 / 复制用） */
export async function allFiles(platform: Platform, themeId: number): Promise<ThemeFile[]> {
  const rows = await platform.db.all<{ path: string; content: string | null }>(`SELECT path, content FROM theme_files WHERE theme_id=? ORDER BY path`, [themeId]);
  const out: ThemeFile[] = [];
  for (const r of rows) {
    if (r.content != null) out.push({ path: r.path, text: r.content });
    else out.push((await readFile(platform, themeId, r.path)) ?? { path: r.path, data: new Uint8Array() });
  }
  return out;
}

export async function exportZip(platform: Platform, themeId: number) {
  const theme = await platform.db.first<any>(`SELECT * FROM themes WHERE id=?`, [themeId]);
  if (!theme) return null;
  const files = await allFiles(platform, themeId);
  const tree: Record<string, Uint8Array> = {};
  for (const f of files) tree[f.path] = f.data ?? strToU8(f.text ?? "");
  tree["config/settings_data.json"] = strToU8(JSON.stringify({ current: JSON.parse(theme.settings || "{}") }, null, 2));
  return { name: theme.name as string, zip: zipSync(tree, { level: 6 }) };
}
