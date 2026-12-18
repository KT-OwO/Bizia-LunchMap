import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "./api";
import { DETAIL_CACHE_SECONDS, type DetailPage, type RestaurantInfo, type RestaurantPosts } from "./types";

const lifetime = DETAIL_CACHE_SECONDS * 1000;
type Entry<T> = { item: T; expires: number };

export class DetailCache<T extends { id: string }> {
  private entries = new Map<string, Entry<T>>();
  private requests = new Map<string, Promise<void>>();
  private listeners = new Set<() => void>();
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

  // A selected restaurant can bypass the background cursor, including on a shared link.
  load(id: string) {
    if (this.get(id)) return Promise.resolve();
    const pending = this.requests.get(id);
    if (pending) return pending;
    const request = api<DetailPage<T>>(`${this.path}?id=${encodeURIComponent(id)}`, { priority: "high" })
      .then(({ items }) => this.add(items, Date.now() + lifetime))
      .finally(() => this.requests.delete(id));
    this.requests.set(id, request);
    return request;
  }

  async prefetch(priority: RequestPriority) {
    const key = `lunchmap:v1:${this.path}`;
    try {
      const saved = sessionStorage.getItem(key);
      if (saved) {
        const { expires, items } = JSON.parse(saved);
        if (expires > Date.now() && Array.isArray(items)) {
          this.add(items, expires);
          return items as T[];
        }
        sessionStorage.removeItem(key);
      }
    } catch { /* Storage may be unavailable. The memory cache still works. */ }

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
    try {
      sessionStorage.setItem(key, JSON.stringify({ expires, items }));
    } catch { /* Large catalogs may exceed the tab's storage quota. */ }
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

async function warmPhotos(urls: Set<string>) {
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
    const galleries = await posts.prefetch("low").catch(() => []);
    for (const gallery of galleries) {
      for (const photo of gallery.photos) urls.add(photo.url);
    }
    await warmPhotos(urls);
  });
}
