// Core 4.0.0: every page the monitor's host can show (plan.md, "The monitor page contract"). One import and one entry per
// page, one line each; each slice appends its own and the join unions them.
import type { DockPageDef } from "./contract";
import { FOLLOW_PAGE } from "./Follow"; // room
import { SETUP_PAGE } from "./Setup"; // room

export const DOCK_PAGES: DockPageDef[] = [
  FOLLOW_PAGE as DockPageDef, // room
  SETUP_PAGE as DockPageDef, // room
];
