// Core 2.4.0: which controller is this? One list for every screen (code-cleanup H3): kinds.json, which Rust reads too
// (src-tauri/src/eternal/pads.rs), so Settings › Controllers, Core Control, the menus' remaps and the shortcuts can
// never disagree about a pad again. Plain TypeScript with only erasable types, so node's test runner loads it as is.
import table from "./kinds.json" with { type: "json" };

export type PadKind = "dualsense" | "xbox" | "steam" | "steam2026" | "pro3" | "arcade" | "n64" | "gamecube" | "wiimote" | "steam-virtual" | "generic";
export type PadFamily = "playstation" | "xbox" | "nintendo" | "steam";
export type PadIdentity = { kind: PadKind; family: PadFamily; label: string };

type Rule = { kind: string; family?: string; vendor?: string; products?: string[]; words?: string[]; within?: Rule[] };
type Table = { kinds: Record<string, { label: string; family: string }>; rules: Rule[] };
const TABLE = table as unknown as Table;

const hex = (value: number | null | undefined) => (value ?? 0).toString(16).padStart(4, "0");

function matches(rule: Rule, vendor: string, product: string, name: string) {
  const byId = !!rule.vendor && rule.vendor === vendor && (!rule.products || rule.products.includes(product));
  return byId || (rule.words ?? []).some((word) => name.includes(word));
}

/** The kind, button family and plain name of a pad, from its USB ids and the name it reports. */
export function identify(vendor: number | null | undefined, product: number | null | undefined, name: string | null | undefined): PadIdentity {
  const v = hex(vendor), p = hex(product), lower = (name ?? "").toLowerCase();
  for (const rule of TABLE.rules) {
    if (!matches(rule, v, p, lower)) continue;
    const inner = (rule.within ?? []).find((sub) => matches(sub, v, p, lower));
    return described((inner ?? rule).kind, inner?.family ?? rule.family);
  }
  return described("generic");
}

function described(kind: string, family?: string): PadIdentity {
  const known = TABLE.kinds[kind] ?? TABLE.kinds.generic;
  return { kind: kind as PadKind, family: (family ?? known.family) as PadFamily, label: known.label };
}

/** Kind alone (Core Control's profiles are kept per kind). */
export function padKind(vendor: number | null | undefined, product: number | null | undefined, name: string | null | undefined): PadKind {
  return identify(vendor, product, name).kind;
}

/** A Steam Controller of either generation. */
export const isSteamController = (kind: string | null | undefined) => kind === "steam" || kind === "steam2026";
