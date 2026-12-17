export type RestaurantArea = "小倉駅" | "西小倉駅" | "旦過";

export type Restaurant = {
  id: string;
  name: string;
  area: string;
  address: string;
  category: string;
  budgetMin: number | null;
  budgetMax: number | null;
  description: string;
  hours: string | null;
  checkedAt: string;
  website?: string;
  phone?: string;
  location: [latitude: number, longitude: number];
};

export type RestaurantSummary = Pick<Restaurant, "id" | "name" | "area" | "category" | "budgetMin" | "budgetMax" | "location"> & {
  walkingMinutes: number;
};
export type RestaurantPage = { items: RestaurantSummary[]; total: number; page: number; pageSize: number };
export type PublishedPhoto = { id: string; url: string };
export type PhotoGallery = { photos: PublishedPhoto[]; photoTotal: number; photoPage: number; photoPageSize: number };
export const REVIEW_MAX_LENGTH = 1000;
export type PublishedReview = { id: string; body: string; createdAt: string };
export type ReviewPage = { reviews: PublishedReview[]; reviewTotal: number; reviewPage: number; reviewPageSize: number };
export type RestaurantDetailData = Restaurant & {
  walkingMinutes: number;
  openingHours: string | null;
  heroPhotoUrl: string | null;
  tags: string[];
} & PhotoGallery & ReviewPage;

export type SearchFilters = { maxWalkMinutes: string; q: string; category: string; maxBudget: string; sort: string };
export type Bounds = [west: number, south: number, east: number, north: number];

export type BusinessDay = {
  weekday: number;
  ranges: { opens: number; closes: number; nextDay: boolean }[];
};
export type RestaurantInput = {
  name: string | null;
  areaId: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  budgetMin: number | null;
  budgetMax: number | null;
  description: string | null;
  phone: string | null;
  website: string | null;
  checkedAt: string | null;
  status: "draft" | "published" | "archived";
  categoryIds: string[];
  businessDays: BusinessDay[];
  openingHours: string | null;
  tags: string[];
};
export type AdminRestaurant = RestaurantInput & { id: string; version: number };
export type Catalog = {
  areas: { id: string; name: string; latitude: number; longitude: number; radius: number }[];
  categories: { id: string; name: string }[];
};
