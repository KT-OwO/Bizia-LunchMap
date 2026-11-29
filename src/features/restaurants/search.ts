import type { Restaurant, SearchFilters } from "./types";

export function searchRestaurants(items: Restaurant[], filters: SearchFilters) {
  const maxBudget = filters.maxBudget ? Number(filters.maxBudget) : null;
  const query = filters.q.trim().toLocaleLowerCase("ja");
  const filtered = items.filter((item) => {
    if (filters.area && item.area !== filters.area) return false;
    if (filters.category && item.category !== filters.category) return false;
    if (query && !`${item.name} ${item.address} ${item.description}`.toLocaleLowerCase("ja").includes(query)) return false;
    if (maxBudget !== null && (item.budgetMax === null || item.budgetMax > maxBudget)) return false;
    return true;
  });
  return filtered.sort((a, b) => filters.sort === "budget" ? (a.budgetMax ?? Infinity) - (b.budgetMax ?? Infinity) : a.name.localeCompare(b.name, "ja"));
}

export function budgetLabel(item: Pick<Restaurant, "budgetMin" | "budgetMax">) {
  return item.budgetMin === null || item.budgetMax === null ? "予算未確認" : `¥${item.budgetMin.toLocaleString()}〜¥${item.budgetMax.toLocaleString()}`;
}
