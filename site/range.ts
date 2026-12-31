/** The bytes from `start` to `end`, both included. */
export interface Span {
  start: number;
  end: number;
}

/** What a Range header asks of a file of `size` bytes. "whole": nothing, several ranges or nonsense; "none": bytes the file does not have. */
export function askedSpan(range: string | null, size: number): Span | 'whole' | 'none' {
  const [, from, to] = /^bytes=[ \t]*(\d*)-(\d*)[ \t]*$/i.exec(range ?? '') ?? [];
  if (!from && !to) return 'whole';
  if (!from) return Number(to) > 0 && size > 0 ? { start: Math.max(0, size - Number(to)), end: size - 1 } : 'none';
  if (to && Number(to) < Number(from)) return 'whole';
  if (Number(from) >= size) return 'none';
  return { start: Number(from), end: to ? Math.min(Number(to), size - 1) : size - 1 };
}

/** If-None-Match: a list of tags, weak or strong, or "*". */
export function alreadyHas(ifNoneMatch: string | null, etag: string | null): boolean {
  if (!ifNoneMatch || !etag) return false;
  const bare = (tag: string) => tag.trim().replace(/^W\//, '');
  return ifNoneMatch.trim() === '*' || ifNoneMatch.split(',').some((tag) => bare(tag) === bare(etag));
}

/** If-Range: a part only fits to what the browser has if the tag is the very same and strong. A date never is: files carry none. */
export const sameFile = (ifRange: string | null, etag: string | null): boolean => ifRange === null || (ifRange.trim() === etag && !etag.startsWith('W/'));
