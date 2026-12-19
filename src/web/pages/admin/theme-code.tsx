import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Eye, FileCode2, FileImage, FilePlus2, Loader2, Save, SlidersHorizontal, Trash2, Upload } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Confirm } from "@/components/confirm";
import { Empty, Field } from "@/components/common";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/use-async";
import { cn } from "@/lib/utils";
import { openPreview } from "./themes";

interface FileRow { path: string; size: number; updated_at: number; editable: boolean }
interface Open { path: string; content: string; saved: string; binary?: boolean; url?: string }

const DIRS: { dir: string; label: string; ext: string; hint: string }[] = [
  { dir: "layout", label: "Layout", ext: ".liquid", hint: "页面骨架" },
  { dir: "templates", label: "Templates", ext: ".liquid", hint: "页面模板" },
  { dir: "sections", label: "Sections", ext: ".liquid", hint: "区块" },
  { dir: "snippets", label: "Snippets", ext: ".liquid", hint: "片段" },
  { dir: "assets", label: "Assets", ext: "", hint: "静态资源" },
  { dir: "config", label: "Config", ext: ".json", hint: "设置定义" },
  { dir: "locales", label: "Locales", ext: ".json", hint: "多语言" },
];

export default function ThemeCodePage() {
  const { id } = useParams();
  const { data, error, reload } = useAsync(() => api<{ theme: { id: number; name: string }; files: FileRow[] }>(`/api/admin/themes/${id}/files`), [id]);
  const [file, setFile] = useState<Open | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const [creating, setCreating] = useState<{ dir: string; name: string } | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const dirty = !!file && !file.binary && file.content !== file.saved;

  const grouped = useMemo(() => {
    const m = new Map<string, FileRow[]>();
    for (const f of data?.files ?? []) {
      const d = f.path.split("/")[0];
      m.set(d, [...(m.get(d) || []), f]);
    }
    return m;
  }, [data]);

  const openFile = async (path: string) => {
    if (dirty && !confirm("当前文件有未保存的修改，确定放弃？")) return;
    setLoading(true);
    setProblem("");
    try {
      const r = await api<{ path: string; content?: string; binary?: boolean; url?: string }>(`/api/admin/themes/${id}/file?path=${encodeURIComponent(path)}`);
      setFile({ path, content: r.content ?? "", saved: r.content ?? "", binary: r.binary, url: r.url });
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  // 默认打开布局文件
  useEffect(() => {
    if (data && !file && data.files.some((f) => f.path === "layout/theme.liquid")) openFile("layout/theme.liquid");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const save = useCallback(async () => {
    if (!file || file.binary || saving) return;
    setSaving(true);
    try {
      await api(`/api/admin/themes/${id}/file`, { method: "PUT", json: { path: file.path, content: file.content } });
      setFile((f) => f && { ...f, saved: f.content });
      setProblem("");
      toast.success("已保存");
      reload();
    } catch (e: any) {
      setProblem(e.message);
    } finally {
      setSaving(false);
    }
  }, [file, id, saving, reload]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  useEffect(() => {
    if (!dirty) return;
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [dirty]);

  const create = async () => {
    if (!creating) return;
    const meta = DIRS.find((d) => d.dir === creating.dir)!;
    let name = creating.name.trim().replace(/^\/+/, "");
    if (meta.ext && !name.endsWith(meta.ext)) name += meta.ext;
    const path = `${creating.dir}/${name}`;
    if (data?.files.some((f) => f.path === path)) return toast.error("文件已存在");
    try {
      await api(`/api/admin/themes/${id}/file`, { method: "PUT", json: { path, content: meta.ext === ".json" ? "{}\n" : "" } });
      setCreating(null);
      await reload();
      openFile(path);
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const uploadAsset = async (f: File) => {
    const fd = new FormData();
    fd.append("file", f);
    try {
      const r = await api<{ path: string }>(`/api/admin/themes/${id}/asset`, { method: "POST", body: fd });
      toast.success(`已上传 ${r.path}`);
      await reload();
      if (file?.path === r.path) openFile(r.path);
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  if (error) return <Empty>{error}</Empty>;

  return (
    <div className="-m-4 flex h-[calc(100svh-3.5rem)] flex-col md:-m-6">
      <div className="bg-background flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button size="icon" variant="ghost" asChild><Link to="/admin/themes"><ArrowLeft /></Link></Button>
          <h1 className="truncate font-semibold">编辑代码 · {data?.theme.name ?? "…"}</h1>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => openPreview(Number(id))}><Eye />预览</Button>
          <Button size="sm" variant="ghost" asChild><Link to={`/admin/themes/${id}/customize`}><SlidersHorizontal />自定义</Link></Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[260px_1fr]">
        <aside className="bg-background max-h-64 overflow-y-auto border-b p-2 lg:max-h-none lg:border-r lg:border-b-0">
          {DIRS.map((d) => (
            <div key={d.dir} className="mb-2">
              <div className="group flex items-center justify-between px-2 py-1">
                <span className="text-xs font-medium">{d.label} <span className="text-muted-foreground font-normal">{d.hint}</span></span>
                <div className="flex">
                  {d.dir === "assets" && (
                    <Button size="icon" variant="ghost" className="size-6" title="上传资源" onClick={() => uploadRef.current?.click()}><Upload className="size-3.5" /></Button>
                  )}
                  <Button size="icon" variant="ghost" className="size-6" title="新建文件" onClick={() => setCreating({ dir: d.dir, name: "" })}><FilePlus2 className="size-3.5" /></Button>
                </div>
              </div>
              {(grouped.get(d.dir) || []).map((f) => {
                const name = f.path.slice(d.dir.length + 1);
                return (
                  <button key={f.path} onClick={() => openFile(f.path)} title={f.path}
                    className={cn("flex w-full items-center gap-2 rounded px-2 py-1 text-left font-mono text-xs", file?.path === f.path ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60")}>
                    {f.editable ? <FileCode2 className="size-3.5 shrink-0" /> : <FileImage className="size-3.5 shrink-0" />}
                    <span className="truncate">{name}</span>
                  </button>
                );
              })}
            </div>
          ))}
          <input ref={uploadRef} type="file" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) uploadAsset(f);
          }} />
        </aside>

        <section className="flex min-h-[480px] min-w-0 flex-1 flex-col">
          {file ? (
            <>
              <div className="bg-background flex items-center justify-between gap-2 border-b px-4 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-mono text-sm">{file.path}</span>
                  {dirty && <Badge variant="secondary">未保存</Badge>}
                  {loading && <Loader2 className="text-muted-foreground size-4 animate-spin" />}
                </div>
                <div className="flex items-center gap-2">
                  {!["layout/theme.liquid", "templates/index.liquid"].includes(file.path) && (
                    <Confirm title={`删除 ${file.path}？`} onConfirm={async () => {
                      await api(`/api/admin/themes/${id}/file?path=${encodeURIComponent(file.path)}`, { method: "DELETE" });
                      setFile(null);
                      reload();
                    }}>
                      <Button size="sm" variant="ghost"><Trash2 />删除</Button>
                    </Confirm>
                  )}
                  {file.binary ? (
                    <Button size="sm" variant="outline" onClick={() => uploadRef.current?.click()}><Upload />替换</Button>
                  ) : (
                    <Button size="sm" onClick={save} disabled={!dirty || saving} title="⌘S / Ctrl+S">{saving ? <Loader2 className="animate-spin" /> : <Save />}保存</Button>
                  )}
                </div>
              </div>
              {problem && (
                <Alert variant="destructive" className="rounded-none border-x-0 border-t-0">
                  <AlertTriangle />
                  <AlertDescription className="font-mono text-xs break-all whitespace-pre-wrap">{problem}</AlertDescription>
                </Alert>
              )}
              {file.binary ? (
                <div className="bg-muted/30 flex flex-1 flex-col items-center justify-center gap-3 p-6">
                  {/\.(png|jpe?g|gif|webp|avif|svg|ico)$/i.test(file.path)
                    ? <img src={file.url} className="max-h-[60vh] max-w-full rounded border bg-[repeating-conic-gradient(#eee_0_25%,#fff_0_50%)] bg-[length:16px_16px]" />
                    : <p className="text-muted-foreground text-sm">二进制文件，无法在线编辑</p>}
                  <code className="text-muted-foreground text-xs">{`{{ '${file.path.slice(7)}' | asset_url }}`}</code>
                </div>
              ) : (
                <textarea
                  ref={editor}
                  spellCheck={false}
                  wrap="off"
                  value={file.content}
                  onChange={(e) => setFile({ ...file, content: e.target.value })}
                  onKeyDown={(e) => {
                    // Tab 插入两个空格
                    if (e.key === "Tab" && !e.shiftKey) {
                      e.preventDefault();
                      const el = e.currentTarget;
                      const { selectionStart: a, selectionEnd: b } = el;
                      const next = file.content.slice(0, a) + "  " + file.content.slice(b);
                      setFile({ ...file, content: next });
                      requestAnimationFrame(() => el.setSelectionRange(a + 2, a + 2));
                    }
                  }}
                  className="bg-background flex-1 resize-none overflow-auto p-4 font-mono text-[13px] leading-relaxed outline-none"
                  style={{ tabSize: 2 }}
                />
              )}
            </>
          ) : (
            <div className="text-muted-foreground flex flex-1 items-center justify-center text-sm">选择左侧文件开始编辑</div>
          )}
        </section>
      </div>

      <Dialog open={!!creating} onOpenChange={(o) => !o && setCreating(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>新建文件</DialogTitle></DialogHeader>
          <Field label="文件名" hint={creating?.dir === "templates" ? "自定义页面命名为 page.<名称>.liquid，访问地址为 /pages/<名称>" : creating?.dir === "assets" ? "如 custom.css、app.js" : undefined}>
            <div className="flex items-center gap-1">
              <span className="text-muted-foreground font-mono text-sm">{creating?.dir}/</span>
              <Input autoFocus value={creating?.name ?? ""} onChange={(e) => setCreating((c) => c && { ...c, name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && create()} />
            </div>
          </Field>
          <DialogFooter><Button onClick={create} disabled={!creating?.name.trim()}>创建</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
