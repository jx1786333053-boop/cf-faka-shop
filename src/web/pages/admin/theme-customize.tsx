import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import {
  ArrowDown, ArrowLeft, ArrowUp, ChevronRight, Code2, Eye, EyeOff, LayoutPanelTop, Loader2, Monitor, Plus, RefreshCw, Save, Settings2, Smartphone, Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Empty, ImageInput, SimpleSelect } from "@/components/common";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/use-async";
import { cn } from "@/lib/utils";

interface SettingDef {
  type: string; id?: string; label?: string; default?: any; info?: string; content?: string; placeholder?: string;
  options?: { value: string; label: string }[]; min?: number; max?: number; step?: number; unit?: string;
}
interface BlockDef { type: string; name: string; settings?: SettingDef[]; limit?: number }
interface SectionMeta { id: string; name: string; settings: SettingDef[]; blocks: BlockDef[]; max_blocks: number; default_blocks: BlockData[]; used: boolean }
interface BlockData { id?: string; type: string; disabled?: boolean; settings?: Record<string, any> }
interface ThemeData { sections?: Record<string, { settings?: Record<string, any>; blocks?: BlockData[] }>; [k: string]: any }
interface Meta {
  theme: { id: number; name: string };
  groups: { name: string; settings: SettingDef[] }[];
  sections: SectionMeta[];
  data: ThemeData;
  products: { id: number; name: string }[];
  categories: { id: number; name: string }[];
}

type View = { kind: "list" } | { kind: "group"; index: number } | { kind: "section"; id: string };

const DEVICES = { desktop: { width: "100%", icon: Monitor, label: "电脑" }, mobile: { width: "390px", icon: Smartphone, label: "手机" } };
const uid = () => Math.random().toString(36).slice(2, 10);

