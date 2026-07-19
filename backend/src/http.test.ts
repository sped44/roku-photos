import { describe, expect, it } from "vitest";
import {
  deviceTokenFrom,
  isAllowedMediaUpstream,
  normalizePairCode,
  publicBaseUrl,
} from "./http.js";

function mockReq(partial: {
  host?: string;
  protocol?: string;
  authorization?: string;
  query?: Record<string, string>;
}) {
  return {
    protocol: partial.protocol ?? "http",
    get: (name: string) => (name.toLowerCase() === "host" ? partial.host : undefined),
    header: (name: string) =>
      name.toLowerCase() === "authorization" ? partial.authorization : undefined,
    query: partial.query ?? {},
  };
}

describe("publicBaseUrl", () => {
  it("prefers PUBLIC_BASE_URL env", () => {
    const req = mockReq({ host: "ignored.example", protocol: "http" });
    expect(
      publicBaseUrl(req, "http://localhost:8080", "https://app.example.com/"),
    ).toBe("https://app.example.com");
  });

  it("uses request host when env is unset", () => {
    const req = mockReq({ host: "192.168.1.10:8080", protocol: "http" });
    expect(publicBaseUrl(req, "http://localhost:8080")).toBe(
      "http://192.168.1.10:8080",
    );
  });

  it("falls back to configured base URL", () => {
    const req = mockReq({});
    expect(publicBaseUrl(req, "http://localhost:8080/")).toBe(
      "http://localhost:8080",
    );
  });
});

describe("deviceTokenFrom", () => {
  it("reads Bearer authorization", () => {
    const req = mockReq({ authorization: "Bearer abc123" });
    expect(deviceTokenFrom(req)).toBe("abc123");
  });

  it("reads token query param", () => {
    const req = mockReq({ query: { token: "from-query" } });
    expect(deviceTokenFrom(req)).toBe("from-query");
  });

  it("returns null when missing", () => {
    expect(deviceTokenFrom(mockReq({}))).toBeNull();
  });
});

describe("isAllowedMediaUpstream", () => {
  it("allows Google Photos hosts", () => {
    expect(
      isAllowedMediaUpstream("https://lh3.googleusercontent.com/p/abc=w100"),
    ).toBe(true);
    expect(
      isAllowedMediaUpstream("https://video-downloads.googleusercontent.com/x"),
    ).toBe(true);
  });

  it("rejects other hosts", () => {
    expect(isAllowedMediaUpstream("https://evil.example/x")).toBe(false);
    expect(isAllowedMediaUpstream("http://lh3.googleusercontent.com/x")).toBe(
      false,
    );
  });
});

describe("normalizePairCode", () => {
  it("uppercases and strips separators", () => {
    expect(normalizePairCode("ab-c1 23")).toBe("ABC123");
  });
});
