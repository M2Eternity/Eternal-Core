// Core 4.1.0 (review of 4.0.1, item 4, "Start on the TV only opens the game's page"): `launch` opens a game's page, since a game
// always starts from there. Start on the monitor means the game itself: its page comes up on the TV and the game starts from it,
// with every check a press on Play has. From the monitor the controller comes back to the TV first.
import { isTauri } from "../../api";
import { launchFromDetails, openGameDetails } from "../../store";
import type { Game } from "../../types";
import { core } from "../coreApi";
import { coreLog } from "../downloads/log";

export function startGame(game: Game): Promise<unknown> {
  openGameDetails(game);
  return launchFromDetails(game);
}

export async function startOnTv(game: Game) {
  coreLog("info", `[core:dock] Start on the monitor: ${game.id} starts on the TV and the controller comes back`);
  if (isTauri) await core("core_controllers_to_tv", { game: game.id }).catch(() => {});
  await startGame(game);
}
