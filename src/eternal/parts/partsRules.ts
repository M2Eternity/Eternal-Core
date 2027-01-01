// Core 4.1.0 (drawing 120, M41Parts): the words of Settings › System › Windows parts and of the question before a game. Pure, for
// the node tests. Which parts there are, where each comes from and how it is installed is Aster's list (game_tools.rs); which of
// his games need one is read by win_parts.rs. Only what a game of his needs is called missing.

export type Standing = "inPlace" | "missing" | "update" | "restart" | "notNeeded";
export type Part = { id: string; standing: Standing; packages: string[]; bytes: number; games: string[] };

type Words = { name: string; about: string; from: string };
/** In everyday words, with who makes it. */
export const WORDS: Readonly<Record<string, Words>> = {
  vc: { name: "Visual C++", about: "Most games need it", from: "Microsoft" },
  directx: { name: "DirectX, the older pieces", about: "Games from before 2012 or so", from: "Microsoft" },
  dotnet: { name: ".NET Desktop", about: "Mod tools and launchers", from: "Microsoft" },
  openal: { name: "OpenAL", about: "Older 3D sound", from: "Creative" },
  xna: { name: "XNA", about: "Small games from around 2010", from: "Microsoft" },
  physx: { name: "PhysX", about: "Cloth, smoke and debris in older games", from: "NVIDIA" },
  directplay: { name: "DirectPlay", about: "Network play in games from around 2000", from: "Windows itself" },
};
export const wordsOf = (id: string): Words => WORDS[id] ?? { name: id, about: "", from: "" };

export const STANDING: Readonly<Record<Standing, string>> = { inPlace: "In place", missing: "Missing", update: "Update ready", restart: "After a restart", notNeeded: "Not needed yet" };

/** Whether the row has something to install. */
export const canInstall = (part: Part): boolean => part.packages.length > 0 && part.standing !== "inPlace" && part.standing !== "restart";

export function megabytes(bytes: number): string {
  if (bytes <= 0) return "";
  return bytes < 1_000_000 ? "1 MB" : `${Math.round(bytes / 1_048_576)} MB`;
}

/** "Harbor Lights", "Harbor Lights and Ember Reach", "Harbor Lights and 3 more". */
/** His games by name, a covered (adult) one last and without its name. */
export function coverNames(games: readonly string[], covered: ReadonlySet<string>, word: string): string[] {
  return [...games.filter((name) => !covered.has(name)), ...games.filter((name) => covered.has(name)).map(() => word)];
}

export function gamesLine(games: readonly string[], t: (text: string, values?: Record<string, string | number>) => string): string {
  if (!games.length) return t("No game of yours yet");
  if (games.length === 1) return games[0];
  return games.length === 2 ? t("{a} and {b}", { a: games[0], b: games[1] }) : t("{a} and {n} more", { a: games[0], n: games.length - 1 });
}

/** What to ask about before this game: what it needs and lacks, but for what he already said "Play anyway" to. */
export function toAsk(parts: readonly Part[], anyway: readonly string[] | undefined): Part[] {
  return parts.filter((part) => part.standing === "missing" && part.packages.some((one) => !anyway?.includes(one)));
}

/** What "Play anyway" remembers: those packages, for this game. */
export const playedAnyway = (before: readonly string[] | undefined, parts: readonly Part[]): string[] => [...new Set([...(before ?? []), ...parts.flatMap((part) => part.packages)])];

export type Progress = { phase: "consent" | "download" | "install"; index: number; count: number; received: number; size: number };
export type Step = { id: "fetched" | "checked" | "installed"; label: string; state: "done" | "now" | "waiting" };
/** Fetched, checked, installed: each tick waits for the real thing. Aster's copy checks every file whole before it installs the first. */
export function steps(progress: Progress | null, done: boolean): Step[] {
  const at = done ? 3 : progress?.phase === "install" ? 2 : progress?.phase === "download" ? progress.size > 0 && progress.received >= progress.size ? 1 : 0 : -1;
  return (["fetched", "checked", "installed"] as const).map((id, index) => ({ id, label: id === "fetched" ? "Fetched" : id === "checked" ? "Checked" : "Installed", state: index < at ? "done" : index === at ? "now" : "waiting" }));
}

export type Why = "declined" | "refused" | "failed" | "busy" | null;
/** The card after an install that didn't happen. */
export function trouble(why: Why, from: string, t: (text: string, values?: Record<string, string | number>) => string): { title: string; body: string } {
  if (why === "refused") return { title: t("This file isn't the one we expected"), body: t("It doesn't match what {maker} published, so Core threw its own download away. Nothing was installed.", { maker: from }) };
  if (why === "declined") return { title: t("Windows didn't get your yes"), body: t("Nothing was installed.") };
  if (why === "busy") return { title: t("Another one is going in"), body: t("Try again when it's done.") };
  return { title: t("It didn't go in"), body: t("The download or its installer stopped. Nothing else was changed.") };
}
