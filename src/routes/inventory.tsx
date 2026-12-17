import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Plus, Search, Trash2, Upload, Pencil, PackageX } from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/app/AppShell";
import { UploadModal } from "@/components/app/UploadModal";
import { StatusBadge } from "@/components/dashboard/StatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { categories, suppliers, statusOf, type Product } from "@/lib/mock-data";
import { getProducts, removeInventoryProduct, saveInventoryProduct } from "@/services/inventory";
import { getAppSettings } from "@/services/mlApi";
import { getRestockRecommendations } from "@/services/mlApi";

export const Route = createFileRoute("/inventory")({
  head: () => ({
    meta: [
      { title: "Inventory — StockAI" },
      {
        name: "description",
        content:
          "Manage products, stock levels, reorder points and suppliers in a searchable inventory card view.",
      },
      { property: "og:title", content: "Inventory — StockAI" },
      {
        property: "og:description",
        content: "Search, filter, add and edit products across your whole catalogue.",
      },
    ],
  }),
  component: InventoryPage,
});

const empty = {
  name: "",
  category: categories[0]!,
  supplier: suppliers[0]!,
  currentStock: "0",
  reorderLevel: "0",
  unitPrice: "0",
};

function InventoryPage() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["inventory-products"],
    queryFn: getProducts,
  });

  const { data: restockData } = useQuery({
    queryKey: ["ml-restock"],
    queryFn: getRestockRecommendations,
  });
  const { data: appSettings } = useQuery({
    queryKey: ["app-settings"],
    queryFn: getAppSettings,
  });

  const [rows, setRows] = useState<Product[]>([]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [supplier, setSupplier] = useState("all");
  const [editing, setEditing] = useState<Product | null>(null);
  const [open, setOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [form, setForm] = useState(empty);

  useEffect(() => {
    if (data) {
      setRows(
        data.map((p) => {
          const restock = restockData?.find((r) => r.product_id === p.product_id);

          return {
            id: p.product_id,
            name: p.product_name,
            sku: p.product_id,
            category: p.category || "General",
            supplier: p.supplier_name || "Default Supplier",
            currentStock: p.current_stock,
            reorderLevel: p.reorder_level,
            unitPrice: p.unit_price,
            predictedDemand: restock?.predicted_7_day_demand ?? 0,
            unitsSold: p.units_sold ?? restock?.predicted_7_day_demand ?? 0,
            trend: p.trend ?? 0,
            recommendedQty: restock?.recommended_order ?? 0,
            leadTimeDays: p.supplier_lead_time_days,
            safetyStock: p.safety_stock,
            status: restock?.status?.toLowerCase() ?? "healthy",
          };
        }),
      );
    }
  }, [data, restockData]);

  const filtered = useMemo(
    () =>
      rows.filter((p) => {
        const q = query.trim().toLowerCase();

        if (q && !`${p.name} ${p.sku}`.toLowerCase().includes(q)) {
          return false;
        }

        if (category !== "all" && p.category !== category) {
          return false;
        }

        if (supplier !== "all" && p.supplier !== supplier) {
          return false;
        }

        if (status !== "all" && statusOf(p) !== status) {
          return false;
        }

        return true;
      }),
    [rows, query, category, supplier, status],
  );

  const openAdd = () => {
    setEditing(null);
    setForm(empty);
    setOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setForm({
      name: p.name,
      category: p.category,
      supplier: p.supplier,
      currentStock: String(p.currentStock),
      reorderLevel: String(p.reorderLevel),
      unitPrice: String(p.unitPrice),
    });
    setOpen(true);
  };

  const save = async () => {
    if (!form.name.trim()) {
      toast.error("Product name is required");
      return;
    }

    const base = {
      name: form.name.trim(),
      category: form.category,
      supplier: form.supplier,
      currentStock: Number(form.currentStock) || 0,
      reorderLevel: Number(form.reorderLevel) || 0,
      unitPrice: Number(form.unitPrice) || 0,
    };

    if (
      [base.currentStock, base.reorderLevel, base.unitPrice].some(
        (value) => !Number.isFinite(value) || value < 0,
      )
    ) {
      toast.error("Stock, reorder level, and unit price must be zero or greater");
      return;
    }

    const existing = editing
      ? data?.find((product) => product.product_id === editing.id)
      : undefined;
    const productId = editing?.id ?? `p-${Date.now()}`;
    try {
      await saveInventoryProduct({
        product_id: productId,
        product_name: base.name,
        category: base.category,
        supplier_name: base.supplier,
        current_stock: base.currentStock,
        reorder_level: base.reorderLevel,
        safety_stock:
          existing?.safety_stock ??
          Math.ceil(base.reorderLevel * ((appSettings?.default_safety_stock_percent ?? 40) / 100)),
        supplier_lead_time_days:
          existing?.supplier_lead_time_days ?? appSettings?.default_supplier_lead_time_days ?? 5,
        unit_price: base.unitPrice,
        units_sold: existing?.units_sold ?? 0,
        trend: existing?.trend ?? 0,
        monthly_sales: existing?.monthly_sales ?? [],
        forecast: existing?.forecast ?? [],
      });
      await queryClient.invalidateQueries();
    } catch (error) {
      console.error(error);
      toast.error("Product could not be saved to the backend", {
        description: "Check that the FastAPI server is running.",
      });
      return;
    }

    if (editing) {
      setRows((r) => r.map((p) => (p.id === editing.id ? { ...p, ...base } : p)));

      toast.success(`${base.name} updated`);
    } else {
      setRows((r) => [
        {
          id: productId,
          sku: productId,
          predictedDemand: Math.round(base.reorderLevel * 1.6),
          recommendedQty: Math.max(0, base.reorderLevel - base.currentStock),
          leadTimeDays: 5,
          safetyStock: Math.round(base.reorderLevel * 0.4),
          status: "healthy",
          ...base,
        },
        ...r,
      ]);

      toast.success(`${base.name} added to inventory`);
    }

    setOpen(false);
  };

  const remove = async (p: Product) => {
    try {
      await removeInventoryProduct(p.id);
      setRows((r) => r.filter((x) => x.id !== p.id));
      await queryClient.invalidateQueries();
      toast.success(`${p.name} removed`);
    } catch (error) {
      console.error(error);
      toast.error(`${p.name} could not be removed`, {
        description: "Check that the FastAPI server is running.",
      });
    }
  };

  const mostAtRisk = rows
    .filter((product) => statusOf(product) !== "healthy")
    .sort((a, b) => {
      const severity = { critical: 0, restock: 1, healthy: 2 };
      const statusDifference = severity[statusOf(a)] - severity[statusOf(b)];
      if (statusDifference) return statusDifference;
      return (
        a.currentStock / Math.max(a.reorderLevel, 1) - b.currentStock / Math.max(b.reorderLevel, 1)
      );
    })[0];
  const bestPerformer = rows.reduce<Product | undefined>(
    (best, product) =>
      (product.unitsSold ?? product.predictedDemand) >
      (best ? (best.unitsSold ?? best.predictedDemand) : 0)
        ? product
        : best,
    undefined,
  );

  return (
    <AppShell
      title="Inventory"
      subtitle="Every product, stock level and reorder point in one place."
      actions={
        <>
          <Button variant="crimson" onClick={openAdd}>
            <Plus className="h-4 w-4" /> Add Product
          </Button>

          <Button variant="outlineCrimson" onClick={() => setUploadOpen(true)}>
            <Upload className="h-4 w-4" /> Import CSV
          </Button>
        </>
      }
    >
      <div className="panel p-4 sm:p-5">
        <div className="grid gap-3 lg:grid-cols-[1.4fr_repeat(3,0.9fr)]">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle-foreground" />

            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search products..."
              className="pl-9"
            />
          </div>

          <Filter value={category} onChange={setCategory} label="Category" options={categories} />

          <Filter
            value={status}
            onChange={setStatus}
            label="Stock Status"
            options={["critical", "restock", "healthy"]}
          />

          <Filter value={supplier} onChange={setSupplier} label="Supplier" options={suppliers} />
        </div>
      </div>

      <div className="inventory-product-grid mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {isError && (
          <div className="panel col-span-full px-6 py-12 text-center text-rose-700">
            Inventory could not load. Check that the backend is running on port 8001.
          </div>
        )}
        {isLoading &&
          Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="panel p-5">
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="mt-5 h-20 w-full" />
              <Skeleton className="mt-5 h-6 w-1/2" />
            </div>
          ))}

        {!isLoading &&
          filtered.map((p) => {
            const isUrgent = p.id === mostAtRisk?.id;
            const isBest = p.id === bestPerformer?.id && !isUrgent;

            return (
              <article
                key={p.id}
                tabIndex={0}
                className={`inventory-product-card group relative rounded-2xl border bg-card p-5 transition-all duration-300 hover:z-10 hover:-translate-y-1.5 hover:scale-[1.015] hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  isUrgent
                    ? "inventory-card-urgent border-red-500 ring-2 ring-red-500/80 shadow-[0_0_18px_rgba(239,68,68,0.52)] hover:shadow-[0_0_30px_rgba(239,68,68,0.72)]"
                    : isBest
                      ? "inventory-card-best border-blue-500 ring-2 ring-blue-500/80 shadow-[0_0_18px_rgba(59,130,246,0.48)] hover:shadow-[0_0_30px_rgba(59,130,246,0.7)]"
                      : "border-border shadow-sm"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                      {p.category}
                    </p>
                    <h2
                      className="mt-2 truncate text-lg font-semibold text-foreground"
                      title={p.name}
                    >
                      {p.name}
                    </h2>
                    <p className="mt-1 text-xs text-muted-foreground">SKU {p.sku}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <StatusBadge status={statusOf(p)} />
                    {isUrgent && (
                      <span className="rounded-full bg-red-600 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white shadow-[0_0_12px_rgba(239,68,68,0.7)]">
                        Needs attention
                      </span>
                    )}
                    {isBest && (
                      <span className="rounded-full bg-blue-600 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white shadow-[0_0_12px_rgba(59,130,246,0.7)]">
                        Best performer
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-2 gap-3">
                  <InventoryMetric label="Current stock" value={`${p.currentStock} units`} />
                  <InventoryMetric label="Reorder level" value={`${p.reorderLevel} units`} />
                  <InventoryMetric label="7-day demand" value={`${p.predictedDemand} units`} />
                  <InventoryMetric
                    label="Unit price"
                    value={`₹${p.unitPrice.toLocaleString("en-IN")}`}
                  />
                </div>

                <div className="mt-5 flex items-center justify-between gap-3 border-t border-border pt-4">
                  <p className="min-w-0 truncate text-xs text-muted-foreground" title={p.supplier}>
                    Supplier · {p.supplier}
                  </p>
                  <div className="flex shrink-0 gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Edit ${p.name}`}
                      title="Edit product"
                      onClick={() => openEdit(p)}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Remove ${p.name}`}
                      title="Remove product"
                      onClick={() => remove(p)}
                    >
                      <Trash2 className="h-4 w-4 text-primary" />
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
      </div>

      {!isLoading && !isError && filtered.length === 0 && (
        <div className="panel mt-5 flex flex-col items-center gap-3 px-6 py-16 text-center">
          <PackageX className="h-8 w-8 text-subtle-foreground" />

          <p className="font-medium">No products match your filters</p>

          <p className="max-w-sm text-sm text-muted-foreground">
            Try clearing the search or filters, or add a new product to your catalogue.
          </p>

          <Button variant="outlineCrimson" onClick={openAdd}>
            <Plus className="h-4 w-4" /> Add Product
          </Button>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit product" : "Add product"}</DialogTitle>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label htmlFor="name">Product name</Label>

              <Input
                id="name"
                className="mt-1.5"
                value={form.name}
                onChange={(e) =>
                  setForm({
                    ...form,
                    name: e.target.value,
                  })
                }
              />
            </div>

            <div>
              <Label>Category</Label>

              <Select
                value={form.category}
                onValueChange={(v) =>
                  setForm({
                    ...form,
                    category: v,
                  })
                }
              >
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>

                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label>Supplier</Label>

              <Select
                value={form.supplier}
                onValueChange={(v) =>
                  setForm({
                    ...form,
                    supplier: v,
                  })
                }
              >
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>

                <SelectContent>
                  {suppliers.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="stock">Current stock</Label>

              <Input
                id="stock"
                type="number"
                className="mt-1.5"
                value={form.currentStock}
                onChange={(e) =>
                  setForm({
                    ...form,
                    currentStock: e.target.value,
                  })
                }
              />
            </div>

            <div>
              <Label htmlFor="reorder">Reorder level</Label>

              <Input
                id="reorder"
                type="number"
                className="mt-1.5"
                value={form.reorderLevel}
                onChange={(e) =>
                  setForm({
                    ...form,
                    reorderLevel: e.target.value,
                  })
                }
              />
            </div>

            <div className="sm:col-span-2">
              <Label htmlFor="price">Unit price (₹)</Label>

              <Input
                id="price"
                type="number"
                className="mt-1.5"
                value={form.unitPrice}
                onChange={(e) =>
                  setForm({
                    ...form,
                    unitPrice: e.target.value,
                  })
                }
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>

            <Button variant="crimson" onClick={save}>
              {editing ? "Save changes" : "Add product"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <UploadModal open={uploadOpen} onOpenChange={setUploadOpen} />
    </AppShell>
  );
}

function InventoryMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-background/70 px-3 py-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 text-sm font-semibold text-foreground">{value}</p>
    </div>
  );
}

function Filter({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly string[];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger>
        <SelectValue placeholder={label} />
      </SelectTrigger>

      <SelectContent>
        <SelectItem value="all">All {label.toLowerCase()}</SelectItem>

        {options.map((o) => (
          <SelectItem key={o} value={o} className="capitalize">
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
