/** Cloud Run rejects responses that declare a length over 32 MiB. */
export const MAX_VIDEO_BYTES = 31 * 1024 * 1024;
const CHUNK_BYTES = 512 * 1024;
const PARALLEL_CHUNKS = 12;
const ATTEMPTS = 3;

type Size = { width?: number; height?: number };
type GetRange = (suffix: string, range: string) => Promise<Response>;

export class VideoError extends Error {
  constructor(public status: number) {
    super(`No playable version of this video (${status})`);
  }
}

/**
 * Google Photos rendition suffixes to try, best first. Roku's H.264 decoder
 * can't play frames taller than 1088 pixels, which rules out portrait 1080p
 * (1080x1920) and 720p (720x1280), leaving 360x640. These renditions are
 * undocumented, and some videos lack the larger ones.
 */
export function videoSuffixes(size: Size = {}): string[] {
  const portrait = (size.height ?? 0) > (size.width ?? 0);
  return portrait ? ["=m18"] : ["=m37", "=m22", "=m18"];
}

type Chunk = { status: number; total: number; body?: Buffer };

/**
 * Fetch one piece of a rendition. Google builds missing renditions on demand:
 * the first request often fails with a 500 and a retry then succeeds.
 */
async function fetchChunk(get: GetRange, suffix: string, start: number, end: number): Promise<Chunk> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await get(suffix, `bytes=${start}-${end}`);
      if (res.status !== 206) {
        await res.body?.cancel();
        if (res.status >= 500 && attempt < ATTEMPTS) {
          continue;
        }
        // Without range support the file can't be fetched quickly enough.
        return { status: res.ok ? 502 : res.status, total: 0 };
      }
      const total = Number(res.headers.get("content-range")?.split("/")[1]);
      const body = Buffer.from(await res.arrayBuffer());
      if (!(total > 0) || body.length !== Math.min(end + 1, total) - start) {
        throw new Error("Incomplete video chunk");
      }
      return { status: 206, total, body };
    } catch (err) {
      if (attempt >= ATTEMPTS) {
        throw err;
      }
    }
  }
}

/**
 * Download the best rendition that fits in one response. Google sends these at
 * roughly playback speed per connection, while Roku wants most of the file
 * before it starts and gives up after 30 seconds, so fetch pieces in parallel.
 */
export async function loadVideo(get: GetRange, suffixes: string[]): Promise<Buffer> {
  let status = 404;
  for (const suffix of suffixes) {
    const first = await fetchChunk(get, suffix, 0, CHUNK_BYTES - 1);
    if (first.status === 401 || first.status === 403) {
      throw new VideoError(first.status);
    }
    if (!first.body) {
      status = first.status;
      continue;
    }
    const { total } = first;
    if (total > MAX_VIDEO_BYTES) {
      status = 413;
      continue;
    }

    const video = Buffer.alloc(total);
    first.body.copy(video);
    let next = CHUNK_BYTES;
    const worker = async () => {
      while (next < total) {
        const start = next;
        next += CHUNK_BYTES;
        const end = Math.min(start + CHUNK_BYTES, total) - 1;
        const chunk = await fetchChunk(get, suffix, start, end);
        if (!chunk.body || chunk.total !== total) {
          throw new VideoError(chunk.body ? 502 : chunk.status);
        }
        chunk.body.copy(video, start);
      }
    };
    await Promise.all(Array.from({ length: PARALLEL_CHUNKS }, worker));
    return video;
  }
  throw new VideoError(status);
}

/** Keeps recently loaded videos in memory, dropping the least recently used. */
export class VideoCache {
  private videos = new Map<string, Buffer>();
  private inflight = new Map<string, Promise<Buffer>>();
  private bytes = 0;

  constructor(private maxBytes = 200 * 1024 * 1024) {}

  async get(key: string, load: () => Promise<Buffer>): Promise<Buffer> {
    const cached = this.videos.get(key);
    if (cached) {
      this.videos.delete(key);
      this.videos.set(key, cached);
      return cached;
    }
    const pending = this.inflight.get(key);
    if (pending) {
      return pending;
    }
    const promise = load()
      .then((video) => {
        this.videos.set(key, video);
        this.bytes += video.length;
        for (const [oldest, old] of this.videos) {
          if (this.bytes <= this.maxBytes || oldest === key) {
            break;
          }
          this.videos.delete(oldest);
          this.bytes -= old.length;
        }
        return video;
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, promise);
    return promise;
  }
}
