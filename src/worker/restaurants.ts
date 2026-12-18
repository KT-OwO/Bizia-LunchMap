import type { D1Database } from "@cloudflare/workers-types";
import type { AdminRestaurant, BusinessDay, Catalog, DetailPage, PhotoGallery, PublishedReview, RestaurantDetailData, RestaurantInfo, RestaurantPage, RestaurantPosts, RestaurantSummary, ReviewPage } from "../features/restaurants/types";
import { BIZIA_LATITUDE, BIZIA_LONGITUDE, LATITUDE_METERS_SQUARED, LONGITUDE_METERS_SQUARED, WALK_METERS_PER_MINUTE, walkingMinutes } from "../features/restaurants/walking";
import { invalid, missing, rows } from "./http";

export const weekdayNames = ["日", "月", "火", "水", "木", "金", "土"];

type SummaryRow = Omit<RestaurantSummary, "location" | "walkingMinutes"> & { latitude: number; longitude: number };
const summaryFields = `r.id, r.name, a.name AS area, r.latitude, r.longitude,
  r.lunch_budget_min AS budgetMin, r.lunch_budget_max AS budgetMax,
  COALESCE((SELECT group_concat(c.name, ' / ') FROM restaurant_categories rc
    JOIN categories c ON c.id = rc.category_id WHERE rc.restaurant_id = r.id), '') AS category`;
const fromRestaurant = "FROM restaurants r JOIN areas a ON a.id = r.area_id";
const distanceSquaredSql = `((r.latitude - ?) * (r.latitude - ?) * ?
  + (r.longitude - ?) * (r.longitude - ?) * ?)`;
const distanceValues = [BIZIA_LATITUDE, BIZIA_LATITUDE, LATITUDE_METERS_SQUARED,
  BIZIA_LONGITUDE, BIZIA_LONGITUDE, LONGITUDE_METERS_SQUARED];

function toSummary({ latitude, longitude, ...item }: SummaryRow): RestaurantSummary {
  return { ...item, location: [latitude, longitude], walkingMinutes: walkingMinutes(latitude, longitude) };
}

export async function getCatalog(db: D1Database): Promise<Catalog> {
  const [areas, categories] = await db.batch([
    db.prepare(`SELECT id, name, center_latitude AS latitude, center_longitude AS longitude,
      default_radius_m AS radius FROM areas ORDER BY name, id`),
    db.prepare("SELECT id, name FROM categories ORDER BY display_order, id"),
  ]);
  return { areas: areas.results as Catalog["areas"], categories: categories.results as Catalog["categories"] };
}

