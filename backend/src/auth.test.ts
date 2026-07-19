import { afterEach, describe, expect, it, vi } from "vitest";
import { authUrl, ensureFreshToken, exchangeCode } from "./auth.js";
import type { AppConfig } from "./config.js";

const cfg: AppConfig = {
  port: 8080,
  baseUrl: "http://localhost:8080",
  projectId: "roku-502821",
  oauthClientId: "cid",
  oauthClientSecret: "csecret",
  sessionSigningKey: "skey",
  oauthScopes: "scope-a scope-b",
};

describe("authUrl", () => {
  it("builds a Google OAuth URL with expected params", () => {
    const url = new URL(authUrl(cfg, "state123"));
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("client_id")).toBe("cid");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "http://localhost:8080/oauth/callback",
    );
    expect(url.searchParams.get("state")).toBe("state123");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("scope")).toContain("scope-a");
  });
});

describe("exchangeCode", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("exchanges an auth code for tokens", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              access_token: "access",
              refresh_token: "refresh",
              expires_in: 3600,
            }),
            { status: 200 },
          ),
      ),
    );

    const tokens = await exchangeCode(cfg, "code-1");
    expect(tokens.accessToken).toBe("access");
    expect(tokens.refreshToken).toBe("refresh");
    expect(tokens.expiresAt).toBeGreaterThan(Date.now());

    const call = vi.mocked(fetch).mock.calls[0]!;
    expect(String(call[0])).toContain("oauth2.googleapis.com/token");
  });

  it("throws on token exchange failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("nope", { status: 400 })),
    );
    await expect(exchangeCode(cfg, "bad")).rejects.toThrow(/Token exchange failed/);
  });
});

describe("ensureFreshToken", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the same tokens when still fresh", async () => {
    const tokens = {
      accessToken: "a",
      refreshToken: "r",
      expiresAt: Date.now() + 120_000,
    };
    await expect(ensureFreshToken(cfg, tokens)).resolves.toEqual(tokens);
  });

  it("refreshes when near expiry", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ access_token: "new-access", expires_in: 3600 }),
            { status: 200 },
          ),
      ),
    );

    const refreshed = await ensureFreshToken(cfg, {
      accessToken: "old",
      refreshToken: "r",
      expiresAt: Date.now() + 10_000,
    });
    expect(refreshed.accessToken).toBe("new-access");
    expect(refreshed.refreshToken).toBe("r");
  });

  it("throws when expired without refresh token", async () => {
    await expect(
      ensureFreshToken(cfg, {
        accessToken: "old",
        expiresAt: Date.now() - 1,
      }),
    ).rejects.toThrow(/no refresh token/);
  });
});
