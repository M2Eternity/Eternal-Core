// Core 3.4.0 (board M34Bar, "With the monitor on, only the cover"): which page the dock draws now, for the top bar's music
// indicator (music/chip/PlayerChip.tsx). DockFeed.tsx sets it each time it builds the feed; null while the dock draws nothing.
import { create } from "zustand";
import type { DockPage } from "./rules.ts";

export const useDockPage = create<{ page: DockPage | null }>(() => ({ page: null }));
