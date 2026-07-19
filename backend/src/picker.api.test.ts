import { afterEach, describe, expect, it, vi } from "vitest";
import { createSession, getSession, listMediaItems } from "./picker.js";

describe("picker API wrappers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("createSession posts and returns JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ id: "s1", pickerUri: "https://photos.app/p" }),
            { status: 200 },
          ),
      ),
    );
    const session = await createSession("token");
    expect(session.id).toBe("s1");
    expect(vi.mocked(fetch).mock.calls[0]![1]?.method).toBe("POST");
  });

  it("getSession GETs the session id", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (url: string | URL | Request) => {
          expect(String(url)).toContain("/sessions/s1");
          return new Response(
            JSON.stringify({ id: "s1", pickerUri: "u", mediaItemsSet: true }),
            { status: 200 },
          );
        },
      ),
    );
    const session = await getSession("token", "s1");
    expect(session.mediaItemsSet).toBe(true);
  });

  it("listMediaItems paginates", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            mediaItems: [{ id: "a" }],
            nextPageToken: "p2",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ mediaItems: [{ id: "b" }] }), {
          status: 200,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const items = await listMediaItems("token", "s1");
    expect(items.map((i) => i.id)).toEqual(["a", "b"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws when picker returns an error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("denied", { status: 403 })),
    );
    await expect(createSession("token")).rejects.toThrow(/sessions.create failed/);
  });
});
