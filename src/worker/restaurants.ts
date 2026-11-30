import type { D1Database } from "@cloudflare/workers-types";
import type { AdminRestaurant, BusinessDay, Catalog, Nearby, PhotoGallery, RestaurantDetailData, RestaurantPage, RestaurantSummary } from "../features/restaurants/types";
import { invalid, missing, rows } from "./http";

export const weekdayNames = ["日", "月", "火", "水", "木", "金", "土"];

type SummaryRow = Omit<RestaurantSummary, "location"> & { latitude: number; longitude: number };
const summaryFields = `r.id, r.name, a.name AS area, r.latitude, r.longitude,
  r.lunch_budget_min AS budgetMin, r.lunch_budget_max AS budgetMax,
  COALESCE((SELECT group_concat(c.name, ' / ') FROM restaurant_categories rc
    JOIN categories c ON c.id = rc.category_id WHERE rc.restaurant_id = r.id), '') AS category`;
const fromRestaurant = "FROM restaurants r JOIN areas a ON a.id = r.area_id";

function toSummary({ latitude, longitude, ...item }: SummaryRow): RestaurantSummary {
  return { ...item, location: [latitude, longitude] };
}

export async function getCatalog(db: D1Database): Promise<Catalog> {
  const [areas, categories] = await db.batch([
    db.prepare(`SELECT id, name, center_latitude AS latitude, center_longitude AS longitude,
      default_radius_m AS radius FROM areas ORDER BY name, id`),
    db.prepare("SELECT id, name FROM categories ORDER BY display_order, id"),
  ]);
  return { areas: areas.results as Catalog["areas"], categories: categories.results as Catalog["categories"] };
}

export function parseNearby(value: Record<string, unknown>): Nearby {
  const { latitude, longitude, radius } = value;
  if (typeof latitude !== "number" || !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      typeof longitude !== "number" || !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
      typeof radius !== "number" || !Number.isInteger(radius) || radius < 100 || radius > 5000) {
    throw invalid("現在地または検索半径の指定が正しくありません。");
  }
  return { latitude, longitude, radius };
}

