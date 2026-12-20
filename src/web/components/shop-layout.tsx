import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from "react-router";
import { BookOpen, Headphones, Home, PackageSearch, Search, ShoppingBag, X } from "lucide-react";
import { useSite } from "@/lib/site";
import { applyTheme, parseTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export function ShopLayout() {
  const { info } = useSite();
  const site = info?.site;
  const theme = useMemo(() => parseTheme(site?.theme), [site?.theme]);
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get("q") || "");
  useEffect(() => applyTheme(theme), [theme]);
  useEffect(() => {
    if (location.pathname === "/") setQ(params.get("q") || "");
  }, [location.pathname, params]);

  // 客服 QQ 从站点公告/页脚里提取，后台改了 QQ 这里自动跟随；提不到就跳教程中心
  const qq = useMemo(() => {
    const text = `${site?.site_notice || ""} ${site?.site_footer || ""}`;
    return text.match(/QQ[:：]?\s*(\d{5,12})/i)?.[1] || "";
  }, [site?.site_notice, site?.site_footer]);

  const goSearch = (value: string) => {
    const kw = value.trim();
    navigate(kw ? `/?q=${encodeURIComponent(kw)}#products` : "/#products");
  };

  const nav = ({ isActive }: { isActive: boolean }) =>
    cn(
      "hover:text-foreground flex shrink-0 items-center gap-1 text-sm transition-colors sm:gap-1.5",
      isActive ? "text-foreground font-medium" : "text-muted-foreground",
    );

  const searchBox = (id: string) => (
    <form
      className="relative w-full"
      onSubmit={(e) => {
        e.preventDefault();
        goSearch(q);
      }}
    >
      <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
      <input
        id={id}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="搜索商品：Muse、ChatGPT、Gemini、Telegram…"
        enterKeyHint="search"
        className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 h-10 w-full rounded-full border pr-16 pl-9 text-base shadow-xs outline-none focus-visible:ring-[3px] md:text-sm"
      />
      {q && (
        <button
          type="button"
          aria-label="清空搜索"
          onClick={() => {
            setQ("");
            if (location.pathname === "/") navigate("/#products");
          }}
          className="text-muted-foreground hover:text-foreground absolute top-1/2 right-12 -translate-y-1/2 p-1"
        >
          <X className="size-4" />
        </button>
      )}
      <button
        type="submit"
        className="bg-primary text-primary-foreground absolute top-1/2 right-1 h-8 -translate-y-1/2 rounded-full px-3 text-sm font-medium"
      >
        搜索
      </button>
    </form>
  );

  return (
    <div className="flex min-h-svh flex-col">
      <header className="bg-background/90 sticky top-0 z-30 border-b backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:gap-5">
          <Link to="/" className="flex shrink-0 items-center gap-2 font-semibold">
            {site?.logo ? <img src={site.logo} className="size-7 rounded" /> : <ShoppingBag className="size-5" />}
            <span>{site?.site_name || "发卡商城"}</span>
          </Link>
          <div className="hidden min-w-0 flex-1 md:block">{searchBox("site-search-desktop")}</div>
          <nav className="ml-auto flex items-center gap-3 sm:gap-5 md:ml-0">
            <NavLink to="/" end className={nav}>
              <Home className="size-4" />
              <span className="hidden sm:inline">首页</span>
            </NavLink>
            <NavLink to="/help" className={nav}>
              <BookOpen className="size-4" />
              <span className="hidden sm:inline">教程中心</span>
              <span className="sm:hidden">教程</span>
            </NavLink>
            <NavLink to="/query" className={nav}>
              <PackageSearch className="size-4" />
              <span className="hidden sm:inline">订单查询</span>
              <span className="sm:hidden">订单</span>
            </NavLink>
            {qq ? (
              <a
                href={`https://wpa.qq.com/msgrd?v=3&uin=${qq}&site=qq&menu=yes`}
                target="_blank"
                rel="noreferrer"
                className="text-muted-foreground hover:text-foreground flex shrink-0 items-center gap-1 text-sm transition-colors sm:gap-1.5"
              >
                <Headphones className="size-4" />
                <span className="hidden sm:inline">联系客服</span>
                <span className="sm:hidden">客服</span>
              </a>
            ) : (
              <NavLink to="/help" className={nav}>
                <Headphones className="size-4" />
                <span className="hidden sm:inline">联系客服</span>
                <span className="sm:hidden">客服</span>
              </NavLink>
            )}
          </nav>
        </div>
        <div className="mx-auto max-w-6xl px-4 pb-3 md:hidden">{searchBox("site-search-mobile")}</div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 sm:py-6">
        <Outlet />
      </main>
      <footer className="text-muted-foreground border-t py-6 text-center text-xs">
        {site?.site_footer ? (
          <div className="prose-content" dangerouslySetInnerHTML={{ __html: site.site_footer }} />
        ) : (
          <span>© {new Date().getFullYear()} {site?.site_name}</span>
        )}
      </footer>
    </div>
  );
}
