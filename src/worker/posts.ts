import { apiHeaders, HttpError, invalid, json, missing, readBytes, rows, type Env } from "./http";
import { imageType } from "./image-type";
import { DETAIL_CACHE_SECONDS, REVIEW_MAX_LENGTH } from "../features/restaurants/types";

export const photoLimit = 5 * 1024 * 1024;

type PhotoRecord = { id: string; restaurantId: string; key: string; contentType: string; status: string };
const fields = "p.id, p.restaurant_id AS restaurantId, p.object_key AS key, p.content_type AS contentType, p.status";

async function requirePublished(env: Env, restaurantId: string) {
  if (!await env.my_app_db.prepare("SELECT 1 FROM restaurants WHERE id = ? AND status = 'published'").bind(restaurantId).first()) throw missing();
}

function quotaError() {
  return new HttpError(429, "posting_limit", "投稿が集中しています。少し時間をおいてお試しください。");
}

export async function postReview(env: Env, restaurantId: string, value: unknown) {
  const body = typeof value === "string" ? value.trim() : "";
  if (!body || body.length > REVIEW_MAX_LENGTH || body.includes("\0")) throw invalid(`口コミを${REVIEW_MAX_LENGTH}文字以内で入力してください。`);
  const id = crypto.randomUUID();
  const result = await env.my_app_db.prepare(`INSERT INTO restaurant_reviews (id, restaurant_id, body)
    SELECT ?, id, ? FROM restaurants WHERE id = ? AND status = 'published'
      AND (SELECT COUNT(*) FROM restaurant_reviews WHERE restaurant_id = ?
        AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour')) < 20
      AND (SELECT COUNT(*) FROM restaurant_reviews
        WHERE created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour')) < 200`)
    .bind(id, body, restaurantId, restaurantId).run();
  if (!result.meta.changes) {
    await requirePublished(env, restaurantId);
    throw quotaError();
  }
  return json({ id, status: "pending" }, 201);
}

export async function postPhoto(request: Request, env: Env, restaurantId: string) {
  await requirePublished(env, restaurantId);
  const bytes = await readBytes(request, photoLimit);
  const contentType = imageType(bytes);
  if (!contentType || contentType !== request.headers.get("Content-Type")?.toLowerCase()) {
    throw new HttpError(415, "unsupported_type", "5 MB以下のJPEG・PNG・WebPの写真を選んでください。");
  }

  const id = crypto.randomUUID();
  const key = `restaurants/${restaurantId}/${id}`;
  const db = env.my_app_db;
  const reserved = await db.prepare(`INSERT INTO restaurant_photo_posts (id, restaurant_id, object_key, content_type, size_bytes, status)
    SELECT ?, id, ?, ?, ?, 'uploading' FROM restaurants WHERE id = ? AND status = 'published'
      AND (SELECT COUNT(*) FROM restaurant_photo_posts WHERE restaurant_id = ?
        AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour')) < 30
      AND (SELECT COUNT(*) FROM restaurant_photo_posts WHERE created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour')) < 120`)
    .bind(id, key, contentType, bytes.length, restaurantId, restaurantId).run();
  if (!reserved.meta.changes) {
    await requirePublished(env, restaurantId);
    throw quotaError();
  }
  try {
    await env.FOOD_PHOTOS.put(key, bytes, { httpMetadata: { contentType } });
    const result = await db.prepare("UPDATE restaurant_photo_posts SET status = 'pending' WHERE id = ? AND status = 'uploading'").bind(id).run();
    if (!result.meta.changes) throw new Error("Photo reservation expired");
  } catch (error) {
    await db.prepare("UPDATE restaurant_photo_posts SET status = 'failed' WHERE id = ? AND status = 'uploading'").bind(id).run();
    throw error;
  }
  return json({ id, status: "pending" }, 201);
}

