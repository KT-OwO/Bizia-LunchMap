import { afterEach, expect, it, vi } from "vitest";
import { DetailCache, details, posts, prefetchRestaurants } from "./detail-cache";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("prefetches every detail page before lower priority posts and deduplicated images", async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ items: [{ id: "a", heroPhotoUrl: "/hero" }], next: "a" }))
    .mockResolvedValueOnce(Response.json({ items: [{ id: "b" }], next: null }))
    .mockResolvedValueOnce(Response.json({ items: [{ id: "a", photos: [{ url: "/hero" }] }], next: "a" }))
    .mockResolvedValueOnce(Response.json({ items: [{ id: "b", photos: [{ url: "/other" }], reviews: [] }], next: null }));
  vi.stubGlobal("fetch", fetch);
  const images: string[] = [];
  vi.stubGlobal("Image", class {
    fetchPriority = "";
    onload?: () => void;
    set src(url: string) {
      images.push(`${this.fetchPriority} ${url}`);
      this.onload?.();
    }
  });
  prefetchRestaurants();
  prefetchRestaurants();
  await vi.waitFor(() => expect(images).toEqual(["low /hero", "low /other"]));
  expect(details.get("b")?.id).toBe("b");
  expect(posts.get("b")?.reviews).toEqual([]);
  await details.load("a");
  await posts.load("b");
  expect(fetch.mock.calls).toEqual([
    ["/api/restaurant-details", { priority: "auto" }],
    ["/api/restaurant-details?after=a", { priority: "auto" }],
    ["/api/restaurant-posts", { priority: "low" }],
    ["/api/restaurant-posts?after=a", { priority: "low" }],
  ]);
});

it("reuses a tab's cache without extending its 24-hour lifetime", async () => {
  vi.useFakeTimers();
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key),
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  const fetch = vi.fn(async () => Response.json({ items: [{ id: "a" }], next: null }));
  vi.stubGlobal("fetch", fetch);
  await new DetailCache("/details").prefetch("auto");
  vi.advanceTimersByTime(24 * 60 * 60 * 1000 - 1);
  const cache = new DetailCache("/details");
  await cache.prefetch("auto");
  expect(cache.get("a")).toEqual({ id: "a" });
  expect(fetch).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(cache.get("a")).toBeUndefined();
  await Promise.all([cache.load("a"), cache.load("a")]);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenLastCalledWith("/details?id=a", { priority: "high" });
});

it("can open an individual restaurant when background loading failed", async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(Response.json({ items: [{ id: "a" }], next: null }));
  vi.stubGlobal("fetch", fetch);
  const cache = new DetailCache("/details");
  await expect(cache.prefetch("auto")).rejects.toThrow("offline");
  await cache.load("a");
  expect(cache.get("a")).toEqual({ id: "a" });
});
