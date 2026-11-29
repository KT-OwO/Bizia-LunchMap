export type RestaurantArea = "小倉駅" | "西小倉駅" | "旦過";

export type Restaurant = {
  id: string;
  name: string;
  area: RestaurantArea;
  address: string;
  category: "和食" | "洋食" | "麺" | "カフェ" | "多国籍";
  budgetMin: number | null;
  budgetMax: number | null;
  description: string;
  hours: string | null;
  checkedAt: string;
  website?: string;
  phone?: string;
  location: [latitude: number, longitude: number];
};

export type SearchFilters = { area: string; q: string; category: string; maxBudget: string; sort: string };
