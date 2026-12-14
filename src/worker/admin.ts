import { createRemoteJWKSet, jwtVerify } from "jose";
import type { D1Database } from "@cloudflare/workers-types";
import type { BusinessDay, RestaurantInput } from "../features/restaurants/types";
import { LATITUDE_METERS_SQUARED, LONGITUDE_METERS_SQUARED } from "../features/restaurants/walking";
import districtJson from "../features/restaurants/kokurakita.geojson?raw";
import { HttpError, invalid, isRecord, rows, type Env } from "./http";
import { getAdminRestaurant, type AdminListItem } from "./restaurants";

const keysByIssuer = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

async function matchesLocalSecret(request: Request, url: URL, secret?: string) {
  if (!secret || secret.length < 24 || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return false;
  const provided = request.headers.get("Authorization");
  if (!provided?.startsWith("Bearer ")) return false;
  const hash = async (text: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  const [actual, expected] = await Promise.all([hash(provided.slice(7)), hash(secret)]);
  return actual.reduce((result, byte, index) => result | (byte ^ expected[index]), 0) === 0;
}

export async function requireAdmin(request: Request, url: URL, env: Env) {
  if (await matchesLocalSecret(request, url, env.ADMIN_DEV_TOKEN)) return;
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  const issuer = env.ACCESS_TEAM_DOMAIN?.replace(/\/$/, "");
  if (!token || !issuer || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) || !env.ACCESS_AUDIENCE) {
    throw new HttpError(401, "unauthorized", "管理者認証が必要です。");
  }

  let keys = keysByIssuer.get(issuer);
  if (!keys) {
    keys = createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuer));
    keysByIssuer.set(issuer, keys);
  }
  let subject: string | undefined;
  try {
    const { payload } = await jwtVerify(token, keys, { issuer, audience: env.ACCESS_AUDIENCE, algorithms: ["RS256"], requiredClaims: ["exp", "sub"] });
    subject = payload.sub;
  } catch {
    throw new HttpError(401, "unauthorized", "管理者認証を確認できません。");
  }
  if (!subject || !await env.my_app_db.prepare(`SELECT 1 FROM admin_users
      WHERE provider = 'cloudflare-access' AND provider_user_id = ? AND enabled = 1`).bind(subject).first()) {
    throw new HttpError(403, "forbidden", "管理者として許可されていません。");
  }
}

const district = JSON.parse(districtJson) as { features: { geometry: { coordinates: number[][][][] } }[] };

function insideRing(longitude: number, latitude: number, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x, y] = ring[i];
    const [previousX, previousY] = ring[j];
    if ((y > latitude) !== (previousY > latitude) &&
        longitude < (previousX - x) * (latitude - y) / (previousY - y) + x) inside = !inside;
  }
  return inside;
}

function insideDistrict(latitude: number, longitude: number) {
  return district.features.some(({ geometry }) => geometry.coordinates.some(([ring, ...holes]) =>
    insideRing(longitude, latitude, ring) && !holes.some((hole) => insideRing(longitude, latitude, hole))));
}

export async function lookupAddress(value: unknown) {
  const address = typeof value === "string" ? value.trim() : "";
  if (!address || address.length > 240) throw invalid("住所を240文字以内で入力してください。");

  const url = new URL("https://msearch.gsi.go.jp/address-search/AddressSearch");
  url.searchParams.set("q", address.includes("小倉北区") ? address : `福岡県北九州市小倉北区${address}`);
  let data: unknown;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    if (!response.ok) throw new Error();
    data = await response.json();
    if (!Array.isArray(data)) throw new Error();
  } catch {
    throw new HttpError(502, "address_lookup_failed", "住所検索に失敗しました。再試行するか、緯度・経度を手入力してください。");
  }

  const candidates: { label: string; latitude: number; longitude: number }[] = [];
  for (const feature of data) {
    if (!isRecord(feature) || !isRecord(feature.geometry) || !isRecord(feature.properties)) continue;
    const { coordinates, type } = feature.geometry;
    const label = feature.properties.title;
    if (type !== "Point" || !Array.isArray(coordinates) || typeof label !== "string" || !label.includes("小倉北区")) continue;
    const [longitude, latitude] = coordinates;
    if (typeof latitude !== "number" || typeof longitude !== "number" || !insideDistrict(latitude, longitude)) continue;
    if (candidates.some((candidate) => candidate.latitude === latitude && candidate.longitude === longitude)) continue;
    candidates.push({ label, latitude, longitude });
    if (candidates.length === 8) break;
  }
  return candidates;
}

function validInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function readBusinessDays(value: unknown) {
  if (!Array.isArray(value) || value.length > 7) return null;
  const days: BusinessDay[] = [];
  for (const day of value) {
    if (!isRecord(day) || !validInteger(day.weekday, 0, 6) || !Array.isArray(day.ranges) || day.ranges.length > 6) return null;
    if (days.some(({ weekday }) => weekday === day.weekday)) return null;
    const ranges: BusinessDay["ranges"] = [];
    for (const range of day.ranges) {
      if (!isRecord(range) || !validInteger(range.opens, 0, 1439) || !validInteger(range.closes, 0, 1439) ||
          typeof range.nextDay !== "boolean") return null;
      const duration = range.closes + (range.nextDay ? 1440 : 0) - range.opens;
      if (duration < 1 || duration > 1440) return null;
      ranges.push({ opens: range.opens, closes: range.closes, nextDay: range.nextDay });
    }
    days.push({ weekday: day.weekday, ranges });
  }
  const week = 7 * 1440;
  const intervals = days.flatMap(({ weekday, ranges }) => ranges.map((range) => ({
    start: weekday * 1440 + range.opens,
    end: weekday * 1440 + range.closes + (range.nextDay ? 1440 : 0),
  }))).sort((a, b) => a.start - b.start);
  if (intervals.some(({ end }, index) => end > (intervals[index + 1]?.start ?? intervals[0].start + week))) return null;
  return days;
}

type ValidatedRestaurant = Omit<RestaurantInput, "openingHours" | "businessDays" | "tags"> &
  Partial<Pick<RestaurantInput, "openingHours" | "businessDays" | "tags">>;

async function validateRestaurant(db: D1Database, body: Record<string, unknown>): Promise<ValidatedRestaurant> {
  const errors: Record<string, string> = {};
  function optionalText(key: string, limit: number) {
    const value = body[key];
    if (value == null) return null;
    if (typeof value !== "string" || value.trim().length > limit) {
      errors[key] = `${limit}文字以内で入力してください。`;
      return null;
    }
    return value.trim() || null;
  }
  function optionalNumber(key: string, min: number, max: number, integer = false) {
    const value = body[key];
    if (value == null) return null;
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
      errors[key] = "指定された範囲の数値を入力してください。";
      return null;
    }
    return value;
  }

  const name = optionalText("name", 120);
  let areaId = optionalText("areaId", 80);
  const address = optionalText("address", 240);
  const description = optionalText("description", 3000);
  const phone = optionalText("phone", 40);
  const website = optionalText("website", 500);
  const openingHours = Object.hasOwn(body, "openingHours") ? optionalText("openingHours", 240) : undefined;
  const checkedAt = optionalText("checkedAt", 10);
  const latitude = optionalNumber("latitude", -90, 90);
  const longitude = optionalNumber("longitude", -180, 180);
  const budgetMin = optionalNumber("budgetMin", 0, 1_000_000, true);
  const budgetMax = optionalNumber("budgetMax", 0, 1_000_000, true);
  const status = body.status;
  if (status !== "draft" && status !== "published" && status !== "archived") {
    throw invalid("公開状態を選択してください。", { status: "公開状態を選択してください。" });
  }
  if (checkedAt) {
    const date = new Date(checkedAt);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(checkedAt) || !Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== checkedAt) {
      errors.checkedAt = "正しい日付を入力してください。";
    }
  }
  if (website) {
    const url = URL.canParse(website) ? new URL(website) : null;
    if (!url || !/^https?:\/\//i.test(website) || url.username || url.password) errors.website = "http:// または https:// のURLを入力してください。";
  }
  if (budgetMin !== null && budgetMax !== null && budgetMin > budgetMax) errors.budgetMax = "上限は下限以上にしてください。";
  if (latitude !== null && longitude !== null && !insideDistrict(latitude, longitude)) {
    errors.latitude = "北九州市小倉北区の座標を入力してください。";
  }
  if (status === "published") {
    for (const [key, value] of Object.entries({ name, address, latitude, longitude, checkedAt })) {
      if (value === null) errors[key] ??= "公開にはこの項目が必要です。";
    }
  }
  const suppliedCategories = body.categoryIds;
  const categoryIds = Array.isArray(suppliedCategories) && suppliedCategories.length <= 30 &&
    suppliedCategories.every((item): item is string => typeof item === "string" && item.length <= 80) ?
    [...new Set<string>(suppliedCategories)] : null;
  const businessDays = Object.hasOwn(body, "businessDays") ? readBusinessDays(body.businessDays) : undefined;
  let tags: string[] | undefined;
  if (Object.hasOwn(body, "tags")) {
    if (Array.isArray(body.tags) && body.tags.length <= 12 &&
        body.tags.every((tag): tag is string => typeof tag === "string" && tag.trim().length > 0 && tag.trim().length <= 32 && !/[,、，\r\n]/.test(tag))) {
      tags = [...new Set(body.tags.map((tag) => tag.trim()))];
    } else {
      errors.tags = "小分類タグは1つ32文字以内、12個まで入力できます。";
    }
  }
  if (!categoryIds) errors.categoryIds = "ジャンルの選択を確認してください。";
  if (businessDays === null) errors.businessDays = "営業時間の順序、重複、翌日閉店の指定を確認してください。";
  if (Object.keys(errors).length || !categoryIds || businessDays === null) throw invalid("入力内容を確認してください。", errors);

  if (areaId && !await db.prepare("SELECT 1 FROM areas WHERE id = ?").bind(areaId).first()) errors.areaId = "エリアが見つかりません。";
  // Keep the legacy area_id populated for the existing published-row constraint.
  if (!areaId && latitude !== null && longitude !== null) {
    const area = await db.prepare(`SELECT id FROM areas ORDER BY
      (center_latitude - ?) * (center_latitude - ?) * ? +
      (center_longitude - ?) * (center_longitude - ?) * ?, id LIMIT 1`)
      .bind(latitude, latitude, LATITUDE_METERS_SQUARED, longitude, longitude, LONGITUDE_METERS_SQUARED).first<{ id: string }>();
    areaId = area?.id ?? null;
    if (!areaId && status === "published") throw new HttpError(500, "missing_area_catalog", "エリアの初期データがありません。");
  }
  if (categoryIds.length) {
    const valid = await rows<{ id: string }>(db, "SELECT id FROM categories WHERE id IN (SELECT value FROM json_each(?))", JSON.stringify(categoryIds));
    if (valid.length !== categoryIds.length) errors.categoryIds = "ジャンルが見つかりません。";
  }
  if (Object.keys(errors).length) throw invalid("入力内容を確認してください。", errors);
  return { name, areaId, address, description, phone, website, openingHours, checkedAt, latitude, longitude,
    budgetMin, budgetMax, status, categoryIds, businessDays, tags };
}

