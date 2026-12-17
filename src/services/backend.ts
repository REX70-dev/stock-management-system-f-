import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env["VITE_API_URL"] || "http://127.0.0.1:8001",
  timeout: 12000,
});

export type ApiProduct = {
  product_id: string;
  product_name: string;
  category?: string | undefined;
  supplier_name?: string | undefined;
  safety_stock?: number | undefined;
  supplier_lead_time_days?: number | undefined;
  current_stock: number;
  reorder_level: number;
  unit_price: number;
  units_sold?: number | undefined;
  trend?: number | undefined;
  monthly_sales?: number[] | undefined;
  forecast?: number[] | undefined;
};

export type ApiMovement = {
  id: number | string;
  product_id: string;
  product_name: string;
  type: "received" | "sold" | "adjustment";
  quantity: number;
  before: number;
  after: number;
  note: string;
  at: string;
};

export type ApiSettings = {
  default_safety_stock_percent: number;
  default_supplier_lead_time_days: number;
};

export const backend = {
  products: () => api.get<ApiProduct[]>("/products").then((r) => r.data),
  movements: () => api.get<ApiMovement[]>("/stock-movements").then((r) => r.data),
  status: () =>
    api.get<{ mode?: string; is_demo?: boolean }>("/api/dataset/status").then((r) => r.data),
  settings: () => api.get<ApiSettings>("/api/settings").then((r) => r.data),
  saveProduct: (product: ApiProduct) =>
    api.post<ApiProduct>("/products", product).then((r) => r.data),
  saveProducts: (products: ApiProduct[]) =>
    api.post("/products/bulk", products).then((r) => r.data),
  movement: (
    product_id: string,
    movement_type: ApiMovement["type"],
    quantity: number,
    note: string,
  ) =>
    api
      .post<ApiMovement & { product: ApiProduct }>("/stock-movements", {
        product_id,
        movement_type,
        quantity,
        note,
      })
      .then((r) => r.data),
};
