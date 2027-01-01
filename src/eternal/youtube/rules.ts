// Core 4.0.0 (drawings 43 M35YouTube and 45 M35Skip): the pure rules of Core's YouTube page. No imports with values, so
// node tests load it as it is (youtube.test.mjs).

/** A video as the list reader gives it (src-tauri/src/eternal/youtube_lists.rs `Video`). */
export type YtVideo = {
  id: string; title: string; channel: string; seconds: number; published: string;
  progress: number | null; thumb: string | null; section: string;
  /** 4.1.0 (M41Tube): the channel's id, when the page gave it, and whether it is on air now. */
  channelId?: string; live?: boolean;
};
export type YtLists = { keep: YtVideo[]; subscriptions: YtVideo[]; later: YtVideo[] };
export type YtChannel = { id: string; name: string; thumb: string | null; live: boolean };
export type YtPlaylist = { id: string; title: string; count: string; thumb: string | null };
/** 4.1.0: what the other rows are made of. A list YouTube didn't hand over is null, and its row is left out. */
export type YtMore = { forYou: YtVideo[] | null; live: YtVideo[] | null; channels: YtChannel[] | null; like: YtVideo[] | null; playlists: YtPlaylist[] | null };
export type YtTab = "home" | "subscriptions" | "later" | "all";
export const YT_TABS: { id: YtTab; label: string }[] = [
  { id: "home", label: "Home" }, { id: "subscriptions", label: "Subscriptions" }, { id: "later", label: "Watch later" }, { id: "all", label: "All of YouTube" },
];

/** YouTube's terms: stored data 30 days at most. What he hid is forgotten after that. */
export const HIDE_DAYS = 30;

/** "12:36", "1:02:03". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

/** Minutes left of a video he started ("7 min left"), from its length and how far he got. */
export function minutesLeft(video: Pick<YtVideo, "seconds" | "progress">): number {
  const left = video.seconds * (1 - (video.progress ?? 0));
  return Math.max(1, Math.round(left / 60));
}

/** Where he left off, in seconds (a few seconds back, so the sentence he stopped on plays again). */
export function leftAt(video: Pick<YtVideo, "seconds" | "progress">): number {
  return Math.max(0, Math.floor(video.seconds * (video.progress ?? 0)) - 3);
}

/** The line under a new video: "Desk Hours · Today". */
export const channelLine = (video: Pick<YtVideo, "channel" | "published">) => [video.channel, video.published].filter(Boolean).join(" · ");

/** The videos he said aren't of interest, less any older than 30 days. */
export function freshHidden(hidden: Readonly<Record<string, number>> | undefined, now: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, at] of Object.entries(hidden ?? {})) if (now - at < HIDE_DAYS * 86_400_000) out[id] = at;
  return out;
}

/** The lists as the page shows them: hidden videos left out, a video already in Keep watching not again as new. */
export function shown(lists: YtLists, hidden: Readonly<Record<string, number>>): YtLists {
  const keep = lists.keep.filter((video) => !hidden[video.id]);
  const started = new Set(keep.map((video) => video.id));
  return { keep, subscriptions: lists.subscriptions.filter((video) => !hidden[video.id] && !started.has(video.id)),
    later: lists.later.filter((video) => !hidden[video.id]) };
}

/** 4.1.0 (M41Tube): Home's rows, in the drawing's order. Keep watching, New and Watch later stay on top until he moves them. */
export const YT_ROWS = [
  { id: "keep", title: "Keep watching" }, { id: "subscriptions", title: "New from your subscriptions" }, { id: "later", title: "Watch later" },
  { id: "forYou", title: "For you", note: "YouTube's own picks" }, { id: "live", title: "Live now" }, { id: "channels", title: "The channels you watch most" },
  { id: "ten", title: "Ten minutes", note: "Short ones, for a short evening" }, { id: "like", title: "More like what you just watched" }, { id: "playlists", title: "Your playlists" },
] as const;
export type YtRowId = (typeof YT_ROWS)[number]["id"];
export type YtRowPrefs = { order: readonly string[]; off: readonly string[] };
export type YtRow = { id: string; title: string; note?: string; big: boolean }
  & ({ kind: "video"; items: YtVideo[] } | { kind: "channel"; items: YtChannel[] } | { kind: "playlist"; items: YtPlaylist[] });

/** Every row in his order: the ones he moved as he left them, then any he never placed (a row added later), as drawn. */
export function rowOrder(saved: readonly string[] | undefined): YtRowId[] {
  const known = YT_ROWS.map((row) => row.id);
  const placed = [...new Set(saved ?? [])].filter((id): id is YtRowId => (known as string[]).includes(id));
  return [...placed, ...known.filter((id) => !placed.includes(id))];
}

/** One row moved a step. */
export function moveRow(order: readonly YtRowId[], id: string, step: -1 | 1): YtRowId[] {
  const from = order.indexOf(id as YtRowId), to = from + step;
  if (from < 0 || to < 0 || to >= order.length) return [...order];
  const out = [...order];
  [out[from], out[to]] = [out[to], out[from]];
  return out;
}

