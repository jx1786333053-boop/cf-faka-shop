import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { ArrowLeft, BookOpen, ChevronRight, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Empty } from "@/components/common";
import { helpArticles, helpCategories } from "@/lib/help-articles";

export function HelpListPage() {
  const [keyword, setKeyword] = useState("");
  const [category, setCategory] = useState("全部");
  const list = useMemo(
    () =>
      helpArticles.filter(
        (a) =>
          (category === "全部" || a.category === category) &&
          (a.title + a.summary + a.category).toLowerCase().includes(keyword.trim().toLowerCase()),
      ),
    [keyword, category],
  );
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <BookOpen className="size-6" />
          教程中心
        </h1>
        <p className="text-muted-foreground text-sm">下单、查单、登录和售后问题，先在这里找答案。</p>
      </div>
      <div className="relative">
        <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
        <Input className="pl-9" placeholder="搜索教程，如：苹果ID、查订单、售后" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-2">
        {["全部", ...helpCategories].map((c) => (
          <button
            key={c}
            onClick={() => setCategory(c)}
            className={
              category === c
                ? "bg-primary text-primary-foreground rounded-full px-3 py-1 text-sm"
                : "bg-muted text-muted-foreground hover:text-foreground rounded-full px-3 py-1 text-sm transition-colors"
            }
          >
            {c}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <Empty>没有找到相关教程，换个关键词试试，或联系客服。</Empty>
      ) : (
        <div className="space-y-3">
          {list.map((a) => (
            <Link key={a.slug} to={`/help/${a.slug}`} className="block">
              <Card className="hover:border-primary/50 transition-colors">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base">{a.title}</CardTitle>
                    <ChevronRight className="text-muted-foreground size-4 shrink-0" />
                  </div>
                  <CardDescription>{a.summary}</CardDescription>
                </CardHeader>
                <CardContent className="flex items-center gap-2 pt-0">
                  <Badge variant="secondary">{a.category}</Badge>
                  <span className="text-muted-foreground text-xs">更新于 {a.updated}</span>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function HelpDetailPage() {
  const { slug } = useParams();
  const article = helpArticles.find((a) => a.slug === slug);
  if (!article)
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Empty>教程不存在</Empty>
        <Link to="/help" className="text-primary inline-flex items-center gap-1 text-sm">
          <ArrowLeft className="size-4" />
          返回教程中心
        </Link>
      </div>
    );
  const related = helpArticles.filter((a) => a.slug !== article.slug && a.category === article.category).slice(0, 3);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link to="/help" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm">
        <ArrowLeft className="size-4" />
        教程中心
      </Link>
      <article className="space-y-6">
        <header className="space-y-2">
          <h1 className="text-2xl font-semibold">{article.title}</h1>
          <div className="flex items-center gap-2">
            <Badge variant="secondary">{article.category}</Badge>
            <span className="text-muted-foreground text-xs">更新于 {article.updated}</span>
          </div>
          <p className="text-muted-foreground text-sm">{article.summary}</p>
        </header>
        {article.sections.map((s) => (
          <section key={s.h} className="space-y-2">
            <h2 className="text-lg font-semibold">{s.h}</h2>
            {s.p?.map((t) => (
              <p key={t} className="text-sm leading-relaxed">
                {t}
              </p>
            ))}
            {s.list && (
              <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed">
                {s.list.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ol>
            )}
          </section>
        ))}
      </article>
      {related.length > 0 && (
        <div className="space-y-3 border-t pt-6">
          <h2 className="font-semibold">相关教程</h2>
          {related.map((a) => (
            <Link key={a.slug} to={`/help/${a.slug}`} className="text-primary block text-sm hover:underline">
              {a.title}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
