import { describe, expect, it, vi } from "vitest";

const { FirestoreMock } = vi.hoisted(() => ({
  FirestoreMock: vi.fn(function FirestoreMock(
    this: { projectId?: string },
    opts?: { projectId: string },
  ) {
    this.projectId = opts?.projectId;
    return this;
  }),
}));

vi.mock("@google-cloud/firestore", async () => {
  const actual = await vi.importActual<typeof import("@google-cloud/firestore")>(
    "@google-cloud/firestore",
  );
  return { ...actual, Firestore: FirestoreMock };
});

import { Timestamp } from "@google-cloud/firestore";
import { Store, generatePairCode, toPlaylistItem } from "./store.js";

type DocData = Record<string, unknown>;

function createMemoryDb() {
  const docs = new Map<string, DocData>();

  function path(collection: string, id: string): string {
    return `${collection}/${id}`;
  }

  function docRef(collection: string, id: string) {
    const key = path(collection, id);
    return {
      get: async () => {
        const data = docs.get(key);
        return {
          exists: data !== undefined,
          data: () => data,
          ref: {
            set: async (partial: DocData, opts?: { merge?: boolean }) => {
              const prev = docs.get(key) ?? {};
              docs.set(
                key,
                opts?.merge ? { ...prev, ...partial } : { ...partial },
              );
            },
          },
        };
      },
      set: async (data: DocData, opts?: { merge?: boolean }) => {
        const prev = docs.get(key) ?? {};
        docs.set(key, opts?.merge ? { ...prev, ...data } : { ...data });
      },
    };
  }

  return {
    docs,
    collection: (name: string) => ({
      doc: (id: string) => docRef(name, id),
    }),
    runTransaction: async (fn: (tx: {
      get: (ref: ReturnType<typeof docRef>) => Promise<{
        exists: boolean;
        data: () => DocData | undefined;
      }>;
      set: (
        ref: ReturnType<typeof docRef>,
        data: DocData,
        opts?: { merge?: boolean },
      ) => void;
    }) => Promise<void>) => {
      const writes: Array<() => Promise<void>> = [];
      await fn({
        get: async (ref) => ref.get(),
        set: (ref, data, opts) => {
          writes.push(() => ref.set(data, opts));
        },
      });
      for (const write of writes) {
        await write();
      }
    },
  };
}

describe("toPlaylistItem", () => {
  it("maps photos by default", () => {
    expect(
      toPlaylistItem({
        id: "1",
        mediaFile: { mimeType: "image/jpeg", filename: "a.jpg" },
      }),
    ).toEqual({
      id: "1",
      type: "photo",
      mime: "image/jpeg",
      filename: "a.jpg",
    });
  });

  it("maps VIDEO type and video mime to video", () => {
    expect(toPlaylistItem({ id: "2", type: "VIDEO" }).type).toBe("video");
    expect(
      toPlaylistItem({
        id: "3",
        mediaFile: { mimeType: "video/mp4", filename: "b.mp4" },
      }).type,
    ).toBe("video");
  });

  it("falls back to id as filename", () => {
    expect(toPlaylistItem({ id: "xyz" }).filename).toBe("xyz");
  });
});

describe("generatePairCode", () => {
  it("returns a 6-character Crockford-like code", () => {
    const code = generatePairCode();
    expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  });

  it("does not include ambiguous characters", () => {
    for (let i = 0; i < 50; i++) {
      const code = generatePairCode();
      expect(code).not.toMatch(/[01IO]/);
    }
  });
});

