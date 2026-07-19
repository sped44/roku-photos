import { describe, expect, it } from "vitest";
import { durationToMs } from "./picker.js";

describe("durationToMs", () => {
  it("uses fallback when value is missing", () => {
    expect(durationToMs(undefined, 2000)).toBe(2000);
  });

  it("parses whole-second durations", () => {
    expect(durationToMs("5s", 2000)).toBe(5000);
  });

  it("parses fractional seconds", () => {
    expect(durationToMs("1.5s", 2000)).toBe(1500);
  });

  it("enforces a 500ms minimum", () => {
    expect(durationToMs("0.1s", 2000)).toBe(500);
  });

  it("falls back on invalid formats", () => {
    expect(durationToMs("500ms", 2000)).toBe(2000);
    expect(durationToMs("nope", 2000)).toBe(2000);
  });
});
