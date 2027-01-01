// Core 4.1.0 (drawing 108, board M41Forge): Forge › PC versions, pure (pcRules.test.mjs). What he has comes first, one tile
// for each game; then what he could add, with which game file it needs and whether his fits: the one in his library first,
// then the copies on his own server. Made by fans, from a game he owns; only RecompLauncher sets them up.
import { plainName, PORTS, portOfGame } from "../../newgames/rules.ts";

export type Region = "us" | "eu" | "jp" | "world";
const TAGS: [RegExp, Region][] = [[/\b(usa|us|ntsc.?u|north america|america)\b/i, "us"], [/\b(world)\b/i, "world"], [/\b(europe|eu|pal|uk|germany|france|spain|italy|australia)\b/i, "eu"], [/\b(japan|jp|jpn|ntsc.?j)\b/i, "jp"]];
const LETTER: Record<string, Region> = { u: "us", e: "eu", j: "jp", w: "world" };

/** The regions a file's name says ("Star Fox 64 (USA).z64", "(U) [!]", "(USA, Europe)"). Empty: it doesn't say. */
export function regionsOf(file: string | null | undefined): Region[] {
  const out = new Set<Region>();
  for (const [, tag] of (file ?? "").replace(/^.*[\\/]/, "").matchAll(/[([]([^)\]]{1,40})[)\]]/g)) {
    const plain = tag.trim();
    if (/^[UEJW]{1,3}$/.test(plain)) for (const letter of plain.toLowerCase()) out.add(LETTER[letter]);
    else for (const [pattern, region] of TAGS) if (pattern.test(plain)) out.add(region);
  }
  return [...out];
}
export const regionNames = (regions: readonly string[] | undefined): Region[] => [...new Set((regions ?? []).flatMap((name) => TAGS.filter(([pattern]) => pattern.test(name)).map(([, region]) => region)))];
/** Whether a file of these regions suits: yes, no, or null when its name doesn't say. */
export const suits = (regions: readonly Region[], needs: "us" | null): boolean | null => !needs ? true : !regions.length ? null : regions.includes(needs) || regions.includes("world");

export type Rom = { id: string; name: string; console: string | null; /** Its regions, from its file's name. */ regions: Region[] };
export type ServerCopy = { name: string; console: string; regions: Region[] };
export type PcGame = { id: string; name: string; source: string; sourceId: string; recomp: boolean };
export type Offer = { id: string; name: string; game: string; author: string; about: string; cover: string | null };
export type Shortcut = { word: string; path: string };

export type Version = { /** The version's own name: "Ship of Harkinian". */ name: string; gameId: string | null; shortcut: string | null; recomp: boolean };
export type Yours = { key: string; title: string; versions: Version[]; /** Which of them Play starts. */ at: number; romId: string | null };
export type FileState = "fits" | "unsaid" | "wrong" | "server" | "missing";
export type Could = { key: string; title: string; version: string; needs: "us" | null; file: FileState; /** What his own copy is, when it's the wrong one. */ have: Region | null;
  /** RecompLauncher's page for it; null: only the launcher itself can be opened. */ offer: string | null; about: string; cover: string | null; romId: string | null };

/** "The Legend of Zelda: Majora's Mask" as he'd say it: "Majora's Mask". */
export const shortTitle = (title: string) => title.replace(/^the legend of zelda:\s*/i, "");

