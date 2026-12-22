// Steam's Desktop layout and the Steam Controller (rules in steamKeysRules.ts). Installed once from src/eternal/index.ts
// through one hook in src/input.ts (setCoreSteamKeys). Core 2.4.0: Core reads the controller itself, so the keys Steam types
// for the same press are dropped (`drop`, which input.ts calls before a key acts); the 2.2.0 rule stays as the fallback.
import { setCoreSteamKeys } from "../../input";
import { isTauri } from "../../api";
import { useSteamControllerPresent } from "../steamController";
import { dropFromSteamController, keyFromSteamController, onlyKeyboardSends, pointerFromSteamController, type SteamKeysState } from "./steamKeysRules";

let realKeyboardAt = -Infinity;
let padAt = -Infinity;
let dropped = 0;
const state = (): SteamKeysState => {
  const { present, steamRunning, sdl } = useSteamControllerPresent.getState();
  return { controller: present, steam: steamRunning, sdl, realKeyboardAt, padAt };
};

type Sample = { buttons: number; axes: readonly number[] };

export function watchSteamKeys() {
  const hooks = {
    seen(event: KeyboardEvent) { if (onlyKeyboardSends(event.key) && !event.repeat) realKeyboardAt = performance.now(); },
    key(event: KeyboardEvent, typing: boolean) { return keyFromSteamController(state(), event.key, performance.now(), typing); },
    pointer() { return pointerFromSteamController(state(), performance.now()); },
    /** Core 2.4.0: true for a key Steam typed for a press Core's reader already took. */
    drop(event: KeyboardEvent, typing: boolean) {
      const drop = dropFromSteamController(state(), event.key, performance.now(), typing);
      if (drop && dropped++ % 50 === 0) console.info("[core:pads] Steam's Desktop layout key dropped (the Steam Controller is read directly)", event.key);
      return drop;
    },
  };
  setCoreSteamKeys(hooks);
  if (!isTauri) return;
  // Every change of a pad Core reads (Rust sends one only on a change): the moment Steam's echo of it may arrive.
  let last = "";
  void import("@tauri-apps/api/event").then(({ listen }) => listen<Sample[]>("aster-navigation-pads", ({ payload }) => {
    const key = payload.map((pad) => `${pad.buttons}:${pad.axes.join(",")}`).join("|");
    if (key !== last) { last = key; padAt = performance.now(); }
  })).catch(() => {});
}