/** Ten minutes: four to eleven minutes long, not started, from what YouTube already offered him. */
export function tenMinutes(lists: YtLists, more: YtMore): YtVideo[] {
  const seen = new Set<string>();
  return [...lists.subscriptions, ...(more.forYou ?? []), ...lists.later].filter((video) =>
    video.seconds >= 240 && video.seconds <= 660 && !video.progress && !video.live && !seen.has(video.id) && !!seen.add(video.id));
}

/** Home's rows as they show: his order, the ones turned off and the empty ones left out. */
export function homeRows(lists: YtLists, more: YtMore = NO_MORE, prefs: YtRowPrefs = { order: [], off: [] }, likeOf?: string, max = 12): YtRow[] {
  const started = new Set(lists.keep.map((video) => video.id));
  const fresh = (list: YtVideo[] | null) => (list ?? []).filter((video) => !started.has(video.id));
  const videos: Partial<Record<YtRowId, YtVideo[]>> = { keep: lists.keep, subscriptions: lists.subscriptions, later: lists.later, forYou: fresh(more.forYou),
    live: more.live ?? [], ten: fresh(tenMinutes(lists, more)), like: fresh(more.like) };
  return rowOrder(prefs.order).filter((id) => !prefs.off.includes(id)).map((id): YtRow => {
    const { title, note } = YT_ROWS.find((row) => row.id === id) as { title: string; note?: string };
    if (id === "channels") return { id, title, note, big: false, kind: "channel", items: more.channels ?? [] };
    if (id === "playlists") return { id, title, note, big: false, kind: "playlist", items: (more.playlists ?? []).slice(0, max) };
    return { id, title, note: id === "like" ? likeOf : note, big: id === "keep", kind: "video", items: (videos[id] ?? []).slice(0, max) };
  }).filter((row) => row.items.length > 0);
}
export const NO_MORE: YtMore = { forYou: null, live: null, channels: null, like: null, playlists: null };

/** What he hid is left out of the other rows too. */
export function shownMore(more: YtMore, hidden: Readonly<Record<string, number>>): YtMore {
  const keep = (list: YtVideo[] | null) => list && list.filter((video) => !hidden[video.id]);
  return { ...more, forYou: keep(more.forYou), live: keep(more.live), like: keep(more.like) };
}

/** Core 4.1.0 (review item 18): he left a video at `at` of `duration` seconds: every row that holds it shows where he is now, at
 *  once. One he finished leaves Keep watching; one he started joins it, first. YouTube's own lists follow when they are read again. */
export function afterVideo<T extends { lists: YtLists; more: YtMore }>(state: T, id: string, at: number, duration: number): T {
  if (!(duration > 0)) return state;
  const progress = Math.min(1, at / duration);
  const everywhere = [...state.lists.keep, ...state.lists.subscriptions, ...state.lists.later, ...(state.more.forYou ?? []), ...(state.more.like ?? [])];
  const known = everywhere.find((video) => video.id === id);
  const mark = (list: YtVideo[]) => list.map((video) => video.id === id ? { ...video, progress } : video);
  const maybe = (list: YtVideo[] | null) => list && mark(list);
  const started = progress > 0.02 && progress < 0.95 && duration >= 60;
  const rest = state.lists.keep.filter((video) => video.id !== id);
  const keep = started && known ? [{ ...known, progress, seconds: known.seconds || Math.round(duration), section: "Today" }, ...rest]
    : progress >= 0.95 ? rest : mark(state.lists.keep);
  return { ...state, lists: { keep, subscriptions: mark(state.lists.subscriptions), later: mark(state.lists.later) },
    more: { ...state.more, forYou: maybe(state.more.forYou), like: maybe(state.more.like) } };
}

/** Where the focus goes back to: the same card in the same row; the card where it now is when it moved rows; else the same spot. */
export function findCard(rows: readonly { id: string; items: readonly { id: string }[] }[], want: { row: string; item: string } | null, fallback: { row: number; col: number }): { row: number; col: number } {
  if (want) {
    const same = rows.findIndex((row) => row.id === want.row);
    const col = same < 0 ? -1 : rows[same].items.findIndex((item) => item.id === want.item);
    if (col >= 0) return { row: same, col };
    for (let row = 0; row < rows.length; row++) {
      const at = rows[row].items.findIndex((item) => item.id === want.item);
      if (at >= 0) return { row, col: at };
    }
    if (same >= 0) return { row: same, col: Math.min(fallback.col, rows[same].items.length - 1) };
  }
  const row = Math.max(0, Math.min(fallback.row, rows.length - 1));
  return { row, col: Math.max(0, Math.min(fallback.col, (rows[row]?.items.length ?? 1) - 1)) };
}

