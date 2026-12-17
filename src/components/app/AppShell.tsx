import { Link, useRouterState } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import {
  Activity,
  BarChart3,
  Boxes,
  CircleHelp,
  LayoutDashboard,
  Menu,
  Moon,
  Package,
  Receipt,
  Settings,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { DatasetBanner } from "./DatasetBanner";

const nav = [
  { label: "Dashboard", to: "/dashboard", icon: LayoutDashboard },
  { label: "Inventory", to: "/inventory", icon: Package },
  { label: "Forecasting", to: "/forecasts", icon: Activity },
  { label: "Smart Restocking", to: "/restock", icon: Sparkles },
  { label: "Sales History", to: "/sales", icon: Receipt },
  { label: "Analytics", to: "/analytics", icon: BarChart3 },
  { label: "Settings", to: "/settings", icon: Settings },
] as const;

function getSavedTheme(): "light" | "dark" {
  if (typeof window === "undefined") return "dark";
  try {
    return window.localStorage.getItem("stockpilot.theme") === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  return (
    <nav aria-label="Main navigation">
      {nav.map((item) => {
        const active = pathname === item.to;
        const Icon = item.icon;
        return (
          <Link
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={cn("nav-item", active && "active")}
            aria-current={active ? "page" : undefined}
          >
            <Icon size={17} />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function AppShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(getSavedTheme);
  const isDark = theme === "dark";
  const toggleTheme = () => {
    const next = isDark ? "light" : "dark";
    setTheme(next);
    try {
      window.localStorage.setItem("stockpilot.theme", next);
    } catch {
      // The current page can still change theme when storage is unavailable.
    }
  };

  return (
    <div className={`app ${theme}`}>
      <aside className="sidebar">
        <Link to="/dashboard" className="brand" aria-label="StockPilot dashboard">
          <span className="brand-mark">
            <Boxes size={19} />
          </span>
          <span>
            stock<span className="brand-blue">pilot</span>
            <small>INVENTORY INTELLIGENCE</small>
          </span>
        </Link>
        <div className="side-label">WORKSPACE</div>
        <NavList />
        <div className="sidebar-foot">
          <div className="pulse-dot" />
          Stock intelligence <CircleHelp size={14} />
        </div>
      </aside>

      <header className="mobile-header">
        <Link to="/dashboard" className="brand" aria-label="StockPilot dashboard">
          <span className="brand-mark">
            <Boxes size={19} />
          </span>
          <span>
            stock<span className="brand-blue">pilot</span>
          </span>
        </Link>
        <div className="mobile-header-actions">
          <button className="icon-button" aria-label="Toggle color theme" onClick={toggleTheme}>
            {isDark ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button
            className="icon-button"
            aria-label="Toggle navigation"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <X size={17} /> : <Menu size={17} />}
          </button>
        </div>
        {open && (
          <div className="mobile-nav">
            <NavList onNavigate={() => setOpen(false)} />
          </div>
        )}
      </header>

      <main className="main">
        <DatasetBanner />
        <div className="topbar">
          <div>
            <div className="eyebrow">
              {new Date().toLocaleDateString("en-IN", { month: "short", year: "numeric" })}
              <span className="live-pill">
                <i /> STOCKPILOT
              </span>
            </div>
            <h1>{title}</h1>
            {subtitle && <p className="subtitle">{subtitle}</p>}
          </div>
          <div className="top-actions">
            {actions}
            <button
              className="icon-button theme-toggle"
              aria-label="Toggle color theme"
              onClick={toggleTheme}
            >
              {isDark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <span className="user-avatar" aria-label="StockPilot workspace">
              SP
            </span>
          </div>
        </div>
        <section className="content-section">{children}</section>
      </main>
    </div>
  );
}
