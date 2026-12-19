import { useRef, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import {
  BookOpen, Check, Code2, Copy, Download, ExternalLink, Eye, Loader2, MoreHorizontal, Paintbrush, Pencil, SlidersHorizontal, Sparkles, Trash2, Upload,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Field, PageHeader } from "@/components/common";
import { api, ApiError, fmtTime, getAdminToken } from "@/lib/api";
import { useAsync } from "@/lib/use-async";

interface ThemeRow {
  id: number; name: string; version: string; author: string; created_at: number; updated_at: number; files: number; size: number;
}

type Problem = { title: string; details: { file: string; message: string }[] };

const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** 生成预览地址并在新窗口打开 */
export async function openPreview(id: number, path = "/") {
  const win = window.open("about:blank", "_blank");
  try {
    const r = await api<{ url: string }>(`/api/admin/themes/${id}/preview?path=${encodeURIComponent(path)}`);
    if (win) win.location.href = r.url;
    else location.href = r.url;
  } catch (e: any) {
    win?.close();
    toast.error(e.message);
  }
}

async function exportTheme(t: ThemeRow) {
  const res = await fetch(`/api/admin/themes/${t.id}/export`, { headers: { authorization: `Bearer ${getAdminToken()}` } });
  if (!res.ok) return toast.error("导出失败");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await res.blob());
  a.download = `${t.name}${t.version ? `-${t.version}` : ""}.zip`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function ThemesPage() {
  const { data, reload } = useAsync(() => api<{ active: number; themes: ThemeRow[] }>("/api/admin/themes"));
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [rename, setRename] = useState<{ id: number; name: string } | null>(null);
  const [del, setDel] = useState<ThemeRow | null>(null);

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) toast.success(ok);
      await reload();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy("");
    }
  };

  const upload = async (file: File) => {
    setBusy("upload");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/admin/themes/upload", { method: "POST", body: fd, headers: { authorization: `Bearer ${getAdminToken()}` } });
      const r: any = await res.json().catch(() => ({ error: `上传失败 (${res.status})` }));
      if (!res.ok) {
        if (r.details?.length) setProblem({ title: r.error, details: r.details });
        else toast.error(r.error || "上传失败");
        return;
      }
      toast.success(`已上传主题「${r.name}」`);
      if (r.warnings?.length) setProblem({ title: `上传成功，但有 ${r.warnings.length} 个文件被忽略`, details: r.warnings.map((w: string) => ({ file: "", message: w })) });
      await reload();
    } catch (e: any) {
      toast.error(e instanceof ApiError ? e.message : "上传失败");
    } finally {
      setBusy("");
    }
  };

  const active = data?.active ?? 0;
  const themes = data?.themes ?? [];
  const current = themes.find((t) => t.id === active);

  const publish = (id: number) => run(`publish-${id}`, () => api(`/api/admin/themes/${id}/publish`, { method: "POST" }), "已启用，前台已切换");

  return (
    <div className="space-y-6">
      <PageHeader
        title="主题"
        desc="上传 Liquid 主题（目录结构与语法与 Shopify 主题基本一致），或使用内置主题的可视化装修"
        actions={
          <>
            <Button variant="outline" disabled={!!busy} onClick={() => run("starter", () => api("/api/admin/themes/starter", { method: "POST" }), "已安装示例主题")}>
              {busy === "starter" ? <Loader2 className="animate-spin" /> : <Sparkles />}安装示例主题
            </Button>
            <Button disabled={!!busy} onClick={() => fileRef.current?.click()}>
              {busy === "upload" ? <Loader2 className="animate-spin" /> : <Upload />}上传主题
            </Button>
            <input ref={fileRef} type="file" accept=".zip,application/zip" hidden onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) upload(f);
            }} />
          </>
        }
      />

      {/* 当前主题 */}
      <Card>
        <CardHeader>
          <CardDescription>当前使用</CardDescription>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2 text-xl">
              {current ? current.name : "内置主题"}
              {current?.version && <Badge variant="secondary">v{current.version}</Badge>}
            </CardTitle>
            <div className="flex flex-wrap gap-2">
              {current ? (
                <>
                  <Button variant="outline" asChild><a href="/" target="_blank"><ExternalLink />查看前台</a></Button>
                  <Button variant="outline" asChild><Link to={`/admin/themes/${current.id}/code`}><Code2 />编辑代码</Link></Button>
                  <Button asChild><Link to={`/admin/themes/${current.id}/customize`}><SlidersHorizontal />自定义</Link></Button>
                </>
              ) : (
                <>
                  <Button variant="outline" asChild><a href="/" target="_blank"><ExternalLink />查看前台</a></Button>
                  <Button asChild><Link to="/admin/design"><Paintbrush />装修</Link></Button>
                </>
              )}
            </div>
          </div>
          <CardDescription>
            {current
              ? `${current.author ? `${current.author} · ` : ""}${current.files} 个文件 · ${kb(current.size)} · 更新于 ${fmtTime(current.updated_at)}`
              : "React 前台，支持拖拽组件、实时预览的可视化装修"}
          </CardDescription>
        </CardHeader>
      </Card>

      {/* 主题库 */}
      <div>
        <h2 className="mb-3 text-sm font-medium">主题库</h2>
        <Card className="gap-0 divide-y py-0">
          {active !== 0 && (
            <div className="flex flex-wrap items-center gap-4 p-4">
              <ThemeIcon name="内" />
              <div className="min-w-0 flex-1">
                <div className="font-medium">内置主题</div>
                <p className="text-muted-foreground text-xs">React 前台 · 拖拽装修</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => openPreview(0)}><Eye />预览</Button>
                <Button size="sm" variant="ghost" asChild><Link to="/admin/design"><Paintbrush />装修</Link></Button>
                <Button size="sm" variant="outline" disabled={!!busy} onClick={() => publish(0)}>启用</Button>
              </div>
            </div>
          )}
          {themes.filter((t) => t.id !== active).map((t) => (
            <div key={t.id} className="flex flex-wrap items-center gap-4 p-4">
              <ThemeIcon name={t.name} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 font-medium">
                  <span className="truncate">{t.name}</span>
                  {t.version && <Badge variant="outline" className="font-normal">v{t.version}</Badge>}
                </div>
                <p className="text-muted-foreground text-xs">
                  {t.author ? `${t.author} · ` : ""}{t.files} 个文件 · {kb(t.size)} · 更新于 {fmtTime(t.updated_at)}
                </p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => openPreview(t.id)}><Eye />预览</Button>
                <Button size="sm" variant="ghost" asChild><Link to={`/admin/themes/${t.id}/customize`}><SlidersHorizontal />自定义</Link></Button>
                <Button size="sm" variant="outline" disabled={!!busy} onClick={() => publish(t.id)}>
                  {busy === `publish-${t.id}` ? <Loader2 className="animate-spin" /> : <Check />}启用
                </Button>
                <ThemeMenu t={t} onRename={() => setRename({ id: t.id, name: t.name })} onDelete={() => setDel(t)} run={run} />
              </div>
            </div>
          ))}
          {current && (
            <div className="text-muted-foreground flex items-center justify-between gap-2 p-4 text-xs">
              <span>「{current.name}」正在使用</span>
              <ThemeMenu t={current} onRename={() => setRename({ id: current.id, name: current.name })} run={run} isActive />
            </div>
          )}
          {!themes.length && (
            <div className="text-muted-foreground p-8 text-center text-sm">
              还没有上传主题。可以先「安装示例主题」，在线修改或导出 zip 作为开发起点。
            </div>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><BookOpen className="size-4" />主题开发</CardTitle>
        </CardHeader>
        <CardContent className="text-muted-foreground grid gap-x-8 gap-y-2 text-sm md:grid-cols-2">
          <p><code className="text-foreground">layout/theme.liquid</code> 页面骨架，须输出 <code>{"{{ content_for_header }}"}</code> 与 <code>{"{{ content_for_layout }}"}</code></p>
          <p><code className="text-foreground">templates/</code> index、product、category、search、order、query、404、page.&lt;名称&gt;；缺少的页面自动使用内置前台</p>
          <p><code className="text-foreground">sections/</code> 用 <code>{"{% section 'x' %}"}</code> 引用，<code>{"{% schema %}"}</code> 定义的设置与 blocks 可在「自定义」中修改</p>
          <p><code className="text-foreground">snippets/</code> <code>{"{% render 'x' %}"}</code>；<code className="text-foreground">assets/</code> <code>{"{{ 'a.css' | asset_url | stylesheet_tag }}"}</code></p>
          <p>下单：<code>{"{% form 'checkout', product %}"}</code>；查询：<code>{"{% form 'query' %}"}</code>；支付：<code>{"{% form 'pay', order %}"}</code></p>
          <p>
            完整说明见{" "}
            <a className="text-foreground underline" href="https://github.com/haradakashiwa/cf-faka/blob/main/docs/themes.md" target="_blank" rel="noreferrer">主题开发文档</a>
          </p>
        </CardContent>
      </Card>

      <Dialog open={!!problem} onOpenChange={(o) => !o && setProblem(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>{problem?.title}</DialogTitle></DialogHeader>
          <div className="max-h-[60vh] space-y-2 overflow-y-auto">
            {problem?.details.map((d, i) => (
              <Alert key={i} variant={d.file ? "destructive" : "default"}>
                {d.file && <AlertTitle className="font-mono text-xs">{d.file}</AlertTitle>}
                <AlertDescription className="font-mono text-xs break-all whitespace-pre-wrap">{d.message}</AlertDescription>
              </Alert>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!del} onOpenChange={(o) => !o && setDel(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除主题「{del?.name}」？</AlertDialogTitle>
            <AlertDialogDescription>主题文件与设置将被永久删除，建议先导出备份。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => del && run("delete", () => api(`/api/admin/themes/${del.id}`, { method: "DELETE" }), "已删除")}>删除</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!rename} onOpenChange={(o) => !o && setRename(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>重命名主题</DialogTitle></DialogHeader>
          <Field label="名称"><Input value={rename?.name ?? ""} onChange={(e) => setRename((r) => r && { ...r, name: e.target.value })} /></Field>
          <DialogFooter>
            <Button onClick={() => rename && run("rename", async () => {
              await api(`/api/admin/themes/${rename.id}`, { method: "PATCH", json: { name: rename.name } });
              setRename(null);
            }, "已重命名")}>保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ThemeIcon({ name }: { name: string }) {
  return (
    <div className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-lg text-sm font-semibold">
      {name.trim().slice(0, 1).toUpperCase() || "T"}
    </div>
  );
}

function ThemeMenu({ t, onRename, onDelete, run, isActive }: {
  t: ThemeRow; onRename: () => void; onDelete?: () => void; isActive?: boolean;
  run: (key: string, fn: () => Promise<unknown>, ok?: string) => Promise<void>;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="size-8"><MoreHorizontal /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild><Link to={`/admin/themes/${t.id}/code`}><Code2 />编辑代码</Link></DropdownMenuItem>
        <DropdownMenuItem onSelect={onRename}><Pencil />重命名</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => run(`dup-${t.id}`, () => api(`/api/admin/themes/${t.id}/duplicate`, { method: "POST" }), "已创建副本")}><Copy />创建副本</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => exportTheme(t)}><Download />导出 zip</DropdownMenuItem>
        {!isActive && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={onDelete}><Trash2 />删除</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
