import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "./api";
import { readSnapshot, writeSnapshot } from "./detail-storage";
import { DETAIL_CACHE_SECONDS, type DetailPage, type RestaurantInfo, type RestaurantPosts } from "./types";

const lifetime = DETAIL_CACHE_SECONDS * 1000;
type Entry<T> = { item: T; expires: number };

export class DetailCache<T extends { id: string }> {
  private entries = new Map<string, Entry<T>>();
  private requests = new Map<string, Promise<void>>();
  private listeners = new Set<() => void>();
  private restoration?: Promise<void>;
  private catalogExpires = 0;
  private path: string;

  constructor(path: string) {
    this.path = path;
  }

  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => this.listeners.delete(notify);
  };

  get(id: string) {
    const entry = this.entries.get(id);
    return entry && entry.expires > Date.now() ? entry.item : undefined;
  }

  private add(items: T[], expires: number) {
    for (const item of items) {
      if ((this.entries.get(item.id)?.expires ?? 0) < expires) {
        this.entries.set(item.id, { item, expires });
      }
    }
    this.listeners.forEach((notify) => notify());
  }

  private restore() {
    this.restoration ??= readSnapshot<T>(this.path).then((saved) => {
      if (!saved) return;
      this.catalogExpires = saved.expires;
      this.add(saved.items, saved.expires);
    }).catch(() => { /* Storage may be unavailable. The memory cache still works. */ });
    return this.restoration;
  }

  // Shared links wait only for local storage, never for the background network requests.
  async load(id: string) {
    await this.restore();
    if (this.get(id)) return;
    const pending = this.requests.get(id);
    if (pending) return pending;
    const request = api<DetailPage<T>>(`${this.path}?id=${encodeURIComponent(id)}`, { priority: "high" })
      .then(({ items }) => this.add(items, Date.now() + lifetime))
      .finally(() => this.requests.delete(id));
    this.requests.set(id, request);
    return request;
  }

  async prefetch(priority: RequestPriority) {
    await this.restore();
    if (this.catalogExpires > Date.now()) return Array.from(this.entries.values(), ({ item }) => item);

    const expires = Date.now() + lifetime;
    const items: T[] = [];
    let after: string | null = null;
    do {
      const query: string = after ? `?after=${encodeURIComponent(after)}` : "";
      const page: DetailPage<T> = await api(this.path + query, { priority });
      this.add(page.items, expires);
      items.push(...page.items);
      after = page.next;
    } while (after);
    this.catalogExpires = expires;
    try {
      await writeSnapshot(this.path, { expires, items });
    } catch { /* Keep using memory if the browser cannot persist the catalog. */ }
    return items;
  }
}

export const details = new DetailCache<RestaurantInfo>("/api/restaurant-details");
export const posts = new DetailCache<RestaurantPosts>("/api/restaurant-posts");

export function useCachedDetail<T extends { id: string }>(cache: DetailCache<T>, id: string | null) {
  const data = useSyncExternalStore(cache.subscribe, () => id ? cache.get(id) : undefined);
  const [failure, setFailure] = useState<{ id: string; error: Error }>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!id || data) return;
    let active = true;
    cache.load(id).catch((error: Error) => {
      if (active) setFailure({ id, error });
    });
    return () => { active = false; };
  }, [id, data, cache, revision]);
  const error = !data && failure?.id === id ? failure.error : undefined;
  return { data, error, loading: Boolean(id && !data && !error), reload: () => {
    setFailure(undefined);
    setRevision((value) => value + 1);
  } };
}

async function warmHeaderPhotos(urls: Set<string>) {
  for (const url of urls) {
    await new Promise<void>((resolve) => {
      const image = new Image();
      image.fetchPriority = "low";
      image.onload = image.onerror = () => resolve();
      image.src = url;
    });
  }
}

let started = false;
export function prefetchRestaurants() {
  if (started) return;
  started = true;
  // Failures here are retried on demand, without blocking search or the map.
  void details.prefetch("auto").catch(() => []).then(async (restaurants) => {
    const urls = new Set<string>();
    for (const restaurant of restaurants) {
      if (restaurant.heroPhotoUrl) urls.add(restaurant.heroPhotoUrl);
    }
    // Gallery images are fetched by the modal's lazy <img> elements only.
    await Promise.all([posts.prefetch("low").catch(() => []), warmHeaderPhotos(urls)]);
  });
}
