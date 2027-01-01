// Core 4.1.0: Aster 1.4 puts Epic's overlay aside while a game of Epic's runs, so its notices don't cover the game; friends'
// invites and purchases go with it. So each Epic game has a switch in Properties (GameQuickMenu.tsx, section Launch): on, the
// overlay stays for that game. Read by Rust at the launch (aster_guards.rs `puts_epic_overlay_aside`, settings
// `eternal.epicOverlayOn`).
import { t } from "../../i18n";
import type { Game } from "../../types";
import { setEternal, useEternal } from "../settings";

export function useEpicOverlayProperty(game: Game, eligible: boolean) {
  const kept = useEternal("epicOverlayOn");
  if (!eligible || !game.installed || !game.id.startsWith("epic:")) return [];
  const on = kept[game.id] === true;
  return [{
    id: "property-epic-overlay", label: t("Keep Epic's overlay in this game"), checked: on,
    note: t("Off, Epic's messages never cover the game. Turn it on for a game where you use Epic's invites or its in-game shop. It counts from the next launch."),
    icon: <path d="M4 5h16v11H4zM9 20h6M12 16v4M8 9h5M8 12h3" />,
    run: () => {
      const { [game.id]: _off, ...others } = kept;
      void setEternal({ epicOverlayOn: on ? others : { ...others, [game.id]: true } });
    },
  }];
}