export async function getPhoto(env: Env, id: string, admin = false) {
  const visible = admin ? "p.status IN ('pending', 'published')" : "p.status = 'published' AND r.status = 'published'";
  const photo = await env.my_app_db.prepare(`SELECT ${fields} FROM restaurant_photo_posts p
    JOIN restaurants r ON r.id = p.restaurant_id WHERE p.id = ? AND ${visible}`).bind(id).first<PhotoRecord>();
  if (!photo) throw missing();
  const object = await env.FOOD_PHOTOS.get(photo.key);
  if (!object) throw missing();
  // Only published images may be reused by the visitor's browser. Never cache moderation previews.
  // Cloudflare and DOM typings describe the same runtime stream with different interfaces.
  return new Response(object.body as unknown as ReadableStream<Uint8Array>, {
    headers: { ...apiHeaders, "Cache-Control": admin ? "no-store" : `private, max-age=${DETAIL_CACHE_SECONDS}`,
      "Content-Type": photo.contentType, ETag: object.httpEtag },
  });
}

export function reviewPhotos(env: Env, status: string) {
  if (status !== "pending" && status !== "published") throw invalid("写真の状態を確認してください。");
  return rows(env.my_app_db, `SELECT p.id, p.restaurant_id AS restaurantId, r.name AS restaurantName,
    p.status, p.created_at AS createdAt FROM restaurant_photo_posts p JOIN restaurants r ON r.id = p.restaurant_id
    WHERE p.status = ? ORDER BY p.created_at DESC, p.id LIMIT 100`, status);
}

async function removeObject(env: Env, id: string, key: string) {
  await env.FOOD_PHOTOS.delete(key);
  await env.my_app_db.prepare(`UPDATE restaurant_photo_posts SET removed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ? AND status IN ('failed','rejected')`).bind(id).run();
}

export async function moderatePhoto(env: Env, id: string, status: unknown) {
  if (status !== "published" && status !== "rejected") throw invalid("写真の公開状態が正しくありません。");
  const condition = status === "published" ? "status = 'pending'" : "status IN ('pending', 'published')";
  const photo = await env.my_app_db.prepare(`UPDATE restaurant_photo_posts SET status = ?
    WHERE id = ? AND ${condition} RETURNING object_key AS key`).bind(status, id).first<{ key: string }>();
  if (!photo) throw missing();
  if (status === "rejected") {
    // A scheduled retry removes the object if storage is temporarily unavailable.
    try { await removeObject(env, id, photo.key); } catch { console.warn("Photo cleanup deferred"); }
  }
  return json({ id, status });
}

export async function cleanupPhotos(env: Env) {
  const db = env.my_app_db;
  await db.prepare(`UPDATE restaurant_photo_posts SET status = 'failed' WHERE status = 'uploading'
    AND created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour')`).run();
  const photos = await rows<{ id: string; key: string }>(db, `SELECT id, object_key AS key FROM restaurant_photo_posts
    WHERE status IN ('failed','rejected') AND removed_at IS NULL LIMIT 100`);
  for (const { id, key } of photos) {
    try { await removeObject(env, id, key); } catch { console.warn("Photo cleanup will retry"); }
  }
}

export function listReviewsForModeration(env: Env, status: string) {
  if (status !== "pending" && status !== "published") throw invalid("口コミの状態を確認してください。");
  return rows(env.my_app_db, `SELECT p.id, p.restaurant_id AS restaurantId, r.name AS restaurantName,
    p.body, p.status, p.created_at AS createdAt FROM restaurant_reviews p JOIN restaurants r ON r.id = p.restaurant_id
    WHERE p.status = ? ORDER BY p.created_at DESC, p.id LIMIT 100`, status);
}

export async function moderateReview(env: Env, id: string, status: unknown) {
  if (status !== "published" && status !== "rejected") throw invalid("口コミの公開状態が正しくありません。");
  const condition = status === "published" ? "status = 'pending'" : "status IN ('pending', 'published')";
  const result = await env.my_app_db.prepare(`UPDATE restaurant_reviews SET status = ? WHERE id = ? AND ${condition}`).bind(status, id).run();
  if (!result.meta.changes) throw missing();
  return json({ id, status });
}
