import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

const REQUIRED = {
  OAUTH_CLIENT_ID: "client-id",
  OAUTH_CLIENT_SECRET: "client-secret",
  SESSION_SIGNING_KEY: "session-key",
};

describe("loadConfig", () => {
  afterEach(() => {
    // no shared mutation beyond explicit env objects
  });

  it("loads required values and defaults", () => {
    const cfg = loadConfig({ ...REQUIRED });
    expect(cfg.port).toBe(8080);
    expect(cfg.baseUrl).toBe("http://localhost:8080");
    expect(cfg.projectId).toBe("roku-502821");
    expect(cfg.oauthClientId).toBe("client-id");
    expect(cfg.oauthScopes).toContain("photospicker.mediaitems.readonly");
  });

  it("honors PORT and BASE_URL", () => {
    const cfg = loadConfig({
      ...REQUIRED,
      PORT: "9090",
      BASE_URL: "https://example.com/",
      GCP_PROJECT_ID: "my-project",
    });
    expect(cfg.port).toBe(9090);
    expect(cfg.baseUrl).toBe("https://example.com");
    expect(cfg.projectId).toBe("my-project");
  });

  it("rejects missing secrets", () => {
    expect(() => loadConfig({})).toThrow(/OAUTH_CLIENT_ID/);
  });

  it("rejects REPLACE_ME placeholders", () => {
    expect(() =>
      loadConfig({
        ...REQUIRED,
        OAUTH_CLIENT_SECRET: "REPLACE_ME",
      }),
    ).toThrow(/OAUTH_CLIENT_SECRET/);
  });
});
