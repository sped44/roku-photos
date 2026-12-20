import { describe, expect, it, vi } from "vitest";
import { MAX_AGE_MS, MediaCache, REFRESH_AGE_MS } from "./mediaCache.js";

const items = [{ id: "a" }, { id: "b" }];

describe("MediaCache", () => {
  it("lists once for repeated and concurrent requests", async () => {
    const load = vi.fn(async () => items);
    const cache = new MediaCache();
    await Promise.all([cache.get("k", load), cache.get("k", load)]);
    const entry = await cache.get("k", load);
    expect(entry.items.get("b")).toEqual({ id: "b" });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("keeps keys separate", async () => {
    const load = vi.fn(async () => items);
    const cache = new MediaCache();
    await cache.get("k1", load);
    await cache.get("k2", load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("serves the old list while refreshing in the background", async () => {
    let now = 0;
    const cache = new MediaCache(() => now);
    await cache.get("k", async () => items);
    now = REFRESH_AGE_MS + 1;
    const load = vi.fn(async () => [{ id: "c" }]);
    expect((await cache.get("k", load)).items.has("a")).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.waitFor(async () =>
      expect((await cache.get("k", load)).items.has("c")).toBe(true),
    );
  });

  it("waits for a new list once the old one is too old", async () => {
    let now = 0;
    const cache = new MediaCache(() => now);
    await cache.get("k", async () => items);
    now = MAX_AGE_MS;
    const entry = await cache.get("k", async () => [{ id: "c" }]);
    expect([...entry.items.keys()]).toEqual(["c"]);
  });

  it("reloads when the caller needs a newer list", async () => {
    let now = 0;
    const cache = new MediaCache(() => now);
    const old = await cache.get("k", async () => items);
    now = 10;
    const entry = await cache.get("k", async () => [{ id: "c" }], old.fetchedAt + 1);
    expect(entry.items.has("c")).toBe(true);
  });

  it("does not cache failures", async () => {
    const cache = new MediaCache();
    await expect(
      cache.get("k", async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect((await cache.get("k", async () => items)).items.size).toBe(2);
  });
});