describe("Store", () => {
  it("upserts user with refresh token and reads them back", async () => {
    const db = createMemoryDb();
    const store = new Store(db as never);

    await store.upsertUser(
      "user-1",
      { email: "a@example.com", name: "Ada" },
      {
        accessToken: "access",
        refreshToken: "refresh",
        expiresAt: 1_700_000_000_000,
      },
    );

    const user = await store.getUser("user-1");
    expect(user).toMatchObject({
      email: "a@example.com",
      name: "Ada",
      accessToken: "access",
      refreshToken: "refresh",
      expiresAt: 1_700_000_000_000,
    });
    expect(user?.updatedAt).toBeInstanceOf(Timestamp);
  });

  it("reuses existing refresh token when Google omits it", async () => {
    const db = createMemoryDb();
    const store = new Store(db as never);

    await store.upsertUser(
      "user-1",
      { email: "a@example.com" },
      {
        accessToken: "old",
        refreshToken: "keep-me",
        expiresAt: 1,
      },
    );
    await store.upsertUser(
      "user-1",
      { email: "a@example.com" },
      {
        accessToken: "new",
        refreshToken: undefined,
        expiresAt: 2,
      },
    );

    const user = await store.getUser("user-1");
    expect(user?.refreshToken).toBe("keep-me");
    expect(user?.accessToken).toBe("new");
  });

  it("throws when no refresh token exists to keep", async () => {
    const db = createMemoryDb();
    const store = new Store(db as never);

    await expect(
      store.upsertUser(
        "missing",
        {},
        { accessToken: "a", refreshToken: undefined, expiresAt: 1 },
      ),
    ).rejects.toThrow(/No refresh token/);
  });

  it("returns null for unknown users", async () => {
    const store = new Store(createMemoryDb() as never);
    await expect(store.getUser("nobody")).resolves.toBeNull();
  });

  it("saves and loads playlists with default config", async () => {
    const store = new Store(createMemoryDb() as never);
    const items = [
      { id: "p1", type: "photo" as const, mime: "image/jpeg", filename: "a.jpg" },
    ];

    await store.savePlaylist("user-1", "session-1", items);
    const playlist = await store.getPlaylist("user-1");

    expect(playlist).toMatchObject({
      pickerSessionId: "session-1",
      items,
      config: { photoDwellSeconds: 10, shuffle: true },
    });
    expect(playlist?.updatedAt).toBeInstanceOf(Timestamp);
  });

  it("returns null for missing playlists", async () => {
    const store = new Store(createMemoryDb() as never);
    await expect(store.getPlaylist("nobody")).resolves.toBeNull();
  });

  it("starts a pending pairing", async () => {
    const db = createMemoryDb();
    const store = new Store(db as never);
    const before = Date.now();

    const { code, expiresAt } = await store.startPairing(5);

    expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + 5 * 60_000 - 50);
    expect(expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 5 * 60_000 + 50);

    const pairing = await store.getPairing(code);
    expect(pairing?.status).toBe("pending");
    expect(pairing?.code).toBe(code);
  });

  it("expires pending pairings past expiresAt", async () => {
    const db = createMemoryDb();
    db.docs.set("pairings/ABC123", {
      code: "ABC123",
      status: "pending",
      createdAt: Timestamp.fromMillis(Date.now() - 60_000),
      expiresAt: Timestamp.fromMillis(Date.now() - 1_000),
    });
    const store = new Store(db as never);

    const result = await store.getPairing("abc123");
    expect(result?.status).toBe("expired");
    expect(db.docs.get("pairings/ABC123")).toMatchObject({ status: "expired" });
  });

  it("returns null for unknown pairing codes", async () => {
    const store = new Store(createMemoryDb() as never);
    await expect(store.getPairing("ZZZZZZ")).resolves.toBeNull();
  });

  it("claims a pairing and creates a device", async () => {
    const db = createMemoryDb();
    const store = new Store(db as never);
    const { code } = await store.startPairing();

    const { deviceToken } = await store.claimPairing(code.toLowerCase(), "user-1");
    expect(deviceToken).toMatch(/^[a-f0-9]{48}$/);

    const pairing = await store.getPairing(code);
    expect(pairing).toMatchObject({
      status: "linked",
      userId: "user-1",
      deviceToken,
    });

    const device = await store.getDevice(deviceToken);
    expect(device).toMatchObject({ userId: "user-1" });
    expect(device?.createdAt).toBeInstanceOf(Timestamp);
  });

  it("rejects claim for unknown, expired, and already-linked codes", async () => {
    const db = createMemoryDb();
    const store = new Store(db as never);

    await expect(store.claimPairing("MISSING", "user-1")).rejects.toThrow(
      /Unknown pairing code/,
    );

    db.docs.set("pairings/EXPIRED", {
      code: "EXPIRED",
      status: "pending",
      createdAt: Timestamp.fromMillis(Date.now() - 60_000),
      expiresAt: Timestamp.fromMillis(Date.now() - 1_000),
    });
    await expect(store.claimPairing("EXPIRED", "user-1")).rejects.toThrow(
      /expired/i,
    );

    db.docs.set("pairings/LINKED", {
      code: "LINKED",
      status: "linked",
      userId: "other",
      deviceToken: "tok",
      createdAt: Timestamp.now(),
      expiresAt: Timestamp.fromMillis(Date.now() + 60_000),
    });
    await expect(store.claimPairing("LINKED", "user-1")).rejects.toThrow(
      /already used/i,
    );
  });

  it("rejects claim when status is expired even if expiresAt is future", async () => {
    const db = createMemoryDb();
    db.docs.set("pairings/STALE", {
      code: "STALE",
      status: "expired",
      createdAt: Timestamp.now(),
      expiresAt: Timestamp.fromMillis(Date.now() + 60_000),
    });
    const store = new Store(db as never);
    await expect(store.claimPairing("STALE", "user-1")).rejects.toThrow(
      /expired/i,
    );
  });

  it("returns null for unknown devices", async () => {
    const store = new Store(createMemoryDb() as never);
    await expect(store.getDevice("missing")).resolves.toBeNull();
  });

  it("constructs Firestore from a project id string", () => {
    FirestoreMock.mockClear();
    new Store("roku-test");
    expect(FirestoreMock).toHaveBeenCalledWith({ projectId: "roku-test" });
  });
});