export async function searchPublished(db: D1Database, params: URLSearchParams, nearby?: Nearby): Promise<RestaurantPage> {
  const pageSizeValue = Number(params.get("pageSize") ?? 20);
  const pageSize = Number.isInteger(pageSizeValue) && pageSizeValue >= 1 ? Math.min(100, pageSizeValue) : 20;
  const requestedPage = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  const conditions = ["r.status = 'published'"];
  const values: unknown[] = [];
  const area = params.get("area");
  const query = params.get("q")?.trim();
  const category = params.get("category");
  const budget = params.get("maxBudget");

  if (area) {
    conditions.push("(a.id = ? OR a.name = ?)");
    values.push(area, area);
  }
  if (query) {
    if (query.length > 120) throw invalid("検索キーワードは120文字以内にしてください。");
    conditions.push(`(instr(lower(r.name || ' ' || r.address || ' ' || COALESCE(r.description, '')), lower(?)) > 0
      OR EXISTS (SELECT 1 FROM restaurant_tags t WHERE t.restaurant_id = r.id AND instr(lower(t.name), lower(?)) > 0))`);
    values.push(query, query);
  }
  if (category) {
    conditions.push(`EXISTS (SELECT 1 FROM restaurant_categories rc JOIN categories c ON c.id = rc.category_id
      WHERE rc.restaurant_id = r.id AND (c.id = ? OR c.name = ? OR (c.id = 'noodles' AND ? IN ('麺', '麺類'))))`);
    values.push(category, category, category);
  }
  if (budget) {
    if (!Number.isSafeInteger(Number(budget)) || Number(budget) < 0) throw invalid("予算上限の指定が正しくありません。");
    conditions.push("r.lunch_budget_max <= ?");
    values.push(Number(budget));
  }
  const bounds = params.get("bounds");
  if (bounds) {
    const parts = bounds.split(",");
    const [west, south, east, north] = parts.map(Number);
    if (parts.length !== 4 || parts.some((part) => !part.trim() || !Number.isFinite(Number(part))) ||
      west < -180 || east > 180 || south < -90 || north > 90 || west > east || south > north) {
      throw invalid("地図の表示範囲の指定が正しくありません。");
    }
    conditions.push("r.longitude BETWEEN ? AND ? AND r.latitude BETWEEN ? AND ?");
    values.push(west, east, south, north);
  }

  const sort = params.get("sort");
  let order = sort === "budget" ? "r.lunch_budget_max IS NULL, r.lunch_budget_max, r.name, r.id" : "r.name, r.id";
  const orderValues: unknown[] = [];
  if (nearby) {
    // Local tangent-plane distance is sufficient over the supported city-scale radius.
    const metersPerLatitude = 111_195;
    const metersPerLongitude = metersPerLatitude * Math.cos(nearby.latitude * Math.PI / 180);
    const distance = "((r.latitude - ?) * ? * (r.latitude - ?) * ? + (r.longitude - ?) * ? * (r.longitude - ?) * ?)";
    const coordinates = [nearby.latitude, metersPerLatitude, nearby.latitude, metersPerLatitude,
      nearby.longitude, metersPerLongitude, nearby.longitude, metersPerLongitude];
    conditions.push(`${distance} <= ?`);
    values.push(...coordinates, nearby.radius ** 2);
    if (sort === "distance") {
      order = `${distance}, r.name, r.id`;
      orderValues.push(...coordinates);
    }
  }
  const where = `WHERE ${conditions.join(" AND ")}`;
  const total = (await db.prepare(`SELECT COUNT(*) AS total ${fromRestaurant} ${where}`).bind(...values).first<{ total: number }>())?.total ?? 0;
  const page = Math.min(requestedPage, Math.max(1, Math.ceil(total / pageSize)));
  const items = await rows<SummaryRow>(db, `SELECT ${summaryFields} ${fromRestaurant} ${where}
    ORDER BY ${order} LIMIT ? OFFSET ?`, ...values, ...orderValues, pageSize, (page - 1) * pageSize);
  return { items: items.map(toSummary), total, page, pageSize };
}

type BusinessRow = { weekday: number; opens: number | null; closes: number; nextDay: number };

export async function getBusinessDays(db: D1Database, id: string): Promise<BusinessDay[]> {
  const records = await rows<BusinessRow>(db, `SELECT d.weekday, h.opens_minute AS opens, h.closes_minute AS closes,
    h.closes_next_day AS nextDay FROM business_days d LEFT JOIN business_hours h
    ON h.restaurant_id = d.restaurant_id AND h.weekday = d.weekday
    WHERE d.restaurant_id = ? ORDER BY d.weekday, h.opens_minute`, id);
  const days = new Map<number, BusinessDay>();
  for (const row of records) {
    const day = days.get(row.weekday) ?? { weekday: row.weekday, ranges: [] };
    if (row.opens !== null) day.ranges.push({ opens: row.opens, closes: row.closes, nextDay: Boolean(row.nextDay) });
    days.set(row.weekday, day);
  }
  return [...days.values()];
}

export function hoursText(days: BusinessDay[]) {
  if (!days.length) return null;
  const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
  return weekdayNames.map((name, weekday) => {
    const day = days.find((item) => item.weekday === weekday);
    const ranges = day?.ranges.map((range) => `${clock(range.opens)}〜${range.nextDay ? "翌" : ""}${clock(range.closes)}`);
    return `${name} ${ranges?.length ? ranges.join(" / ") : day ? "定休" : "未確認"}`;
  }).join("\n");
}

