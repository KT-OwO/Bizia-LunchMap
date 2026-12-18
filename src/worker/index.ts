import { listAdminRestaurants, lookupAddress, requireAdmin, saveRestaurant } from "./admin";
import { checkWriteOrigin, HttpError, json, missing, readJson, type Env } from "./http";
import { cleanupPhotos, getPhoto, listReviewsForModeration, moderatePhoto, moderateReview, postPhoto, postReview, reviewPhotos } from "./posts";
import { getAdminRestaurant, getCatalog, getPublishedDetails, getPublishedPhotos, getPublishedPosts, getPublishedRestaurant, getPublishedReviews, searchPublished } from "./restaurants";

async function route(request: Request, url: URL, env: Env) {
  const [, apiPrefix, resource, id, action, extra] = url.pathname.split("/");
  if (apiPrefix !== "api" || extra !== undefined) throw missing();
  const method = request.method;
  const db = env.my_app_db;
  if (!["GET", "HEAD"].includes(method)) checkWriteOrigin(request, url);

  if (method === "GET" && resource === "areas" && !id) return json((await getCatalog(db)).areas);
  if (method === "GET" && resource === "categories" && !id) return json((await getCatalog(db)).categories);
  if (method === "GET" && resource === "restaurant-details" && !id) return json(await getPublishedDetails(db, url.searchParams));
  if (method === "GET" && resource === "restaurant-posts" && !id) return json(await getPublishedPosts(db, url.searchParams));

  if (resource === "restaurants") {
    if (method === "GET" && !id) return json(await searchPublished(db, url.searchParams));
    if (method === "GET" && id && !action) return json(await getPublishedRestaurant(db, id));
    if (method === "GET" && id && action === "photos") return json(await getPublishedPhotos(db, id, Number(url.searchParams.get("page"))));
    if (method === "GET" && id && action === "reviews") return json(await getPublishedReviews(db, id, Number(url.searchParams.get("page"))));
    if (method === "POST" && id && action === "reviews") return postReview(env, id, (await readJson(request)).body);
    if (method === "POST" && id && action === "photos") return postPhoto(request, env, id);
  }
  if (resource === "photos" && id && !action && method === "GET") return getPhoto(env, id);

  if (resource === "admin") {
    await requireAdmin(request, url, env);
    const [, , , collection, itemId] = url.pathname.split("/");
    if (method === "GET" && collection === "session" && !itemId) return json({ authorized: true });
    if (method === "POST" && collection === "address-lookup" && !itemId) {
      return json(await lookupAddress((await readJson(request)).address));
    }
    if (collection === "restaurants") {
      if (method === "GET") return json(itemId ? await getAdminRestaurant(db, itemId) : await listAdminRestaurants(db, url.searchParams));
      if (method === "POST" && !itemId) return json(await saveRestaurant(db, await readJson(request)), 201);
      if (method === "PATCH" && itemId) return json(await saveRestaurant(db, await readJson(request), itemId));
    }
    if (collection === "photos") {
      if (method === "GET") return itemId ? getPhoto(env, itemId, true) : json(await reviewPhotos(env, url.searchParams.get("status") ?? "pending"));
      if (method === "PATCH" && itemId) return moderatePhoto(env, itemId, (await readJson(request)).status);
    }
    if (collection === "reviews") {
      if (method === "GET" && !itemId) return json(await listReviewsForModeration(env, url.searchParams.get("status") ?? "pending"));
      if (method === "PATCH" && itemId) return moderateReview(env, itemId, (await readJson(request)).status);
    }
  }
  throw missing();
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    try {
      return await route(request, url, env);
    } catch (error) {
      if (error instanceof HttpError) return json({ code: error.code, message: error.message, fieldErrors: error.fieldErrors }, error.status);
      // Deliberately avoid logging request bodies and authorization.
      console.error("LunchMap API operation failed", error instanceof Error ? error.name : "UnknownError");
      return json({ code: "internal_error", message: "情報の処理に失敗しました。時間をおいて再試行してください。" }, 500);
    }
  },
  async scheduled(_controller: unknown, env: Env) {
    await cleanupPhotos(env);
  },
};