export function pcVersions(input: { games: readonly PcGame[]; roms: readonly Rom[]; server: readonly ServerCopy[]; shortcuts: readonly Shortcut[]; offers: readonly Offer[]; choices: Record<string, string> }): { yours: Yours[]; could: Could[] } {
  const { games, roms, server, shortcuts, offers, choices } = input;
  const yours = new Map<string, Yours>();
  const romOf = (names: readonly string[], console: string | null) => roms.filter((rom) => (!console || !rom.console || rom.console === console) && names.some((name) => plainName(rom.name).includes(name)));
  const add = (original: string, version: Version, romId: string | null) => {
    const key = plainName(original);
    const tile = yours.get(key) ?? { key, title: shortTitle(original), versions: [], at: 0, romId };
    if (!tile.versions.some((item) => plainName(item.name) === plainName(version.name))) tile.versions.push(version);
    yours.set(key, tile);
  };
  const have = new Set<string>();
  for (const game of games) {
    const port = portOfGame({ name: game.name.replace(/\s*\(([^)]+)\)$/, (_all, inside: string) => portOfGame({ name: inside }) ? "" : _all), exe: game.recomp ? null : game.sourceId })
      ?? portOfGame({ name: /\(([^)]+)\)$/.exec(game.name)?.[1] ?? "" }) ?? (game.recomp ? PORTS.find((item) => plainName(item.id) === plainName(game.sourceId) || item.names.includes(plainName(game.sourceId))) ?? null : null);
    if (!port && !game.recomp) continue;
    const offer = offers.find((item) => item.id === game.sourceId);
    if (port) have.add(port.id);
    if (offer) have.add(offer.id);
    const original = port?.original ?? offer?.game ?? game.name.replace(/\s*\([^)]+\)$/, "");
    add(original, { name: port?.name ?? offer?.name ?? game.name, gameId: game.id, shortcut: null, recomp: game.recomp }, port ? romOf(port.romNames, port.console)[0]?.id ?? null : romOf([plainName(original)], null)[0]?.id ?? null);
  }
  for (const port of PORTS) {
    if (have.has(port.id)) continue;
    const found = shortcuts.find((item) => item.word === port.name || port.names.includes(item.word));
    if (!found) continue;
    have.add(port.id);
    add(port.original, { name: port.name, gameId: null, shortcut: found.path, recomp: false }, romOf(port.romNames, port.console)[0]?.id ?? null);
  }
  for (const tile of yours.values()) {
    const choice = tile.romId ? choices[tile.romId] : undefined;
    const port = PORTS.find((item) => item.id === choice);
    const at = port ? tile.versions.findIndex((version) => version.name === port.name) : -1;
    tile.at = Math.max(0, at);
  }

  const could: Could[] = [];
  const file = (names: readonly string[], console: string | null, needs: "us" | null): { file: FileState; have: Region | null; romId: string | null } => {
    const mine = romOf(names, console);
    const good = mine.find((rom) => suits(rom.regions, needs) === true);
    if (good) return { file: "fits", have: null, romId: good.id };
    const unsaid = mine.find((rom) => suits(rom.regions, needs) === null);
    if (unsaid) return { file: "unsaid", have: null, romId: unsaid.id };
    const there = server.filter((copy) => (!console || copy.console === console) && names.some((name) => plainName(copy.name).includes(name)));
    if (there.some((copy) => suits(copy.regions, needs) !== false)) return { file: "server", have: mine[0]?.regions[0] ?? null, romId: mine[0]?.id ?? null };
    return mine[0] || there[0] ? { file: "wrong", have: (mine[0] ?? there[0]).regions[0] ?? null, romId: mine[0]?.id ?? null } : { file: "missing", have: null, romId: null };
  };
  const used = new Set<string>();
  for (const port of PORTS) {
    if (have.has(port.id)) continue;
    const offer = offers.find((item) => plainName(item.id) === plainName(port.id) || port.names.includes(plainName(item.id)) || port.names.includes(plainName(item.name)) || plainName(item.name) === plainName(port.name));
    if (offer) { if (have.has(offer.id)) continue; used.add(offer.id); }
    could.push({ key: `port:${port.id}`, title: shortTitle(port.original), version: port.name, needs: port.needs, ...file(port.romNames, port.console, port.needs), offer: offer?.id ?? null, about: offer?.about ?? "", cover: offer?.cover ?? null });
  }
  for (const offer of offers) {
    if (have.has(offer.id) || used.has(offer.id) || !offer.game) continue;
    const found = file([plainName(offer.game)], null, null);
    if (found.file === "missing") continue; // its game isn't his
    // Core doesn't know which version this one wants: RecompLauncher's own check says, so nothing is promised here.
    could.push({ key: `offer:${offer.id}`, title: shortTitle(offer.game), version: offer.name, needs: null, ...found, file: found.file === "fits" ? "unsaid" : found.file, offer: offer.id, about: offer.about, cover: offer.cover });
  }
  const ORDER: FileState[] = ["fits", "unsaid", "server", "wrong", "missing"];
  return { yours: [...yours.values()].sort((a, b) => a.title.localeCompare(b.title)), could: could.sort((a, b) => ORDER.indexOf(a.file) - ORDER.indexOf(b.file) || a.title.localeCompare(b.title)) };
}

