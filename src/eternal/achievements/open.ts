// The Achievements page opens over whatever tab is showing (from the Achievements widget, for one).
import { create } from "zustand";
import { useStore } from "../../store";

export const useAchievementsPage = create<{ open: boolean }>(() => ({ open: false }));

export function openAchievementsPage() {
  useStore.setState({ overlay: null, detailsId: null });
  useAchievementsPage.setState({ open: true });
}

export function closeAchievementsPage() {
  useAchievementsPage.setState({ open: false });
}
