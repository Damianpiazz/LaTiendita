/**
 * Page buttons of the admin tables. Shows the first/last page and a window
 * around the current page so the active position is always visible.
 */
export function buildPageTokens(
  pageCount: number,
  current = 1,
): (number | "ellipsis")[] {
  if (pageCount <= 5) {
    return Array.from({ length: pageCount }, (_, index) => index + 1);
  }

  const pages = new Set<number>([1, pageCount, current - 1, current, current + 1]);
  const sorted = [...pages]
    .filter((page) => page >= 1 && page <= pageCount)
    .sort((a, b) => a - b);

  const tokens: (number | "ellipsis")[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const page = sorted[i];
    const prev = sorted[i - 1];
    if (prev !== undefined && page - prev > 1) {
      tokens.push("ellipsis");
    }
    tokens.push(page);
  }

  return tokens;
}
