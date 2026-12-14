// Safe array read that works with "noUncheckedIndexedAccess": true.
export function at<T>(arr: readonly T[], i: number): T {
  const v = arr[i];
  if (v === undefined) throw new Error(`Index ${i} is out of range`);
  return v;
}

/*
  Compare fractional-index keys byte by byte (plain `<`), the way the library defines "smaller". 
  Sorting in JavaScript keeps the order right even if a DB column lacks COLLATE "C".
*/
export function byPosition(
  a: { position: string },
  b: { position: string },
): number {
  if (a.position < b.position) return -1;
  if (a.position > b.position) return 1;
  return 0;
}

// The largest key in a list, or null for an empty list.
export function lastPosition(
  rows: readonly { position: string }[],
): string | null {
  let max: string | null = null;
  for (const r of rows) {
    if (max === null || r.position > max) max = r.position;
  }
  return max;
}
