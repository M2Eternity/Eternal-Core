// Captures (screenshots and clips) as the Media page reads them. STUB written by the Control Center work
// (build/1.4-cc) so its Media widget builds on its own: the Media work (build/1.4-media) owns this file and
// replaces the body with the real reader. Keep the shape of `Capture` and `listCaptures()`, which the widget
// (src/eternal/controlCenter/media.tsx) reads.

export type CaptureSource = "steam" | "gamebar" | "core" | "emulator";

export type Capture = {
  id: string;
  kind: "screenshot" | "clip";
  /** The file where it already is (Core copies nothing). */
  path: string;
  /** A picture to show for it (a clip's thumbnail); the file itself when it's a screenshot. */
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
