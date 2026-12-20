import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { loadVideo, MAX_VIDEO_BYTES, VideoCache, videoSuffixes } from "./video.js";

const fail = (status: number) => new Response(null, { status });

function serve(file: Buffer, total = file.length) {
  return async (_suffix: string, range: string) => {
    const [start, end] = range.slice("bytes=".length).split("-").map(Number);
    const body = file.subarray(start, end! + 1);
    return new Response(new Uint8Array(body), {
      status: 206,
      headers: { "content-range": `bytes ${start}-${start! + body.length - 1}/${total}` },
    });
  };
}

describe("videoSuffixes", () => {
  it("uses only sizes Roku can decode for portrait videos", () => {
    expect(videoSuffixes({ width: 1080, height: 1920 })).toEqual(["=m18"]);
  });
  it("starts landscape and unknown sizes at 1080p", () => {
    expect(videoSuffixes({ width: 1920, height: 1080 })[0]).toBe("=m37");
    expect(videoSuffixes()[0]).toBe("=m37");
  });
});

describe("loadVideo", () => {
  it.each([10, 512 * 1024, 512 * 1024 + 1, 9_000_001])("reassembles %i bytes", async (size) => {
    const file = randomBytes(size);
    expect((await loadVideo(serve(file), ["=a"])).equals(file)).toBe(true);
  });
  it("skips missing and oversized renditions", async () => {
    const big = serve(Buffer.alloc(512 * 1024), MAX_VIDEO_BYTES + 1);
    const good = Buffer.from("good");
    const get = async (suffix: string, range: string) =>
      suffix === "=a" ? fail(404) : suffix === "=b" ? big(suffix, range) : serve(good)(suffix, range);
    expect((await loadVideo(get, ["=a", "=b", "=c"])).equals(good)).toBe(true);
    await expect(loadVideo(get, ["=a", "=b"])).rejects.toMatchObject({ status: 413 });
  });
  it("retries a rendition Google is still building", async () => {
    const file = Buffer.from("video");
    const get = vi.fn(serve(file)).mockResolvedValueOnce(fail(500));
    expect((await loadVideo(get, ["=a"])).equals(file)).toBe(true);
  });
  it("reports denied requests without trying the rest", async () => {
    const get = vi.fn(async () => fail(403));
    await expect(loadVideo(get, ["=a", "=b"])).rejects.toMatchObject({ status: 403 });
    expect(get).toHaveBeenCalledTimes(1);
  });
  it("rejects truncated files", async () => {
    await expect(loadVideo(serve(Buffer.from("short"), 100), ["=a"])).rejects.toThrow("Incomplete");
  });
});

describe("VideoCache", () => {
  it("shares one load between concurrent requests", async () => {
    const load = vi.fn(async () => Buffer.alloc(1));
    const cache = new VideoCache();
    await Promise.all([cache.get("a", load), cache.get("a", load)]);
    await cache.get("a", load);
    expect(load).toHaveBeenCalledTimes(1);
  });
  it("drops the least recently used video when full", async () => {
    const load = vi.fn(async () => Buffer.alloc(4));
    const cache = new VideoCache(10);
    for (const key of ["a", "b", "a", "c"]) await cache.get(key, load);
    expect(load).toHaveBeenCalledTimes(3);
    await cache.get("a", load);
    expect(load).toHaveBeenCalledTimes(3);
    await cache.get("b", load);
    expect(load).toHaveBeenCalledTimes(4);
  });
  it("does not cache failures", async () => {
    const cache = new VideoCache();
    await expect(cache.get("a", async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect((await cache.get("a", async () => Buffer.alloc(2))).length).toBe(2);
  });
});