export async function getPublishedPhotos(db: D1Database, id: string, requestedPage = 1): Promise<PhotoGallery> {
  const photoPageSize = 24;
  const found = await db.prepare(`SELECT (SELECT COUNT(*) FROM restaurant_photo_posts
    WHERE restaurant_id = r.id AND status = 'published') AS total FROM restaurants r WHERE r.id = ? AND r.status = 'published'`)
    .bind(id).first<{ total: number }>();
  if (!found) throw missing();
  const photoPage = Math.min(Math.max(1, Math.floor(requestedPage) || 1), Math.max(1, Math.ceil(found.total / photoPageSize)));
  const photoRows = await rows<{ id: string }>(db, `SELECT p.id FROM restaurant_photo_posts p JOIN restaurants r ON r.id = p.restaurant_id
    WHERE p.restaurant_id = ? AND p.status = 'published' AND r.status = 'published'
    ORDER BY p.created_at DESC, p.id LIMIT ? OFFSET ?`, id, photoPageSize, (photoPage - 1) * photoPageSize);
  return {
    photos: photoRows.map(({ id: photoId }) => ({ id: photoId, url: `/api/photos/${photoId}` })),
    photoTotal: found.total, photoPage, photoPageSize,
  };
}

export async function getPublishedRestaurant(db: D1Database, id: string): Promise<RestaurantDetailData> {
  type DetailRow = SummaryRow & {
    address: string; description: string | null; checkedAt: string; phone: string | null; website: string | null;
    openingHours: string | null;
  };
  const record = await db.prepare(`SELECT ${summaryFields}, r.address, r.description, r.phone, r.website_url AS website,
    r.checked_at AS checkedAt, r.opening_hours AS openingHours
    ${fromRestaurant} WHERE r.id = ? AND r.status = 'published'`).bind(id).first<DetailRow>();
  if (!record) throw missing();

  const [days, rating, gallery, tags] = await Promise.all([
    getBusinessDays(db, id),
    db.prepare("SELECT AVG(score) AS average, COUNT(*) AS count FROM restaurant_ratings WHERE restaurant_id = ? AND visible = 1")
      .bind(id).first<RestaurantDetailData["rating"]>(),
    getPublishedPhotos(db, id),
    getRestaurantTags(db, id),
  ]);
  const { address, description, checkedAt, phone, website, openingHours, ...summary } = record;
  return {
    ...toSummary(summary), address, description: description ?? "", checkedAt, hours: hoursText(days),
    phone: phone ?? undefined, website: website ?? undefined, openingHours, tags,
    rating: rating ?? { average: null, count: 0 },
    ...gallery,
  };
}

export type AdminListItem = Pick<AdminRestaurant, "id" | "name" | "status" | "version">;

async function getRestaurantTags(db: D1Database, id: string) {
  const tags = await rows<{ name: string }>(db,
    "SELECT name FROM restaurant_tags WHERE restaurant_id = ? ORDER BY display_order, name", id);
  return tags.map(({ name }) => name);
}

export async function getAdminRestaurant(db: D1Database, id: string): Promise<AdminRestaurant> {
  const restaurant = await db.prepare(`SELECT id, version, name, status, area_id AS areaId, address, latitude,
    longitude, lunch_budget_min AS budgetMin, lunch_budget_max AS budgetMax, description, phone,
    website_url AS website, checked_at AS checkedAt, opening_hours AS openingHours FROM restaurants WHERE id = ?`)
    .bind(id).first<Omit<AdminRestaurant, "categoryIds" | "businessDays" | "tags">>();
  if (!restaurant) throw missing();
  const [categories, businessDays, tags] = await Promise.all([
    rows<{ id: string }>(db, "SELECT category_id AS id FROM restaurant_categories WHERE restaurant_id = ? ORDER BY category_id", id),
    getBusinessDays(db, id),
    getRestaurantTags(db, id),
  ]);
  return { ...restaurant, categoryIds: categories.map(({ id: categoryId }) => categoryId), businessDays, tags };
}
