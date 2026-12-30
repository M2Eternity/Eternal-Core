// Core 4.0.0: the main window's feeders for the monitor's pages (the page contract, plan.md). Each is a start function
// `(isShown) => stop`; the dock slice starts them from DockFeed while the dock is shown and stops them when it isn't. One line
// per feeder; every slice that adds one appends it, and the join unions them.
import { startPlayFeeder } from "../../achievements/dockFeeder"; // play: achievements, controller map, Forza's gauges

export const DOCK_FEEDERS: Array<(isShown: () => boolean) => () => void> = [
  startPlayFeeder,
];
