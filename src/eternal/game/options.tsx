// Core 1.4.0: Core's rows in a game's Options (components/GameQuickMenu.tsx, two `Core:` lines), from boards
// T13RomOptions and T13Dlc: Game settings and DLC first; Mark as complete, and on a ROM a red Uninstall that takes
// a second press like every other game's (Vonn: "the same word as other games"), last. Install stays the main
// button on a ROM's page until the ROM is here.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { emulatedGameSettings } from "../../emulator";
import { errorText, t } from "../../i18n";
import { closeGameDetails, removeCustomGameFromAster, toast, useStore } from "../../store";
import type { Game } from "../../types";
import { useFaceLabels } from "../../components/Glyph";
import { isEmulatedGame } from "../../views/libraryView";
import { core } from "../coreApi";
import { isRommServerGame } from "../romm/rommLibrary";
import { isSteamUtility } from "../utilities";
import { toggleComplete, useCompletedOn } from "./complete";
import { openCoreGamePage } from "./pages";
import { forgeOptionItems } from "../forge/tile";
import { pickedRommArt, setPickedRommArt } from "./rommArt";

type Item = { id: string; label?: string; icon?: ReactNode; checked?: boolean; busy?: boolean; note?: string; run: () => void };

const SETTINGS = <><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></>;
const DLC = <path d="M9 4h4a1 1 0 0 1 1 1v1.5a1.5 1.5 0 0 0 3 0V5a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v4h-1.5a1.5 1.5 0 0 0 0 3H20v4a1 1 0 0 1-1 1h-4v-1.5a1.5 1.5 0 0 0-3 0V17H8a1 1 0 0 1-1-1v-3.5H5.5a1.5 1.5 0 0 1 0-3H7V5a1 1 0 0 1 1-1z" />;
const CHECK = <><circle cx="12" cy="12" r="9" /><path d="m8 12.5 3 3 5-6" /></>;
const TRASH = <path d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />;

const GONE = ["{name} is in the Recycle Bin. Install brings it back from RomM.", "{name} is off this PC, in the Recycle Bin if you change your mind."];
let goneLine = 0;

async function uninstallRom(game: Game) {
  const saved = await emulatedGameSettings(game.id).catch(() => null);
  const paths = [saved?.romPath, ...(saved?.discs ?? []).map((disc) => disc.path)].filter((path): path is string => !!path);
  if (!paths.length) throw new Error(t("The game's file isn't on this PC"));
  await core<number>("rom_to_recycle_bin", { paths });
  await removeCustomGameFromAster(game.id);
  toast(t(GONE[goneLine++ % GONE.length], { name: game.name }), "good");
}

/** Core's items for the Options grid: `first` before Aster's, `last` after them. */
export function useCoreOptionItems(game: Game, inLibrary: boolean, close: () => void): { first: Item[]; last: Item[] } {
  const faceLabel = useFaceLabels();
  const completed = useCompletedOn(game.id);
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const disarm = useRef(0);
  useEffect(() => () => window.clearTimeout(disarm.current), []);
  if (game.kind === "app" || game.site || isSteamUtility(game)) return { first: [], last: [] };
  const rom = isEmulatedGame(game);
  const steam = game.source === "steam" && inLibrary && (game.steamAppId ?? Number(game.sourceId)) > 0;
  const first: Item[] = [
    ...(inLibrary ? [{ id: "core-game-settings", label: t("Game settings"), icon: SETTINGS, run: () => openCoreGamePage("settings", game) }] : []),
    ...(steam ? [{ id: "core-dlc", label: t("DLC"), icon: DLC, run: () => openCoreGamePage("dlc", game) }] : []),
    ...(inLibrary ? forgeOptionItems(game) : []), // Core 2.0.0: Mods profile, Play patched/original (src/eternal/forge/tile.tsx)
  ];
  const last: Item[] = inLibrary ? [
    { id: "core-mark-complete", label: t("Mark as complete"), icon: CHECK, checked: !!completed, run: () => void toggleComplete(game) },
  ] : [];
  if (rom && inLibrary && game.installed && !isRommServerGame(game)) {
    last.push({
      id: "core-rom-uninstall", icon: TRASH, busy,
      label: busy ? t("Uninstalling…") : armed ? t("Press {button} again", { button: faceLabel("a") }) : t("Uninstall"),
      note: t("Moves it to the Recycle Bin. RomM keeps its copy, and Install brings it back."),
      run: () => {
        if (busy) return;
        if (!armed) {
          setArmed(true);
          window.clearTimeout(disarm.current);
          disarm.current = window.setTimeout(() => setArmed(false), 4000);
          return;
        }
        setArmed(false);
        setBusy(true);
        void uninstallRom(game).then(() => {
          close();
          if (useStore.getState().detailsId === game.id) closeGameDetails(false);
        }, (error) => toast(errorText(error), "warn")).finally(() => setBusy(false));
      },
    });
  }
  return { first, last };
}

/**
 * The artwork picker on a RomM server tile (a game not on this PC yet): Aster's picker searches by title, and Core
 * keeps the cover picked for the tile and gives it to the game when it installs (rommArt.ts). Undefined: Aster's
 * own picker, which saves to the library game.
 */
export function coreArtworkDraft(game: Game) {
  if (!isRommServerGame(game) || !game.emulationPlatform) return undefined;
  const console = game.emulationPlatform;
  return {
    kind: "cover" as const,
    picked: { cover: pickedRommArt(console, game.name) ?? null },
    pick: async (src: string | null) => { setPickedRommArt(console, game.name, src); return src; },
  };
}