export default function ThemeCustomizePage() {
  const { id } = useParams();
  const { data: meta, error } = useAsync(() => api<Meta>(`/api/admin/themes/${id}/settings`), [id]);
  const [draft, setDraft] = useState<ThemeData | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<View>({ kind: "list" });
  const [device, setDevice] = useState<keyof typeof DEVICES>("desktop");
  const [page, setPage] = useState("/");
  const [src, setSrc] = useState("");

  useEffect(() => {
    if (meta) setDraft(structuredClone(meta.data));
  }, [meta]);

  const loadPreview = useCallback(async () => {
    try {
      const r = await api<{ url: string }>(`/api/admin/themes/${id}/preview?embed=1&path=${encodeURIComponent(page)}`);
      setSrc(`${r.url}&_t=${Date.now()}`);
    } catch (e: any) {
      toast.error(e.message);
    }
  }, [id, page]);

  useEffect(() => {
    loadPreview();
  }, [loadPreview]);

  useEffect(() => {
    if (!dirty) return;
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [dirty]);

  const update = (fn: (d: ThemeData) => void) => {
    setDraft((d) => {
      const next = structuredClone(d || {});
      fn(next);
      return next;
    });
    setDirty(true);
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await api(`/api/admin/themes/${id}/settings`, { method: "PUT", json: { data: draft } });
      setDirty(false);
      toast.success("已保存");
      loadPreview();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const pages = useMemo(() => {
    const list = [{ value: "/", label: "首页" }];
    if (meta?.products[0]) list.push({ value: `/product/${meta.products[0].id}`, label: "商品详情" });
    if (meta?.categories[0]) list.push({ value: `/category/${meta.categories[0].id}`, label: "分类页" });
    list.push({ value: "/search?q=a", label: "搜索结果" }, { value: "/query", label: "订单查询" }, { value: "/404-preview", label: "404 页面" });
    return list;
  }, [meta]);

  if (error) return <Empty>{error}</Empty>;

  const section = view.kind === "section" ? meta?.sections.find((s) => s.id === view.id) : undefined;
  const group = view.kind === "group" ? meta?.groups[view.index] : undefined;

  return (
    <div className="-m-4 flex h-[calc(100svh-3.5rem)] flex-col md:-m-6">
      <div className="bg-background flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button size="icon" variant="ghost" asChild><Link to="/admin/themes"><ArrowLeft /></Link></Button>
          <h1 className="truncate font-semibold">自定义 · {meta?.theme.name ?? "…"}</h1>
          {dirty && <Badge variant="secondary">未保存</Badge>}
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" asChild><Link to={`/admin/themes/${id}/code`}><Code2 />编辑代码</Link></Button>
          <Button size="sm" onClick={save} disabled={!dirty || saving}>{saving ? <Loader2 className="animate-spin" /> : <Save />}保存</Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:grid lg:grid-cols-[320px_1fr] lg:overflow-hidden">
        <aside className="bg-background overflow-y-auto border-r">
          {!meta || !draft ? (
            <div className="p-6"><Loader2 className="text-muted-foreground mx-auto animate-spin" /></div>
          ) : view.kind === "list" ? (
            <div className="space-y-5 p-4">
              <NavGroup title="主题设置">
                {meta.groups.map((g, i) => (
                  <NavItem key={g.name} icon={Settings2} label={g.name} onClick={() => setView({ kind: "group", index: i })} />
                ))}
                {!meta.groups.length && <p className="text-muted-foreground px-2 text-xs">主题没有在 config/settings_schema.json 中定义设置</p>}
              </NavGroup>
              <NavGroup title="区块">
                {meta.sections.map((s) => (
                  <NavItem key={s.id} icon={LayoutPanelTop} label={s.name} badge={s.used ? undefined : "未使用"} onClick={() => setView({ kind: "section", id: s.id })} />
                ))}
                {!meta.sections.length && <p className="text-muted-foreground px-2 text-xs">没有带 {"{% schema %}"} 的区块</p>}
              </NavGroup>
            </div>
          ) : (
            <div>
              <div className="bg-background sticky top-0 z-10 flex items-center gap-2 border-b px-2 py-2">
                <Button size="icon" variant="ghost" onClick={() => setView({ kind: "list" })}><ArrowLeft /></Button>
                <span className="font-medium">{group?.name ?? section?.name}</span>
              </div>
              <div className="space-y-4 p-4">
                {group && (
                  <SettingList defs={group.settings} values={draft} meta={meta}
                    onChange={(k, v) => update((d) => { d[k] = v; })} />
                )}
                {section && <SectionEditor section={section} draft={draft} meta={meta} update={update} />}
              </div>
            </div>
          )}
        </aside>

        <section className="bg-muted/40 flex min-h-[640px] min-w-0 flex-col lg:min-h-0">
          <div className="bg-background flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
            <SimpleSelect className="w-44" value={page} onChange={setPage} options={pages} />
            <div className="flex items-center gap-2">
              {dirty && <span className="text-muted-foreground hidden text-xs sm:inline">保存后刷新预览</span>}
              <ToggleGroup type="single" variant="outline" size="sm" value={device} onValueChange={(v) => v && setDevice(v as keyof typeof DEVICES)}>
                {Object.entries(DEVICES).map(([k, d]) => <ToggleGroupItem key={k} value={k} title={d.label}><d.icon /></ToggleGroupItem>)}
              </ToggleGroup>
              <Button size="icon" variant="ghost" title="刷新预览" onClick={loadPreview}><RefreshCw /></Button>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 justify-center overflow-auto p-4">
            <Card className="h-full overflow-hidden p-0 transition-[width] duration-300" style={{ width: DEVICES[device].width, maxWidth: "100%" }}>
              {src && <iframe src={src} title="预览" className="size-full min-h-[480px] border-0" />}
            </Card>
          </div>
        </section>
      </div>
    </div>
  );
}

function NavGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="text-muted-foreground mb-1 px-2 text-xs font-medium">{title}</h2>
      <div className="grid gap-0.5">{children}</div>
    </div>
  );
}

function NavItem({ icon: Icon, label, badge, onClick }: { icon: typeof Settings2; label: string; badge?: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="hover:bg-accent flex items-center gap-2 rounded-md px-2 py-2 text-left text-sm">
      <Icon className="text-muted-foreground size-4" />
      <span className="flex-1 truncate">{label}</span>
      {badge && <Badge variant="outline" className="text-muted-foreground font-normal">{badge}</Badge>}
      <ChevronRight className="text-muted-foreground size-4" />
    </button>
  );
}

