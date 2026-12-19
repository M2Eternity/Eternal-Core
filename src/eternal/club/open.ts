// Opening the Club tab from elsewhere (the Club widget, a notice): the tab reads the request when it shows.
import { create } from "zustand";
import { useStore } from "../../store";
import type { ClubTabId } from "./tabs";

export const useClubRequest = create<{ tab: ClubTabId | null; pickTitle: string | null; serial: number }>(() => ({ tab: null, pickTitle: null, serial: 0 }));

/** Shows the Club tab, on one of its tabs or on a current pick's page. */
export function openClubTab(options: { tab?: ClubTabId; pickTitle?: string } = {}) {
  useClubRequest.setState((state) => ({ tab: options.tab ?? null, pickTitle: options.pickTitle ?? null, serial: state.serial + 1 }));
  const hidden = useStore.getState().settings?.aster?.hiddenTabs?.includes("club") ?? false;
  useStore.setState({ view: "club", overlay: null, detailsId: null, detailsBackToSearch: false, resumeSearch: false, mediaFromHome: hidden, mediaFolderId: null });
}
