// Core 4.1.0 (board M41Props, drawing 119): a game's settings in seven sections. Two pages held them before, Core's Game settings
// and Aster's Properties, and some settings were on both; now every row of both is on one page, once. React-free, so a test
// counts the rows before and after (gameSections.test.mjs).

export type CoreSectionId = "play" | "performance" | "picture" | "controller" | "saves" | "mods" | "look";

/** Core's own rows carry this before their id (Aster's carry "property-"), since both pages have a "launch-options". */
export const CORE_ROW = "core-row-";

/** Every row, in the order it shows. One named nowhere shows at the end of Play, never nowhere. */
export const CORE_SECTIONS: readonly { id: CoreSectionId; rows: readonly string[] }[] = [
  { id: "play", rows: ["core-row-emulation", "core-row-emulator", "core-row-hardcore", "core-romm-version", "core-row-steam-way", "property-steam-way", "core-row-program",
    "property-executable", "property-launch-options", "core-row-launch-options", "core-row-skip-launcher", "property-skip-launcher", "property-epic-overlay",
    "core-row-files-language", "property-language", "property-launcher"] },
  { id: "performance", rows: ["core-row-lossless", "property-core-lossless", "property-lossless", "core-row-frame-limit", "core-row-frame-room", "core-row-four-k",
    "core-row-optiscaler", "property-optiscaler", "property-dlss", "core-row-overlay", "core-row-power-mode", "property-power", "core-row-aster-vision", "property-in-game"] },
  { id: "picture", rows: ["core-row-hdr", "property-hdr", "property-hdr-reset", "core-second-open", "core-second-tv", "core-lights-game"] },
  { id: "controller", rows: ["core-row-controller-sees", "core-row-controller-pin", "core-row-controller-buttons", "core-row-controller-layout", "property-dualsense-xbox", "property-pad-type", "property-pad-control", "core-row-mouse-on-open"] },
  { id: "saves", rows: ["core-saves", "core-store-saves", "property-cloud-saves", "core-row-saves-none"] },
  { id: "mods", rows: ["core-forge-profile", "core-forge-rom-choice", "enhancements", "core-dlc", "core-walkthrough", "core-row-files-move", "property-move",
    "property-compress", "core-row-files-check", "property-verify", "property-folder", "core-row-files-wiki", "property-pcgamingwiki"] },
  { id: "look", rows: ["artwork", "theme", "curtain", "property-name", "property-sort-name", "core-row-sort-as", "property-tag", "core-row-tag",
    "property-metadata", "property-association", "property-hidden"] },
];

/** The same setting on both pages: the first is the one that shows, the other only where the first isn't there. */
export const TWINS: readonly (readonly [shown: string, other: string])[] = [
  ["property-launch-options", "core-row-launch-options"], ["property-sort-name", "core-row-sort-as"], ["property-tag", "core-row-tag"],
  ["core-row-steam-way", "property-steam-way"], ["core-row-program", "property-executable"], ["core-row-skip-launcher", "property-skip-launcher"],
  ["core-row-files-language", "property-language"], ["core-row-files-move", "property-move"], ["core-row-files-check", "property-verify"],
  ["core-row-files-wiki", "property-pcgamingwiki"], ["core-row-lossless", "property-core-lossless"], ["core-row-optiscaler", "property-optiscaler"],
  ["core-row-power-mode", "property-power"], ["core-row-aster-vision", "property-in-game"], ["core-row-hdr", "property-hdr"],
];

const placed = new Map(CORE_SECTIONS.flatMap((section) => section.rows.map((row) => [row, section.id] as const)));
export const sectionOf = (id: string): CoreSectionId => placed.get(id) ?? "play";

type Row = { id: string; checked?: boolean; disabled?: boolean };

/** One row for each setting. Of two, the other stays when it's a switch that's on by itself (Aster's Skip the launcher has its
 *  own record, so it must be possible to turn off), and takes the place of one that can't be used. */
export function withoutTwins<I extends Row>(rows: readonly I[]): I[] {
  const by = new Map(rows.map((row) => [row.id, row]));
  const gone = new Set<string>();
  for (const [shown, other] of TWINS) {
    const first = by.get(shown), second = by.get(other);
    if (!first || !second) continue;
    if (other === "property-skip-launcher" && second.checked) continue;
    gone.add(first.disabled && !second.disabled ? shown : other);
  }
  return rows.filter((row) => !gone.has(row.id));
}

/** The seven sections with the rows this game has; a section with none is left out. */
export function coreSections<I extends Row>(rows: readonly I[]): { id: CoreSectionId; rows: I[] }[] {
  const left = withoutTwins(rows);
  return CORE_SECTIONS.map(({ id, rows: order }) => ({ id, rows: [
    ...order.flatMap((name) => left.filter((row) => row.id === name)),
    ...(id === "play" ? left.filter((row) => !placed.has(row.id)) : []),
  ] })).filter((section) => section.rows.length > 0);
}

/** Where the page opens: the section he was last in, when this game has it. */
export function openingSection(last: string | null, here: readonly { id: CoreSectionId }[]): CoreSectionId {
  return here.find((section) => section.id === last)?.id ?? here[0]?.id ?? "play";
}
