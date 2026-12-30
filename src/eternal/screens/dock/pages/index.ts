// Core 4.0.0: the monitor's pages (the page contract, plan.md): one import and one entry per page, one line each. Every slice
// that adds pages appends its lines; the join unions them. The marks follow `order`; follow and setup (100+) are not marks.
import type { DockPageDef } from "./contract.ts";
import { achievementsPage } from "./Achievements"; // play (M40Missable)
import { controllerPage } from "./Controller"; // play (M40Map, left side)
import { gaugesPage } from "./Gauges"; // play (M40Gauges)

export const DOCK_PAGES: DockPageDef[] = [
  achievementsPage,
  controllerPage,
  gaugesPage,
];