function SectionEditor({ section, draft, meta, update }: { section: SectionMeta; draft: ThemeData; meta: Meta; update: (fn: (d: ThemeData) => void) => void }) {
  const data = draft.sections?.[section.id] || {};
  const blocks: BlockData[] = data.blocks ?? section.default_blocks;
  const [open, setOpen] = useState<number | null>(null);

  const edit = (fn: (s: { settings?: Record<string, any>; blocks?: BlockData[] }) => void) =>
    update((d) => {
      d.sections ??= {};
      const s = (d.sections[section.id] ??= {});
      // 第一次修改 blocks 时，把默认 blocks 落到设置里
      s.blocks ??= structuredClone(section.default_blocks).map((b) => ({ ...b, id: b.id || uid() }));
      fn(s);
    });

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= blocks.length) return;
    edit((s) => {
      [s.blocks![i], s.blocks![j]] = [s.blocks![j], s.blocks![i]];
    });
    setOpen(open === i ? j : open === j ? i : open);
  };

  const canAdd = !section.max_blocks || blocks.length < section.max_blocks;

  return (
    <>
      {!section.used && <p className="text-muted-foreground rounded-md border border-dashed p-2 text-xs">模板中没有通过 {"{% section '" + section.id + "' %}"} 引用该区块，修改后前台不会显示。</p>}
      {section.settings.length > 0 && (
        <SettingList defs={section.settings} values={data.settings || {}} meta={meta}
          onChange={(k, v) => edit((s) => { (s.settings ??= {})[k] = v; })} />
      )}
      {section.blocks.length > 0 && (
        <div className={cn("space-y-2", section.settings.length > 0 && "border-t pt-4")}>
          <div className="flex items-center justify-between">
            <Label>内容块{section.max_blocks ? <span className="text-muted-foreground font-normal">（{blocks.length}/{section.max_blocks}）</span> : null}</Label>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button size="sm" variant="outline" disabled={!canAdd}><Plus />添加</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {section.blocks.map((b) => (
                  <DropdownMenuItem key={b.type} onSelect={() => {
                    const settings: Record<string, any> = {};
                    for (const d of b.settings || []) if (d.id && d.default !== undefined) settings[d.id] = d.default;
                    const block = { id: uid(), type: b.type, settings };
                    edit((s) => { s.blocks!.push(block); });
                    setOpen(blocks.length);
                  }}>{b.name}</DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {blocks.map((b, i) => {
            const def = section.blocks.find((x) => x.type === b.type);
            const title = b.settings?.title || b.settings?.label || b.settings?.heading || def?.name || b.type;
            return (
              <div key={b.id || i} className={cn("rounded-md border", b.disabled && "opacity-60")}>
                <div className="flex items-center gap-1 px-2 py-1.5">
                  <button className="flex-1 truncate text-left text-sm" onClick={() => setOpen(open === i ? null : i)}>
                    <span className="text-muted-foreground mr-1 text-xs">{def?.name ?? b.type}</span>{title !== def?.name ? String(title) : ""}
                  </button>
                  <Button size="icon" variant="ghost" className="size-7" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                  <Button size="icon" variant="ghost" className="size-7" disabled={i === blocks.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                  <Button size="icon" variant="ghost" className="size-7" title={b.disabled ? "显示" : "隐藏"} onClick={() => edit((s) => { s.blocks![i].disabled = !s.blocks![i].disabled; })}>
                    {b.disabled ? <EyeOff /> : <Eye />}
                  </Button>
                  <Button size="icon" variant="ghost" className="size-7" onClick={() => { edit((s) => { s.blocks!.splice(i, 1); }); setOpen(null); }}><Trash2 /></Button>
                </div>
                {open === i && def?.settings?.length ? (
                  <div className="border-t p-3">
                    <SettingList defs={def.settings} values={b.settings || {}} meta={meta}
                      onChange={(k, v) => edit((s) => { (s.blocks![i].settings ??= {})[k] = v; })} />
                  </div>
                ) : null}
              </div>
            );
          })}
          {!blocks.length && <p className="text-muted-foreground py-3 text-center text-xs">还没有内容块</p>}
        </div>
      )}
    </>
  );
}

function SettingList({ defs, values, meta, onChange }: { defs: SettingDef[]; values: Record<string, any>; meta: Meta; onChange: (key: string, v: any) => void }) {
  return (
    <div className="space-y-4">
      {defs.map((d, i) => <SettingField key={d.id || `${d.type}-${i}`} def={d} value={d.id ? values[d.id] : undefined} meta={meta} onChange={(v) => d.id && onChange(d.id, v)} />)}
    </div>
  );
}

function SettingField({ def, value, meta, onChange }: { def: SettingDef; value: any; meta: Meta; onChange: (v: any) => void }) {
  const fid = useId();
  if (def.type === "header") return <h3 className="border-t pt-3 text-sm font-semibold">{def.content || def.label}</h3>;
  if (def.type === "paragraph") return <p className="text-muted-foreground text-xs">{def.content || def.label}</p>;
  const v = value ?? def.default ?? (def.type === "checkbox" ? false : "");
  const label = def.label || def.id;
  const hint = def.info ? <p className="text-muted-foreground text-xs">{def.info}</p> : null;

  if (def.type === "checkbox") {
    return (
      <div>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={fid} className="font-normal">{label}</Label>
          <Switch id={fid} checked={!!v && v !== "false"} onCheckedChange={onChange} />
        </div>
        {hint}
      </div>
    );
  }

  let input: React.ReactNode;
  switch (def.type) {
    case "textarea":
    case "richtext":
    case "html":
    case "inline_richtext":
    case "liquid":
      input = <Textarea id={fid} rows={def.type === "textarea" ? 3 : 5} className={def.type === "textarea" ? "" : "font-mono text-xs"} value={v} placeholder={def.placeholder} onChange={(e) => onChange(e.target.value)} />;
      break;
    case "number":
      input = <Input id={fid} type="number" value={v} min={def.min} max={def.max} step={def.step} onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))} />;
      break;
    case "range": {
      const n = Number(v) || 0;
      input = (
        <div className="flex items-center gap-3">
          <Slider className="flex-1" min={def.min ?? 0} max={def.max ?? 100} step={def.step ?? 1} value={[n]} onValueChange={([x]) => onChange(x)} />
          <span className="text-muted-foreground w-14 text-right text-xs tabular-nums">{n}{def.unit || ""}</span>
        </div>
      );
      break;
    }
    case "select":
    case "radio":
      input = <SimpleSelect value={String(v)} onChange={onChange} options={(def.options || []).map((o) => ({ value: String(o.value), label: o.label }))} />;
      break;
    case "color":
    case "color_background":
      input = (
        <div className="flex gap-2">
          <input type="color" className="h-9 w-12 cursor-pointer rounded-md border bg-transparent p-1" value={/^#[0-9a-f]{6}$/i.test(v) ? v : "#000000"} onChange={(e) => onChange(e.target.value)} />
          <Input id={fid} value={v} onChange={(e) => onChange(e.target.value)} placeholder="#000000" />
        </div>
      );
      break;
    case "image_picker":
      input = <ImageInput value={v || ""} onChange={onChange} />;
      break;
    case "product":
      input = <SimpleSelect value={String(v || "")} onChange={onChange} placeholder="选择商品"
        options={[{ value: "", label: "不选择" }, ...meta.products.map((p) => ({ value: String(p.id), label: p.name }))]} />;
      break;
    case "collection":
    case "category":
      input = <SimpleSelect value={String(v || "")} onChange={onChange} placeholder="选择分类"
        options={[{ value: "", label: "不选择" }, ...meta.categories.map((c) => ({ value: String(c.id), label: c.name }))]} />;
      break;
    case "product_list":
    case "collection_list":
    case "category_list": {
      const items = def.type === "product_list" ? meta.products : meta.categories;
      const ids = new Set((Array.isArray(v) ? v : String(v || "").split(",")).map(String).filter(Boolean));
      input = (
        <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2">
          {items.map((it) => (
            <label key={it.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={ids.has(String(it.id))} onChange={(e) => {
                const next = new Set(ids);
                if (e.target.checked) next.add(String(it.id));
                else next.delete(String(it.id));
                onChange([...next].join(","));
              }} />
              <span className="truncate">{it.name}</span>
            </label>
          ))}
          {!items.length && <p className="text-muted-foreground text-xs">暂无</p>}
        </div>
      );
      break;
    }
    default:
      input = <Input id={fid} value={v} placeholder={def.placeholder} onChange={(e) => onChange(e.target.value)} />;
  }
  return (
    <div className="grid gap-2">
      <Label htmlFor={fid}>{label}</Label>
      {input}
      {hint}
    </div>
  );
}
