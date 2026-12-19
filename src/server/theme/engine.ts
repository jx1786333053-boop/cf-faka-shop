/**
 * 主题引擎：基于 LiquidJS，语法与 Shopify 主题基本一致
 *
 * 目录结构：
 *   layout/theme.liquid        页面骨架，输出 {{ content_for_header }} 与 {{ content_for_layout }}
 *   templates/<page>.liquid    页面模板：index / product / category / search / order / query / 404 / page.<handle>
 *   sections/<name>.liquid     {% section 'name' %}，可带 {% schema %} 定义后台可配置项
 *   snippets/<name>.liquid     {% render 'name', x: y %}
 *   assets/*                   {{ 'theme.css' | asset_url | stylesheet_tag }}
 *   config/settings_schema.json / settings_data.json   主题设置
 *   locales/<lang>.default.json                        {{ 'key.path' | t }}
 */
import { Hash, Liquid, Tag, TypeGuards, evalToken, type Context, type Emitter, type Parser, type TagToken, type Template, type TopLevelToken } from "liquidjs";
import { renderSVG } from "uqr";
import type { DB } from "../platform";
import { escapeHtml } from "../services/util";

export interface SettingDef {
  type: string;
  id?: string;
  label?: string;
  default?: unknown;
  info?: string;
  content?: string;
  placeholder?: string;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}

export interface SettingsGroup {
  name: string;
  settings?: SettingDef[];
  theme_name?: string;
  theme_version?: string;
  theme_author?: string;
}

export interface BlockDef {
  type: string;
  name: string;
  settings?: SettingDef[];
  limit?: number;
}

export interface SectionSchema {
  name?: string;
  settings?: SettingDef[];
  blocks?: BlockDef[];
  max_blocks?: number;
  default?: { settings?: Record<string, unknown>; blocks?: { type: string; settings?: Record<string, unknown> }[] };
  presets?: { name?: string; settings?: Record<string, unknown>; blocks?: { type: string; settings?: Record<string, unknown> }[] }[];
}

export interface SectionData {
  settings?: Record<string, unknown>;
  blocks?: { id?: string; type: string; disabled?: boolean; settings?: Record<string, unknown> }[];
}

/** 主题设置（settings_data.json 的 current） */
export interface ThemeData {
  sections?: Record<string, SectionData>;
  [key: string]: unknown;
}

export interface LoadedTheme {
  id: number;
  name: string;
  version: string;
  author: string;
  updatedAt: number;
  data: ThemeData;
  files: Map<string, string>;
  schema: SettingsGroup[];
  sections: Map<string, SectionSchema>;
  locale: Record<string, any>;
  liquid: Liquid;
}

export const TEXT_DIRS = ["layout", "templates", "sections", "snippets", "config", "locales"];
export const THEME_DIRS = [...TEXT_DIRS, "assets"];

/* ------------------------------ 设置解析 ------------------------------ */

const SCHEMA_RE = /\{%-?\s*schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema\s*-?%\}/;

export function parseSectionSchema(src: string): SectionSchema | null {
  const m = src.match(SCHEMA_RE);
  if (!m) return null;
  return JSON.parse(m[1]);
}

