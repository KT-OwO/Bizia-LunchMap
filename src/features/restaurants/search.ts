import type { Restaurant, SearchFilters } from "./types";
import { distanceSquared, walkingMinutes } from "./walking";

export function searchRestaurants(items: Restaurant[], filters: SearchFilters) {
  const maxBudget = filters.maxBudget ? Number(filters.maxBudget) : null;
  const maxWalk = filters.maxWalkMinutes ? Number(filters.maxWalkMinutes) : null;
  const query = filters.q.trim().toLocaleLowerCase("ja");
  const filtered = items.filter((item) => {
    if (maxWalk !== null && walkingMinutes(...item.location) > maxWalk) return false;
    if (filters.category && item.category !== filters.category) return false;
    if (query && !`${item.name} ${item.address} ${item.description}`.toLocaleLowerCase("ja").includes(query)) return false;
    if (maxBudget !== null && (item.budgetMax === null || item.budgetMax > maxBudget)) return false;
    return true;
  });
  return filtered.sort((a, b) => {
    if (filters.sort === "budget") return (a.budgetMax ?? Infinity) - (b.budgetMax ?? Infinity);
    if (filters.sort === "distance") {
      const difference = distanceSquared(...a.location) - distanceSquared(...b.location);
      if (difference) return difference;
    }
    return a.name.localeCompare(b.name, "ja") || a.id.localeCompare(b.id);
  });
}

export function budgetLabel(item: Pick<Restaurant, "budgetMin" | "budgetMax">) {
  return item.budgetMin === null || item.budgetMax === null ? "予算未確認" : `¥${item.budgetMin.toLocaleString()}〜¥${item.budgetMax.toLocaleString()}`;
}
