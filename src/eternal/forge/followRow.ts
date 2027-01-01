/** Forge's Installed list keeps the focus on its row (3.4.0, code check 19: a download finishing above must not shift it).
 *  Core 4.1.0 (Vonn, 1 Jan: "it won't scroll down past the first chest"): only when the list changed. A press that moved
 *  the focus takes the new row; before, it was sent back to the row it came from, so Down never left the first one. */
export type Followed = { key: string; keys: string; focus: number };

/** One key per row: two rows that share one (two choices of one pack) get a number, or the second could never be told apart. */
export function uniqueKeys(keys: string[]): string[] {
  const seen = new Map<string, number>();
  return keys.map((key) => {
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    return count === 1 ? key : `${key}#${count}`;
  });
}

/** What to remember, and where the focus goes when the list changed under it (undefined: it stays). */
export function followRow(was: Followed, keys: string[], focus: number): { now: Followed; move?: number } {
  const joined = keys.join("\n");
  const at = Math.max(0, Math.min(focus, keys.length - 1));
  const moved = focus === was.focus && joined !== was.keys && was.key ? keys.indexOf(was.key) : -1;
  if (moved >= 0 && moved !== focus) return { now: { key: was.key, keys: joined, focus: moved }, move: moved };
  return { now: { key: keys[at] ?? "", keys: joined, focus } };
}