export function parseJson<T>(text: string | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    // 允许 Shopify 风格的注释头
    return JSON.parse(text.replace(/^\s*\/\*[\s\S]*?\*\//, ""));
  } catch {
    return fallback;
  }
}

/** settings_data.json：兼容 { current: {...} } 与直接的对象 */
export function readSettingsData(text: string | undefined): ThemeData {
  const raw = parseJson<any>(text, {});
  const cur = raw && typeof raw.current === "object" ? raw.current : raw;
  return cur && typeof cur === "object" && !Array.isArray(cur) ? cur : {};
}

export function defaultsOf(defs: SettingDef[] | undefined) {
  const out: Record<string, unknown> = {};
  for (const d of defs || []) if (d.id) out[d.id] = d.default ?? (d.type === "checkbox" ? false : "");
  return out;
}

/** 区块的默认 blocks：default.blocks 或 presets[0].blocks */
export function defaultBlocks(schema: SectionSchema) {
  return schema.default?.blocks ?? schema.presets?.[0]?.blocks ?? [];
}

/* ------------------------------ 加载与缓存 ------------------------------ */

const cache = new Map<number, LoadedTheme>();

export async function loadTheme(db: DB, id: number): Promise<LoadedTheme | null> {
  const row = await db.first<any>(`SELECT * FROM themes WHERE id=?`, [id]);
  if (!row) return null;
  const hit = cache.get(id);
  if (hit && hit.updatedAt === row.updated_at) return hit;
  const rows = await db.all<{ path: string; content: string }>(`SELECT path, content FROM theme_files WHERE theme_id=? AND content IS NOT NULL`, [id]);
  const files = new Map(rows.map((r) => [r.path, r.content]));
  const theme = buildTheme(row, files);
  cache.set(id, theme);
  return theme;
}

export function forgetTheme(id: number) {
  cache.delete(id);
}

export function buildTheme(row: { id: number; name: string; version?: string; author?: string; updated_at: number; settings?: string }, files: Map<string, string>): LoadedTheme {
  const sections = new Map<string, SectionSchema>();
  for (const [path, src] of files) {
    const m = path.match(/^sections\/(.+)\.liquid$/);
    if (!m) continue;
    try {
      const s = parseSectionSchema(src);
      if (s) sections.set(m[1], s);
    } catch {
      /* schema 格式错误时忽略，上传时已校验 */
    }
  }
  const localePath =
    [...files.keys()].find((p) => /^locales\/[^/]+\.default\.json$/.test(p)) ??
    (files.has("locales/zh-CN.json") ? "locales/zh-CN.json" : [...files.keys()].find((p) => /^locales\/[^/]+\.json$/.test(p)));
  const theme: LoadedTheme = {
    id: row.id,
    name: row.name,
    version: row.version || "",
    author: row.author || "",
    updatedAt: row.updated_at,
    data: readSettingsData(row.settings),
    files,
    schema: parseJson<SettingsGroup[]>(files.get("config/settings_schema.json"), []),
    sections,
    locale: parseJson(localePath ? files.get(localePath) : undefined, {}),
    liquid: null as unknown as Liquid,
  };
  theme.liquid = createLiquid(theme);
  return theme;
}

/* ------------------------------ Liquid 实例 ------------------------------ */

function memoryFs(files: Map<string, string>) {
  const read = (f: string) => {
    const v = files.get(f);
    if (v == null) throw new Error(`文件不存在：${f}`);
    return v;
  };
  return {
    readFileSync: read,
    readFile: async (f: string) => read(f),
    existsSync: (f: string) => files.has(f),
    exists: async (f: string) => files.has(f),
    contains: async () => true,
    containsSync: () => true,
    resolve: (root: string, file: string, ext: string) => {
      const f = file.endsWith(ext) || /\.[a-z0-9]+$/i.test(file) ? file : file + ext;
      return root ? `${root.replace(/\/+$/, "")}/${f}` : f;
    },
    dirname: (f: string) => f.split("/").slice(0, -1).join("/"),
    sep: "/",
  };
}

/** 渲染时由路由传入的页面状态 */
export interface PageState {
  /** 表单回填（已转义） */
  forms?: Record<string, { errors: string[]; values: Record<string, string> }>;
  turnstileSiteKey?: string;
}

export const STATE_KEY = "__faka";

/** 放在 globals[STATE_KEY] 中，供自定义标签读取（主题模板里无法直接使用） */
export interface RenderState {
  page: PageState;
  section(name: string): unknown;
}

const money = (cents: unknown, symbol = "¥") => `${symbol}${((Number(cents) || 0) / 100).toFixed(2)}`;
const attr = (s: unknown) => escapeHtml(String(s ?? ""));

function formatTime(v: unknown, fmt = "datetime", timeZone = "Asia/Shanghai") {
  const n = Number(v);
  if (!n) return "";
  const d = new Date(n < 1e12 ? n * 1000 : n);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const time = `${parts.hour === "24" ? "00" : parts.hour}:${parts.minute}`;
  if (fmt === "date") return date;
  if (fmt === "time") return time;
  if (fmt === "short") return `${parts.month}-${parts.day} ${time}`;
  return `${date} ${time}:${parts.second}`;
}

function lookup(obj: any, key: string) {
  return key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), obj);
}

