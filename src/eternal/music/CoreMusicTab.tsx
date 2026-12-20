// The Music tab (App.tsx's "music" view loads this instead of views/LocalMusicBigPicture; a hotspot, UPSTREAM.md).
// Core 1.4.0's own Music (CoreMusic.tsx: Home, Library, Podcasts, Search); in Aster mode, Aster's music pages
// with Core 1.3.0's two sources (AsterMusicSources.tsx).
import { useCoreMarks } from "../shell/marks";
import { AsterMusicSources } from "./AsterMusicSources";
import { CoreMusic } from "./CoreMusic";

export function CoreMusicTab(props: { active: boolean; selectedFolderId?: string | null; setHomeWaiting: (waiting: boolean) => void }) {
  return useCoreMarks() ? <CoreMusic {...props} /> : <AsterMusicSources {...props} />;
}
