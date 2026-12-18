import { describe, expect, it } from "vitest";
import { restaurants } from "./mock-data";
import { searchRestaurants } from "./search";
import { BIZIA_LATITUDE, BIZIA_LONGITUDE, walkingMinutes } from "./walking";

const defaults = { maxWalkMinutes: "", q: "", category: "", maxBudget: "", sort: "name" };

describe("searchRestaurants", () => {
  it("徒歩分数が同じでもBIZIAからの距離が近い順に並べる", () => {
    const result = searchRestaurants([
      { ...restaurants[0], name: "A", location: [BIZIA_LATITUDE + 0.0005, BIZIA_LONGITUDE] },
      { ...restaurants[1], name: "B", location: [BIZIA_LATITUDE, BIZIA_LONGITUDE + 0.0002] },
    ], { ...defaults, sort: "distance" });
    expect(result.map((item) => item.name)).toEqual(["B", "A"]);
  });
  it("複合条件で絞り込む", () => {
    const result = searchRestaurants(restaurants, { ...defaults, maxWalkMinutes: "10", category: "和食" });
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((item) => walkingMinutes(...item.location) <= 10 && item.category === "和食")).toBe(true);
  });
  it("予算未確認の店を上限指定時に除外する", () => {
    const result = searchRestaurants(restaurants, { ...defaults, maxBudget: "1400" });
    expect(result.every((item) => item.budgetMax !== null && item.budgetMax <= 1400)).toBe(true);
  });
  it("該当なしを返せる", () => {
    expect(searchRestaurants(restaurants, { ...defaults, q: "存在しない店名" })).toEqual([]);
  });
});
