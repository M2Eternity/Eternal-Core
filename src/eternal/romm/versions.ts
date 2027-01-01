// Core 2.4.0 (his question on the 2.3.0 tour: "Why are there duplicates in Library?"): RomM keeps each region and
// revision of a game as its own file, and Core made one tile per file. Now the files of one game share one tile: grouped
// by the game's database number (RomM's IGDB, MobyGames or ScreenScraper match), else by its cleaned title, per console.
// The tile shows his region first (USA, then World, Europe, Japan), the newest revision of it; the game's Options list
// the others under Version. Pure functions, no imports, so node's tests load this file as it is.

export type VersionFile = {
  id: number;
  console: string;
  name: string;
  fileName: string;
  matchId?: string | null;
  regions?: string[];
  revision?: string | null;
  /** 4.1.0 (tour item 15): an update or an add-on of a PS4 game, and the game's number on the PlayStation (ps4_names.rs). */
  extra?: "update" | "addon" | null;
  titleId?: string | null;
};

/** A title as both lists write it: no region or disc tags, no accents or punctuation, no "The" (leading or ", The"), no
 *  trailing "Version" ("Pokémon Black Version" and "Pokemon - Black (USA)" are one game). */
export function sameGameKey(name: string): string {
  return name.replace(/\.[a-z0-9]{1,4}$/i, "").replace(/[([].*?[)\]]/g, " ").toLowerCase().normalize("NFD").replace(/\p{Mark}/gu, "")
    .trim().replace(/^the\s+/, "").replace(/,\s*the$/, "").replace(/\s+version$/, "").replace(/[^a-z0-9]+/g, "");
}

/** One game on one console: the database number when RomM matched one, else the cleaned title. */
export function groupKey(file: VersionFile): string {
  return `${file.console}|${file.matchId ? `db:${file.matchId}` : `t:${sameGameKey(file.name) || sameGameKey(file.fileName)}`}`;
}

const REGION_RANK: [RegExp, number][] = [
  [/^(usa|us|u|america|north america|ntsc-?u|canada)$/i, 0],
  [/^(world|w)$/i, 1],
  [/^(europe|eu|eur|e|pal|uk|united kingdom|germany|france|spain|italy|netherlands|sweden|scandinavia|australia)$/i, 2],
  [/^(japan|jp|jpn|j|ntsc-?j)$/i, 3],
];
const UNKNOWN_REGION = 4;

/** 0 for his region (USA), then World, Europe, Japan; anything else after. A file for several regions counts as its best. */
export function regionRank(regions: readonly string[] | undefined): number {
  let best = UNKNOWN_REGION;
  for (const region of regions ?? []) {
    for (const [pattern, rank] of REGION_RANK) if (pattern.test(region.trim()) && rank < best) best = rank;
  }
  return best;
}

/** "Rev 2" → 2, "Rev B" → 2, "v1.1" → 1.1; none → 0. */
export function revisionNumber(revision: string | null | undefined): number {
  const text = (revision ?? "").trim();
  const number = /(\d+(?:\.\d+)*)/.exec(text);
  if (number) return Number(number[1].split(".").slice(0, 2).join(".")) || 0;
  const letter = /^rev\s+([a-z])$/i.exec(text);
  return letter ? letter[1].toUpperCase().charCodeAt(0) - 64 : 0;
}

/** Best first: his region, then the newest revision of it, then the server's own order. */
export function preferred(a: VersionFile, b: VersionFile): number {
  return Number(!!a.extra) - Number(!!b.extra) || regionRank(a.regions) - regionRank(b.regions) || revisionNumber(b.revision) - revisionNumber(a.revision) || a.id - b.id;
}

/** The files grouped per game, each group best first, in the order the games first appear. */
export function groupVersions<T extends VersionFile>(files: readonly T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  // 4.1.0 (tour item 15): an update or an add-on stands inside its game: the same PlayStation number, else the same title.
  const numbers = new Map<string, string>(), titles = new Map<string, string>();
  for (const file of files) if (!file.extra) {
    if (file.titleId) numbers.set(`${file.console}|${file.titleId}`, groupKey(file));
    titles.set(`${file.console}|${sameGameKey(file.name)}`, groupKey(file));
  }
  for (const file of files) {
    const key = (file.extra && (numbers.get(`${file.console}|${file.titleId}`) ?? titles.get(`${file.console}|${sameGameKey(file.name)}`))) || groupKey(file);
    const list = groups.get(key);
    if (list) list.push(file); else groups.set(key, [file]);
  }
  for (const list of groups.values()) list.sort(preferred);
  return groups;
}

/** The file a group's tile shows: the one he chose under Version if it's still there, else the best. */
export function chosenVersion<T extends VersionFile>(list: readonly T[], choice: number | undefined): T {
  return list.find((file) => file.id === choice) ?? list[0];
}

/** "USA · Rev 1", "Europe, Australia", or the file's own tags when RomM gave neither. */
export function versionLabel(file: VersionFile): string {
  if (file.extra) return [file.extra === "update" ? "Update" : "Add-on", file.revision ?? ""].filter(Boolean).join(" ");
  const regions = (file.regions ?? []).join(", ");
  const parts = [regions, file.revision ?? ""].filter(Boolean);
  if (parts.length) return parts.join(" · ");
  if (file.titleId) return "Game"; // a PS4 game beside its update: its file name says nothing he reads
  const tags = [...file.fileName.matchAll(/\(([^)]+)\)/g)].map((match) => match[1]).join(" · ");
  return tags || file.fileName;
}