/** A channel's page (M41Tube): what he started there first, then its newest, then its most watched. */
export function channelRows(id: string, page: { newest: YtVideo[]; popular: YtVideo[] }, keep: readonly YtVideo[]): { rows: YtRow[]; started: number } {
  const unfinished = (video: YtVideo) => !!video.progress && video.progress > 0.02 && video.progress < 0.95;
  const mine = [...keep.filter((video) => video.channelId === id), ...page.newest.filter((video) => unfinished(video) && !keep.some((other) => other.id === video.id))];
  const row = (rowId: string, title: string, items: YtVideo[]): YtRow => ({ id: rowId, title, big: false, kind: "video", items });
  return { started: mine.length, rows: [row("started", "What you started", mine), row("new", "New", page.newest), row("popular", "Most watched", page.popular)].filter((one) => one.items.length > 0) };
}

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
/** "Two videos you haven't finished". */
export function startedLine(count: number): string {
  if (count <= 0) return "";
  const word = WORDS[count] ?? String(count);
  return `${word[0].toUpperCase()}${word.slice(1)} video${count === 1 ? "" : "s"} you haven't finished`;
}

/** How far a row slides so the card in focus stays in view (the cards a row shows at once: 3 big, 4 small, 7 channels). */
export function rowShift(index: number, big: boolean, channels = false): number {
  const visible = channels ? 7 : big ? 3 : 4;
  return Math.max(0, index - (visible - 1));
}

/** One step on the page's focus: rows of cards (Home) or a grid of `columns` (Subscriptions, Watch later). */
export function step(at: { row: number; col: number }, move: "up" | "down" | "left" | "right", lengths: readonly number[]): { row: number; col: number } | null {
  const { row, col } = at;
  if (move === "left") return col > 0 ? { row, col: col - 1 } : null;
  if (move === "right") return col < (lengths[row] ?? 0) - 1 ? { row, col: col + 1 } : null;
  const next = move === "up" ? row - 1 : row + 1;
  if (next < 0 || next >= lengths.length || !lengths[next]) return null;
  return { row: next, col: Math.min(col, lengths[next] - 1) };
}

/** A flat list as rows of `columns`. */
export function gridRows<T>(list: readonly T[], columns = 4): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < list.length; i += columns) rows.push(list.slice(i, i + columns));
  return rows;
}

/** Keep watching's videos for Home's Continue watching, with an approximate "when" from the history's day headings, so they
 *  sort among Stremio's titles: Today, Yesterday, a weekday this week, then older. */
export function watchedAt(section: string, position: number, now: number): number {
  const day = 86_400_000;
  const words = section.trim().toLowerCase();
  const days = words === "today" ? 0 : words === "yesterday" ? 1
    : ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].includes(words) ? 3 : 8;
  return now - days * day - position * 60_000;
}

/** "1 min 7 s", "45 s": how long a skipped part was. */
export function partLength(seconds: number): string {
  const s = Math.max(1, Math.round(seconds));
  const m = Math.floor(s / 60);
  return m ? (s % 60 ? `${m} min ${s % 60} s` : `${m} min`) : `${s} s`;
}

/** The sheet's "Skipped so far": "1 sponsor, 1 min 7 s", "3 parts, 4 min", or "Nothing yet". */
export function skippedLine(parts: readonly { category: string; seconds: number }[]): string {
  if (!parts.length) return "Nothing yet";
  const total = parts.reduce((sum, part) => sum + part.seconds, 0);
  const sponsors = parts.every((part) => part.category === "sponsor");
  const what = sponsors ? (parts.length === 1 ? "1 sponsor" : `${parts.length} sponsors`) : (parts.length === 1 ? "1 part" : `${parts.length} parts`);
  return `${what}, ${partLength(total)}`;
}

/** The sheet's "This video": what YouTube sends ("1080p") and what he sees after Core's picture settings. */
export function pictureLines(height: number, picture: { hdr: boolean; sharper: boolean }): { arrives: string; sees: string } {
  const arrives = height >= 2000 ? "4K" : height > 0 ? `${height}p` : "Not known yet";
  const sharpened = picture.sharper && height > 0 && height < 2000;
  const sees = [sharpened ? "4K, sharpened" : height >= 2000 ? "4K" : arrives, picture.hdr ? "in HDR" : ""].filter(Boolean).join(" ");
  return { arrives, sees: height > 0 ? sees : "As it arrives" };
}

/** Where the video sits while X's sheet is open: the sheet takes the right of the screen (OptionsSheet: 6.5rem + 42.5rem of
 *  120rem), the video keeps playing whole and 16:9 on the left, as fractions of the window. YouTube's player is not changed:
 *  the page is only shown smaller, as the window dashboard's card already does. */
export function besideSheet(width: number, height: number): { x: number; y: number; width: number; height: number } {
  const rem = Math.min(width / 120, height / 67.5);
  const w = Math.min(width - 51 * rem, 66 * rem);
  const h = w * 9 / 16;
  return { x: 2 * rem, y: Math.max(0, (height - h) / 2), width: w, height: h };
}
