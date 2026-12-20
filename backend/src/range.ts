export type ByteRange = { start: number; end: number };

/** Parse a single-range header. Returns null if unsatisfiable, undefined if it should be ignored. */
export function parseRange(
  header: string | undefined,
  total: number,
): ByteRange | null | undefined {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
  if (!match || (!match[1] && !match[2])) {
    return undefined;
  }
  if (!match[1]) {
    const length = Math.min(Number(match[2]), total);
    return length > 0 ? { start: total - length, end: total - 1 } : null;
  }
  const start = Number(match[1]);
  if (start >= total) {
    return null;
  }
  const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
  return end >= start ? { start, end } : undefined;
}
