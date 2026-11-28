export type Restaurant = {
  id: string;
  name: string;
  area: "博多駅" | "祇園" | "中洲川端";
  address: string;
  category: "和食" | "洋食" | "麺" | "カフェ" | "多国籍";
  budgetMin: number | null;
  budgetMax: number | null;
  description: string;
  hours: string | null;
  checkedAt: string;
  website?: string;
  phone?: string;
  x: number;
  y: number;
};

export type SearchFilters = { area: string; q: string; category: string; maxBudget: string; sort: string };
