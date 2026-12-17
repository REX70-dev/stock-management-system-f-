export type StockStatus = "critical" | "restock" | "healthy";

export interface Product {
  id: string;
  name: string;
  sku: string;
  category: string;
  supplier: string;
  currentStock: number;
  reorderLevel: number;
  unitPrice: number;
  predictedDemand: number;
  unitsSold?: number;
  trend?: number;
  recommendedQty: number;
  leadTimeDays: number;
  safetyStock: number;
}

export interface ForecastPoint {
  label: string;
  actual: number | null;
  predicted: number | null;
  rangeLow: number | null;
  rangeHigh: number | null;
}

export const statusOf = (product: Product): StockStatus => {
  if (product.currentStock <= product.reorderLevel * 0.6) return "critical";
  if (product.currentStock <= product.reorderLevel) return "restock";
  return "healthy";
};

export const categories = ["Laptops", "Accessories", "Displays", "Audio", "Storage", "Furniture"];

export const suppliers = ["Nordic Distribution", "Kinetix Supply", "Vertex Imports", "Halden Works"];
