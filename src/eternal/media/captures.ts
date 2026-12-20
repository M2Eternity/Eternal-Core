// Captures (screenshots and clips) as the Media page reads them. STUB written by the Control Center work
// (build/1.4-cc) so its Media widget builds on its own: the Media work (build/1.4-media) owns this file and
// replaces the body with the real reader. Keep the shape of `Capture` and `listCaptures()`, which the widget
// (src/eternal/controlCenter/media.tsx) reads.
// Captures (screenshots and clips) as the Media page and the Control Center's Media widget read them (1.4.0,
// T14Media). Rust lists every one where it already is (src-tauri/src/eternal/captures.rs): Steam's
// screenshots, Xbox Game Bar's captures, Core's own and the emulators' screenshot folders. Nothing is copied.
// The shape of `Capture` and `listCaptures()` is the one the Media widget (src/eternal/controlCenter/media.tsx)
// was built against.
import { create } from "zustand";
import { isTauri } from "../../api";
import { useStore } from "../../store";
import type { Game } from "../../types";
import { core } from "../coreApi";

export type CaptureSource = "steam" | "gamebar" | "core" | "emulator";

export type Capture = {
  id: string;
  kind: "screenshot" | "clip";
  /** The file where it already is (Core copies nothing). */
  path: string;
  /** A picture to show for it (a clip's thumbnail); the file itself when it's a screenshot. */
  /** A picture to show for it: the file itself for a screenshot; none for a clip (the page shows its first frame). */
  thumb?: string | null;
  /** The game it's from, when known. */
  game?: string | null;
  source: CaptureSource | string;
  /** When it was taken, in milliseconds since 1970. */
  at: number;
  /** A clip's length. */
  durationSeconds?: number | null;
};

/** Every capture Core can read, newest first. */
export async function listCaptures(): Promise<Capture[]> {
  return [];
}
  /** A clip's length, once the page has read it. */
  durationSeconds?: number | null;
  /** The library game it belongs to, when Core could tell. */
  gameId?: string | null;
  /** For an emulator's screenshot, which emulator. */
  emulator?: string | null;
  bytes?: number;
};

type Raw = { path: string; kind: "screenshot" | "clip"; source: CaptureSource; game?: string | null; steamAppId?: number | null;
  emulator?: string | null; takenAt: number; bytes: number };

const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The library game a capture belongs to: by Steam app id, else by name. */
function matchGame(raw: Raw, games: Game[], byName: Map<string, Game>): Game | undefined {
  if (raw.steamAppId) return games.find((game) => game.steamAppId === raw.steamAppId);
  return raw.game ? byName.get(fold(raw.game)) : undefined;
}

/** Every capture Core can read, newest first. */
export async function listCaptures(): Promise<Capture[]> {
  if (!isTauri) return [];
  const raw = await core<Raw[]>("captures_list");
  const games = useStore.getState().games;
  const byName = new Map(games.filter((game) => !game.hidden).map((game) => [fold(game.name), game]));
  return raw.map((item) => {
    const game = matchGame(item, games, byName);
    const name = game?.name ?? item.game ?? (item.steamAppId ? `Steam ${item.steamAppId}` : null);
    return { id: item.path.toLowerCase(), kind: item.kind, path: item.path, thumb: item.kind === "screenshot" ? item.path : null,
      game: name, source: item.source, at: item.takenAt, gameId: game?.id ?? null, emulator: item.emulator ?? null, bytes: item.bytes };
  });
}

/** The list the Media page shows, read again when a capture is saved or deleted. */
export const useCaptureList = create<{ list: Capture[] | null; loading: boolean; error: string | null }>(() => ({ list: null, loading: false, error: null }));

let reading: Promise<void> | null = null;
export function refreshCaptures(): Promise<void> {
  if (reading) return reading;
  useCaptureList.setState({ loading: true });
  reading = listCaptures().then((list) => useCaptureList.setState({ list, loading: false, error: null }),
    (error) => useCaptureList.setState({ loading: false, error: String(error), list: useCaptureList.getState().list ?? [] }))
    .finally(() => { reading = null; });
  return reading;
}

export const SOURCE_LABEL: Record<string, string> = { steam: "Steam", gamebar: "Game Bar", core: "Core", emulator: "Emulator" };
