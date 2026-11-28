import { describe, expect, it } from "vitest";
import { restaurants } from "./mock-data";
import { searchRestaurants } from "./search";

const defaults = { area: "", q: "", category: "", maxBudget: "", sort: "name" };

describe("searchRestaurants", () => {
  it("複合条件で絞り込む", () => {
    const result = searchRestaurants(restaurants, { ...defaults, area: "博多駅", category: "和食" });
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((item) => item.area === "博多駅" && item.category === "和食")).toBe(true);
  });
  it("予算未確認の店を上限指定時に除外する", () => {
    const result = searchRestaurants(restaurants, { ...defaults, maxBudget: "1400" });
    expect(result.every((item) => item.budgetMax !== null && item.budgetMax <= 1400)).toBe(true);
  });
  it("該当なしを返せる", () => {
    expect(searchRestaurants(restaurants, { ...defaults, q: "存在しない店名" })).toEqual([]);
  });
});
