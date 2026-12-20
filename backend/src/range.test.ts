import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { describe, expect, it } from "vitest";
import { parseRange, sliceStream } from "./range.js";

describe("parseRange", () => {
  it.each([
    ["bytes=0-", { start: 0, end: 99 }],
    ["bytes=10-19", { start: 10, end: 19 }],
    ["bytes=90-500", { start: 90, end: 99 }],
    ["bytes=-5", { start: 95, end: 99 }],
    ["bytes=100-", null],
    ["bytes=-0", null],
    ["bytes=5-2", undefined],
    ["bytes=0-1,4-5", undefined],
    ["bytes=-", undefined],
    [undefined, undefined],
  ])("%s", (header, expected) => {
    expect(parseRange(header, 100)).toEqual(expected);
  });
});

describe("sliceStream", () => {
  it.each([
    [0, 9, "0123456789"],
    [2, 6, "23456"],
    [3, 3, "3"],
    [8, 9, "89"],
  ])("keeps bytes %i-%i across chunks", async (start, end, expected) => {
    const chunks = ["0123", "456", "789"].map((c) => Buffer.from(c));
    const out = await buffer(Readable.from(chunks).pipe(sliceStream({ start, end })));
    expect(out.toString()).toBe(expected);
  });
});
