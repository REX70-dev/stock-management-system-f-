import axios from "axios";
import type { Product } from "@/lib/mock-data";

const getBaseUrl = () => {
  if (typeof window !== "undefined") {
    return import.meta.env["VITE_API_URL"] || "http://localhost:8001";
  }
  return process.env["VITE_API_URL"] || "http://127.0.0.1:8001";
};

const inventoryApi = axios.create({
  baseURL: getBaseUrl(),
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 10000,
});

inventoryApi.interceptors.response.use(
  (response) => response,
  (error) => {
    console.error("[inventoryApi Error]", error.config?.url, error.message, error.response?.data);
    return Promise.reject(error);
  },
);

export interface SalesRecord {
  id: number | string;
  product: string;
  qty: number;
  value: string;
  when: string;
}

export interface InventoryProduct {
  product_id: string;
  product_name: string;
  current_stock: number;
  reorder_level: number;
  safety_stock: number;
  supplier_lead_time_days: number;
  unit_price: number;
  category?: string;
  supplier_name?: string;
  units_sold?: number;
  trend?: number;
  monthly_sales?: number[];
  forecast?: number[];
}

/**
 * Real inventory data from FastAPI ML backend
 */
export const getProducts = async (): Promise<InventoryProduct[]> => {
  const response = await inventoryApi.get<InventoryProduct[]>("/products");
  return response.data;
};

export const saveInventoryProduct = async (product: {
  product_id: string;
  product_name: string;
  category: string;
  supplier_name: string;
  current_stock: number;
  reorder_level: number;
  safety_stock: number;
  supplier_lead_time_days: number;
  unit_price: number;
  units_sold: number;
  trend: number;
  monthly_sales: number[];
  forecast: number[];
}): Promise<InventoryProduct> => {
  const response = await inventoryApi.post<InventoryProduct>("/products", product);
  return response.data;
};

export const removeInventoryProduct = async (productId: string): Promise<void> => {
  await inventoryApi.delete(`/products/${encodeURIComponent(productId)}`);
};

export const getSalesHistory = async (): Promise<SalesRecord[]> => {
  const response = await inventoryApi.get<SalesRecord[]>("/sales");
  return response.data;
};