export async function listAdminRestaurants(db: D1Database, params: URLSearchParams) {
  const query = params.get("q")?.trim() ?? "";
  const status = params.get("status") || "";
  return rows<AdminListItem>(db, `SELECT id, name, status, version FROM restaurants
    WHERE (? = '' OR status = ?) AND instr(lower(COALESCE(name, '')), lower(?)) > 0 ORDER BY updated_at DESC, id LIMIT 200`,
    status, status, query);
}

export async function saveRestaurant(db: D1Database, body: Record<string, unknown>, id?: string) {
  const item = await validateRestaurant(db, body);
  const restaurantId = id ?? crypto.randomUUID();
  const mutation = crypto.randomUUID();
  const values = [item.areaId, item.name, item.address, item.latitude, item.longitude, item.budgetMin, item.budgetMax,
    item.description, item.phone, item.website, item.status, item.checkedAt, mutation];
  const version = body.version;
  if (id && !validInteger(version, 1, Number.MAX_SAFE_INTEGER)) throw invalid("更新する店舗のバージョンが必要です。");
  const write = id ? db.prepare(`UPDATE restaurants SET area_id = ?, name = ?, address = ?, latitude = ?, longitude = ?,
    lunch_budget_min = ?, lunch_budget_max = ?, description = ?, phone = ?, website_url = ?, status = ?, checked_at = ?,
    mutation_token = ?, version = version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    opening_hours = CASE WHEN ? THEN ? ELSE opening_hours END
    WHERE id = ? AND version = ?`).bind(...values, item.openingHours === undefined ? 0 : 1, item.openingHours ?? null, id, version) :
    db.prepare(`INSERT INTO restaurants (area_id, name, address, latitude, longitude, lunch_budget_min, lunch_budget_max,
      description, phone, website_url, status, checked_at, mutation_token, opening_hours, id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(...values, item.openingHours ?? null, restaurantId);
  // Related writes only run if the versioned write in this transaction succeeded.
  const guard = "EXISTS (SELECT 1 FROM restaurants WHERE id = ? AND mutation_token = ?)";
  const change = (sql: string, ...parameters: unknown[]) => db.prepare(sql).bind(...parameters, restaurantId, mutation);
  const updates = [
    write,
    change(`DELETE FROM restaurant_categories WHERE restaurant_id = ? AND ${guard}`, restaurantId),
    change(`INSERT INTO restaurant_categories SELECT ?, value FROM json_each(?) WHERE ${guard}`, restaurantId, JSON.stringify(item.categoryIds)),
  ];
  if (item.businessDays) {
    const ranges = item.businessDays.flatMap(({ weekday, ranges }) => ranges.map((range) => ({ weekday, ...range })));
    updates.push(
      change(`DELETE FROM business_days WHERE restaurant_id = ? AND ${guard}`, restaurantId),
      change(`INSERT INTO business_days SELECT ?, value FROM json_each(?) WHERE ${guard}`, restaurantId, JSON.stringify(item.businessDays.map(({ weekday }) => weekday))),
      change(`INSERT INTO business_hours
        SELECT ?, value ->> 'weekday', value ->> 'opens', value ->> 'closes', value ->> 'nextDay'
        FROM json_each(?) WHERE ${guard}`, restaurantId, JSON.stringify(ranges)),
    );
  }
  if (item.tags) {
    updates.push(
      change(`DELETE FROM restaurant_tags WHERE restaurant_id = ? AND ${guard}`, restaurantId),
      change(`INSERT INTO restaurant_tags (restaurant_id, name, display_order)
        SELECT ?, value, key FROM json_each(?) WHERE ${guard}`, restaurantId, JSON.stringify(item.tags)),
    );
  }
  const [result] = await db.batch(updates);
  if (result.meta.changes !== 1) throw new HttpError(409, "conflict", "他の編集で更新されました。内容を控えてから再読み込みしてください。");
  return getAdminRestaurant(db, restaurantId);
}
