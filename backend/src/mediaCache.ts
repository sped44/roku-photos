import type { PickedMediaItem } from "./picker.js";

type Entry = { items: Map<string, PickedMediaItem>; fetchedAt: number };

/** Google base URLs last 60 minutes; stop using them before that. */
export const MAX_AGE_MS = 50 * 60_000;
/** Past this age, serve the cached list but refresh it in the background. */
export const REFRESH_AGE_MS = 35 * 60_000;

/**
 * Caches a picker session's media items. Listing a large selection takes many
 * sequential Google calls, far too slow to repeat for every slide.
 */
export class MediaCache {
  private entries = new Map<string, Entry>();
  private inflight = new Map<string, Promise<Entry>>();

  constructor(private now: () => number = Date.now) {}

  async get(
    key: string,
    load: () => Promise<PickedMediaItem[]>,
    minFetchedAt = 0,
  ): Promise<Entry> {
    const entry = this.entries.get(key);
    const age = entry ? this.now() - entry.fetchedAt : Infinity;
    if (entry && age < MAX_AGE_MS && entry.fetchedAt >= minFetchedAt) {
      if (age > REFRESH_AGE_MS) {
        this.refresh(key, load).catch((err) =>
          console.error("Background media list refresh failed", err),
        );
      }
      return entry;
    }
    return this.refresh(key, load);
  }

  private refresh(
    key: string,
    load: () => Promise<PickedMediaItem[]>,
  ): Promise<Entry> {
    const pending = this.inflight.get(key);
    if (pending) {
      return pending;
    }
    const promise = (async () => {
      try {
        const items = await load();
        const entry = {
          items: new Map(items.map((i) => [i.id, i])),
          fetchedAt: this.now(),
        };
        for (const [k, e] of this.entries) {
          if (this.now() - e.fetchedAt >= MAX_AGE_MS) {
            this.entries.delete(k);
          }
        }
        this.entries.set(key, entry);
        return entry;
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, promise);
    return promise;
  }
}