function createLiquid(theme: LoadedTheme) {
  const liquid = new Liquid({
    fs: memoryFs(theme.files),
    root: [""],
    partials: ["snippets"],
    layouts: ["layout"],
    extname: ".liquid",
    relativeReference: false,
    cache: true,
    ownPropertyOnly: true,
    // 防止主题里的死循环拖垮 Worker
    renderLimit: 5_000,
    parseLimit: 2e7,
  });

  /* ---------- 过滤器 ---------- */
  liquid.registerFilter("money", (v: unknown, symbol?: string) => money(v, symbol));
  liquid.registerFilter("money_without_currency", (v: unknown) => ((Number(v) || 0) / 100).toFixed(2));
  liquid.registerFilter("asset_url", (name: unknown) => `/uploads/themes/${theme.id}/assets/${String(name).replace(/^\/+/, "")}?v=${theme.updatedAt}`);
  liquid.registerFilter("stylesheet_tag", (url: unknown) => `<link rel="stylesheet" href="${attr(url)}">`);
  liquid.registerFilter("script_tag", (url: unknown) => `<script src="${attr(url)}" defer></script>`);
  liquid.registerFilter("image_url", (url: unknown) => String(url ?? ""));
  liquid.registerFilter("img_url", (url: unknown) => String(url ?? ""));
  liquid.registerFilter("image_tag", (url: unknown, ...args: unknown[]) => {
    const kv = Object.fromEntries(args.filter(Array.isArray) as [string, unknown][]);
    const extra = Object.entries(kv).map(([k, v]) => ` ${k.replace(/[^a-z0-9_-]/gi, "")}="${attr(v)}"`).join("");
    return url ? `<img src="${attr(url)}" loading="lazy"${extra}>` : "";
  });
  liquid.registerFilter("qr_svg", (text: unknown) => (text ? renderSVG(String(text), { border: 1 }) : ""));
  liquid.registerFilter("datetime", (v: unknown, fmt?: string, tz?: string) => formatTime(v, fmt, tz));
  liquid.registerFilter("t", (key: unknown, ...args: unknown[]) => {
    const k = String(key);
    const v = lookup(theme.locale, k);
    if (typeof v !== "string") return k;
    const vars = Object.fromEntries(args.filter(Array.isArray) as [string, unknown][]);
    return v.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, n) => String(vars[n] ?? ""));
  });

  /* ---------- 标签 ---------- */

  // {% layout 'name' %} / {% layout none %}：由路由预先识别，这里不输出任何内容
  liquid.registerTag("layout", class extends Tag {
    render() {}
  });

  // {% schema %}...{% endschema %}：区块配置，不输出
  liquid.registerTag("schema", rawBlock("endschema", () => ""));
  // {% stylesheet %} / {% javascript %}：内联输出
  liquid.registerTag("stylesheet", rawBlock("endstylesheet", (s) => (s.trim() ? `<style>${s}</style>` : "")));
  liquid.registerTag("javascript", rawBlock("endjavascript", (s) => (s.trim() ? `<script>${s}</script>` : "")));
  liquid.registerTag("style", class extends Tag {
    templates: Template[] = [];
    constructor(token: TagToken, remain: TopLevelToken[], l: Liquid, parser: Parser) {
      super(token, remain, l);
      collect(this.templates, remain, parser, "endstyle", token);
    }
    *render(ctx: Context, emitter: Emitter): Generator<unknown, void, unknown> {
      emitter.write("<style>");
      yield this.liquid.renderer.renderTemplates(this.templates, ctx, emitter);
      emitter.write("</style>");
    }
  });

  // {% section 'header' %}：渲染 sections/header.liquid，注入 section 对象
  liquid.registerTag("section", class extends Tag {
    value: any;
    constructor(token: TagToken, remain: TopLevelToken[], l: Liquid) {
      super(token, remain, l);
      this.value = this.tokenizer.readValue();
      if (!this.value) throw new Error("section 标签需要区块名称，如 {% section 'header' %}");
    }
    *render(ctx: Context, emitter: Emitter): Generator<unknown, void, unknown> {
      const name = String(yield evalToken(this.value, ctx));
      const resolveSection = (ctx.getSync([STATE_KEY]) as RenderState | undefined)?.section;
      const templates = (yield this.liquid.parseFile(`sections/${name}`)) as Template[];
      ctx.push({ section: resolveSection ? resolveSection(name) : { id: name, settings: {}, blocks: [] } });
      emitter.write(`<div id="section-${attr(name)}" class="faka-section" data-section="${attr(name)}">`);
      yield this.liquid.renderer.renderTemplates(templates, ctx, emitter);
      emitter.write("</div>");
      ctx.pop();
    }
  });

  // {% form 'checkout', product, class: 'x' %}...{% endform %}
  liquid.registerTag("form", class extends Tag {
    kind: any;
    target: any;
    hash: Hash;
    templates: Template[] = [];
    constructor(token: TagToken, remain: TopLevelToken[], l: Liquid, parser: Parser) {
      super(token, remain, l);
      const tk = this.tokenizer;
      this.kind = tk.readValue();
      if (!this.kind) throw new Error("form 标签需要类型，如 {% form 'checkout', product %}");
      tk.skipBlank();
      if (tk.peek() === ",") {
        const save = tk.p;
        tk.advance();
        tk.skipBlank();
        // 第二个参数是对象（product / order），而不是 key: value
        const begin = tk.p;
        const ident = tk.readIdentifier();
        tk.skipBlank();
        const isHash = ident.content && tk.peek() === ":";
        tk.p = begin;
        if (!isHash) this.target = tk.readValue();
        else tk.p = save;
      }
      this.hash = new Hash(tk);
      collect(this.templates, remain, parser, "endform", token);
    }
    *render(ctx: Context, emitter: Emitter): Generator<unknown, void, unknown> {
      const kind = String(yield evalToken(this.kind, ctx));
      const target: any = this.target ? yield evalToken(this.target, ctx) : undefined;
      const opts = (yield this.hash.render(ctx)) as Record<string, unknown>;
      const state = (ctx.getSync([STATE_KEY]) as RenderState | undefined)?.page || {};
      const saved = state.forms?.[kind] || { errors: [], values: {} };
      let action = "";
      let method = "post";
      const hidden: Record<string, string> = {};
      let turnstile = false;
      if (kind === "checkout" || kind === "product") {
        action = "/checkout";
        hidden.product_id = String(target?.id ?? "");
        turnstile = !!state.turnstileSiteKey;
      } else if (kind === "query") {
        action = "/query";
      } else if (kind === "pay") {
        method = "get";
        action = target?.order_no ? `/order/${target.order_no}` : "";
        hidden.token = String(target?.token ?? "");
        hidden.pay = "1";
      } else if (kind === "search") {
        method = "get";
        action = "/search";
      } else {
        throw new Error(`未知的表单类型：${kind}（支持 checkout / query / pay / search）`);
      }
      const attrs = Object.entries(opts)
        .filter(([k]) => /^[a-z][a-z0-9_-]*$/i.test(k))
        .map(([k, v]) => ` ${k.replace(/_/g, "-")}="${attr(v)}"`)
        .join("");
      const formVar = {
        type: kind,
        errors: saved.errors,
        error: saved.errors[0] || "",
        values: saved.values,
        posted_successfully: false,
      };
      ctx.push({ form: formVar });
      const inner = (yield this.liquid.renderer.renderTemplates(this.templates, ctx)) as string;
      ctx.pop();
      emitter.write(`<form method="${method}" action="${attr(action)}" accept-charset="UTF-8" data-faka-form="${attr(kind)}"${attrs}>`);
      for (const [k, v] of Object.entries(hidden)) emitter.write(`<input type="hidden" name="${k}" value="${attr(v)}">`);
      if (kind === "checkout" || kind === "product") emitter.write(productJson(target));
      emitter.write(inner);
      // 开启了 Turnstile 时自动放入验证组件（主题已自行放置 .cf-turnstile 时跳过）
      if (turnstile && !inner.includes("cf-turnstile")) {
        emitter.write(`<div class="cf-turnstile" data-sitekey="${attr(state.turnstileSiteKey)}"></div>`);
      }
      emitter.write("</form>");
    }
  });

  return liquid;
}

