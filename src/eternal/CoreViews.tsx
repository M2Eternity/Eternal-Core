// Core's own screens, mounted by one hook in src/App.tsx (marked `Core:`): the tabs Core adds to Orbit
// (src/eternal/tabs.ts) and the pages Core opens over any tab (Achievements).
import { lazy, Suspense, type ComponentType, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import { useAchievementsPage } from "./achievements/open";

type Host = ComponentType<{ selected: boolean; keepAlive?: boolean; children: (selected: boolean, setWaiting: (waiting: boolean) => void) => ReactNode }>;

const ClubTab = lazy(() => import("./club/ClubTab").then((module) => ({ default: module.ClubTab })));
const AchievementsPage = lazy(() => import("./achievements/AchievementsPage").then((module) => ({ default: module.AchievementsPage })));

/** `Host` is App's own view wrapper (OnDemandView), so Core's tabs fade in and out like Aster's. */
export function CoreViews({ view, active, Host }: { view: string; active: boolean; Host: Host }) {
  const achievements = useAchievementsPage((state) => state.open);
  return <>
    <Host keepAlive selected={view === "club"}>{(selected) => <ClubTab active={active && selected && !achievements} />}</Host>
    <Suspense fallback={null}>
      <AnimatePresence>{achievements && <AchievementsPage key="core-achievements" active={active} />}</AnimatePresence>
    </Suspense>
  </>;
}
