import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "./index";
import type { Env } from "./http";
import { categories } from "../features/restaurants/categories";
import { BIZIA_LATITUDE, BIZIA_LONGITUDE, LATITUDE_METERS_SQUARED, LONGITUDE_METERS_SQUARED } from "../features/restaurants/walking";

const schema = readFileSync(new URL("../../schema.sql", import.meta.url), "utf8");
const migration = readFileSync(new URL("../../migrations/0001_posting.sql", import.meta.url), "utf8");
const detailMigration = readFileSync(new URL("../../migrations/0002_restaurant_detail.sql", import.meta.url), "utf8");
const reviewMigration = readFileSync(new URL("../../migrations/0003_reviews.sql", import.meta.url), "utf8");
const categoryMigration = readFileSync(new URL("../../migrations/0004_restaurant_categories.sql", import.meta.url), "utf8");
const categoryOrderMigration = readFileSync(new URL("../../migrations/0005_category_order.sql", import.meta.url), "utf8");
const token = "local-test-token-for-workers-only";
const databases: DatabaseSync[] = [];

function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  databases.push(sqlite);
  sqlite.exec(schema);
  sqlite.exec(migration);
  sqlite.exec(detailMigration);
  sqlite.exec(reviewMigration);
  sqlite.exec(categoryMigration);
  sqlite.exec(categoryOrderMigration);
  function prepare(sql: string) {
    function bind(...values: SQLInputValue[]) {
      const statement = sqlite.prepare(sql);
      return {
        all: () => ({ results: statement.all(...values), meta: { changes: Number(sqlite.prepare("SELECT changes() AS total").get()?.total) } }),
        run: () => ({ meta: statement.run(...values) }),
        first: () => statement.get(...values) ?? null,
      };
    }
    return { ...bind(), bind };
  }
  const db = {
    prepare,
    async batch(statements: ReturnType<ReturnType<typeof prepare>["bind"]>[]) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.all());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  const objects = new Map<string, Uint8Array>();
  const bucket = {
    async put(key: string, bytes: Uint8Array) { objects.set(key, bytes); },
    async delete(key: string) { objects.delete(key); },
    async get(key: string) {
      const data = objects.get(key);
      return data && { body: new Blob([new Uint8Array(data)]).stream(), httpEtag: '"test"' };
    },
  };
  const env = { my_app_db: db, FOOD_PHOTOS: bucket, ADMIN_DEV_TOKEN: token } as unknown as Env;
  const call = (path: string, method = "GET", data?: unknown, admin = false) => {
    const headers = new Headers();
    if (admin) headers.set("Authorization", `Bearer ${token}`);
    if (data) headers.set("Content-Type", data instanceof Blob ? data.type : "application/json");
    const body = data instanceof Blob ? data : data === undefined ? undefined : JSON.stringify(data);
    return worker.fetch(new Request(`http://localhost${path}`, { method, headers, body }), env);
  };
  return { call, objects, env };
}

afterEach(() => {
  vi.unstubAllGlobals();
  for (const database of databases.splice(0)) database.close();
});

const store = {
  name: "テスト食堂", areaId: "kokura", address: "小倉北区の検証用住所",
  latitude: 33.882213, longitude: 130.880622, checkedAt: "2026-11-29",
  budgetMin: 900, budgetMax: 1200, categoryIds: ["japanese", "noodles"],
  businessDays: [{ weekday: 1, ranges: [{ opens: 660, closes: 900, nextDay: false }] }, { weekday: 2, ranges: [] }],
};

