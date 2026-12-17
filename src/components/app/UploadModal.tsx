import { useState, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  UploadCloud,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sparkles,
  ArrowRight,
  RefreshCw,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL, uploadTooLarge } from "@/lib/upload-limits";
import { previewCsvUpload, processCsvUpload, type UploadPreview } from "@/services/mlApi";

interface UploadModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

function uploadErrorMessage(error: unknown, fallback: string) {
  const response =
    error && typeof error === "object" && "response" in error
      ? (error as { response?: { data?: { detail?: unknown } } }).response
      : undefined;
  const detail = response?.data?.detail;
  if (typeof detail === "string") return detail;
  return error instanceof Error ? error.message : fallback;
}

export function UploadModal({ open, onOpenChange, onSuccess }: UploadModalProps) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [sourceFileName, setSourceFileName] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewData, setPreviewData] = useState<UploadPreview | null>(null);

  // Form mapping
  const [storeName, setStoreName] = useState("My POS Store");
  const [dateCol, setDateCol] = useState("");
  const [productCol, setProductCol] = useState("");
  const [quantityCol, setQuantityCol] = useState("");
  const [priceCol, setPriceCol] = useState("");
  const [dateFormat, setDateFormat] = useState<"auto" | "dayfirst" | "monthfirst" | "">("auto");

  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const resetState = () => {
    setFile(null);
    setSourceFileName("");
    setPreviewData(null);
    setDateCol("");
    setProductCol("");
    setQuantityCol("");
    setPriceCol("");
    setDateFormat("auto");
    setErrorMsg(null);
    setProcessing(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleFileSelect = async (selectedFile: File) => {
    if (uploadTooLarge(selectedFile)) {
      setErrorMsg(`This file exceeds the ${MAX_UPLOAD_LABEL} upload limit.`);
      return;
    }
    const extension = selectedFile.name.split(".").pop()?.toLowerCase();
    if (!extension || !["csv", "txt", "xlsx", "xls"].includes(extension)) {
      setErrorMsg("Choose a POS CSV (.csv) or Excel workbook (.xlsx or .xls).");
      return;
    }

    setErrorMsg(null);
    setLoadingPreview(true);

    try {
      let uploadFile = selectedFile;
      if (extension === "xlsx" || extension === "xls") {
        const XLSX = await import("xlsx");
        const workbook = XLSX.read(await selectedFile.arrayBuffer(), {
          type: "array",
          cellDates: true,
        });
        const firstSheetName = workbook.SheetNames[0];
        const firstSheet = firstSheetName ? workbook.Sheets[firstSheetName] : undefined;
        if (!firstSheet) {
          throw new Error("This Excel workbook does not contain a worksheet with data.");
        }

        const csv = XLSX.utils.sheet_to_csv(firstSheet);
        if (!csv.trim()) {
          throw new Error("The first worksheet is empty. Add POS data and try again.");
        }
        const csvName = selectedFile.name.replace(/\.(xlsx|xls)$/i, ".csv");
        uploadFile = new File([csv], csvName, { type: "text/csv;charset=utf-8" });
        if (uploadFile.size > MAX_UPLOAD_BYTES) {
          throw new Error(`The converted worksheet exceeds the ${MAX_UPLOAD_LABEL} upload limit.`);
        }
      }

      setFile(uploadFile);
      setSourceFileName(selectedFile.name);
      const preview = await previewCsvUpload(uploadFile);
      setPreviewData(preview);
      setDateFormat(
        preview.date_format_ambiguous
          ? ""
          : preview.date_format_guess === "dayfirst" || preview.date_format_guess === "monthfirst"
            ? preview.date_format_guess
            : "auto",
      );

      // Auto-set mapped columns from detection
      if (preview.detected_mapping.date_col) setDateCol(preview.detected_mapping.date_col);
      else if (preview.columns.length > 0) setDateCol(preview.columns[0] || "");

      if (preview.detected_mapping.product_col) setProductCol(preview.detected_mapping.product_col);
      else if (preview.columns.length > 1) setProductCol(preview.columns[1] || "");

      if (preview.detected_mapping.quantity_col)
        setQuantityCol(preview.detected_mapping.quantity_col);
      else if (preview.columns.length > 2) setQuantityCol(preview.columns[2] || "");

      if (preview.detected_mapping.price_col) setPriceCol(preview.detected_mapping.price_col);
      else setPriceCol("");
    } catch (err: unknown) {
      console.error(err);
      setFile(null);
      setSourceFileName("");
      setErrorMsg(
        uploadErrorMessage(err, "Could not read this file. Verify the POS data and try again."),
      );
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleSubmit = async () => {
    if (!file) return;
    if (!dateCol || !productCol || !quantityCol) {
      setErrorMsg("Please map Date, Product, and Quantity columns.");
      return;
    }
    if (previewData?.date_format_ambiguous && !dateFormat) {
      setErrorMsg("Choose whether dates such as 03/04/2025 mean day-first or month-first.");
      return;
    }

    setProcessing(true);
    setErrorMsg(null);

    try {
      const res = await processCsvUpload(file, {
        date_col: dateCol,
        product_col: productCol,
        quantity_col: quantityCol,
        price_col: priceCol || undefined,
        date_format: dateFormat || "auto",
        store_name: storeName.trim() || "My POS Store",
      });

      const quality = res.import_quality;
      const skippedRows = quality
        ? quality.invalid_date_rows + quality.invalid_product_rows + quality.invalid_quantity_rows
        : 0;
      toast.success("POS Data Ingested & Models Retrained!", {
        description: `Imported ${res.num_products} products (${res.date_range}).${skippedRows ? ` Skipped ${skippedRows} invalid rows.` : ""}`,
      });

      // Refresh all queries so charts, tables, dropdowns update immediately
      await queryClient.invalidateQueries();

      onOpenChange(false);
      resetState();
      onSuccess?.();
    } catch (err: unknown) {
      console.error(err);
      setErrorMsg(
        uploadErrorMessage(err, "Failed to process and train models. Please check columns."),
      );
    } finally {
      setProcessing(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(val) => {
        if (!processing) {
          onOpenChange(val);
          if (!val) resetState();
        }
      }}
    >
      <DialogContent className="!bg-white !text-gray-900 max-w-3xl max-h-[90vh] overflow-y-auto border-gray-300 shadow-2xl">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-xl">Import POS Data (Excel or CSV)</DialogTitle>
              <DialogDescription className="text-gray-700">
                Upload POS exports from Square, Shopify, Toast, Clover, or a custom system.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {errorMsg && (
          <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* STEP 1: UPLOAD DROPZONE */}
        {!previewData && (
          <div className="py-4">
            <input
              ref={fileInputRef}
              id="pos-upload-file"
              type="file"
              accept=".csv,.txt,.xlsx,.xls,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              aria-label="Choose a POS CSV or Excel file"
              className="mx-auto mt-4 block w-full max-w-md cursor-pointer rounded-lg border border-gray-400 bg-white px-3 py-2 text-sm text-gray-900 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-gray-900 file:px-3 file:py-2 file:text-xs file:font-medium file:text-white"
              onChange={(e) => {
                if (e.target.files?.[0]) handleFileSelect(e.target.files[0]);
                e.currentTarget.value = "";
              }}
            />

            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files?.[0]) handleFileSelect(e.dataTransfer.files[0]);
              }}
              className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-400 bg-white p-10 text-center text-gray-900 transition-all hover:border-gray-600 hover:bg-white"
            >
              {loadingPreview ? (
                <div className="flex flex-col items-center gap-3">
                  <Loader2 className="h-10 w-10 animate-spin text-primary" />
                  <p className="text-sm font-medium">Reading spreadsheet columns & data types...</p>
                </div>
              ) : (
                <>
                  <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <UploadCloud className="h-7 w-7" />
                  </div>
                  <h4 className="text-base font-semibold">Drop your POS Excel or CSV file here</h4>
                  <p className="mt-2 text-xs text-gray-700">
                    Choose a file above or drop it here. Your browser opens the file picker and
                    shows the selected filename. Maximum file size: {MAX_UPLOAD_LABEL}.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs text-gray-700">
                    <span className="rounded-md border border-gray-300 bg-white px-2 py-1">
                      Receipt Line Items
                    </span>
                    <span className="rounded-md border border-gray-300 bg-white px-2 py-1">
                      Daily POS Summaries
                    </span>
                    <span className="rounded-md border border-gray-300 bg-white px-2 py-1">
                      Auto Calendar Resampling
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* STEP 2: COLUMN MAPPING & PREVIEW */}
        {previewData && (
          <div className="space-y-6 py-2">
            <div className="flex items-center justify-between rounded-xl border border-border bg-card p-3">
              <div className="flex items-center gap-3">
                <FileSpreadsheet className="h-6 w-6 text-primary" />
                <div>
                  <p className="text-sm font-medium">{sourceFileName || file?.name}</p>
                  <p className="text-xs text-muted-foreground">
                    ~{previewData.total_rows_estimate} rows detected · {previewData.columns.length}{" "}
                    columns
                  </p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={resetState}
                disabled={processing}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Change File
              </Button>
            </div>

            {/* Store Name */}
            <div className="grid gap-2">
              <Label htmlFor="store-name">Store Name / Label</Label>
              <Input
                id="store-name"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="e.g. My Cafe & Retail Store"
                disabled={processing}
              />
            </div>

            {/* Column Mapping Grid */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="date-format">
                  Date format{" "}
                  {previewData.date_format_ambiguous && <span className="text-destructive">*</span>}
                </Label>
                <select
                  id="date-format"
                  value={dateFormat}
                  onChange={(e) =>
                    setDateFormat(e.target.value as "auto" | "dayfirst" | "monthfirst" | "")
                  }
                  disabled={processing}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  <option value="auto" disabled={Boolean(previewData.date_format_ambiguous)}>
                    Auto-detect
                  </option>
                  {previewData.date_format_ambiguous && (
                    <option value="">-- Choose date order --</option>
                  )}
                  <option value="dayfirst">Day first (DD/MM/YYYY)</option>
                  <option value="monthfirst">Month first (MM/DD/YYYY)</option>
                </select>
                <p className="text-xs text-muted-foreground">
                  {previewData.date_format_ambiguous
                    ? "Dates like 03/04/2025 can mean two different days; choose the order used in this file."
                    : "Choose day-first or month-first if the dates in this file use that format."}
                </p>
              </div>
              <div>
                <Label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Date Column <span className="text-destructive">*</span>
                </Label>
                <select
                  value={dateCol}
                  onChange={(e) => setDateCol(e.target.value)}
                  disabled={processing}
                  className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  <option value="">-- Select Column --</option>
                  {previewData.columns.map((c) => (
                    <option key={c} value={c}>
                      {c} {c === previewData.detected_mapping.date_col ? "✓ (Auto-detected)" : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Product / Item Name <span className="text-destructive">*</span>
                </Label>
                <select
                  value={productCol}
                  onChange={(e) => setProductCol(e.target.value)}
                  disabled={processing}
                  className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  <option value="">-- Select Column --</option>
                  {previewData.columns.map((c) => (
                    <option key={c} value={c}>
                      {c}{" "}
                      {c === previewData.detected_mapping.product_col ? "✓ (Auto-detected)" : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Quantity Sold <span className="text-destructive">*</span>
                </Label>
                <select
                  value={quantityCol}
                  onChange={(e) => setQuantityCol(e.target.value)}
                  disabled={processing}
                  className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  <option value="">-- Select Column --</option>
                  {previewData.columns.map((c) => (
                    <option key={c} value={c}>
                      {c}{" "}
                      {c === previewData.detected_mapping.quantity_col ? "✓ (Auto-detected)" : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Unit Price / Total (Optional)
                </Label>
                <select
                  value={priceCol}
                  onChange={(e) => setPriceCol(e.target.value)}
                  disabled={processing}
                  className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  <option value="">-- None (Use standard catalog prices) --</option>
                  {previewData.columns.map((c) => (
                    <option key={c} value={c}>
                      {c} {c === previewData.detected_mapping.price_col ? "✓ (Auto-detected)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* PREVIEW TABLE */}
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Raw Data Preview (First 5 Rows)
              </p>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/50 text-muted-foreground">
                    <tr>
                      {previewData.columns.slice(0, 6).map((col) => (
                        <th key={col} className="px-3 py-2 font-medium">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {previewData.preview_rows.map((row, i) => (
                      <tr key={i} className="hover:bg-muted/30">
                        {previewData.columns.slice(0, 6).map((col) => (
                          <td key={col} className="px-3 py-2 truncate max-w-[150px]">
                            {String(row[col] ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* PROCESSING PROGRESS OR ACTION BUTTONS */}
            <div className="flex flex-col gap-3 pt-2">
              {processing ? (
                <div className="flex items-center justify-center gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4 text-primary">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <div className="text-sm">
                    <p className="font-semibold">
                      Processing & Retraining Machine Learning Models...
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Aggregating receipts, filling calendar zero-sales gaps, and computing 30-day
                      forecasts.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-end gap-3">
                  <Button variant="outline" onClick={() => onOpenChange(false)}>
                    Cancel
                  </Button>
                  <Button onClick={handleSubmit} className="gap-2">
                    <Sparkles className="h-4 w-4" />
                    Process & Retrain ML
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
