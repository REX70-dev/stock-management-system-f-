import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Boxes,
  Check,
  ChevronDown,
  CircleHelp,
  ClipboardList,
  Download,
  FileDown,
  FileUp,
  History,
  IndianRupee,
  LayoutDashboard,
  Menu,
  Moon,
  Package,
  Plus,
  Receipt,
  Search,
  Settings,
  Sparkles,
  Sun,
  Target,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { backend, type ApiMovement, type ApiProduct } from "../services/backend";
import { MAX_UPLOAD_LABEL, uploadTooLarge } from "@/lib/upload-limits";
import {
  createRestockOrder,
  getForecastMetrics,
  getForecastTimeline,
  getRestockOrders,
  getRestockRecommendations,
  type ForecastTimelinePoint,
  type ForecastMetric,
  type RestockOrder,
  type RestockRecommendation,
} from "../services/mlApi";

export const Route = createFileRoute("/")({ component: InventoryApp });

type Product = {
  id: string;
  name: string;
  category: string;
  supplier?: string | undefined;
  safetyStock?: number | undefined;
  supplierLeadTimeDays?: number | undefined;
  stock: number;
  reorderLevel: number;
  price: number;
  unitsSold?: number | undefined;
  trend?: number | undefined;
  monthlySales: number[];
  forecast: number[];
};
type StockMovement = {
  id: string;
  productId: string;
  productName: string;
  type: "received" | "sold" | "adjustment";
  quantity: number;
  before: number;
  after: number;
  note: string;
  at: string;
};
type DataStatus = "empty" | "demo" | "mixed" | "imported";
type Page = "landing" | "dashboard" | "inventory" | "forecasting";
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const readSavedTheme = () => {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem("stockpilot.theme") !== "light";
  } catch {
    return true;
  }
};
const money = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n);
const performance = (p: Product) => (p.unitsSold ?? 0) * p.price;
const fromApiProduct = (p: ApiProduct): Product => ({
  id: p.product_id,
  name: p.product_name,
  category: p.category || "General",
  supplier: p.supplier_name || "Default Supplier",
  safetyStock: p.safety_stock,
  supplierLeadTimeDays: p.supplier_lead_time_days,
  stock: p.current_stock,
  reorderLevel: p.reorder_level,
  price: p.unit_price,
  unitsSold: p.units_sold,
  trend: p.trend,
  monthlySales: p.monthly_sales ?? [],
  forecast: p.forecast?.slice(0, 6) ?? [],
});
const toApiProduct = (
  p: Product,
  safetyStockPercent?: number,
  supplierLeadTimeDays?: number,
): ApiProduct => ({
  product_id: p.id,
  product_name: p.name,
  category: p.category,
  supplier_name: p.supplier || "Default Supplier",
  safety_stock:
    p.safetyStock ??
    (safetyStockPercent === undefined
      ? undefined
      : Math.ceil(p.reorderLevel * (safetyStockPercent / 100))),
  supplier_lead_time_days: p.supplierLeadTimeDays ?? supplierLeadTimeDays,
  current_stock: p.stock,
  reorder_level: p.reorderLevel,
  unit_price: p.price,
  units_sold: p.unitsSold,
  trend: p.trend,
  monthly_sales: p.monthlySales,
  forecast: p.forecast,
});
const fromApiMovement = (m: ApiMovement): StockMovement => ({
  id: String(m.id),
  productId: m.product_id,
  productName: m.product_name,
  type: m.type,
  quantity: m.quantity,
  before: m.before,
  after: m.after,
  note: m.note,
  at: m.at,
});
const urgency = (p: Product) =>
  Math.min(
    100,
    Math.max(
      0,
      Math.round(
        (p.stock <= p.reorderLevel ? (1 - p.stock / Math.max(1, p.reorderLevel)) * 58 : 0) +
          Math.max(0, -(p.trend ?? 0)) * 0.85 +
          ((p.trend ?? 0) < -10 ? 12 : 0),
      ),
    ),
  );
