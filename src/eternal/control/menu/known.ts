// Core 4.1.0 (boards M41Menu and M41New): the controllers Core knows, kept in Core's settings (`eternal.knownPads`), so the menu
// can show one that is switched off ("Last used Friday") and a new one gets its three steps once, by cable and wireless alike.
// Pure, with erasable types only (known.test.mjs); watchKnown.ts reads and writes it.

export type KnownPad = {
  kind: string; name: string; vendor: number; product: number;
  /** When it was last connected (epoch ms); 0: Core knows the model, but hasn't seen it since 4.1.0. */
  seen: number;
  /** Its three steps are done, skipped, or were never needed. */
  setup: boolean;
  /** Paired over Bluetooth when last seen (Unpair works with it off only through Windows, so this is for the words alone). */
  connection?: string | null;
};
export type KnownPads = Record<string, KnownPad>;
type Pad = { kind: string; name: string; vendor: number; product: number };

const hex = (n: number) => (n || 0).toString(16).padStart(4, "0");

/** One id per controller, not per connection: the Steam Controller's cable, puck and Bluetooth have ids of their own. */
export const padId = (pad: Pick<Pad, "kind" | "vendor" | "product">) => pad.kind === "generic" ? `generic:${hex(pad.vendor)}:${hex(pad.product)}` : pad.kind;

/** Every model Core had a page for before 4.1.0. */
export const MODELS = ["dualsense", "xbox", "steam", "steam2026", "pro3", "arcade", "n64", "gamecube", "wiimote", "guitar"] as const;
/** Without steps of their own: the remote and the guitar have their own pages, and no sticks to choose a feel for. */
const NO_STEPS = new Set(["wiimote", "guitar"]);
/** Steam's stand-in pad is never one of his controllers. */
const standIn = (pad: Pick<Pad, "kind" | "vendor">) => pad.kind === "steam-virtual" || (pad.kind === "generic" && pad.vendor === 0x28de);

/** The list at 4.1.0's first start. On a Core that was set up before, every model it had a page for counts as set up, and so
 *  does everything found in what Core keeps about controllers (`found`: "vvvv:pppp" ids) and everything connected now. */
export function firstList(before: { usedBefore: boolean; found: readonly string[]; connected: readonly Pad[] }, now: number): KnownPads {
  const out: KnownPads = {};
  if (!before.usedBefore) return out;
  for (const kind of MODELS) out[kind] = { kind, name: "", vendor: 0, product: 0, seen: 0, setup: true };
  for (const id of before.found) {
    const at = /^([0-9a-f]{4}):([0-9a-f]{4})/i.exec(id);
    if (!at) continue;
    const pad = { kind: "generic", name: "", vendor: parseInt(at[1], 16), product: parseInt(at[2], 16) };
    out[padId(pad)] = { ...pad, seen: 0, setup: true };
  }
  for (const pad of before.connected) if (!standIn(pad)) out[padId(pad)] = { ...plain(pad), seen: now, setup: true };
  return out;
}
const plain = (pad: Pad) => ({ kind: pad.kind, name: pad.name, vendor: pad.vendor, product: pad.product });

/** How often "last used" is written while a controller stays on. */
export const WRITE_EVERY = 30 * 60_000;

/** The list after these pads are seen; the same object when nothing is worth writing. A pad never seen before comes in without
 *  its steps done. */
export function seen(list: KnownPads, pads: readonly (Pad & { connection?: string | null })[], now: number): KnownPads {
  let out = list;
  for (const pad of pads) {
    if (standIn(pad)) continue;
    const id = padId(pad);
    const old = out[id];
    const connection = pad.connection ?? old?.connection ?? null;
    if (old && now - old.seen < WRITE_EVERY && (old.connection ?? null) === connection) continue;
    out = { ...out, [id]: { ...plain(pad), seen: now, setup: old?.setup ?? NO_STEPS.has(pad.kind), connection } };
  }
  return out;
}

/** The first of these pads whose three steps are still to come. */
export const waiting = <T extends Pad>(list: KnownPads | undefined, pads: readonly T[]): T | null =>
  list ? pads.find((pad) => !standIn(pad) && !NO_STEPS.has(pad.kind) && list[padId(pad)]?.setup === false) ?? null : null;

export const withSetup = (list: KnownPads, pad: Pad, now: number): KnownPads => {
  const id = padId(pad);
  return { ...list, [id]: { ...(list[id] ?? { ...plain(pad), seen: now }), setup: true } };
};

/** When a new controller's steps may come up by themselves: never over a game, a film, a menu, Setup or Core Control itself. */
export const mayAsk = (now: { games: number; launching: boolean; menu: boolean; video: boolean; page: boolean; setUp: boolean; asleep: boolean }) =>
  !now.games && !now.launching && !now.menu && !now.video && !now.page && now.setUp && !now.asleep;

/** "Last used today", "Last used Friday", "Last used Dec 12". */
export function lastUsed(at: number, now = Date.now()): string {
  if (!at) return "";
  const day = (ms: number) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : days < 7 ? new Date(at).toLocaleDateString("en-US", { weekday: "long" }) : shortDate(at, now);
}
/** "Today", "Jan 2", "Jan 2, 2026" in another year. */
export function shortDate(at: number, now = Date.now()): string {
  const a = new Date(at), b = new Date(now);
  if (a.toDateString() === b.toDateString()) return "Today";
  return a.toLocaleDateString("en-US", a.getFullYear() === b.getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}
