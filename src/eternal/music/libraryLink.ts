// Core 4.1.0 (4.0.1 tour, item 32): how the player finds his own files. playerEngine.ts and libraryStore.ts start each
// other, and in the built app the library ran first: it handed its two functions over, then the player's own first lines
// emptied them again, so a file or a whole album said there was nothing to play. The two functions live here now, in a file
// that imports nothing, so the order can't matter, and the player asks for them when he presses play.
import type { Track } from "../../asterApi";
import type { MusicItem } from "./item";

export type LibraryLink = {
  /** A file's Track, as Aster's file player takes it. */
  fileTrack: (item: MusicItem) => Track | undefined;
  /** An album's, artist's, playlist's or station's songs. */
  songsOf: (item: MusicItem) => Promise<MusicItem[]>;
};

// Nothing at the top of this file may set `link` again: that is the fault this file ends.
let link: LibraryLink | null = null;
export function setLibraryLink(next: LibraryLink) { link = next; }

/** The link, made now if nothing has made it yet (`load` runs libraryStore.ts). */
export async function libraryLink(load: () => Promise<unknown>): Promise<LibraryLink> {
  if (!link) await load();
  if (!link) throw new Error("the music library didn't answer");
  return link;
}