const readLocal = <T,>(key: string, fallback: T): T => {
  if (typeof window === "undefined") return fallback;
  try {
    const value = window.localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
};
const downloadBlob = (content: BlobPart, type: string, filename: string) => {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};
const csvParse = (text: string) => {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim());
  const cells = (line: string) => {
    const out: string[] = [];
    let cur = "",
      quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (ch === '"' && line[i + 1] === '"' && quoted) {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = !quoted;
      else if (ch === "," && !quoted) {
        out.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  if (lines.length < 2) throw new Error("The CSV needs a header and at least one product row.");
  const headers = cells(lines[0]!).map((h) => h.toLowerCase().replace(/[ _-]/g, ""));
  const find = (...names: string[]) => headers.findIndex((h) => names.includes(h));
  const ni = find("name", "product", "productname"),
    si = find("stock", "currentstock", "quantity"),
    pi = find("price", "unitprice", "unitcost");
  const ci = find("category"),
    ri = find("reorderlevel", "reorderpoint"),
    ui = find("unitssold", "sales"),
    ti = find("trend", "trendpercent");
  if (ni < 0 || si < 0 || pi < 0 || ri < 0)
    throw new Error(
      "Required columns: name, stock, reorderLevel, price. Optional: category, unitsSold, trend.",
    );
  const errors: string[] = [],
    rows: Product[] = [];
  lines.slice(1).forEach((line, index) => {
    const c = cells(line),
      n = c[ni] ?? "",
      stock = Number(c[si]),
      price = Number(c[pi]);
    if (!n || !Number.isFinite(stock) || stock < 0 || !Number.isFinite(price) || price < 0) {
      errors.push(
        `Row ${index + 2}: product name, stock and price must be valid non-negative values.`,
      );
      return;
    }
    const units = ui >= 0 && c[ui] !== "" && Number.isFinite(Number(c[ui])) && Number(c[ui]) >= 0 ? Number(c[ui]) : undefined;
    const tr = ti >= 0 && c[ti] !== "" && Number.isFinite(Number(c[ti])) ? Number(c[ti]) : undefined;
    const reorderLevel = Number(c[ri]);
    if (!Number.isFinite(reorderLevel) || reorderLevel < 0) {
      errors.push(`Row ${index + 2}: reorderLevel must be a valid non-negative value.`);
      return;
    }
    rows.push({
      id: `csv-${Date.now()}-${index}`,
      name: n,
      category: ci >= 0 ? c[ci] || "General" : "General",
      stock,
      reorderLevel,
      price,
      unitsSold: units,
      trend: tr,
      monthlySales: [],
      forecast: [],
    });
  });
  return { rows, errors, total: lines.length - 1 };
};

function InventoryApp() {
  const navigate = useNavigate();
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [dataStatus, setDataStatus] = useState<DataStatus>("empty");
  const [storageReady, setStorageReady] = useState(false);
  const [backendConnected, setBackendConnected] = useState(false);
  const [backendMode, setBackendMode] = useState<string | null>(null);
  const [defaultSafetyPercent, setDefaultSafetyPercent] = useState<number>();
  const [defaultLeadDays, setDefaultLeadDays] = useState<number>();
  const [page, setPage] = useState<Page>("landing");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const [dashboardReveal, setDashboardReveal] = useState(false);
  const [dark, setDark] = useState(readSavedTheme);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("urgency");
  const [modal, setModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [movementProduct, setMovementProduct] = useState<Product | null>(null);
  const [movementDraft, setMovementDraft] = useState({
    type: "received" as StockMovement["type"],
    quantity: "",
    note: "",
  });
  const [draft, setDraft] = useState({
    name: "",
    category: "Accessories",
    stock: "",
    reorderLevel: "",
    price: "",
    unitsSold: "",
    trend: "",
  });
  const [formError, setFormError] = useState("");
  const [importPreview, setImportPreview] = useState<{
    rows: Product[];
    errors: string[];
    total: number;
  } | null>(null);
  const [range, setRange] = useState(6);
  const [metric, setMetric] = useState<"revenue" | "units">("revenue");
  const [selected, setSelected] = useState<string[]>([]);
  const [cursor, setCursor] = useState<[number, number]>([0, 0]);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const savedProducts = readLocal<Product[] | null>("stockpilot.products", null);
    const savedMovements = readLocal<StockMovement[] | null>("stockpilot.movements", null);
    const savedStatus = readLocal<DataStatus | null>("stockpilot.dataStatus", null);
    if (savedProducts && Array.isArray(savedProducts) && savedStatus !== "demo") {
      setProducts(savedProducts);
      setSelected(savedProducts.map((p) => p.id));
    }
    if (savedMovements && Array.isArray(savedMovements) && savedStatus !== "demo")
      setMovements(savedMovements);
    setDataStatus(savedStatus && savedStatus !== "demo" ? savedStatus : "empty");
    setStorageReady(true);
  }, []);
  useEffect(() => {
    let active = true;
    backend
      .settings()
      .then((settings) => {
        if (!active) return;
        setDefaultSafetyPercent(settings.default_safety_stock_percent);
        setDefaultLeadDays(settings.default_supplier_lead_time_days);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    Promise.all([backend.products(), backend.movements(), backend.status()])
      .then(([apiProducts, apiMovements, status]) => {
        if (!active) return;
        const loaded = apiProducts.map(fromApiProduct);
        setProducts(loaded);
        setSelected(loaded.map((p) => p.id));
        setMovements(apiMovements.map(fromApiMovement));
        setBackendMode(status.mode ?? (status.is_demo ? "demo" : "user"));
        setDataStatus(status.is_demo || status.mode === "demo" ? "demo" : "imported");
        setBackendConnected(true);
      })
      .catch(() => {
        if (active) setBackendConnected(false);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!storageReady) return;
    try {
      window.localStorage.setItem("stockpilot.products", JSON.stringify(products));
      window.localStorage.setItem("stockpilot.movements", JSON.stringify(movements));
      window.localStorage.setItem("stockpilot.dataStatus", JSON.stringify(dataStatus));
    } catch {
      /* Keep the current session usable when browser storage is unavailable. */
    }
  }, [products, movements, dataStatus, storageReady]);
  const best = useMemo(
    () => [...products.filter((p) => p.unitsSold !== undefined)].sort((a, b) => performance(b) - performance(a))[0],
    [products],
  );
  const worst = useMemo(
    () => [...products.filter((p) => p.unitsSold !== undefined)].sort((a, b) => performance(a) - performance(b))[0],
    [products],
  );
  const low = products.filter((p) => p.stock <= p.reorderLevel);
  const declined = products.filter((p) => p.trend !== undefined && p.trend < -8);
  const totalRevenue = products.reduce((s, p) => s + (p.unitsSold ?? 0) * p.price, 0);
  const totalUnits = products.reduce((s, p) => s + (p.unitsSold ?? 0), 0);
  const hasSalesData = products.some((p) => p.unitsSold !== undefined);
  const stockHealth = products.length
    ? Math.round(((products.length - low.length) / products.length) * 100)
    : null;
  const productsWithTrend = products.filter((p) => p.trend !== undefined);
  const avgTrend = productsWithTrend.length
    ? productsWithTrend.reduce((s, p) => s + (p.trend ?? 0), 0) / productsWithTrend.length
    : null;
  const filtered = useMemo(
    () =>
      products
        .filter((p) => p.name.toLowerCase().includes(query.toLowerCase()))
        .sort((a, b) =>
          sort === "name"
            ? a.name.localeCompare(b.name)
            : sort === "stock"
              ? a.stock - b.stock
              : urgency(b) - urgency(a),
        ),
    [products, query, sort],
  );
  const history = useMemo(
    () =>
      Array.from({ length: range + 6 }, (_, i) => {
        const historicalIndex = 12 - range + i;
        const point: Record<string, string | number | null> = {
          month: (i < range ? months[historicalIndex % 12] : `+${i - range + 1}M`) ?? null,
        };
        products
          .filter((p) => selected.includes(p.id))
          .forEach((p) => {
            point[p.id] = (i < range ? p.monthlySales[historicalIndex] : p.forecast[i - range]) ?? null;
          });
        return point;
      }),
    [products, selected, range],
  );
  const analytics = products
    .filter((p) => selected.includes(p.id) && p.unitsSold !== undefined)
    .map((p) => ({ ...p, value: metric === "revenue" ? p.unitsSold! * p.price : p.unitsSold! }));
  const go = (next: Page) => {
    setPage(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const addProduct = async (event: FormEvent) => {
    event.preventDefault();
    const stock = draft.stock.trim() ? Number(draft.stock) : Number.NaN;
    const price = draft.price.trim() ? Number(draft.price) : Number.NaN;
    const reorderLevel = draft.reorderLevel.trim() ? Number(draft.reorderLevel) : Number.NaN;
    const unitsSold = draft.unitsSold.trim() ? Number(draft.unitsSold) : undefined;
    const trend = draft.trend.trim() ? Number(draft.trend) : undefined;
    const optionalNumbers = [unitsSold, trend].filter((value): value is number => value !== undefined);
    if (
      !draft.name.trim() ||
      [stock, price, reorderLevel, ...optionalNumbers].some((value) => !Number.isFinite(value)) ||
      [stock, price, reorderLevel, unitsSold].some((value) => value !== undefined && value < 0)
    ) {
      setFormError("Enter a name and valid non-negative stock, reorder level, and price values.");
      return;
    }
    const id = editingId ?? `p-${Date.now()}`;
    const item: Product = {
      id,
      name: draft.name.trim(),
      category: draft.category,
      supplier: products.find((product) => product.id === id)?.supplier || "Default Supplier",
      stock,
      reorderLevel,
      price,
      unitsSold,
      trend,
      monthlySales: products.find((product) => product.id === id)?.monthlySales ?? [],
      forecast: products.find((product) => product.id === id)?.forecast ?? [],
    };
    const previous = editingId ? products.find((p) => p.id === editingId) : undefined;
    let savedMovement: StockMovement | null = null;
    if (backendConnected) {
      try {
        if (previous && previous.stock !== stock)
          savedMovement = fromApiMovement(
            await backend.movement(id, "adjustment", stock, "Stock updated from product details"),
          );
        Object.assign(
          item,
          fromApiProduct(
            await backend.saveProduct(toApiProduct(item, defaultSafetyPercent, defaultLeadDays)),
          ),
        );
      } catch {
        setFormError(
          "The backend could not save this product. Your current data has been kept on this device.",
        );
        return;
      }
    }
    setProducts((all) =>
      editingId ? all.map((p) => (p.id === editingId ? item : p)) : [...all, item],
    );
    if (previous && previous.stock !== stock)
      setMovements((all) =>
        [
          savedMovement ?? {
            id: `move-${Date.now()}`,
            productId: id,
            productName: item.name,
            type: "adjustment",
            quantity: stock - previous.stock,
            before: previous.stock,
            after: stock,
            note: "Stock updated from product details",
            at: new Date().toISOString(),
          },
          ...all,
        ].slice(0, 500),
      );
    if (!editingId) setSelected((all) => [...all, id]);
    setDataStatus((status) => (status === "demo" || status === "empty" ? "mixed" : status));
    setModal(false);
    setEditingId(null);
    setFormError("");
    setDraft({
      name: "",
      category: "Accessories",
      stock: "",
      reorderLevel: "",
      price: "",
      unitsSold: "",
      trend: "",
    });
  };
  const parseFile = async (file?: File) => {
    if (!file) return;
    if (uploadTooLarge(file)) {
      setImportPreview({ rows: [], errors: [`Files must be ${MAX_UPLOAD_LABEL} or smaller.`], total: 0 });
      return;
    }
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setImportPreview({ rows: [], errors: ["Please choose a .csv file."], total: 0 });
      return;
    }
    try {
      setImportPreview(csvParse(await file.text()));
    } catch (error) {
      setImportPreview({
        rows: [],
        errors: [error instanceof Error ? error.message : "Unable to read this CSV."],
        total: 0,
      });
    }
  };
  const importRows = async (replace = false) => {
    if (!importPreview?.rows.length) return;
    if (backendConnected) {
      try {
        await backend.saveProducts(
          importPreview.rows.map((product) =>
            toApiProduct(product, defaultSafetyPercent, defaultLeadDays),
          ),
        );
      } catch {
        setFormError(
          "The backend could not save this import. Please try again while it is running.",
        );
        return;
      }
    }
    setProducts((p) => (replace ? importPreview.rows : [...p, ...importPreview.rows]));
    setSelected(
      replace
        ? importPreview.rows.map((r) => r.id)
        : (p) => [...p, ...importPreview.rows.map((r) => r.id)],
    );
    setDataStatus(replace ? "imported" : "mixed");
    if (replace) setMovements([]);
    setImportPreview(null);
  };
  const recordMovement = async (event: FormEvent) => {
    event.preventDefault();
    if (!movementProduct) return;
    const value = Number(movementDraft.quantity);
    if (!Number.isFinite(value) || value < 0 || !movementDraft.quantity) {
      setFormError("Enter a valid non-negative quantity.");
      return;
    }
    const before = movementProduct.stock;
    const after =
      movementDraft.type === "adjustment"
        ? value
        : before + (movementDraft.type === "received" ? value : -value);
    if (after < 0) {
      setFormError("This sale is greater than the current stock.");
      return;
    }
    if (backendConnected) {
      try {
        const result = await backend.movement(
          movementProduct.id,
          movementDraft.type,
          movementDraft.type === "adjustment" ? after : value,
          movementDraft.note.trim(),
        );
        const savedProduct = fromApiProduct(result.product);
        setProducts((all) => all.map((p) => (p.id === savedProduct.id ? savedProduct : p)));
        setMovements((all) => [fromApiMovement(result), ...all].slice(0, 500));
        setMovementProduct(null);
        setMovementDraft({ type: "received", quantity: "", note: "" });
        setFormError("");
        return;
      } catch {
        setFormError(
          "The backend could not save this movement. Check that it is running and try again.",
        );
        return;
      }
    }
    const movement: StockMovement = {
      id: `move-${Date.now()}`,
      productId: movementProduct.id,
      productName: movementProduct.name,
      type: movementDraft.type,
      quantity: movementDraft.type === "adjustment" ? after - before : value,
      before,
      after,
      note: movementDraft.note.trim(),
      at: new Date().toISOString(),
    };
    setProducts((all) =>
      all.map((p) => {
        if (p.id !== movementProduct.id) return p;
        const unitsSold = (p.unitsSold ?? 0) + (movementDraft.type === "sold" ? value : 0);
        return {
          ...p,
          stock: after,
          unitsSold,
          monthlySales:
            movementDraft.type === "sold"
              ? p.monthlySales.map((sales, index) =>
                  index === p.monthlySales.length - 1 ? sales + value : sales,
                )
              : p.monthlySales,
          forecast: p.forecast,
        };
      }),
    );
    setMovements((all) => [movement, ...all].slice(0, 500));
    setDataStatus((status) => (status === "demo" ? "mixed" : status));
    setMovementProduct(null);
    setMovementDraft({ type: "received", quantity: "", note: "" });
    setFormError("");
  };
  const exportCsv = () => {
    const headers = [
      "id",
      "name",
      "category",
      "stock",
      "reorderLevel",
      "price",
      "unitsSold",
      "trend",
      ...Array.from({ length: 6 }, (_, i) => `forecastMonth${i + 1}`),
    ];
    const csvCell = (value: string | number | undefined) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const csv = [
      headers,
      ...products.map((p) => [
        p.id,
        p.name,
        p.category,
        p.stock,
        p.reorderLevel,
        p.price,
        p.unitsSold,
        p.trend,
        ...p.forecast,
      ]),
    ]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n");
    downloadBlob(csv, "text/csv;charset=utf-8", "stockpilot-inventory.csv");
  };
  const downloadBackup = () =>
    downloadBlob(
      JSON.stringify(
        {
          app: "StockPilot",
          exportedAt: new Date().toISOString(),
          dataStatus,
          products,
          stockMovements: movements,
        },
        null,
        2,
      ),
      "application/json",
      "stockpilot-backup.json",
    );
  const start = () => {
    if (transitioning) return;
    setTransitioning(true);
    window.setTimeout(() => {
      go("dashboard");
      setTransitioning(false);
      setDashboardReveal(true);
      window.setTimeout(() => setDashboardReveal(false), 2900);
    }, 420);
  };
  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    try {
      window.localStorage.setItem("stockpilot.theme", next ? "dark" : "light");
    } catch {
      // Theme still changes for this session if storage is unavailable.
    }
  };

  return (
    <div
      className={`${dark ? "app dark" : "app light"} ${dashboardReveal ? "dashboard-reveal" : ""}`}
      onMouseMove={(e) => setCursor([e.clientX, e.clientY])}
      style={{ "--cursor-x": `${cursor[0]}px`, "--cursor-y": `${cursor[1]}px` } as CSSProperties}
    >
      {page === "landing" ? (
        <Landing
          onStart={start}
          products={products}
          totalRevenue={totalRevenue}
          hasSalesData={hasSalesData}
          transitioning={transitioning}
          dark={dark}
        />
      ) : (
        <>
          <aside className="sidebar">
            <button className="brand" onClick={() => go("dashboard")}>
              <span className="brand-mark">
                <Boxes size={19} />
              </span>
              <span>
                stock<span className="brand-blue">pilot</span>
                <small>INVENTORY INTELLIGENCE</small>
              </span>
            </button>
            <div className="side-label">WORKSPACE</div>
            <nav aria-label="Main navigation">
              {(
                [
                  ["dashboard", LayoutDashboard, "Dashboard"],
                  ["inventory", Package, "Inventory"],
                  ["forecasting", Activity, "Forecasting"],
                ] as const
              ).map(([key, Icon, label]) => (
                <button
                  key={key}
                  className={`nav-item ${page === key ? "active" : ""}`}
                  onClick={() => go(key)}
                  aria-current={page === key ? "page" : undefined}
                >
                  <Icon size={17} />
                  <span>{label}</span>
                  {key === "inventory" && <b>{products.length}</b>}
                </button>
              ))}
              <button className="nav-item" onClick={() => void navigate({ to: "/restock" })}>
                <Sparkles size={17} />
                <span>Smart Restocking</span>
              </button>
              <button className="nav-item" onClick={() => void navigate({ to: "/sales" })}>
                <Receipt size={17} />
                <span>Sales History</span>
              </button>
              <button className="nav-item" onClick={() => void navigate({ to: "/analytics" })}>
                <BarChart3 size={17} />
                <span>Analytics</span>
              </button>
              <button className="nav-item" onClick={() => void navigate({ to: "/settings" })}>
                <Settings size={17} />
                <span>Settings</span>
              </button>
            </nav>
            <div className="sidebar-foot">
              <div className="pulse-dot" />
              All systems operational <CircleHelp size={14} />
            </div>
          </aside>
          <header className="mobile-header">
            <button className="brand" onClick={() => go("dashboard")}>
              <span className="brand-mark">
                <Boxes size={19} />
              </span>
              <span>
                stock<span className="brand-blue">pilot</span>
              </span>
            </button>
            <div className="mobile-header-actions">
              <button className="icon-button" aria-label="Toggle color theme" onClick={toggleTheme}>
                {dark ? <Sun size={17} /> : <Moon size={17} />}
              </button>
              <button
                className="icon-button"
                aria-label="Toggle navigation"
                aria-expanded={mobileNavOpen}
                onClick={() => setMobileNavOpen((open) => !open)}
              >
                {mobileNavOpen ? <X size={17} /> : <Menu size={17} />}
              </button>
            </div>
            {mobileNavOpen && (
              <nav className="mobile-nav" aria-label="Mobile navigation">
                <button
                  onClick={() => {
                    setMobileNavOpen(false);
                    go("dashboard");
                  }}
                >
                  <LayoutDashboard size={16} />
                  Dashboard
                </button>
                <button
                  onClick={() => {
                    setMobileNavOpen(false);
                    go("inventory");
                  }}
                >
                  <Package size={16} />
                  Inventory
                </button>
                <button
                  onClick={() => {
                    setMobileNavOpen(false);
                    go("forecasting");
                  }}
                >
                  <Activity size={16} />
                  Forecasting
                </button>
                <button
                  onClick={() => {
                    setMobileNavOpen(false);
                    void navigate({ to: "/restock" });
                  }}
                >
                  <Sparkles size={16} />
                  Smart Restocking
                </button>
                <button
                  onClick={() => {
                    setMobileNavOpen(false);
                    void navigate({ to: "/sales" });
                  }}
                >
                  <Receipt size={16} />
                  Sales History
                </button>
                <button
                  onClick={() => {
                    setMobileNavOpen(false);
                    void navigate({ to: "/analytics" });
                  }}
                >
                  <BarChart3 size={16} />
                  Analytics
                </button>
                <button
                  onClick={() => {
                    setMobileNavOpen(false);
                    void navigate({ to: "/settings" });
                  }}
                >
                  <Settings size={16} />
                  Settings
                </button>
              </nav>
            )}
          </header>
          <main className="main">
            <div className="topbar">
              <div>
                <div className="eyebrow">
                  {months[new Date().getMonth()]} {new Date().getFullYear()}{" "}
                  <span className="live-pill">
                    <i />{" "}
                    {backendConnected
                      ? `BACKEND · ${(backendMode ?? "CONNECTED").toUpperCase()}`
                      : dataStatus === "demo"
                        ? "SAMPLE DATA · OFFLINE"
                        : dataStatus === "imported"
                          ? "IMPORTED DATA · OFFLINE"
                          : dataStatus === "empty"
                            ? "NO DATA LOADED"
                            : "LOCAL DATA · OFFLINE"}
                  </span>
                </div>
                <h1>
                  {page === "dashboard"
                    ? "Performance overview"
                    : page === "inventory"
                      ? "Product inventory"
                      : "Demand forecasting"}
                </h1>
                <p className="subtitle">
                  {page === "dashboard"
                    ? "A clear view of product performance and stock health."
                    : page === "inventory"
                      ? "Search, prioritize and manage your product catalog."
                      : "Explore historical sales patterns and future demand."}
                </p>
              </div>
              <div className="top-actions">
                <button
                  className="icon-button theme-toggle"
                  aria-label="Toggle color theme"
                  onClick={toggleTheme}
                >
                  {dark ? <Sun size={17} /> : <Moon size={17} />}
                </button>
                <button className="user-avatar" aria-label="Profile">
                  SP
                </button>
              </div>
            </div>
            {page === "dashboard" && (
              <Dashboard
                dark={dark}
                products={products}
                best={best}
                worst={worst}
                totalRevenue={totalRevenue}
                avgTrend={avgTrend}
                totalUnits={totalUnits}
                hasSalesData={hasSalesData}
                low={low}
                declined={declined}
                onForecast={() => go("forecasting")}
                onInventory={(term) => {
                  setQuery(term);
                  go("inventory");
                }}
              />
            )}
            {page === "inventory" && (
              <section className="content-section">
                <div className="inventory-toolbar">
                  <div className="toolbar-title">
                    <span className="subtle-label">CATALOG</span>
                    <strong>{products.length} products</strong>
                  </div>
                  <div className="toolbar-actions">
                    <label className="search-wrap">
                      <Search size={16} />
                      <input
                        aria-label="Search products by name"
                        placeholder="Search products..."
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                      <kbd>⌘ K</kbd>
                    </label>
                    <select
                      aria-label="Sort products"
                      value={sort}
                      onChange={(e) => setSort(e.target.value)}
                    >
                      <option value="urgency">Sort: Urgency</option>
                      <option value="name">Sort: Name</option>
                      <option value="stock">Sort: Stock</option>
                    </select>
                    <button className="button secondary" onClick={() => fileRef.current?.click()}>
                      <FileUp size={16} /> Import CSV
                    </button>
                    <button className="button secondary" onClick={exportCsv}>
                      <Download size={16} /> Export CSV
                    </button>
                    <button className="button secondary" onClick={downloadBackup}>
                      <FileDown size={16} /> Backup JSON
                    </button>
                    <button
                      className="button primary"
                      onClick={() => {
                        setEditingId(null);
                        setFormError("");
                        setDraft({
                          name: "",
                          category: "Accessories",
                          stock: "",
                          reorderLevel: "",
                          price: "",
                          unitsSold: "",
                          trend: "",
                        });
                        setModal(true);
                      }}
                    >
                      <Plus size={17} /> Add product
                    </button>
                    <input
                      ref={fileRef}
                      type="file"
                      accept=".csv,text/csv"
                      hidden
                      onChange={(e) => {
                        void parseFile(e.target.files?.[0]);
                        e.currentTarget.value = "";
                      }}
                    />
                  </div>
                </div>
                <div className="catalog-note">
                  <span>
                    <span className="legend-dot red" />
                    Priority products appear first
                  </span>
                  <a href="/data/sample.csv" download>
                    <FileDown size={14} /> Download CSV template
                  </a>
                  <small className="sample-note">
                    Headers only—add your own catalog values. Maximum file size: {MAX_UPLOAD_LABEL}.
                  </small>
                </div>
                {filtered.length ? (
                  <div className="product-grid">
                    {filtered.map((p) => (
                      <ProductCard
                        key={p.id}
                        p={p}
                        isBest={p.id === best?.id}
                        onMovement={() => {
                          setMovementProduct(p);
                          setFormError("");
                        }}
                        onEdit={() => {
                          setEditingId(p.id);
                          setDraft({
                            name: p.name,
                            category: p.category,
                            stock: String(p.stock),
                            reorderLevel: String(p.reorderLevel),
                            price: String(p.price),
                            unitsSold: p.unitsSold === undefined ? "" : String(p.unitsSold),
                            trend: p.trend === undefined ? "" : String(p.trend),
                          });
                          setModal(true);
                        }}
                      />
                    ))}
                  </div>
                ) : (
                  <Empty
                    title="No products match"
                    body="Try a different search, or add a product to get started."
                    action={() => {
                      setQuery("");
                      setEditingId(null);
                      setModal(true);
                    }}
                  />
                )}
                {movements.length > 0 && (
                  <section className="panel movement-panel">
                    <div className="panel-heading">
                      <div>
                        <span className="subtle-label">STOCK ACTIVITY</span>
                        <h2>Recent movements</h2>
                      </div>
                      <History size={17} />
                    </div>
                    <div className="movement-list">
                      {movements.slice(0, 8).map((m) => (
                        <div className="movement-row" key={m.id}>
                          <span className={`movement-sign ${m.type}`}>
                            {m.type === "received" ? "+" : m.type === "sold" ? "−" : "↔"}
                          </span>
                          <span className="movement-main">
                            <b>{m.productName}</b>
                            <small>
                              {m.type === "adjustment"
                                ? `Adjusted ${m.before} → ${m.after}`
                                : `${m.type === "received" ? "Received" : "Sold"} ${Math.abs(m.quantity)} · ${m.before} → ${m.after}`}
                              {m.note ? ` · ${m.note}` : ""}
                            </small>
                          </span>
                          <time>
                            {new Date(m.at).toLocaleString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </time>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </section>
            )}
            {page === "forecasting" && (
              <Forecasting
                dark={dark}
                products={products}
                best={best}
                worst={worst}
                selected={selected}
                setSelected={setSelected}
                history={history}
                range={range}
                setRange={setRange}
                metric={metric}
                setMetric={setMetric}
                analytics={analytics}
              />
            )}
            <nav className="mobile-nav" aria-label="Main navigation">
              {(
                [
                  ["dashboard", LayoutDashboard, "Dashboard"],
                  ["inventory", Package, "Inventory"],
                  ["forecasting", Activity, "Forecasts"],
                ] as const
              ).map(([key, Icon, label]) => (
                <button
                  key={key}
                  className={page === key ? "active" : ""}
                  onClick={() => go(key)}
                  aria-current={page === key ? "page" : undefined}
                >
                  <Icon size={17} />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
            <footer className="footer">
              <span>
                STOCKPILOT <span className="footer-sep">/</span> PRODUCT INTELLIGENCE
              </span>
              <span>
                Forecasts update with every catalog change <Sparkles size={13} />
              </span>
            </footer>
          </main>
        </>
      )}
      {modal && (
        <div
          className="overlay"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setModal(false);
              setEditingId(null);
              setFormError("");
            }
          }}
        >
          <form className="dialog" onSubmit={addProduct} aria-labelledby="product-modal-title">
            <div className="dialog-head">
              <div>
                <span className="subtle-label">CATALOG ENTRY</span>
                <h2 id="product-modal-title">{editingId ? "Edit product" : "Add a product"}</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close"
                onClick={() => {
                  setModal(false);
                  setEditingId(null);
                }}
              >
                <X size={18} />
              </button>
            </div>
            <p className="dialog-copy">Add a product to your shared dashboard and forecast.</p>
            <label className="field full">
              Product name
              <input
                autoFocus
                required
                value={draft.name}
                placeholder="e.g. Studio headphones"
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <label className="field">
              Category
              <select
                value={draft.category}
                onChange={(e) => setDraft({ ...draft, category: e.target.value })}
              >
                {[
                  "Accessories",
                  "Audio",
                  "Displays",
                  "Storage",
                  "Furniture",
                  "Networking",
                  "Home",
                ].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Stock on hand
              <input
                type="number"
                min="0"
                required
                value={draft.stock}
                placeholder="0"
                onChange={(e) => setDraft({ ...draft, stock: e.target.value })}
              />
            </label>
            <label className="field">
              Reorder level
              <input
                type="number"
                min="0"
                required
                value={draft.reorderLevel}
                onChange={(e) => setDraft({ ...draft, reorderLevel: e.target.value })}
              />
            </label>
            <label className="field">
              Unit price (₹)
              <input
                type="number"
                min="0"
                required
                value={draft.price}
                placeholder="0"
                onChange={(e) => setDraft({ ...draft, price: e.target.value })}
              />
            </label>
            <label className="field">
              Units sold / 30d
              <input
                type="number"
                min="0"
                required
                value={draft.unitsSold}
                onChange={(e) => setDraft({ ...draft, unitsSold: e.target.value })}
              />
            </label>
            <label className="field">
              Sales trend (%)
              <input
                type="number"
                required
                value={draft.trend}
                onChange={(e) => setDraft({ ...draft, trend: e.target.value })}
              />
            </label>
            {formError && (
              <div className="form-error" role="alert">
                <AlertTriangle size={15} />
                {formError}
              </div>
            )}
            <div className="dialog-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  setModal(false);
                  setEditingId(null);
                }}
              >
                Cancel
              </button>
              <button type="submit" className="button primary">
                <Plus size={16} /> Add product
              </button>
            </div>
          </form>
        </div>
      )}
      {movementProduct && (
        <div
          className="overlay"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMovementProduct(null);
          }}
        >
          <form
            className="dialog movement-dialog"
            onSubmit={recordMovement}
            aria-labelledby="movement-title"
          >
            <div className="dialog-head">
              <div>
                <span className="subtle-label">{movementProduct.name}</span>
                <h2 id="movement-title">Record stock movement</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close"
                onClick={() => setMovementProduct(null)}
              >
                <X size={18} />
              </button>
            </div>
            <p className="dialog-copy">
              Current stock: {movementProduct.stock} units. Each movement is saved in the activity
              history.
            </p>
            <label className="field full">
              Movement type
              <select
                value={movementDraft.type}
                onChange={(e) =>
                  setMovementDraft({
                    ...movementDraft,
                    type: e.target.value as StockMovement["type"],
                  })
                }
              >
                <option value="received">Stock received</option>
                <option value="sold">Units sold</option>
                <option value="adjustment">Set corrected stock count</option>
              </select>
            </label>
            <label className="field full">
              {movementDraft.type === "adjustment" ? "New stock count" : "Quantity"}
              <input
                autoFocus
                required
                type="number"
                min="0"
                step="1"
                value={movementDraft.quantity}
                placeholder="0"
                onChange={(e) => setMovementDraft({ ...movementDraft, quantity: e.target.value })}
              />
            </label>
            <label className="field full">
              Note (optional)
              <input
                value={movementDraft.note}
                placeholder="e.g. PO-1042 or cycle count"
                onChange={(e) => setMovementDraft({ ...movementDraft, note: e.target.value })}
              />
            </label>
            {formError && (
              <div className="form-error" role="alert">
                <AlertTriangle size={15} />
                {formError}
              </div>
            )}
            <div className="dialog-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => setMovementProduct(null)}
              >
                Cancel
              </button>
              <button type="submit" className="button primary">
                <Check size={16} /> Save movement
              </button>
            </div>
          </form>
        </div>
      )}{" "}
      {importPreview && (
        <div
          className="overlay"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setImportPreview(null);
          }}
        >
          <div
            className="dialog import-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-title"
          >
            <div className="dialog-head">
              <div>
                <span className="subtle-label">CSV IMPORT</span>
                <h2 id="import-title">Review your import</h2>
              </div>
              <button
                className="icon-button"
                aria-label="Close import preview"
                onClick={() => setImportPreview(null)}
              >
                <X size={18} />
              </button>
            </div>
            <p className="dialog-copy">
              {importPreview.rows.length} valid rows of {importPreview.total} can be appended, or
              can replace the current catalog.
            </p>
            {importPreview.errors.length > 0 && (
              <div className="import-errors">
                <strong>
                  {importPreview.errors.length} row issue
                  {importPreview.errors.length > 1 ? "s" : ""}
                </strong>
                {importPreview.errors.slice(0, 4).map((err) => (
                  <p key={err}>{err}</p>
                ))}
              </div>
            )}
            <div className="preview-list">
              {importPreview.rows.slice(0, 5).map((p) => (
                <div key={p.id}>
                  <span>
                    {p.name}
                    <small>{p.category}</small>
                  </span>
                  <span>
                    {p.stock} in stock · {money(p.price)}
                  </span>
                </div>
              ))}
              {importPreview.rows.length > 5 && (
                <small>and {importPreview.rows.length - 5} more...</small>
              )}
              {!importPreview.rows.length && !importPreview.errors.length && (
                <p>No product rows found.</p>
              )}
            </div>
            <div className="dialog-actions">
              <button className="button secondary" onClick={() => setImportPreview(null)}>
                Cancel
              </button>
              <button
                className="button primary"
                disabled={!importPreview.rows.length}
                onClick={() => importRows()}
              >
                <Check size={16} /> Add {importPreview.rows.length} products
              </button>
              <button
                className="button secondary"
                disabled={!importPreview.rows.length}
                onClick={() => importRows(true)}
              >
                <Check size={16} /> Replace catalog
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Landing({
  onStart,
  products,
  totalRevenue,
  hasSalesData,
  transitioning,
  dark,
}: {
  onStart: () => void;
  products: Product[];
  totalRevenue: number;
  hasSalesData: boolean;
  transitioning: boolean;
  dark: boolean;
}) {
  const [cursor, setCursor] = useState<[number, number]>([0, 0]);
  const previewProducts = [...products].sort((a, b) => performance(b) - performance(a)).slice(0, 7);
  return (
    <main
      className={`landing ${transitioning ? "entering" : ""}`}
      onClick={onStart}
      onMouseMove={(e) => setCursor([e.clientX, e.clientY])}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onStart();
        }
      }}
      tabIndex={0}
      aria-label="Click anywhere to open StockPilot"
    >
      <div className="landing-glow" style={{ left: cursor[0], top: cursor[1] }} />
      <div className="landing-sequence" aria-hidden="true">
        <span style={{ "--word-delay": "0s" } as CSSProperties}>see</span>
        <span style={{ "--word-delay": "1.45s" } as CSSProperties}>plan</span>
        <span style={{ "--word-delay": "2.9s" } as CSSProperties}>buy</span>
        <span className="final-word" style={{ "--word-delay": "4.35s" } as CSSProperties}>
          be smart
        </span>
      </div>
      <section className="hero-left">
        <div className="hero-top">
          <span className="brand-mark">
            <Boxes size={19} />
          </span>
          <span>
            stock<span className="brand-blue">pilot</span>
          </span>
          <span className="hero-context">
            PRODUCTS <i /> DOCS <i /> DASHBOARD
          </span>
        </div>
        <div className="hero-copy">
          <span className="live-pill">
            <i /> INVENTORY INTELLIGENCE
          </span>
          <h1>
            Know what moves.
            <br />
            <span>Plan what’s next.</span>
          </h1>
          <p>
            Bring your products together, see what’s performing, and plan inventory with forecasts
            shaped by your sales.
          </p>
          <div className="hero-phrases">
            <span>Less guesswork.</span>
            <span>Clearer signals.</span>
            <span>Smarter stock.</span>
          </div>
          <div className="flow-graphic" aria-hidden="true">
            <div className="flow-dots">
              <i />
              <i />
              <i />
              <i />
              <i />
            </div>
            <div className="flow-bars">
              <i />
              <i />
              <i />
              <i />
              <i />
            </div>
            <div className="flow-line">
              <TrendingUp size={22} />
              <span />
            </div>
            <div className="flow-caption">YOUR SALES → YOUR SIGNAL</div>
          </div>
        </div>
        <div className="hero-bottom">
          <span>
            <span className="pulse-dot" /> Ready when you are
          </span>
          <span>SCROLL-FREE PRODUCT TOUR</span>
        </div>
      </section>
      <section className="hero-right">
        <div className="preview-glow" />
        <div className="preview-dashboard">
          <div className="preview-header">
            <div>
              <span className="preview-mark">
                <Boxes size={14} />
              </span>
              <b>Overview</b>
            </div>
            <span className="live-pill">
              <i /> LIVE
            </span>
          </div>
          <div className="preview-kpis">
            <div>
              <small>NET REVENUE</small>
              <strong>{hasSalesData ? money(totalRevenue) : "—"}</strong>
              <span className="muted">{hasSalesData ? "Recorded sales" : "No sales data"}</span>
            </div>
            <div>
              <small>ACTIVE PRODUCTS</small>
              <strong>{products.length}</strong>
              <span className="muted">{new Set(products.map((p) => p.category)).size} categories</span>
            </div>
          </div>
          <div className="preview-chart-head">
            <span>Product performance</span>
            <small>
              RECORDED UNITS
            </small>
          </div>
          <div className="preview-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={previewProducts.map((p) => ({ name: p.name, value: p.unitsSold }))}
                margin={{ top: 12, right: 4, left: -28, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 6"
                  vertical={false}
                  stroke="rgba(148,163,184,.15)"
                />
                <XAxis dataKey="name" hide />
                <YAxis
                  tick={{ fill: dark ? "#D4D4D4" : "#4A3F35", fontSize: 9 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    background: dark ? "#1C1C1C" : "#FFFFFF",
                    border: dark ? "1px solid #525252" : "1px solid #D6D3D1",
                    borderRadius: 10,
                    color: dark ? "#F5F5F5" : "#252A2E",
                    fontSize: 11,
                  }}
                />
                <Bar dataKey="value" radius={[5, 5, 0, 0]}>
                  {previewProducts.map((p, index) => (
                    <Cell
                      key={p.id}
                      fill={
                        dark
                          ? [
                              "#F5F5F5",
                              "#D4D4D4",
                              "#BDBDBD",
                              "#A3A3A3",
                              "#8A8A8A",
                              "#737373",
                              "#5C5C5C",
                            ][index]!
                          : "#6D8B74"
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="preview-footer">
            <span>
              <i className="legend-dot green" /> Strong momentum
            </span>
            <span>
              <i className="legend-dot blue" /> Other products
            </span>
          </div>
          <div className="preview-stock">
            <div>
              <span className="stock-icon">
                <Package size={14} />
              </span>
              <span>
                Stock health
                <small>
                  {products.filter((p) => p.stock <= p.reorderLevel).length} products need attention
                </small>
              </span>
            </div>
            <span className="stock-score">
              {products.length ? Math.round(((products.length - products.filter((p) => p.stock <= p.reorderLevel).length) / products.length) * 100) : "—"}<small>{products.length ? "/100" : ""}</small>
            </span>
          </div>
        </div>
        <div className="float-card float-card-top">
          <span className="float-icon green-bg">
            <TrendingUp size={15} />
          </span>
          <span>
            Top performer<small>{products.some((p) => p.unitsSold !== undefined) ? previewProducts.find((p) => p.unitsSold !== undefined)?.name ?? "—" : "No sales data"}</small>
          </span>
          <b>{previewProducts.find((p) => p.unitsSold !== undefined && p.trend !== undefined)?.trend !== undefined ? `${previewProducts.find((p) => p.unitsSold !== undefined && p.trend !== undefined)!.trend! > 0 ? "+" : ""}${previewProducts.find((p) => p.unitsSold !== undefined && p.trend !== undefined)!.trend}%` : "—"}</b>
        </div>
        <div className="float-card float-card-bottom">
          <span className="float-icon red-bg">
            <AlertTriangle size={15} />
          </span>
          <span>
            Low stock<small>{products.filter((p) => p.stock <= p.reorderLevel).length} products at risk</small>
          </span>
          <ArrowRight size={14} />
        </div>
        <div className="click-hint">
          <span>
            Click anywhere to begin <ArrowRight size={14} />
          </span>
          <small>or press enter</small>
        </div>
      </section>
    </main>
  );
}

function Dashboard({
  dark,
  products,
  best,
  worst,
  totalRevenue,
  totalUnits,
  hasSalesData,
  avgTrend,
  low,
  declined,
  onForecast,
  onInventory,
}: {
  dark: boolean;
  products: Product[];
  best?: Product | undefined;
  worst?: Product | undefined;
  totalRevenue: number;
  avgTrend: number | null;
  totalUnits: number;
  hasSalesData: boolean;
  low: Product[];
  declined: Product[];
  onForecast: () => void;
  onInventory: (name: string) => void;
}) {
  const [focused, setFocused] = useState<Product | null>(null);
  const top = [...products.filter((p) => p.unitsSold !== undefined)]
    .sort((a, b) => performance(b) - performance(a))
    .map((p) => ({ ...p, revenue: performance(p) }));
  const kpis = [
    { label: "TOTAL REVENUE", value: hasSalesData ? money(totalRevenue) : "—", change: hasSalesData ? "Recorded sales" : "No sales data", icon: BarChart3 },
    {
      label: "UNITS SOLD",
      value: hasSalesData ? totalUnits.toLocaleString("en-IN") : "—",
      change: hasSalesData ? "Recorded units" : "No sales data",
      icon: Boxes,
    },
    {
      label: "PRODUCTS",
      value: String(products.length),
      change: `${new Set(products.map((p) => p.category)).size} categories`,
      icon: Package,
    },
    {
      label: "AVERAGE TREND",
      value: avgTrend === null ? "—" : `${avgTrend >= 0 ? "+" : ""}${avgTrend.toFixed(1)}%`,
      change: avgTrend === null ? "No trend data" : "Average recorded trend",
      icon: Activity,
    },
  ];
  return (
    <section className="content-section">
      <div className="kpi-grid">
        {kpis.map(({ label, value, change, icon: Icon }, i) => (
          <article className={`kpi-card stagger-${i + 1}`} key={label}>
            <div className="kpi-top">
              <span>{label}</span>
              <Icon size={16} />
            </div>
            <strong>{value}</strong>
            <small className={i === 3 && avgTrend !== null && avgTrend < 0 ? "negative" : "positive"}>
              {change}
            </small>
            <div className="kpi-spark" aria-hidden="true">
              {products.slice(0, 10).map((product, n, items) => (
                <i key={product.id} style={{ height: `${items.length ? Math.max(8, (performance(product) / Math.max(...items.map(performance), 1)) * 100) : 8}%`, opacity: 0.25 + n * 0.075 }} />
              ))}
            </div>
          </article>
        ))}
      </div>
      <div className="dashboard-grid">
        <article className="panel performance-panel">
          <div className="panel-heading">
            <div>
              <span className="subtle-label">PRODUCT PERFORMANCE</span>
              <h2>Revenue by product</h2>
            </div>
            <span className="period-pill">
              RECORDED SALES
            </span>
          </div>
          <div className="legend-row">
            <span>
              <i className="legend-dot green" /> Best <b>{best?.name}</b>
            </span>
            <span>
              <i className="legend-dot red" /> Lowest <b>{worst?.name}</b>
            </span>
            <span>
              <i className="legend-dot blue" /> Other products
            </span>
          </div>
          <div
            className={`chart-area chart-focus-wrap ${focused ? "has-focus" : ""}`}
            onMouseLeave={() => setFocused(null)}
            role="img"
            aria-label="Bar chart comparing revenue per product"
          >
            {focused && (
              <div className="chart-focus-card">
                <span>{focused.name} · product detail</span>
                <strong>
                  {money(performance(focused))} <small>revenue</small>
                </strong>
                <div>
                  <label>
                    Units sold <b>{focused.unitsSold ?? "—"}</b>
                  </label>
                  <label>
                    Stock <b>{focused.stock} units</b>
                  </label>
                </div>
                <em className={focused.trend === undefined ? "" : focused.trend >= 0 ? "up" : "down"}>
                  {focused.trend === undefined ? "Trend unavailable" : `${focused.trend >= 0 ? "+" : ""}${focused.trend}% trend`} · {focused.category}
                </em>
              </div>
            )}
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={top}
                margin={{ top: 16, right: 8, left: -18, bottom: 35 }}
                barCategoryGap="30%"
              >
                <CartesianGrid strokeDasharray="3 6" vertical={false} stroke="var(--grid)" />
                <XAxis
                  dataKey="name"
                  interval={0}
                  angle={-28}
                  textAnchor="end"
                  tick={{ fill: "var(--muted-text)", fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                  height={55}
                />
                <YAxis
                  tickFormatter={(v) => `₹${Math.round(v / 1000)}k`}
                  tick={{ fill: "var(--muted-text)", fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip cursor={{ fill: "var(--hover-fill)" }} content={<ChartTooltip />} />
                <Bar
                  dataKey="revenue"
                  name="Revenue"
                  radius={[5, 5, 0, 0]}
                  animationBegin={1650}
                  animationDuration={1000}
                >
                  {top.map((p) => (
                    <Cell
                      key={p.id}
                      fill={
                        dark
                          ? [
                              "#F9FAFB",
                              "#D1D5DB",
                              "#9CA3AF",
                              "#6B7280",
                              "#E5E7EB",
                              "#A1A1AA",
                              "#737373",
                              "#C4C4C4",
                              "#525252",
                              "#E4E4E7",
                              "#888888",
                              "#B0B0B0",
                            ][top.findIndex((item) => item.id === p.id) % 12]
                          : p.id === best?.id
                            ? "#6D8B74"
                            : p.id === worst?.id
                              ? "#DC2626"
                              : "#6D8B74"
                      }
                      fillOpacity={focused && focused.id !== p.id ? 0.13 : 1}
                      onMouseEnter={() => setFocused(p)}
                      onMouseLeave={() => setFocused(null)}
                      style={
                        focused?.id === p.id
                          ? {
                              filter: `drop-shadow(0 0 7px ${p.id === worst?.id ? "#EA4335" : "#6D8B74"})`,
                            }
                          : undefined
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>
        <article className="panel ranking-panel">
          <div className="panel-heading">
            <div>
              <span className="subtle-label">MOMENTUM</span>
              <h2>Standout products</h2>
            </div>
            <span className="mini-icon">
              <Activity size={16} />
            </span>
          </div>
          <div className="rank-list">
            {[best, top[1], top[2], worst].filter((p): p is Product => p !== undefined && p.unitsSold !== undefined).map((p, i) => (
              <div className="rank-row" key={p!.id}>
                <span
                  className={`rank-number ${i === 0 ? "green-text" : i === 3 ? "red-text" : ""}`}
                >
                  0{i + 1}
                </span>
                <div className="rank-main">
                  <b>{p.name}</b>
                  <small>
                    {p.category} · {p.unitsSold ?? "—"} units
                  </small>
                </div>
                <span className={`rank-trend ${p!.trend === undefined ? "" : p!.trend >= 0 ? "positive" : "negative"}`}>
                  {p!.trend === undefined ? "—" : <>{p!.trend >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{" "}
                  {Math.abs(p!.trend)}%</>}
                </span>
              </div>
            ))}
          </div>
          <button className="text-link" onClick={() => onInventory("")}>
            View all products <ArrowRight size={14} />
          </button>
        </article>
      </div>
      <div className="attention-head">
        <div>
          <span className="subtle-label">SIGNALS TO WATCH</span>
          <h2>Needs attention</h2>
        </div>
        <span className="attention-count">
          <AlertTriangle size={13} /> {low.length + declined.length} signals
        </span>
      </div>
      <div className="attention-grid">
        <AttentionCard
          icon={Package}
          title="Low stock"
          desc="At or below reorder point"
          count={low.length}
          detail={low[0]?.name ?? "Stock looks healthy"}
          status={low.length ? "risk" : "good"}
          onClick={() => onInventory(low[0]?.name ?? "")}
        />
        <AttentionCard
          icon={TrendingDown}
          title="Declining sales"
          desc="Trend below −8%"
          count={declined.length}
          detail={declined[0]?.name ?? "No declines to show"}
          status={declined.length ? "risk" : "good"}
          onClick={() => onInventory(declined[0]?.name ?? "")}
        />
        <AttentionCard
          icon={Boxes}
          title="Overstock check"
          desc="Stock more than 3× reorder"
          count={products.filter((p) => p.stock > p.reorderLevel * 3).length}
          detail={
            products.find((p) => p.stock > p.reorderLevel * 3)?.name ?? "Levels look balanced"
          }
          status="neutral"
          onClick={() => onInventory("")}
        />
        <AttentionCard
          icon={TrendingDown}
          title="Lowest performer"
          desc="Needs a closer look"
          count={1}
          detail={worst?.name ?? "No products yet"}
          status="risk"
          onClick={() => onInventory(worst?.name ?? "")}
        />
      </div>
      <BackendDashboardDetails products={products} onFullTimeline={onForecast} />
      <ReorderSuggestions products={products} />
    </section>
  );
}

function BackendDashboardDetails({
  products,
  onFullTimeline,
}: {
  products: Product[];
  onFullTimeline: () => void;
}) {
  const [timeline, setTimeline] = useState<ForecastTimelinePoint[]>([]);
  const [metrics, setMetrics] = useState<ForecastMetric[]>([]);
  const [recommendations, setRecommendations] = useState<RestockRecommendation[]>([]);
  const [orders, setOrders] = useState<RestockOrder[]>([]);
  const [selectedProduct, setSelectedProduct] = useState("");
  const [period, setPeriod] = useState(7);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [orderBusy, setOrderBusy] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    Promise.all([
      getForecastTimeline(),
      getForecastMetrics(),
      getRestockRecommendations(),
      getRestockOrders(),
    ])
      .then(([forecastRows, metricRows, restockRows, orderRows]) => {
        if (!active) return;
        setTimeline(Array.isArray(forecastRows) ? forecastRows : []);
        setMetrics(Array.isArray(metricRows) ? metricRows : []);
        setRecommendations(Array.isArray(restockRows) ? restockRows : []);
        setOrders(Array.isArray(orderRows) ? orderRows : []);
        setError("");
      })
      .catch(() => {
        if (active)
          setError(
            "Some model and restock insights are unavailable. Start the backend to load them.",
          );
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);
  const productId = products.some((p) => p.id === selectedProduct)
    ? selectedProduct
    : (products[0]?.id ?? "");
  const forecastRows = timeline
    .filter((row) => row.product_id === productId && row.is_future)
    .slice(0, period);
  const chartData = forecastRows.map((row) => ({
    ...row,
    label: new Date(row.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }),
    rangeBase: row.range_low,
    rangeSize: Math.max(0, row.range_high - row.range_low),
  }));
  const selectedMetric = metrics.find((metric) => metric.product_id === productId);
  const averageAccuracy = metrics.length
    ? metrics.reduce((sum, item) => sum + (item.accuracy || 0), 0) / metrics.length
    : null;
  const liveRecommendations = recommendations.map((item) => {
    const currentProduct = products.find((product) => product.id === item.product_id);
    if (!currentProduct) return item;
    const status =
      currentProduct.stock <= item.safety_stock
        ? "Critical"
        : currentProduct.stock <= item.reorder_point
          ? "Restock"
          : "Healthy";
    return {
      ...item,
      current_stock: currentProduct.stock,
      reorder_level: currentProduct.reorderLevel,
      recommended_order: Math.max(0, Math.ceil(item.reorder_point - currentProduct.stock)),
      status,
    };
  });
  const selectedRecommendation = liveRecommendations.find((item) => item.product_id === productId);
  const peakDemand = chartData.length
    ? Math.max(...chartData.map((row) => row.predicted_demand))
    : 0;
  const statusCounts = [
    {
      name: "Critical",
      value: liveRecommendations.filter((r) => /critical/i.test(r.status)).length,
      color: "var(--red)",
    },
    {
      name: "Restock",
      value: liveRecommendations.filter((r) => /restock/i.test(r.status)).length,
      color: "var(--blue)",
    },
    {
      name: "Healthy",
      value: liveRecommendations.filter((r) => /healthy/i.test(r.status)).length,
      color: "var(--green)",
    },
  ];
  const inventoryValue = products.reduce((sum, p) => sum + p.stock * p.price, 0);
  const formatStatus = (status: string) =>
    /critical/i.test(status) ? "Critical" : /restock/i.test(status) ? "Needs restock" : "Healthy";
  const createOrder = async (item: RestockRecommendation) => {
    if (orderBusy || item.recommended_order <= 0) return;
    setOrderBusy(item.product_id);
    try {
      const order = await createRestockOrder({
        product_id: item.product_id,
        product_name: item.product_name,
        quantity: item.recommended_order,
      });
      setOrders((current) => [order, ...current]);
    } catch {
      setError("Could not create a restock order. Please check the backend connection.");
    } finally {
      setOrderBusy(null);
    }
  };
  return (
    <>
      <div className="legacy-metric-grid">
        <article className="panel legacy-metric">
          <span>
            <IndianRupee size={15} /> INVENTORY VALUE
          </span>
          <strong>{money(inventoryValue)}</strong>
          <small>At current unit prices</small>
        </article>
        <article className="panel legacy-metric">
          <span>
            <Target size={15} /> MODEL ACCURACY
          </span>
          <strong>{averageAccuracy === null ? "—" : `${averageAccuracy.toFixed(1)}%`}</strong>
          <small>
            {selectedMetric
              ? `${selectedMetric.product_name} · MAE ${selectedMetric.mae.toFixed(1)}`
              : "Across available product models"}
          </small>
        </article>
        <article className="panel legacy-metric">
          <span>
            <TriangleAlert size={15} /> NEEDS ATTENTION
          </span>
          <strong>{(statusCounts[0]?.value ?? 0) + (statusCounts[1]?.value ?? 0)}</strong>
          <small>
            {statusCounts[0]?.value ?? 0} critical · {statusCounts[1]?.value ?? 0} need restock
          </small>
        </article>
        <article className="panel legacy-metric">
          <span>
            <ClipboardList size={15} /> PENDING RESTOCK ORDERS
          </span>
          <strong>{orders.filter((order) => /pending/i.test(order.status)).length}</strong>
          <small>{orders.length} orders logged with the backend</small>
        </article>
      </div>
      <div className="dashboard-grid legacy-insights-grid">
        <article className="panel legacy-forecast-panel">
          <div className="panel-heading">
            <div>
              <span className="subtle-label">ML MODEL · DAILY DEMAND</span>
              <h2>Demand forecast</h2>
              <p>Predicted demand and confidence range for a selected product.</p>
            </div>
            <div className="legacy-forecast-actions">
              <button className="text-link" onClick={onFullTimeline}>
                Full timeline <ArrowRight size={13} />
              </button>
              <div className="legacy-selects">
                <select
                  aria-label="Forecast product"
                  value={productId}
                  onChange={(event) => setSelectedProduct(event.target.value)}
                >
                  {products.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Forecast period"
                  value={period}
                  onChange={(event) => setPeriod(Number(event.target.value))}
                >
                  <option value={7}>7 days</option>
                  <option value={30}>30 days</option>
                </select>
              </div>
            </div>
          </div>
          <div className="forecast-summary">
            <span>{period}-day forecast</span>
            <b>Peak: {peakDemand.toFixed(1)} units/day</b>
          </div>
          {loaded && chartData.length ? (
            <>
              <div className="legacy-forecast-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={chartData}
                    margin={{ top: 12, right: 10, left: -15, bottom: 0 }}
                  >
                    <CartesianGrid stroke="var(--grid)" strokeDasharray="3 6" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: "var(--muted-text)", fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: "var(--muted-text)", fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip cursor={false} content={<ChartTooltip />} />
                    <Area
                      dataKey="rangeBase"
                      stackId="range"
                      stroke="none"
                      fill="transparent"
                      isAnimationActive={false}
                    />
                    <Area
                      dataKey="rangeSize"
                      stackId="range"
                      stroke="none"
                      fill="var(--blue)"
                      fillOpacity={0.14}
                      name="Forecast range"
                    />
                    <Line
                      dataKey="predicted_demand"
                      name="Predicted demand"
                      stroke="var(--blue)"
                      strokeWidth={2.8}
                      dot={false}
                      activeDot={false}
                      style={{ filter: "drop-shadow(0 0 5px var(--blue))" }}
                      animationDuration={800}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <div className="legacy-chart-legend">
                <span>
                  <i className="forecast-key-line" /> Predicted demand
                </span>
                <span>
                  <i className="forecast-key-range" /> Confidence range
                </span>
                {selectedMetric && (
                  <span>
                    Model accuracy <b>{selectedMetric.accuracy.toFixed(1)}%</b>
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="legacy-empty">
              {loaded
                ? "No ML forecast is available for this product yet."
                : "Loading forecast data…"}
            </div>
          )}
        </article>
        <article className="panel legacy-health-panel">
          <div className="panel-heading">
            <div>
              <span className="subtle-label">STOCK STATUS</span>
              <h2>Inventory health</h2>
              <p>Current status from the restocking model.</p>
            </div>
            <span className="mini-icon">
              <TriangleAlert size={16} />
            </span>
          </div>
          {loaded && liveRecommendations.length ? (
            <div className="health-chart">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusCounts}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={57}
                    outerRadius={83}
                    paddingAngle={4}
                    stroke="none"
                  >
                    {statusCounts.map((item) => (
                      <Cell key={item.name} fill={item.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      background: "var(--surface)",
                      border: "1px solid var(--border)",
                      borderRadius: 10,
                      color: "var(--ink)",
                      fontSize: 11,
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="health-total">
                <strong>{liveRecommendations.length}</strong>
                <span>products</span>
              </div>
            </div>
          ) : (
            <div className="health-chart legacy-empty">
              {loaded ? "No stock health data available." : "Loading stock health…"}
            </div>
          )}
          <div className="health-legend">
            {statusCounts.map((item) => (
              <div key={item.name}>
                <span>
                  <i style={{ background: item.color }} />
                  {item.name === "Restock" ? "Needs restock" : item.name}
                </span>
                <b>{item.value}</b>
              </div>
            ))}
          </div>
          {selectedRecommendation && (
            <div className="selected-stock-note">
              <b>{selectedRecommendation.product_name}</b>
              <span>
                {formatStatus(selectedRecommendation.status)} ·{" "}
                {selectedRecommendation.current_stock} on hand ·{" "}
                {selectedRecommendation.recommended_order} recommended
              </span>
            </div>
          )}
        </article>
      </div>
      <article className="panel backend-restock-panel">
        <div className="panel-heading">
          <div>
            <span className="subtle-label">AI-POWERED REPLENISHMENT</span>
            <h2>Smart restocking</h2>
            <p>Recommendations from predicted demand, reorder points, and safety stock.</p>
          </div>
          <span className="mini-icon">
            <Package size={16} />
          </span>
        </div>
        {error && (
          <div className="backend-insight-error" role="status">
            {error}
          </div>
        )}
        <div className="restock-table-wrap">
          <table className="restock-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Current stock</th>
                <th>7-day demand</th>
                <th>Reorder level</th>
                <th>Recommended</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {!loaded ? (
                <tr>
                  <td colSpan={7} className="table-empty">
                    Loading smart restock recommendations…
                  </td>
                </tr>
              ) : liveRecommendations.length ? (
                liveRecommendations.slice(0, 6).map((item) => (
                  <tr key={item.product_id}>
                    <td>{item.product_name}</td>
                    <td>{item.current_stock}</td>
                    <td>{Math.round(item.predicted_7_day_demand)}</td>
                    <td>{item.reorder_level}</td>
                    <td>
                      <b>{item.recommended_order} units</b>
                    </td>
                    <td>
                      <span
                        className={`stock-status ${/critical/i.test(item.status) ? "critical" : /restock/i.test(item.status) ? "restock" : "healthy"}`}
                      >
                        {formatStatus(item.status)}
                      </span>
                    </td>
                    <td>
                      <button
                        className="order-button"
                        disabled={
                          !item.recommended_order ||
                          orderBusy !== null ||
                          orders.some(
                            (order) =>
                              order.product_id === item.product_id && /pending/i.test(order.status),
                          )
                        }
                        onClick={() => void createOrder(item)}
                      >
                        {orderBusy === item.product_id
                          ? "Saving…"
                          : orders.some(
                                (order) =>
                                  order.product_id === item.product_id &&
                                  /pending/i.test(order.status),
                              )
                            ? "Order queued"
                            : "Create order"}
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="table-empty">
                    No restock recommendations available.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
    </>
  );
}

function ReorderSuggestions({ products }: { products: Product[] }) {
  const suggestions = products
    .flatMap((product) => {
      const monthlyDemand = product.forecast[0] ?? product.unitsSold;
      if (monthlyDemand === undefined) return [];
      const targetStock = Math.max(product.reorderLevel, Math.ceil(monthlyDemand * 1.5));
      const orderQuantity = Math.max(0, targetStock - product.stock);
      const daysToReorder =
        monthlyDemand > 0
          ? Math.max(0, Math.floor((product.stock - product.reorderLevel) / (monthlyDemand / 30)))
          : 999;
      return [{ product, monthlyDemand, orderQuantity, daysToReorder }];
    })
    .filter((item) => item.orderQuantity > 0)
    .sort((a, b) => a.daysToReorder - b.daysToReorder)
    .slice(0, 5);
  return (
    <section className="panel reorder-panel">
      <div className="panel-heading">
        <div>
          <span className="subtle-label">BASED ON FORECAST + ON HAND</span>
          <h2>Suggested reorders</h2>
        </div>
        <Package size={17} />
      </div>
      {suggestions.length ? (
        <div className="reorder-list">
          {suggestions.map(({ product, monthlyDemand, orderQuantity, daysToReorder }) => (
            <div className="reorder-row" key={product.id}>
              <span className="reorder-icon">
                <Package size={15} />
              </span>
              <span className="reorder-name">
                <b>{product.name}</b>
                <small>
                  {product.stock} on hand · ~{monthlyDemand} forecast units / month
                </small>
              </span>
              <span className="reorder-when">
                {daysToReorder === 0 ? "Order now" : `In ~${daysToReorder} days`}
              </span>
              <strong>Order {orderQuantity}</strong>
            </div>
          ))}
        </div>
      ) : (
        <p className="reorder-empty">Current stock covers the forecast target for every product.</p>
      )}
      <small className="reorder-footnote">
        Estimate targets about 45 days of forecast demand, with your reorder level as the minimum.
      </small>
    </section>
  );
}

function AttentionCard({
  icon: Icon,
  title,
  desc,
  count,
  detail,
  status,
  onClick,
}: {
  icon: typeof Package;
  title: string;
  desc: string;
  count: number;
  detail: string;
  status: string;
  onClick: () => void;
}) {
  return (
    <button className={`attention-card ${status}`} onClick={onClick}>
      <span className="attention-icon">
        <Icon size={17} />
      </span>
      <div className="attention-meta">
        <b>{title}</b>
        <small>{desc}</small>
        <span>{detail}</span>
      </div>
      <strong>{count.toString().padStart(2, "0")}</strong>
      <ArrowRight className="attention-arrow" size={15} />
    </button>
  );
}

function ProductCard({
  p,
  isBest,
  onEdit,
  onMovement,
}: {
  p: Product;
  isBest: boolean;
  onEdit: () => void;
  onMovement: () => void;
}) {
  const risk = urgency(p);
  return (
    <article
      tabIndex={0}
      aria-label={`${p.name} product details`}
      className={`product-card ${isBest ? "best-card" : ""} ${risk > 45 ? "urgent-card" : ""}`}
      style={{ "--risk": `${risk / 100}` } as CSSProperties}
    >
      <div className="product-face">
        <h3>{p.name}</h3>
      </div>
      <div className="product-reveal">
        <div>
          <span>CATEGORY</span>
          <b>{p.category}</b>
        </div>
        <div>
          <span>TREND · 30D</span>
          <b className={p.trend === undefined ? "" : p.trend >= 0 ? "green-text" : "red-text"}>
            {p.trend === undefined ? "—" : `${p.trend >= 0 ? "+" : ""}${p.trend}%`}
          </b>
        </div>
        <div>
          <span>ON HAND</span>
          <b className={p.stock <= p.reorderLevel ? "red-text" : ""}>{p.stock}</b>
        </div>
        <div>
          <span>REORDER LEVEL</span>
          <b>{p.reorderLevel}</b>
        </div>
        <div>
          <span>UNIT PRICE</span>
          <b>{money(p.price)}</b>
        </div>
        <div>
          <span>UNITS SOLD</span>
          <b>{p.unitsSold ?? "—"}</b>
        </div>
        <div className="product-actions">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onMovement();
            }}
          >
            <History size={12} /> Stock movement
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onEdit();
            }}
          >
            Edit details <ArrowRight size={13} />
          </button>
        </div>
      </div>
    </article>
  );
}

function Forecasting({
  dark,
  products,
  best,
  worst,
  selected,
  setSelected,
  history,
  range,
  setRange,
  metric,
  setMetric,
  analytics,
}: {
  dark: boolean;
  products: Product[];
  best?: Product | undefined;
  worst?: Product | undefined;
  selected: string[];
  setSelected: (v: string[] | ((p: string[]) => string[])) => void;
  history: Record<string, string | number | null>[];
  range: number;
  setRange: (v: number) => void;
  metric: "revenue" | "units";
  setMetric: (v: "revenue" | "units") => void;
  analytics: (Product & { value: number })[];
}) {
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const chartColors = [
    "#4285F4",
    "#EA4335",
    "#34A853",
    "#FBBC05",
    "#A142F4",
    "#00ACC1",
    "#FF7043",
    "#5C6BC0",
    "#26A69A",
    "#AB47BC",
    "#7CB342",
    "#8D6E63",
  ];
  const monoColors = [
    "#F9FAFB",
    "#D1D5DB",
    "#9CA3AF",
    "#6B7280",
    "#E5E7EB",
    "#A1A1AA",
    "#737373",
    "#C4C4C4",
    "#525252",
    "#E4E4E7",
    "#888888",
    "#B0B0B0",
  ];
  const colors = (p: Product) =>
    (dark ? monoColors : chartColors)[
      products.findIndex((item) => item.id === p.id) % chartColors.length
    ]!;
  const focusedProduct = products.find((p) => p.id === focusedId);
  const focusedAnalytics = analytics.find((p) => p.id === focusedId);
  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  return (
    <section className="content-section forecast-section">
      <div className="panel forecast-panel">
        <div className="panel-heading">
          <div>
            <span className="subtle-label">DEMAND OUTLOOK</span>
            <h2>History & forecast</h2>
            <p>Solid lines show history. Dashed lines show the next six months.</p>
          </div>
          <div className="segmented" aria-label="Historical time range">
            {[3, 6, 12].map((n) => (
              <button key={n} className={range === n ? "selected" : ""} onClick={() => setRange(n)}>
                {n}M
              </button>
            ))}
          </div>
        </div>
        <div className="chart-legend">
          <span>
            <i className="line-key" /> Historical
          </span>
          <span>
            <i className="line-key dashed" /> Forecast
          </span>
          <span className="best-legend">
            <i className="legend-dot green" /> Best · {best?.name ?? "—"}
          </span>
          <span className="worst-legend">
            <i className="legend-dot red" /> Lowest · {worst?.name ?? "—"}
          </span>
        </div>
        <div className="forecast-graph-layout">
          <div
            className={`forecast-chart chart-focus-wrap ${focusedId ? "has-focus" : ""}`}
            onMouseLeave={() => setFocusedId(null)}
            role="img"
            aria-label="Historical and projected sales for selected products"
          >
            {focusedProduct && (
              <div className="chart-focus-card">
                <span>{focusedProduct.name} · demand detail</span>
                <strong>
                  {focusedProduct.unitsSold?.toLocaleString("en-IN") ?? "—"} <small>units sold</small>
                </strong>
                <div>
                  <label>
                    Current stock <b>{focusedProduct.stock}</b>
                  </label>
                  <label>
                    Forecast / month{" "}
                    <b>
                      {focusedProduct.forecast[focusedProduct.forecast.length - 1]?.toLocaleString(
                        "en-IN",
                      )}
                    </b>
                  </label>
                </div>
                <em className={focusedProduct.trend === undefined ? "" : focusedProduct.trend >= 0 ? "up" : "down"}>
                  {focusedProduct.trend === undefined ? "Trend unavailable" : `${focusedProduct.trend >= 0 ? "+" : ""}${focusedProduct.trend}% sales trend`} · {focusedProduct.category}
                </em>
              </div>
            )}
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={history} margin={{ top: 12, right: 15, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 6" stroke="var(--grid)" />
                <XAxis
                  dataKey="month"
                  tick={{ fill: "var(--muted-text)", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: "var(--muted-text)", fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip cursor={false} content={<ChartTooltip />} />
                {products
                  .filter((p) => selected.includes(p.id))
                  .map((p) => (
                    <Line
                      key={p.id}
                      type="monotone"
                      dataKey={p.id}
                      name={p.name}
                      stroke={colors(p)}
                      strokeWidth={
                        focusedId === p.id
                          ? 4.5
                          : focusedId
                            ? 1
                            : p.id === best?.id || p.id === worst?.id
                              ? 2.6
                              : 1.7
                      }
                      strokeOpacity={focusedId && focusedId !== p.id ? 0.13 : 1}
                      style={
                        focusedId === p.id
                          ? { filter: `drop-shadow(0 0 6px ${colors(p)})` }
                          : undefined
                      }
                      onMouseEnter={() => setFocusedId(p.id)}
                      dot={false}
                      activeDot={false}
                      connectNulls
                      strokeDasharray={undefined}
                      animationDuration={450}
                    />
                  ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <aside className="chart-product-key" aria-label="Product colors on forecast chart">
            <span>PRODUCT SERIES</span>
            {products.map((p) => (
              <button
                key={p.id}
                type="button"
                className={selected.includes(p.id) ? "key-selected" : "key-muted"}
                aria-pressed={selected.includes(p.id)}
                onClick={() => toggle(p.id)}
                onMouseEnter={() => setFocusedId(p.id)}
                onMouseLeave={() => setFocusedId(null)}
              >
                <i style={{ "--series-color": colors(p) } as CSSProperties} />
                <b>{p.name}</b>
                <small>{selected.includes(p.id) ? "ON" : "OFF"}</small>
              </button>
            ))}
          </aside>
        </div>
        <div className="product-select-head">
          <span className="subtle-label">
            PRODUCTS ON CHART{" "}
            <b>
              {selected.length}/{products.length}
            </b>
          </span>
          <div>
            <button className="text-link" onClick={() => setSelected(products.map((p) => p.id))}>
              Select all
            </button>
            <span>·</span>
            <button className="text-link" onClick={() => setSelected([])}>
              Clear
            </button>
          </div>
        </div>
      </div>
      <div className="analytics-heading">
        <div>
          <span className="subtle-label">PRODUCT COMPARISON</span>
          <h2>Analytics</h2>
        </div>
        <div className="segmented">
          <button
            className={metric === "revenue" ? "selected" : ""}
            onClick={() => setMetric("revenue")}
          >
            Revenue
          </button>
          <button
            className={metric === "units" ? "selected" : ""}
            onClick={() => setMetric("units")}
          >
            Units sold
          </button>
        </div>
      </div>
      <div className="panel analytics-panel">
        <div
          className={`chart-area chart-focus-wrap ${focusedId ? "has-focus" : ""}`}
          onMouseLeave={() => setFocusedId(null)}
          role="img"
          aria-label={`Bar chart comparing ${metric} for selected products`}
        >
          {focusedProduct && (
            <div className="chart-focus-card">
              <span>
                {focusedProduct.name} · {metric === "revenue" ? "revenue detail" : "sales detail"}
              </span>
              <strong>
                {focusedAnalytics
                  ? metric === "revenue"
                    ? money(focusedAnalytics.value)
                    : focusedAnalytics.value.toLocaleString("en-IN")
                  : "—"}{" "}
                <small>{metric === "revenue" ? "revenue" : "units sold"}</small>
              </strong>
              <div>
                <label>
                  Stock <b>{focusedProduct.stock} units</b>
                </label>
                <label>
                  Trend{" "}
                  <b>
                    {focusedProduct.trend === undefined ? "—" : `${focusedProduct.trend >= 0 ? "+" : ""}${focusedProduct.trend}%`}
                  </b>
                </label>
              </div>
              <em>
                {focusedProduct.category} · {focusedProduct.unitsSold ?? "—"} units sold
              </em>
            </div>
          )}
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={analytics}
              margin={{ top: 18, right: 12, left: -15, bottom: 54 }}
              barCategoryGap="32%"
            >
              <CartesianGrid strokeDasharray="3 6" vertical={false} stroke="var(--grid)" />
              <XAxis
                dataKey="name"
                interval={0}
                angle={-28}
                textAnchor="end"
                height={68}
                tick={{ fill: "var(--muted-text)", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                {...(metric === "revenue" ? { tickFormatter: (v: number) => `₹${Math.round(v / 1000)}k` } : {})}
                tick={{ fill: "var(--muted-text)", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip cursor={false} content={<ChartTooltip />} />
              <Bar
                dataKey="value"
                name={metric === "revenue" ? "Revenue" : "Units sold"}
                radius={[5, 5, 0, 0]}
                animationDuration={500}
              >
                {analytics.map((p) => (
                  <Cell
                    key={p.id}
                    fill={colors(p)}
                    fillOpacity={focusedId && focusedId !== p.id ? 0.13 : 1}
                    onMouseEnter={() => setFocusedId(p.id)}
                    onMouseLeave={() => setFocusedId(null)}
                    style={
                      focusedId === p.id
                        ? { filter: `drop-shadow(0 0 7px ${colors(p)})` }
                        : undefined
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        {!selected.length && (
          <div className="chart-empty">Select products above to compare them here.</div>
        )}
      </div>
    </section>
  );
}

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string; payload?: Product }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <span>{label ?? payload[0]?.name}</span>
      {payload.slice(0, 4).map((item, i) => (
        <div key={`${item.name}-${i}`}>
          <i style={{ background: item.color }} />
          <b>{item.name}</b>
          <strong>
            {typeof item.value === "number" && item.value > 10000
              ? money(item.value)
              : item.value?.toLocaleString("en-IN")}
          </strong>
        </div>
      ))}
    </div>
  );
}

function Empty({ title, body, action }: { title: string; body: string; action: () => void }) {
  return (
    <div className="empty-state">
      <span>
        <Package size={22} />
      </span>
      <h2>{title}</h2>
      <p>{body}</p>
      <button className="button primary" onClick={action}>
        <Plus size={16} /> Add a product
      </button>
    </div>
  );
}