/** 下单表单附带商品价格数据，供前端运行时实时计算总价 */
function productJson(p: any) {
  if (!p) return "";
  const data = {
    id: p.id,
    price: p.price_base ?? p.price,
    wholesale: p.wholesale || [],
    options: (p.options || []).map((o: any) => ({ id: o.id, price: o.price, stock: o.stock })),
    addons: (p.addons || []).map((o: any) => ({ id: o.id, price: o.price, stock: o.stock })),
    min_qty: p.min_qty,
    max_qty: p.max_qty,
  };
  return `<script type="application/json" data-faka-product>${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

function collect(into: Template[], remain: TopLevelToken[], parser: Parser, end: string, token: TagToken) {
  while (remain.length) {
    const t = remain.shift()!;
    if (TypeGuards.isTagToken(t) && t.name === end) return;
    into.push(parser.parseToken(t, remain));
  }
  throw new Error(`标签 ${token.getText()} 没有闭合（缺少 {% ${end} %}）`);
}

function rawBlock(end: string, out: (src: string) => string) {
  return class extends Tag {
    text = "";
    constructor(token: TagToken, remain: TopLevelToken[], l: Liquid) {
      super(token, remain, l);
      const parts: string[] = [];
      while (remain.length) {
        const t = remain.shift()!;
        if (TypeGuards.isTagToken(t) && t.name === end) {
          this.text = parts.join("");
          return;
        }
        parts.push(t.getText());
      }
      throw new Error(`标签 ${token.getText()} 没有闭合（缺少 {% ${end} %}）`);
    }
    render() {
      return out(this.text);
    }
  };
}

/* ------------------------------ 渲染 ------------------------------ */

const LAYOUT_RE = /\{%-?\s*layout\s+(?:'([^']*)'|"([^"]*)"|(none))\s*-?%\}/;

/** 模板指定的布局：默认 theme，'none' 表示不使用布局 */
export function layoutOf(src: string): string | null {
  const m = src.match(LAYOUT_RE);
  if (!m) return "theme";
  const name = m[1] ?? m[2] ?? m[3];
  return name === "none" ? null : name;
}

export async function renderTheme(theme: LoadedTheme, template: string, globals: Record<string, unknown>) {
  const src = theme.files.get(`templates/${template}.liquid`) ?? "";
  const content = await theme.liquid.renderFile(`templates/${template}`, {}, { globals });
  const layout = layoutOf(src);
  if (!layout) return content;
  return theme.liquid.renderFile(`layout/${layout}`, {}, { globals: { ...globals, content_for_layout: content } });
}

/** 上传或保存前检查语法 */
export function checkSyntax(files: Map<string, string>): { file: string; message: string }[] {
  const errors: { file: string; message: string }[] = [];
  const theme = buildTheme({ id: 0, name: "", updated_at: 0 }, files);
  for (const [path, src] of files) {
    if (path.endsWith(".liquid")) {
      try {
        theme.liquid.parse(src, path);
      } catch (e: any) {
        errors.push({ file: path, message: String(e?.message || e) });
      }
      if (path.startsWith("sections/")) {
        try {
          parseSectionSchema(src);
        } catch (e: any) {
          errors.push({ file: path, message: `{% schema %} 不是合法的 JSON：${e?.message || e}` });
        }
      }
    } else if (path.endsWith(".json")) {
      try {
        JSON.parse(src.replace(/^\s*\/\*[\s\S]*?\*\//, ""));
      } catch (e: any) {
        errors.push({ file: path, message: `JSON 格式错误：${e?.message || e}` });
      }
    }
  }
  return errors;
}
