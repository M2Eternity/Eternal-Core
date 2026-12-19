// Core 1.3.0: Steam-style button prompts while a real Steam Controller (the original or the 2026 model) is the
// controller in use. Steam Input presents it to Windows as an Xbox pad, so Aster would draw Xbox prompts;
// Core knows it's a Steam Controller from Valve's own USB/HID ids (src-tauri/src/eternal/steam_controller.rs)
// and gives the pad the model "core-steam-controller" (devices/preferences.ts). The Home button is Steam's
// logo, and A, B, X and Y are plain letters, as Steam draws them, without Xbox's colours.
// One hook in components/Glyph.tsx draws these before Aster's own glyphs.
import type { CSSProperties, ReactNode } from "react";
import { siSteam } from "simple-icons";
import type { PadProfile } from "../../padProfiles";

type Appearance = { style: CSSProperties; "data-input-glyph": string };

export function coreSteamGlyph(button: string, profile: PadProfile, appearance: Appearance): ReactNode {
  if (profile.model !== "core-steam-controller") return null;
  if (button === "home") {
    return <span className="glyph pad-glyph core-steam-glyph" {...appearance}>
      <svg role="img" aria-label="Steam" viewBox="0 0 24 24" fill="currentColor"><path d={siSteam.path} /></svg>
    </span>;
  }
  if (button === "a" || button === "b" || button === "x" || button === "y") {
    return <span className="glyph face core-steam-glyph" {...appearance}>{button.toUpperCase()}</span>;
  }
  return null;
}
