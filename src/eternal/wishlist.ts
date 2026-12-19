// The Steam store's Wishlist tab: the player's wishlist from Steam (src-tauri/src/eternal/wishlist.rs),
// shown with Aster's own store grid. Read when the store opens, then kept for 15 minutes.
import { useEffect, useState } from "react";
import type { Game } from "../types";
import type { Mode } from "../views/Browse";
import { steamWishlist } from "./coreApi";

const KEEP = 15 * 60_000;
let kept: { at: number; games: Game[] } | null = null;

export function useWishlistMode(active: boolean): Mode | null {
  const [games, setGames] = useState<Game[] | null>(kept?.games ?? null);
  useEffect(() => {
    if (!active || (kept && Date.now() - kept.at < KEEP)) return;
    let live = true;
    void steamWishlist().then((found) => {
      kept = { at: Date.now(), games: found };
      if (live) setGames(found);
    }).catch((error) => console.warn("[core] wishlist", error));
    return () => { live = false; };
  }, [active]);
  return games?.length ? { id: "wishlist", label: "Wishlist", games } : null;
}
