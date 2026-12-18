import { afterEach, expect, it, vi } from "vitest";
import { DetailCache, details, posts, prefetchRestaurants } from "./detail-cache";
import * as storage from "./detail-storage";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("prefetches all details and post data but downloads only header images", async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ items: [{ id: "a", heroPhotoUrl: "/hero" }], next: "a" }))
    .mockResolvedValueOnce(Response.json({ items: [{ id: "b", heroPhotoUrl: "/second" }], next: null }))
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
  await vi.waitFor(() => expect(posts.get("b")?.photos).toEqual([{ url: "/other" }]));
  expect(images).toEqual(["low /hero", "low /second"]);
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

it("restores shared links and background data from the same snapshot without extending its 24-hour lifetime", async () => {
  vi.useFakeTimers();
  const read = vi.spyOn(storage, "readSnapshot").mockResolvedValue(undefined);
  const write = vi.spyOn(storage, "writeSnapshot").mockResolvedValue(undefined);
  const fetch = vi.fn(async () => Response.json({ items: [{ id: "a" }], next: null }));
  vi.stubGlobal("fetch", fetch);
  await new DetailCache("/details").prefetch("auto");
  expect(write).toHaveBeenCalledWith("/details", { expires: Date.now() + 86_400_000, items: [{ id: "a" }] });
  read.mockResolvedValue(write.mock.calls[0][1]);
  vi.advanceTimersByTime(24 * 60 * 60 * 1000 - 1);
  const cache = new DetailCache("/details");
  await Promise.all([cache.load("a"), cache.prefetch("auto")]);
  expect(read).toHaveBeenCalledTimes(2);
  expect(cache.get("a")).toEqual({ id: "a" });
  expect(fetch).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(cache.get("a")).toBeUndefined();
  await Promise.all([cache.load("a"), cache.load("a")]);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenLastCalledWith("/details?id=a", { priority: "high" });
});

it("keeps serving the in-memory cache if IndexedDB is blocked", async () => {
  vi.spyOn(storage, "readSnapshot").mockRejectedValue(new Error("blocked"));
  vi.spyOn(storage, "writeSnapshot").mockRejectedValue(new Error("quota"));
  const fetch = vi.fn(async () => Response.json({ items: [{ id: "b" }], next: null }));
  vi.stubGlobal("fetch", fetch);
  const cache = new DetailCache("/posts");
  await cache.prefetch("low");
  await cache.load("b");
  expect(cache.get("b")).toEqual({ id: "b" });
  expect(fetch).toHaveBeenCalledTimes(1);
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
