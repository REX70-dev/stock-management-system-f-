import axios from "axios";

const getBaseUrl = () => {
  if (typeof window !== "undefined") {
    return import.meta.env["VITE_API_URL"] || "http://localhost:8001";
  }
  return process.env["VITE_API_URL"] || "http://127.0.0.1:8001";
};

const mlApi = axios.create({
  baseURL: getBaseUrl(),
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 10000,
});

// Let the browser create the multipart boundary for file uploads. The JSON
// API client sets application/json by default, which makes FastAPI report 422
// because it cannot find the uploaded `file` form field.
const uploadApi = axios.create({
  baseURL: getBaseUrl(),
  timeout: 0,
});

mlApi.interceptors.response.use(
  (response) => response,
  (error) => {
    console.error("[mlApi Error]", error.config?.url, error.message, error.response?.data);
    return Promise.reject(error);
  },
);

export interface Forecast {
  product_id: string;
  product_name: string;
  date: string;
  predicted_demand: number;
  range_low?: number;
  range_high?: number;
}

export interface ForecastTimelinePoint {
  date: string;
  product_id: string;
  product_name: string;
  actual_demand: number | null;
  predicted_demand: number;
  range_low: number;
  range_high: number;
  is_future: boolean;
}

export interface ForecastMetric {
  product_id: string;
  product_name: string;
  mae: number;
  rmse: number;
  mape: number;
  accuracy: number;
  selected_model?: string;
  model_mae?: Record<string, number> | string;
}

export interface RestockRecommendation {
  product_id: string;
  product_name: string;
  current_stock: number;
  reorder_level: number;
  safety_stock: number;
  supplier_lead_time_days: number;
  unit_price: number;
  lead_time_demand: number;
  predicted_7_day_demand: number;
  reorder_point: number;
  recommended_order: number;
  status: string;
}

export interface RestockOrder {
  id: number;
  product_id: string;
  product_name: string;
  quantity: number;
  status: string;
  created_at: string;
}

export interface RestockOrderCreate {
  product_id: string;
  product_name: string;
  quantity: number;
}

export interface BackendHealth {
  message: string;
  status: string;
  active_dataset: DatasetStatus;
}

export const getBackendHealth = async (): Promise<BackendHealth> => {
  const response = await mlApi.get<BackendHealth>("/");
  return response.data;
};

export const getForecast = async (productId?: string): Promise<Forecast[]> => {
  const response = await mlApi.get<Forecast[]>("/forecast", {
    params: productId ? { product_id: productId } : undefined,
  });
  return response.data;
};

export const getForecastTimeline = async (params?: {
  product_id?: string;
  year?: string;
  month?: string;
}): Promise<ForecastTimelinePoint[]> => {
  const response = await mlApi.get<ForecastTimelinePoint[]>("/forecast/timeline", { params });
  return response.data;
};

export const getForecastMetrics = async (): Promise<ForecastMetric[]> => {
  const response = await mlApi.get<ForecastMetric[]>("/metrics");
  return response.data;
};

export const getRestockRecommendations = async (): Promise<RestockRecommendation[]> => {
  const response = await mlApi.get<RestockRecommendation[]>("/restock");
  return response.data;
};

export const getRestockOrders = async (): Promise<RestockOrder[]> => {
  const response = await mlApi.get<RestockOrder[]>("/restock-orders");
  return response.data;
};

export const createRestockOrder = async (order: RestockOrderCreate): Promise<RestockOrder> => {
  const response = await mlApi.post<RestockOrder>("/restock-orders", order);
  return response.data;
};

export interface DatasetStatus {
  mode: "demo" | "user";
  store_name: string;
  num_products: number;
  date_range: string;
  is_demo: boolean;
  updated_at?: string;
}

export interface AppSettings {
  organization: string;
  admin_email: string;
  default_safety_stock_percent: number;
  default_supplier_lead_time_days: number;
  auto_generate_restock_orders: boolean;
  low_stock_email_alerts: boolean;
  updated_at?: string;
}

export const getAppSettings = async (): Promise<AppSettings> => {
  const response = await mlApi.get<AppSettings>("/api/settings");
  return response.data;
};

export const saveAppSettings = async (settings: AppSettings): Promise<AppSettings> => {
  const response = await mlApi.put<AppSettings>("/api/settings", settings);
  return response.data;
};

export interface UploadPreview {
  status: string;
  total_rows_estimate: number;
  columns: string[];
  date_format_guess?: "auto" | "iso" | "dayfirst" | "monthfirst";
  date_format_ambiguous?: boolean;
  detected_mapping: {
    date_col: string | null;
    product_col: string | null;
    quantity_col: string | null;
    price_col: string | null;
    category_col: string | null;
  };
  preview_rows: Record<string, unknown>[];
}

export interface IngestResponse {
  status: string;
  message: string;
  store_name: string;
  num_products: number;
  date_range: string;
  total_sales_rows: number;
  import_quality?: {
    input_rows: number;
    invalid_date_rows: number;
    invalid_product_rows: number;
    invalid_quantity_rows: number;
    net_zero_or_return_only_days_removed: number;
  };
}

export const getDatasetStatus = async (): Promise<DatasetStatus> => {
  const response = await mlApi.get<DatasetStatus>("/api/dataset/status");
  return response.data;
};

export const switchDataset = async (
  mode: "demo" | "user",
): Promise<{ status: string; dataset: DatasetStatus }> => {
  const response = await mlApi.post<{ status: string; dataset: DatasetStatus }>(
    "/api/dataset/switch",
    { mode },
  );
  return response.data;
};

export const resetToDemo = async (): Promise<{
  status: string;
  message: string;
  dataset: DatasetStatus;
}> => {
  const response = await mlApi.post<{
    status: string;
    message: string;
    dataset: DatasetStatus;
  }>("/api/dataset/reset-demo");
  return response.data;
};

export const previewCsvUpload = async (file: File): Promise<UploadPreview> => {
  const formData = new FormData();
  formData.append("file", file);
  const response = await uploadApi.post<UploadPreview>("/api/upload/preview", formData);
  return response.data;
};

export const processCsvUpload = async (
  file: File,
  mapping: {
    date_col: string;
    product_col: string;
    quantity_col: string;
    price_col?: string | undefined;
    store_name?: string | undefined;
    date_format?: "auto" | "dayfirst" | "monthfirst" | undefined;
  },
): Promise<IngestResponse> => {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("date_col", mapping.date_col);
  formData.append("product_col", mapping.product_col);
  formData.append("quantity_col", mapping.quantity_col);
  if (mapping.price_col) formData.append("price_col", mapping.price_col);
  if (mapping.store_name) formData.append("store_name", mapping.store_name);
  if (mapping.date_format) formData.append("date_format", mapping.date_format);

  const response = await uploadApi.post<IngestResponse>("/api/upload/process", formData);
  return response.data;
};
