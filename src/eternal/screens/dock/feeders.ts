// Core 4.0.0: the main window's feeders for the monitor's pages (the page contract, plan.md). Each is a start function
// `(isShown) => stop`; the dock slice starts them from DockFeed while the dock is shown and stops them when it isn't. One line
// per feeder; every slice that adds one appends it, and the join unions them.
import { startGuideFeeder } from "../../guides/dockFeeder"; // guide: guides, manuals, "Jump to this part?"

export const DOCK_FEEDERS: Array<(isShown: () => boolean) => () => void> = [
  startGuideFeeder,
];
