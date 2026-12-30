// Core 4.0.0: the main window's feeders for the monitor's pages (plan.md, "The monitor page contract", 5). The dock starts
// each while the dock is shown and stops it when it isn't. One line per feeder; each slice appends its own.
import { startRoomFeeder } from "../roomFeeder"; // room: follow, setup, and the monitor's dark and dim state

export const DOCK_FEEDERS: ((isShown: () => boolean) => () => void)[] = [
  startRoomFeeder, // room
];