describe("LunchMap Worker", () => {
  it("pages through all published details and first post pages independently of search", async () => {
    const { call, env } = fixture();
    const insert = env.my_app_db.prepare(`INSERT INTO restaurants
      (id, name, area_id, address, latitude, longitude, status, checked_at)
      VALUES (?, ?, 'kokura', 'Kokura', 33.88, 130.88, ?, '2026-01-01')`);
    const ids = Array.from({ length: 101 }, () => crypto.randomUUID()).sort();
    for (const id of ids) await insert.bind(id, id, "published").run();
    const hidden = crypto.randomUUID();
    await insert.bind(hidden, "Draft", "draft").run();
    for (const endpoint of ["/api/restaurant-details", "/api/restaurant-posts"]) {
      const seen: string[] = [];
      let next = "";
      do {
        const page = await (await call(`${endpoint}?after=${next}&q=unmatched`)).json();
        seen.push(...page.items.map(({ id }: { id: string }) => id));
        next = page.next;
      } while (next && seen.length <= ids.length);
      expect(seen).toEqual(ids);
      expect((await call(`${endpoint}?id=${hidden}`)).status).toBe(404);
      expect(await (await call(`${endpoint}?id=${ids[100]}`)).json()).toMatchObject({ items: [{ id: ids[100] }], next: null });
    }
    const details = await (await call("/api/restaurant-details")).json();
    expect(details.items[0]).not.toHaveProperty("reviews");
    expect(details.items[0]).not.toHaveProperty("photos");
  });

  it("keeps the search and admin categories in sync and filters by the new genres", async () => {
    const { call } = fixture();
    const catalog = await (await call("/api/categories")).json();
    expect(catalog.map(({ name }: { name: string }) => name)).toEqual(categories);
    expect(categories.at(-1)).toBe("カフェ");
    expect(categories).not.toContain("多国籍");
    for (const [id, name] of [["chinese", "中華"], ["curry", "カレー"]]) {
      const input = { ...store, name, categoryIds: [id], status: "published" };
      expect((await call("/api/admin/restaurants", "POST", input, true)).status).toBe(201);
    }
    for (const category of ["中華", "カレー"]) {
      const result = await call(`/api/restaurants?${new URLSearchParams({ category })}`);
      expect(await result.json()).toMatchObject({ total: 1, items: [{ category }] });
    }
  });

  it("derives walking minutes from coordinates, including when publishing without an area", async () => {
    const { call } = fixture();
    const endpoint = "/api/admin/restaurants";
    const latitudeAt = (meters: number) => BIZIA_LATITUDE + meters / Math.sqrt(LATITUDE_METERS_SQUARED);
    const input = { ...store, areaId: undefined, status: "published", longitude: BIZIA_LONGITUDE };
    const near = await call(endpoint, "POST", { ...input, name: "Near", latitude: latitudeAt(399) }, true);
    const far = await call(endpoint, "POST", { ...input, name: "Far", latitude: latitudeAt(401) }, true);
    expect(near.status).toBe(201);
    expect(far.status).toBe(201);
    const { id } = await near.json();
    expect((await (await call(`/api/restaurants/${id}`)).json()).walkingMinutes).toBe(5);
    expect(await (await call("/api/restaurants?maxWalkMinutes=5&category=noodles&maxBudget=1400&pageSize=1")).json())
      .toMatchObject({ total: 1, items: [{ id, walkingMinutes: 5 }] });
    expect((await (await call("/api/restaurants?maxWalkMinutes=6")).json()).items.map((item: { walkingMinutes: number }) => item.walkingMinutes))
      .toEqual([6, 5]);
    expect((await call("/api/restaurants?maxWalkMinutes=0")).status).toBe(400);

    expect((await call(`${endpoint}/${id}`, "PATCH", { ...input, version: 1, latitude: latitudeAt(401) }, true)).status).toBe(200);
    expect((await (await call("/api/restaurants?maxWalkMinutes=5")).json()).total).toBe(0);

    for (const [minutes, meters] of [[29, 2319], [30, 2321], [31, 2401]]) {
      const longitude = BIZIA_LONGITUDE + meters / Math.sqrt(LONGITUDE_METERS_SQUARED);
      const created = await call(endpoint, "POST", { ...input, name: `Walk ${minutes}`, latitude: BIZIA_LATITUDE, longitude }, true);
      expect(created.status).toBe(201);
    }
    const limited = await (await call("/api/restaurants?maxWalkMinutes=30")).json();
    expect(limited.total).toBe(4);
    expect(limited.items).toContainEqual(expect.objectContaining({ walkingMinutes: 30 }));
    const unlimited = await (await call("/api/restaurants")).json();
    expect(unlimited.total).toBe(5);
    expect(unlimited.items).toContainEqual(expect.objectContaining({ walkingMinutes: 31 }));
  });

  it("sorts by distance from BIZIA before pagination and walking-minute rounding", async () => {
    const { call } = fixture();
    for (const [name, meters] of [["A", 100], ["B", 70], ["C", 20], ["D", 20]] as const) {
      const longitude = BIZIA_LONGITUDE + meters / Math.sqrt(LONGITUDE_METERS_SQUARED);
      const input = { ...store, name, longitude, status: "published" };
      expect((await call("/api/admin/restaurants", "POST", input, true)).status).toBe(201);
    }
    const path = "/api/restaurants?sort=distance";
    expect(await (await call(path)).json()).toMatchObject({
      total: 4, items: [{ name: "C" }, { name: "D" }, { name: "B" }, { name: "A" }],
    });
    expect(await (await call(`${path}&maxWalkMinutes=1&category=noodles&pageSize=2&page=2`)).json())
      .toMatchObject({ total: 3, page: 2, items: [{ name: "B", walkingMinutes: 1 }] });
  });

  it("looks up address coordinates only for admins and returns matches within Kokurakita", async () => {
    const { call } = fixture();
    const endpoint = "/api/admin/address-lookup";
    const feature = (title: string, coordinates: number[]) => ({
      geometry: { type: "Point", coordinates }, properties: { title },
    });
    const label = "福岡県北九州市小倉北区城内１番";
    const fetchAddress = vi.fn().mockResolvedValueOnce(Response.json([
      feature(label, [130.875549, 33.88448]),
      feature(label, [130.875549, 33.88448]),
      feature("福岡県北九州市小倉南区", [130.884, 33.846]),
      feature(label, [139.6917, 35.6895]),
    ])).mockResolvedValueOnce(Response.json([])).mockResolvedValueOnce(Response.redirect("https://example.test"))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchAddress);

    expect((await call(endpoint, "POST", { address: "城内1-1" })).status).toBe(401);
    expect((await call(endpoint, "POST", { address: " " }, true)).status).toBe(400);
    expect(fetchAddress).not.toHaveBeenCalled();
    const response = await call(endpoint, "POST", { address: "城内1-1" }, true);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([{ label, latitude: 33.88448, longitude: 130.875549 }]);
    expect(fetchAddress.mock.calls[0][0].searchParams.get("q")).toBe("福岡県北九州市小倉北区城内1-1");
    expect(fetchAddress.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
    expect(await (await call(endpoint, "POST", { address: "城内1-1" }, true)).json()).toEqual([]);
    expect((await call(endpoint, "POST", { address: "城内1-1" }, true)).status).toBe(502);
    expect((await call(endpoint, "POST", { address: "城内1-1" }, true)).status).toBe(502);
  });

  it("requires administrator privileges and only exposes published stores", async () => {
    const { call, env } = fixture();
    const endpoint = "/api/admin/restaurants";
    expect((await call(endpoint, "POST", { ...store, status: "draft" })).status).toBe(401);
    expect((await worker.fetch(new Request("https://example.test/api/admin/session", {
      headers: { Authorization: `Bearer ${token}` },
    }), env)).status).toBe(401);
    expect((await worker.fetch(new Request("http://localhost/api/admin/restaurants", {
      method: "POST", headers: { Origin: "https://example.test", Authorization: `Bearer ${token}` },
    }), env)).status).toBe(403);
    const created = await call(endpoint, "POST", { ...store, status: "draft" }, true);
    expect(created.status).toBe(201);
    const { id } = await created.json();
    expect((await call(`/api/restaurants/${id}`)).status).toBe(404);
    expect((await call(`${endpoint}/${id}`, "PATCH", { ...store, status: "published", version: 1 }, true)).status).toBe(200);
    expect((await call(`${endpoint}/${id}`, "PATCH", { ...store, categoryIds: [], businessDays: [], status: "published", version: 1 }, true)).status).toBe(409);
    const details = await (await call(`/api/restaurants/${id}`)).json();
    expect(details.category).toContain("和食");
    expect(details.hours).toContain("月 11:00〜15:00");
    expect(details.hours).toContain("火 定休");
    const search = await (await call("/api/restaurants?category=noodles&maxBudget=1200&area=kokura")).json();
    expect(search.total).toBe(1);
    expect((await call("/api/restaurants/nearby", "POST", {})).status).toBe(404);
  });

  it("stores display hours and tags separately from weekly hours and makes tags searchable", async () => {
    const { call } = fixture();
    const input = { ...store, categoryIds: ["noodles"], status: "published" };
    const created = await call("/api/admin/restaurants", "POST", input, true);
    expect(created.status).toBe(201);
    const { id } = await created.json();
    const edit = `/api/admin/restaurants/${id}`;
    const detail = `/api/restaurants/${id}`;
    const updated = await call(edit, "PATCH", { ...input, version: 1, openingHours: "11:00〜15:00", tags: [" ラーメン ", "豚骨", "ラーメン"] }, true);
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ openingHours: "11:00〜15:00", tags: ["ラーメン", "豚骨"] });
    expect((await call(edit, "PATCH", { ...input, version: 1, openingHours: "変更前の版", tags: [] }, true)).status).toBe(409);
    expect((await call(edit, "PATCH", { ...input, version: 2 }, true)).status).toBe(200);
    expect(await (await call(detail)).json()).toMatchObject({
      category: "麺類", openingHours: "11:00〜15:00", tags: ["ラーメン", "豚骨"],
    });
    for (const category of ["麺", "麺類"]) {
      const query = new URLSearchParams({ q: "ラーメン", category });
      expect(await (await call(`/api/restaurants?${query}`)).json()).toMatchObject({ total: 1 });
    }
    expect((await call(edit, "PATCH", { ...input, version: 3, tags: ["あ".repeat(33)] }, true)).status).toBe(400);
    expect((await call(edit, "PATCH", { ...input, version: 3, openingHours: null, tags: [] }, true)).status).toBe(200);
    expect(await (await call(detail)).json()).toMatchObject({ openingHours: null, tags: [] });
  });

  it("accepts text reviews anonymously and only exposes approved posts from published stores", async () => {
    const { call } = fixture();
    const endpoint = "/api/admin/restaurants";
    const { id } = await (await call(endpoint, "POST", { ...store, status: "draft" }, true)).json();
    const detail = `/api/restaurants/${id}`;
    const reviews = `${detail}/reviews`;
    const body = "おいしい定食でした。\nまた行きたいです。";
    expect((await call(reviews, "POST", { body })).status).toBe(404);
    expect((await call(`${endpoint}/${id}`, "PATCH", { ...store, status: "published", version: 1 }, true)).status).toBe(200);
    expect((await call(`${detail}/ratings`, "POST", { score: 4 })).status).toBe(404);
    for (const invalid of ["  ", "あ".repeat(1001), 5, "文\0字"]) {
      expect((await call(reviews, "POST", { body: invalid })).status).toBe(400);
    }
    const posted = await call(reviews, "POST", { body: ` ${body} ` });
    expect(posted.status).toBe(201);
    const { id: reviewId, status } = await posted.json();
    expect(status).toBe("pending");
    expect(await (await call(detail)).json()).not.toHaveProperty("rating");
    expect(await (await call(reviews)).json()).toMatchObject({ reviews: [], reviewTotal: 0 });
    const moderation = `/api/admin/reviews/${reviewId}`;
    expect((await call("/api/admin/reviews")).status).toBe(401);
    expect((await call(moderation, "PATCH", { status: "published" })).status).toBe(401);
    expect(await (await call("/api/admin/reviews?status=pending", "GET", undefined, true)).json())
      .toMatchObject([{ id: reviewId, body, status: "pending" }]);
    expect((await call(moderation, "PATCH", { status: "published" }, true)).status).toBe(200);
    expect(await (await call(detail)).json()).toMatchObject({ reviews: [{ id: reviewId, body }], reviewTotal: 1 });
    expect(await (await call(`${reviews}?page=2`)).json()).toMatchObject({ reviews: [{ id: reviewId, body }], reviewPage: 1 });
    expect((await call(moderation, "PATCH", { status: "rejected" }, true)).status).toBe(200);
    expect(await (await call(reviews)).json()).toMatchObject({ reviews: [], reviewTotal: 0 });

    const declined = await (await call(reviews, "POST", { body })).json();
    const declinedReview = `/api/admin/reviews/${declined.id}`;
    expect((await call(declinedReview, "PATCH", { status: "rejected" }, true)).status).toBe(200);
    expect((await call(declinedReview, "PATCH", { status: "published" }, true)).status).toBe(404);

    const second = await (await call(reviews, "POST", { body })).json();
    expect((await call(`/api/admin/reviews/${second.id}`, "PATCH", { status: "published" }, true)).status).toBe(200);
    expect((await call(`${endpoint}/${id}`, "PATCH", { ...store, status: "archived", version: 2 }, true)).status).toBe(200);
    expect((await call(reviews)).status).toBe(404);
  });

  it("uses the earliest published photo for the header even beyond the first gallery page", async () => {
    const { call, env } = fixture();
    const created = await call("/api/admin/restaurants", "POST", { ...store, status: "published" }, true);
    const { id } = await created.json();
    const detail = `/api/restaurants/${id}`;
    const insert = env.my_app_db.prepare(`INSERT INTO restaurant_photo_posts
      (id, restaurant_id, object_key, content_type, size_bytes, status, created_at)
      VALUES (?, ?, ?, 'image/png', 100, ?, ?)`);
    for (let i = 0; i <= 25; i++) {
      const photoId = `photo-${i}`;
      await insert.bind(photoId, id, photoId, i === 0 ? "pending" : "published", new Date(i * 1000).toISOString()).run();
    }
    const data = await (await call(detail)).json();
    expect(data.photos).toHaveLength(24);
    expect(data.photos[0].id).toBe("photo-25");
    expect(data.heroPhotoUrl).toBe("/api/photos/photo-1");
    await env.my_app_db.prepare("UPDATE restaurant_photo_posts SET status = 'rejected' WHERE id = 'photo-1'").run();
    expect((await (await call(detail)).json()).heroPhotoUrl).toBe("/api/photos/photo-2");
  });

  it("serves photos only after moderation", async () => {
    const { call, objects } = fixture();
    const created = await call("/api/admin/restaurants", "POST", { ...store, status: "published" }, true);
    const { id } = await created.json();
    expect(created.status).toBe(201);
    const detail = `/api/restaurants/${id}`;
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");
    const pngWithoutPixels = Buffer.concat([png.subarray(0, 33), png.subarray(-12)]);
    const damagedPng = Buffer.from(png);
    damagedPng[44] ^= 1;
    for (const bytes of [pngWithoutPixels, damagedPng]) {
      expect((await call(`${detail}/photos`, "POST", new Blob([bytes], { type: "image/png" }))).status).toBe(415);
    }
    const webpWithoutFrame = Buffer.from("524946461600000057454250565038580a00000000000000000000000000", "hex");
    const jpegWithoutScan = Buffer.from("ffd8ffe0000300ffc0000b080001000101011100ffd9", "hex");
    for (const [bytes, type] of [[webpWithoutFrame, "image/webp"], [jpegWithoutScan, "image/jpeg"]] as const) {
      expect((await call(`${detail}/photos`, "POST", new Blob([bytes], { type }))).status).toBe(415);
    }
    expect(objects.size).toBe(0);
    const upload = await call(`${detail}/photos`, "POST", new Blob([png], { type: "image/png" }));
    expect(upload.status).toBe(201);
    expect(objects.size).toBe(1);
    const { id: photoId } = await upload.json();
    const photo = `/api/photos/${photoId}`;
    const moderation = `/api/admin/photos/${photoId}`;
    expect((await call(photo)).status).toBe(404);
    expect((await (await call(detail)).json()).heroPhotoUrl).toBeNull();
    expect((await call(moderation)).status).toBe(401);
    const preview = await call(moderation, "GET", undefined, true);
    expect(preview.status).toBe(200);
    expect(preview.headers.get("Cache-Control")).toBe("no-store");
    expect((await call(moderation, "PATCH", { status: "published" }, true)).status).toBe(200);
    const publicPhoto = await call(photo);
    expect(publicPhoto.headers.get("Cache-Control")).toBe("private, max-age=86400");
    expect(publicPhoto.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(publicPhoto.headers.get("Content-Type")).toBe("image/png");
    expect(Buffer.from(await publicPhoto.arrayBuffer())).toEqual(png);
    const publicDetails = await (await call(detail)).json();
    expect(publicDetails.heroPhotoUrl).toBe(photo);
    expect(publicDetails.photos).toEqual([{ id: photoId, url: photo }]);
    expect(await (await call(`${detail}/photos?page=2`)).json()).toMatchObject({
      photos: [{ id: photoId, url: photo }], photoTotal: 1, photoPage: 1, photoPageSize: 24,
    });
    expect((await call(moderation, "PATCH", { status: "rejected" }, true)).status).toBe(200);
    expect((await call(photo)).status).toBe(404);
    expect((await (await call(detail)).json()).heroPhotoUrl).toBeNull();
    expect(objects.size).toBe(0);

    const declined = await (await call(`${detail}/photos`, "POST", new Blob([png], { type: "image/png" }))).json();
    const declinedPhoto = `/api/admin/photos/${declined.id}`;
    expect((await call(declinedPhoto, "PATCH", { status: "rejected" }, true)).status).toBe(200);
    expect((await call(declinedPhoto, "PATCH", { status: "published" }, true)).status).toBe(404);
    expect((await call(`/api/photos/${declined.id}`)).status).toBe(404);
    expect(objects.size).toBe(0);
  });
});
