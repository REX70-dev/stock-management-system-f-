import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  getAppSettings,
  getDatasetStatus,
  resetToDemo,
  saveAppSettings,
  switchDataset,
} from "@/services/mlApi";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — StockAI" },
      {
        name: "description",
        content:
          "Configure forecasting defaults, safety stock policy and low-stock alerting for StockAI.",
      },
      { property: "og:title", content: "Settings — StockAI" },
      {
        property: "og:description",
        content: "Workspace, forecasting and alert preferences.",
      },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const queryClient = useQueryClient();
  const datasetQ = useQuery({ queryKey: ["dataset-status"], queryFn: getDatasetStatus });
  const settingsQ = useQuery({ queryKey: ["app-settings"], queryFn: getAppSettings });
  const [datasetBusy, setDatasetBusy] = useState(false);
  const [form, setForm] = useState(() => {
    try {
      const saved = localStorage.getItem("stockpilot.preferences");
      return saved
        ? ({ ...defaultPreferences, ...JSON.parse(saved) } as typeof defaultPreferences)
        : defaultPreferences;
    } catch {
      return defaultPreferences;
    }
  });

  useEffect(() => {
    const saved = settingsQ.data;
    if (!saved) return;
    setForm({
      organization: saved.organization,
      email: saved.admin_email,
      safetyStock: String(saved.default_safety_stock_percent),
      leadTime: String(saved.default_supplier_lead_time_days),
      autoRestock: saved.auto_generate_restock_orders,
      lowStockAlerts: saved.low_stock_email_alerts,
    });
  }, [settingsQ.data]);

  const savePreferences = async () => {
    const safetyStock = Number(form.safetyStock);
    const leadTime = Number(form.leadTime);
    if (
      !form.organization.trim() ||
      !form.email.trim() ||
      !Number.isFinite(safetyStock) ||
      safetyStock < 0 ||
      safetyStock > 500 ||
      !Number.isInteger(leadTime) ||
      leadTime < 1 ||
      leadTime > 365
    ) {
      toast.error("Check the workspace fields and forecasting limits");
      return;
    }
    try {
      const saved = await saveAppSettings({
        organization: form.organization.trim(),
        admin_email: form.email.trim(),
        default_safety_stock_percent: safetyStock,
        default_supplier_lead_time_days: leadTime,
        auto_generate_restock_orders: form.autoRestock,
        low_stock_email_alerts: form.lowStockAlerts,
      });
      queryClient.setQueryData(["app-settings"], saved);
      localStorage.setItem("stockpilot.preferences", JSON.stringify(form));
      toast.success("Settings saved to the backend");
    } catch (error) {
      console.error(error);
      toast.error("Settings could not be saved", {
        description: "Check that the FastAPI server is running.",
      });
    }
  };
  const changeDataset = async (mode: "demo" | "user") => {
    setDatasetBusy(true);
    try {
      await switchDataset(mode);
      await queryClient.invalidateQueries();
      toast.success(`Switched to ${mode === "demo" ? "demo" : "uploaded"} dataset`);
    } catch (error) {
      console.error(error);
      toast.error("Dataset could not be changed", {
        description: "Check the backend and uploaded dataset.",
      });
    } finally {
      setDatasetBusy(false);
    }
  };
  const resetDataset = async () => {
    setDatasetBusy(true);
    try {
      await resetToDemo();
      await queryClient.invalidateQueries();
      toast.success("Demo dataset restored");
    } catch (error) {
      console.error(error);
      toast.error("Demo dataset could not be restored");
    } finally {
      setDatasetBusy(false);
    }
  };

  return (
    <AppShell title="Settings" subtitle="Workspace, forecasting and alerting preferences.">
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="panel p-6">
          <h2 className="text-lg font-semibold">Workspace</h2>
          <div className="mt-5 grid gap-4">
            <div>
              <Label htmlFor="org">Organisation</Label>
              <Input
                id="org"
                className="mt-1.5"
                value={form.organization}
                onChange={(e) => setForm({ ...form, organization: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="email">Admin email</Label>
              <Input
                id="email"
                className="mt-1.5"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
          </div>
        </section>

        <section className="panel p-6">
          <h2 className="text-lg font-semibold">Forecasting</h2>
          <div className="mt-5 grid gap-4">
            <div>
              <Label htmlFor="safety">Default safety stock (%)</Label>
              <Input
                id="safety"
                type="number"
                min="0"
                className="mt-1.5"
                value={form.safetyStock}
                onChange={(e) => setForm({ ...form, safetyStock: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="lead">Default supplier lead time (days)</Label>
              <Input
                id="lead"
                type="number"
                min="1"
                className="mt-1.5"
                value={form.leadTime}
                onChange={(e) => setForm({ ...form, leadTime: e.target.value })}
              />
            </div>
            <Row
              label="Auto-generate restock orders"
              checked={form.autoRestock}
              onCheckedChange={(checked) => setForm({ ...form, autoRestock: checked })}
            />
            <Row
              label="Low-stock email alerts"
              checked={form.lowStockAlerts}
              onCheckedChange={(checked) => setForm({ ...form, lowStockAlerts: checked })}
            />
          </div>
        </section>
      </div>

      <section className="panel mt-6 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">Active dataset</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {datasetQ.data?.store_name ??
                (datasetQ.isLoading ? "Loading dataset status…" : "Dataset status unavailable")}
            </p>
            {datasetQ.data && (
              <p className="mt-1 text-xs text-subtle-foreground">
                {datasetQ.data.num_products} products · {datasetQ.data.date_range} ·{" "}
                {datasetQ.data.mode === "demo" ? "Demo" : "Uploaded"}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={datasetBusy || datasetQ.data?.mode === "demo"}
              onClick={() => void changeDataset("demo")}
            >
              Use demo data
            </Button>
            <Button
              variant="outline"
              disabled={
                datasetBusy || datasetQ.data?.mode === "user" || !datasetQ.data?.num_products
              }
              onClick={() => void changeDataset("user")}
            >
              Use uploaded data
            </Button>
            <Button variant="outline" disabled={datasetBusy} onClick={() => void resetDataset()}>
              Reset demo
            </Button>
          </div>
        </div>
      </section>

      <div className="mt-6">
        <Button variant="crimson" onClick={savePreferences}>
          Save changes
        </Button>
      </div>
    </AppShell>
  );
}

const defaultPreferences = {
  organization: "StockAI Retail Pvt Ltd",
  email: "admin@stockai.io",
  safetyStock: "40",
  leadTime: "5",
  autoRestock: false,
  lowStockAlerts: true,
};

function Row({
  label,
  checked,
  onCheckedChange,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-border bg-secondary/50 px-4 py-3">
      <span className="text-sm">{label}</span>
      <Switch checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}