export async function searchPublished(db: D1Database, params: URLSearchParams): Promise<RestaurantPage> {
  const pageSizeValue = Number(params.get("pageSize") ?? 20);
  const pageSize = Number.isInteger(pageSizeValue) && pageSizeValue >= 1 ? Math.min(100, pageSizeValue) : 20;
  const requestedPage = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  const conditions = ["r.status = 'published'"];
  const values: unknown[] = [];
  const area = params.get("area");
  const maxWalkMinutes = params.get("maxWalkMinutes");
  const query = params.get("q")?.trim();
  const category = params.get("category");
  const budget = params.get("maxBudget");

  if (maxWalkMinutes !== null) {
    const minutes = Number(maxWalkMinutes);
    if (!Number.isSafeInteger(minutes) || minutes < 1) throw invalid("徒歩分数の上限を正しく指定してください。");
    conditions.push(`${distanceSquaredSql} <= ?`);
    values.push(...distanceValues, (minutes * WALK_METERS_PER_MINUTE) ** 2);
  }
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

  const where = `WHERE ${conditions.join(" AND ")}`;
  const total = (await db.prepare(`SELECT COUNT(*) AS total ${fromRestaurant} ${where}`).bind(...values).first<{ total: number }>())?.total ?? 0;
  const page = Math.min(requestedPage, Math.max(1, Math.ceil(total / pageSize)));
  const sort = params.get("sort");
  let order = "r.name, r.id";
  if (sort === "budget") order = `r.lunch_budget_max IS NULL, r.lunch_budget_max, ${order}`;
  if (sort === "distance") {
    order = `${distanceSquaredSql}, ${order}`;
    values.push(...distanceValues);
  }
  const items = await rows<SummaryRow>(db, `SELECT ${summaryFields} ${fromRestaurant} ${where}
    ORDER BY ${order} LIMIT ? OFFSET ?`, ...values, pageSize, (page - 1) * pageSize);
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

function photoUrl(id: string) {
  return `/api/photos/${id}`;
}

const photoPageSize = 24;
const reviewPageSize = 10;

export async function getPublishedPhotos(db: D1Database, id: string, requestedPage = 1): Promise<PhotoGallery> {
  const found = await db.prepare(`SELECT (SELECT COUNT(*) FROM restaurant_photo_posts
    WHERE restaurant_id = r.id AND status = 'published') AS total FROM restaurants r WHERE r.id = ? AND r.status = 'published'`)
    .bind(id).first<{ total: number }>();
  if (!found) throw missing();
  const photoPage = Math.min(Math.max(1, Math.floor(requestedPage) || 1), Math.max(1, Math.ceil(found.total / photoPageSize)));
  const photoRows = await rows<{ id: string }>(db, `SELECT p.id FROM restaurant_photo_posts p JOIN restaurants r ON r.id = p.restaurant_id
    WHERE p.restaurant_id = ? AND p.status = 'published' AND r.status = 'published'
    ORDER BY p.created_at DESC, p.id LIMIT ? OFFSET ?`, id, photoPageSize, (photoPage - 1) * photoPageSize);
  return {
    photos: photoRows.map(({ id: photoId }) => ({ id: photoId, url: photoUrl(photoId) })),
    photoTotal: found.total, photoPage, photoPageSize,
  };
}

export async function getPublishedReviews(db: D1Database, id: string, requestedPage = 1): Promise<ReviewPage> {
  const found = await db.prepare(`SELECT (SELECT COUNT(*) FROM restaurant_reviews p
    WHERE p.restaurant_id = r.id AND p.status = 'published') AS total
    FROM restaurants r WHERE r.id = ? AND r.status = 'published'`).bind(id).first<{ total: number }>();
  if (!found) throw missing();
  const reviewPage = Math.min(Math.max(1, Math.floor(requestedPage) || 1), Math.max(1, Math.ceil(found.total / reviewPageSize)));
  const reviews = await rows<PublishedReview>(db, `SELECT p.id, p.body, p.created_at AS createdAt FROM restaurant_reviews p
    JOIN restaurants r ON r.id = p.restaurant_id WHERE p.restaurant_id = ? AND p.status = 'published' AND r.status = 'published'
    ORDER BY p.created_at DESC, p.id LIMIT ? OFFSET ?`, id, reviewPageSize, (reviewPage - 1) * reviewPageSize);
  return { reviews, reviewTotal: found.total, reviewPage, reviewPageSize };
}

// Cursor pages cover every published restaurant, independently of the map's search filters.
async function publishedPage<T extends { id: string }>(db: D1Database, params: URLSearchParams, fields: string, size: number) {
  const id = params.get("id");
  const records = await rows<T>(db, `SELECT ${fields} ${fromRestaurant}
    WHERE r.status = 'published' AND r.id ${id !== null ? "=" : ">"} ? ORDER BY r.id LIMIT ?`,
    id ?? params.get("after") ?? "", size + 1);
  if (id !== null && !records.length) throw missing();
  const next = records.length > size ? records[size - 1].id : null;
  return { items: records.slice(0, size), next };
}

export async function getPublishedDetails(db: D1Database, params: URLSearchParams): Promise<DetailPage<RestaurantInfo>> {
  type DetailRow = SummaryRow & {
    address: string; description: string | null; checkedAt: string; phone: string | null; website: string | null;
    openingHours: string | null; heroPhotoId: string | null; tagsJson: string;
  };
  const page = await publishedPage<DetailRow>(db, params, `${summaryFields}, r.address, r.description, r.phone, r.website_url AS website,
    r.checked_at AS checkedAt, r.opening_hours AS openingHours,
    (SELECT json_group_array(name) FROM (SELECT name FROM restaurant_tags WHERE restaurant_id = r.id
      ORDER BY display_order, name)) AS tagsJson,
    (SELECT p.id FROM restaurant_photo_posts p WHERE p.restaurant_id = r.id AND p.status = 'published'
      ORDER BY p.created_at ASC, p.id LIMIT 1) AS heroPhotoId`, 100);
  const items = page.items.map(({ address, description, checkedAt, phone, website, openingHours, heroPhotoId, tagsJson, ...summary }) => ({
    ...toSummary(summary), address, description: description ?? "", checkedAt, openingHours,
    phone: phone ?? undefined, website: website ?? undefined, tags: JSON.parse(tagsJson) as string[],
    heroPhotoUrl: heroPhotoId ? photoUrl(heroPhotoId) : null,
  }));
  return { items, next: page.next };
}

export async function getPublishedPosts(db: D1Database, params: URLSearchParams): Promise<DetailPage<RestaurantPosts>> {
  type PostRow = { id: string; photoTotal: number; reviewTotal: number; photoIds: string; reviewsJson: string };
  const page = await publishedPage<PostRow>(db, params, `r.id,
    (SELECT COUNT(*) FROM restaurant_photo_posts WHERE restaurant_id = r.id AND status = 'published') AS photoTotal,
    (SELECT json_group_array(id) FROM (SELECT id FROM restaurant_photo_posts
      WHERE restaurant_id = r.id AND status = 'published' ORDER BY created_at DESC, id LIMIT ${photoPageSize})) AS photoIds,
    (SELECT COUNT(*) FROM restaurant_reviews WHERE restaurant_id = r.id AND status = 'published') AS reviewTotal,
    (SELECT json_group_array(json_object('id', id, 'body', body, 'createdAt', created_at)) FROM (
      SELECT id, body, created_at FROM restaurant_reviews WHERE restaurant_id = r.id AND status = 'published'
      ORDER BY created_at DESC, id LIMIT ${reviewPageSize})) AS reviewsJson`, 20);
  const items = page.items.map(({ id, photoTotal, reviewTotal, photoIds, reviewsJson }) => ({
    id, photoTotal, photoPage: 1, photoPageSize, reviewTotal, reviewPage: 1, reviewPageSize,
    photos: (JSON.parse(photoIds) as string[]).map((id) => ({ id, url: photoUrl(id) })),
    reviews: JSON.parse(reviewsJson) as PublishedReview[],
  }));
  return { items, next: page.next };
}

export async function getPublishedRestaurant(db: D1Database, id: string): Promise<RestaurantDetailData> {
  const params = new URLSearchParams({ id });
  const [details, posts, days] = await Promise.all([
    getPublishedDetails(db, params), getPublishedPosts(db, params), getBusinessDays(db, id),
  ]);
  return { ...details.items[0], ...posts.items[0], hours: hoursText(days) };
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
