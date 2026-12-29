// Core 3.5.0 (his 3.4.0 tour 32, "get rid of prompt for watching the game, just make it a notification"; board T34Activities
// "Games on TV are a notice now, and A plays the channel"): a notice can carry what A opens. The part of Core that posts it
// registers the opener once under its `media.open` word ("core-watch" for a game on TV, the live slice's), and Activities
// runs it on A, names it on the row and in the hints. Nothing here knows about channels.
import type { Notice } from "../../notifications";

export type NoticeOpener = { label: string; run: (notice: Notice) => boolean | void };
const openers = new Map<string, NoticeOpener>();

/** One opener per word; registering again replaces it (hot reload, a second mount). */
export function registerNoticeOpen(open: `core-${string}`, opener: NoticeOpener) { openers.set(open, opener); }

/** The opener a notice carries, if one is registered for its word. */
export function noticeOpener(notice: Pick<Notice, "media">): NoticeOpener | undefined {
  const open = notice.media?.open;
  return open && open.startsWith("core-") ? openers.get(open) : undefined;
}

/** Runs it: true when it took the press (anything but an explicit false). */
export function runNoticeOpener(notice: Notice): boolean {
  const opener = noticeOpener(notice);
  if (!opener) return false;
  return opener.run(notice) !== false;
}
