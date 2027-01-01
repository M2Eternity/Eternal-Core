// Core 4.1.0 (drawing 108): Forge's own page, over whatever shows: from a game's Forge page (Start), a game's Launch with,
// Search ("forge", "pc versions"), the Control Center's Tools, or said to Jarvis ("open Forge").
import { create } from "zustand";
import { useStore } from "../../store";

export type HubTab = "games" | "updates" | "pc";
export const useForgeHub = create<{ open: boolean; tab: HubTab }>(() => ({ open: false, tab: "games" }));
export function openForgeHub(tab: HubTab = "games") {
  useStore.setState({ gameMenu: null, overlay: null, detailsId: null });
  useForgeHub.setState({ open: true, tab });
}
export const closeForgeHub = () => useForgeHub.setState({ open: false });
