// Core 4.1.0 (board M41Double): the look before a game starts, called once from store.ts launchSelected. It asks Rust what
// else reads his controller, shows a card only when something does, and says whether to start. Never mid game: what starts
// during one goes to Activities (../notices.ts).
import { create } from "zustand";
import { isTauri } from "../../../api";
import { t } from "../../../i18n";
import type { Game } from "../../../types";
import { core } from "../../coreApi";
import { coreLog } from "../../downloads/log";
import { eternalSettings, setEternal } from "../../settings";
import type { Mode } from "../api";
import { afterPick, doubleCard, within, LOOK_MS, type DoubleCardModel, type DoubleCheck, type DoublePick } from "./doubleWords.ts";

type Asked = { model: DoubleCardModel; pad: string; busy: boolean; answer: (pick: DoublePick) => void };
export const useDouble = create<{ asked: Asked | null }>(() => ({ asked: null }));

const ask = (model: DoubleCardModel, pad: string) => new Promise<DoublePick>((resolve) => {
  useDouble.getState().asked?.answer("not-now"); // an earlier card starts nothing
  useDouble.setState({ asked: { model, pad, busy: false, answer: resolve } });
});
const close = () => useDouble.setState({ asked: null });
const busy = () => { const { asked } = useDouble.getState(); if (asked) useDouble.setState({ asked: { ...asked, busy: true } }); };

const look = (game: Game) => within(core<DoubleCheck>("control_double_check", {
  game: { id: game.id, name: game.name, source: game.source, sourceId: game.sourceId, emulationPlatform: game.emulationPlatform ?? null },
}), LOOK_MS);
const keepMode = (game: Game, mode: Mode) => setEternal({ controlGames: { ...eternalSettings().controlGames, [game.id]: mode } });

/** True: start the game. Rust not answering, or not in time, never stops one. */
export async function padsBeforePlay(game: Game): Promise<boolean> {
  if (!isTauri) return true;
  let found = await look(game).catch(() => null);
  let stays = false;
  try {
    for (let round = 0; found && round < 20; round++) {
      const model = doubleCard(found, game.name, stays, t);
      if (!model) return true;
      const pick = await ask(model, found.pad);
      coreLog("info", `[core:control] before ${game.id}: ${model.kind}${model.program ? ` (${model.program})` : ""}, he picked ${pick}`);
      if (pick === "not-now") return false;
      if (pick === "again") {
        busy();
        const again: DoubleCheck | null = await look(game).catch(() => null);
        // Only what he was asked about, looked at again: nothing he already answered comes back.
        found = again && { ...found, program: model.kind === "stays" ? again.program : found.program,
          pinnedOff: model.kind === "pinned" ? again.pinnedOff : found.pinnedOff, instead: again.instead };
        stays = stays && !!found?.program;
        continue;
      }
      if (pick === "close" && found.program) {
        busy();
        const closed = await core<boolean>("control_double_close", { program: found.program.id }).catch(() => false);
        if (!closed) { stays = true; continue; }
      }
      if (pick === "core" || pick === "steam") await keepMode(game, pick);
      stays = false;
      found = afterPick(found, model);
    }
    return true;
  } finally { close(); }
}
