import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Boxes, IndianRupee, Target, TriangleAlert, ArrowRight, ClipboardList } from "lucide-react";
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { AppShell } from "@/components/app/AppShell";
import { StatCard } from "@/components/dashboard/StatCard";
import { StatusBadge } from "@/components/dashboard/StatusBadge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import {
  getForecast,
  getForecastMetrics,
  getRestockOrders,
  getRestockRecommendations,
} from "@/services/mlApi";
import { getProducts } from "@/services/inventory";

const SERIES_COLORS = [
  "#F5F5F5",
  "#D4D4D4",
  "#BDBDBD",
  "#A3A3A3",
  "#8A8A8A",
  "#737373",
  "#5C5C5C",
  "#E5E5E5",
  "#C4C4C4",
  "#949494",
  "#686868",
  "#ABABAB",
];

type ForecastRow = { date: string; label: string } & Record<string, number | string>;

export const Route = createFileRoute("/dashboard")({
  component: DashboardPage,
});

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
}

function getStatus(status: string): "critical" | "restock" | "healthy" {
  if (status === "Critical" || status === "critical") return "critical";
  if (status === "Restock" || status === "restock") return "restock";
  return "healthy";
}

function DashboardPage() {
  const [period, setPeriod] = useState("7");
  const [focusedProduct, setFocusedProduct] = useState<string | null>(null);

  const forecastQ = useQuery({
    queryKey: ["ml-forecast"],
    queryFn: () => getForecast(),
  });

  const restockQ = useQuery({
    queryKey: ["ml-restock"],
    queryFn: getRestockRecommendations,
  });

  const productsQ = useQuery({
    queryKey: ["inventory-products"],
    queryFn: getProducts,
  });

  const metricsQ = useQuery({
    queryKey: ["ml-forecast-metrics"],
    queryFn: getForecastMetrics,
  });

  const ordersQ = useQuery({
    queryKey: ["restock-orders"],
    queryFn: getRestockOrders,
  });

  const forecastData = useMemo(
    () => (Array.isArray(forecastQ.data) ? forecastQ.data : []),
    [forecastQ.data],
  );
  const restockData = Array.isArray(restockQ.data) ? restockQ.data : [];
  const metricsData = Array.isArray(metricsQ.data) ? metricsQ.data : [];
  const ordersData = Array.isArray(ordersQ.data) ? ordersQ.data : [];

  const products = useMemo(
    () => (Array.isArray(productsQ.data) ? productsQ.data : []),
    [productsQ.data],
  );
  const productById = useMemo(
    () => new Map(products.map((product) => [product.product_id, product])),
    [products],
  );
  const forecastSeries = useMemo(
    () =>
      Array.from(new Set(forecastData.map((point) => point.product_id))).map(
        (productId, index) => ({
          id: productId,
          name:
            productById.get(productId)?.product_name ??
            forecastData.find((point) => point.product_id === productId)?.product_name ??
            productId,
          color: SERIES_COLORS[index % SERIES_COLORS.length]!,
        }),
      ),
    [forecastData, productById],
  );
  const allForecastRows = useMemo(() => {
    const byDate = new Map<string, ForecastRow>();
    for (const point of forecastData) {
      if (typeof point.date !== "string" || !point.date || !point.product_id) continue;
      const date = point.date.slice(0, 10);
      const row = byDate.get(date) ?? {
        date,
        label: new Date(point.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }),
      };
      row[point.product_id] = point.predicted_demand;
      byDate.set(date, row);
    }
    return Array.from(byDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, Number(period));
  }, [forecastData, period]);
  const forecastValues = forecastSeries.flatMap((series) =>
    allForecastRows
      .map((row) => row[series.id])
      .filter((value): value is number => typeof value === "number"),
  );

  const totalProducts = products.length;

  const inventoryValue = products.reduce(
    (total, product) => total + product.current_stock * product.unit_price,
    0,
  );

  const lowStock = restockData.filter(
    (product) => product.current_stock <= product.reorder_level || product.recommended_order > 0,
  ).length;

  const averageDemand = forecastValues.length
    ? forecastValues.reduce((sum, value) => sum + value, 0) / forecastValues.length
    : 0;
  const peakDemand = forecastValues.length ? Math.max(...forecastValues) : 0;

  const avgAccuracy =
    metricsData.length > 0
      ? metricsData.reduce((sum, m) => sum + (m.accuracy ?? 0), 0) / metricsData.length
      : null;

  const criticalCount = restockData.filter(
    (product) => getStatus(product.status) === "critical",
  ).length;

  const restockCount = restockData.filter(
    (product) => getStatus(product.status) === "restock",
  ).length;

  const healthyCount = restockData.filter(
    (product) => getStatus(product.status) === "healthy",
  ).length;

  const healthData = [
    { name: "Critical", value: criticalCount },
    { name: "Restock", value: restockCount },
    { name: "Healthy", value: healthyCount },
  ];
  const healthColors = ["var(--health-critical)", "var(--health-restock)", "var(--health-healthy)"];

  const isLoading = forecastQ.isLoading || restockQ.isLoading || productsQ.isLoading;
  const hasError = forecastQ.isError || restockQ.isError || productsQ.isError;

  return (
    <AppShell
      title="Inventory Dashboard"
      subtitle="AI-powered demand forecasting and smart inventory insights."
      actions={
        <Button asChild variant="outline" size="sm">
          <Link to="/forecasts">
            Full Timeline <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      }
    >
      <div className="space-y-6">
        {hasError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            Unable to load dashboard data. Make sure the FastAPI server is running on port 8001.
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Total Products"
            value={isLoading ? "—" : totalProducts}
            delta={`${ordersData.length} restock orders logged`}
            icon={Boxes}
          />

          <StatCard
            label="Inventory Value"
            value={isLoading ? "—" : formatCurrency(inventoryValue)}
            delta="Across active catalog"
            icon={IndianRupee}
          />

          <StatCard
            label="Needs Attention"
            value={isLoading ? "—" : lowStock}
            delta={`${criticalCount} critical · ${restockCount} restock`}
            icon={TriangleAlert}
            accent={lowStock > 0}
          />

          <StatCard
            label="Model Accuracy"
            value={
              isLoading
                ? "—"
                : avgAccuracy !== null
                  ? `${avgAccuracy.toFixed(1)}%`
                  : `${averageDemand.toFixed(1)} u/day`
            }
            delta={`All products avg: ${averageDemand.toFixed(1)} units/day`}
            icon={Target}
            accent
          />
        </div>

        <div className="grid gap-6 xl:grid-cols-[1.7fr_1fr]">
          <div className="panel p-5">
            <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-lg font-semibold">Demand Forecast</h2>
                <p className="text-sm text-muted-foreground">
                  Predicted demand from the ML forecasting model.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <Select value={period} onValueChange={setPeriod}>
                  <SelectTrigger className="w-[110px]">
                    <SelectValue placeholder="Period" />
                  </SelectTrigger>

                  <SelectContent>
                    <SelectItem value="7">7 Days</SelectItem>
                    <SelectItem value="30">30 Days</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                All {forecastSeries.length} products · next {period} days
              </span>
              <span className="text-xs font-medium text-foreground">
                Peak: {peakDemand.toFixed(1)} units/day
              </span>
            </div>

            {isLoading ? (
              <div className="h-[300px]">
                <Skeleton className="h-full w-full rounded-xl" />
              </div>
            ) : allForecastRows.length > 0 ? (
              <AllProductsForecast
                rows={allForecastRows}
                series={forecastSeries}
                focusedProduct={focusedProduct}
                onFocus={setFocusedProduct}
              />
            ) : (
              <div className="flex h-[300px] items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">
                No forecast data available.
              </div>
            )}
          </div>

          <div className="panel flex flex-col justify-between p-5">
            <div>
              <div className="mb-4">
                <h2 className="text-lg font-semibold">Inventory Health</h2>
                <p className="text-sm text-muted-foreground">
                  Current stock status from the ML restocking engine.
                </p>
              </div>

              <div className="h-[220px]">
                {isLoading ? (
                  <Skeleton className="h-full w-full rounded-xl" />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={healthData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={56}
                        outerRadius={82}
                        paddingAngle={4}
                        stroke="none"
                      >
                        {healthData.map((_, index) => (
                          <Cell key={index} fill={healthColors[index]} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          background: "var(--color-popover)",
                          border: "1px solid var(--color-border)",
                          borderRadius: 12,
                          fontSize: 12,
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: healthColors[0] }}
                  />
                  Critical
                </span>
                <span className="font-semibold text-rose-700">{criticalCount}</span>
              </div>

              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: healthColors[1] }}
                  />
                  Needs Restock
                </span>
                <span className="font-semibold text-amber-700">{restockCount}</span>
              </div>

              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: healthColors[2] }}
                  />
                  Healthy
                </span>
                <span className="font-semibold text-emerald-700">{healthyCount}</span>
              </div>

              <div className="flex items-center justify-between rounded-xl bg-secondary/70 px-3 py-2 text-xs">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <ClipboardList className="h-3.5 w-3.5 text-primary" />
                  Pending Restock Orders
                </span>
                <Link to="/restock" className="font-semibold text-primary hover:underline">
                  {ordersData.length} orders →
                </Link>
              </div>
            </div>
          </div>
        </div>

        <div className="panel p-5">
          <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-lg font-semibold">Smart Restocking</h2>
              <p className="text-sm text-muted-foreground">
                AI-generated recommendations based on predicted demand, current stock, and safety
                stock.
              </p>
            </div>

            <Button asChild variant="outline" size="sm">
              <Link to="/restock">View All</Link>
            </Button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs uppercase tracking-wider text-subtle-foreground">
                  <th className="px-4 py-3 font-medium">Product</th>
                  <th className="px-4 py-3 font-medium">Current Stock</th>
                  <th className="px-4 py-3 font-medium">7-Day Demand</th>
                  <th className="px-4 py-3 font-medium">Reorder Level</th>
                  <th className="px-4 py-3 font-medium">Recommended</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>

              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center">
                      <div className="flex justify-center">
                        <Skeleton className="h-5 w-40" />
                      </div>
                    </td>
                  </tr>
                ) : restockData.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                      No restocking recommendations available.
                    </td>
                  </tr>
                ) : (
                  restockData.slice(0, 6).map((product) => (
                    <tr
                      key={product.product_id}
                      className="border-b border-border/60 transition-colors last:border-0 hover:bg-card-hover"
                    >
                      <td className="px-4 py-3.5 font-medium">{product.product_name}</td>

                      <td className="px-4 py-3.5 text-muted-foreground">{product.current_stock}</td>

                      <td className="px-4 py-3.5 text-muted-foreground">
                        {Math.round(product.predicted_7_day_demand)}
                      </td>

                      <td className="px-4 py-3.5 text-muted-foreground">{product.reorder_level}</td>

                      <td className="px-4 py-3.5">
                        <span className="font-semibold text-primary">
                          {product.recommended_order}
                        </span>{" "}
                        units
                      </td>

                      <td className="px-4 py-3.5">
                        <StatusBadge status={getStatus(product.status)} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

function AllProductsForecast({
  rows,
  series,
  focusedProduct,
  onFocus,
}: {
  rows: ForecastRow[];
  series: { id: string; name: string; color: string }[];
  focusedProduct: string | null;
  onFocus: (productId: string | null) => void;
}) {
  const selected = series.find((item) => item.id === focusedProduct);
  const values = selected
    ? rows
        .map((row) => row[selected.id])
        .filter((value): value is number => typeof value === "number")
    : [];
  const latest = values.at(-1) ?? 0;
  const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
  const peak = values.length ? Math.max(...values) : 0;

  return (
    <div
      className={`dashboard-multiline-chart${selected ? " has-focus" : ""}`}
      onMouseLeave={() => onFocus(null)}
    >
      <div className="dashboard-chart-stage">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 10, right: 10, bottom: 0, left: -18 }}>
            <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 6" vertical={false} />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--color-subtle-foreground)", fontSize: 10 }}
              minTickGap={18}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--color-subtle-foreground)", fontSize: 10 }}
              width={42}
              allowDecimals={false}
            />
            {series.map((item) => {
              const active = selected?.id === item.id;
              const dimmed = Boolean(selected && !active);
              return (
                <Line
                  key={item.id}
                  type="monotone"
                  dataKey={item.id}
                  name={item.name}
                  stroke={item.color}
                  strokeWidth={active ? 4 : 2}
                  strokeOpacity={dimmed ? 0.13 : 0.88}
                  style={
                    active
                      ? { filter: `drop-shadow(0 0 5px ${item.color})` }
                      : dimmed
                        ? { filter: "blur(1px)" }
                        : undefined
                  }
                  dot={false}
                  activeDot={false}
                  isAnimationActive={false}
                  connectNulls
                  onMouseEnter={() => onFocus(item.id)}
                  onClick={() => onFocus(selected?.id === item.id ? null : item.id)}
                />
              );
            })}
          </LineChart>
        </ResponsiveContainer>
      </div>

      <aside className="dashboard-series-key" aria-label="Forecast product series">
        {selected ? (
          <div
            className="dashboard-series-detail"
            style={{ "--series-color": selected.color } as React.CSSProperties}
          >
            <span>PRODUCT FORECAST</span>
            <strong>{selected.name}</strong>
            <b>
              {latest.toLocaleString()} <small>units · final day</small>
            </b>
            <dl>
              <div>
                <dt>Period average</dt>
                <dd>{average.toFixed(1)} units/day</dd>
              </div>
              <div>
                <dt>Peak demand</dt>
                <dd>{peak.toFixed(1)} units/day</dd>
              </div>
            </dl>
          </div>
        ) : (
          <p className="dashboard-series-hint">
            Hover, tap, or select a product to spotlight its forecast.
          </p>
        )}
        <span className="dashboard-series-title">PRODUCTS ON CHART · {series.length}</span>
        <div className="dashboard-series-list">
          {series.map((item) => (
            <button
              key={item.id}
              type="button"
              className={selected && selected.id !== item.id ? "series-muted" : ""}
              onMouseEnter={() => onFocus(item.id)}
              onClick={() => onFocus(selected?.id === item.id ? null : item.id)}
              style={{ "--series-color": item.color } as React.CSSProperties}
            >
              <i />
              <b>{item.name}</b>
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}
