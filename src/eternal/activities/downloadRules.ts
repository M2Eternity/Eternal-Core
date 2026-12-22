// Core 2.4.0 (2.3.0 tour, board T23Activities): a download notice names the game, with its cover, and says what happened in
// one plain wording ("Among Us" over "Download cancelled"), never the game's name in the middle of a sentence. Pure.

/** Aster's own lines for a finished download (gameDownloadNotice in store.ts) put the game in the detail: said Core's way. */
const ASTER_WORDS: Record<string, string> = {
  "Download complete": "Download finished",
  "Update complete": "Update finished",
  "Texture Pack installed": "Texture pack installed",
};

export type NoticeLike = { text: string; category: string; message?: { key: string }; media?: { gameId?: string; detail?: string } };

/** For a download notice about one game: its title (the game) and its line; otherwise null (the notice reads as it is). */
export function downloadLines(notice: NoticeLike, gameName: (id: string) => string | undefined): { title: string; detail: string } | null {
  if (notice.category !== "installs" || !notice.media?.gameId) return null;
  const name = gameName(notice.media.gameId) ?? notice.media.detail;
  if (!name) return null;
  const said = notice.message?.key ?? notice.text;
  // Aster's: "Download complete" with the game as the detail.
  if (notice.media.detail === name || ASTER_WORDS[said]) return { title: name, detail: ASTER_WORDS[said] ?? said };
  // Core's (downloadNotice): the game as the text, the line as the detail.
  if (notice.text === name && notice.media.detail) return { title: name, detail: notice.media.detail };
  return null;
}
