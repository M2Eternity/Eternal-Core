// Core 3.4.0 (board M34Tip, "Home opens it, and A starts"): the quick start for one of his teams' games. The notice says
// "Home, then A"; Home opens the Control Center on this card with the first choice in focus, so the game never gets a press.
// - Watch in the corner: the game keeps running and the controller stays with it; the TV picture sits in the corner (picture
//   in picture, the best channel Core knows for the game).
// - Watch full screen: the game goes to Quick Resume first, then Live TV plays the best working channel.
// - Not this one: the card goes.
// The NBA's nightly notice opens Sports. One hook in the Control Center (QuickMenu.tsx).
import { AnimatePresence } from "motion/react";
import { useEffect, useState } from "react";
import { useHints } from "../../components/Hints";
import { t } from "../../i18n";
import { api } from "../../api";
import { useInput } from "../../input";
import { gamesRunning, useStore } from "../../store";
import { meaningOf } from "../controls/map";
import { openInPip } from "../media/pipPlayer";
import { suspendGame } from "../resume/api";
import { openLiveGame } from "./liveRequest";
import { bestChannel } from "./gamePicks";
import { useTip } from "./scores";
import "./score.css";

type Leave = (action?: () => void, restore?: boolean, showMain?: boolean) => void;
/** A quick start is offered until the game is 20 minutes in. */
const OFFER_MS = 30 * 60_000;

export function TipCard({ priority, leave }: { priority: number; leave: Leave }) {
  const tip = useTip();
  // One id (a string), so the selector stays stable (zustand 5).
  const playingId = useStore((state) => gamesRunning(state)[0]?.id ?? "");
  const games = useStore((state) => state.games);
  const [focus, setFocus] = useState(0);
  const game = tip.game && Date.now() - tip.at < OFFER_MS ? tip.game : null;
  useEffect(() => { setFocus(0); }, [tip.at]);
  const playing = playingId ? { id: playingId } : null;
  const playingName = playing ? games.find((entry) => entry.id === playing.id)?.name ?? t("Your game") : "";
  const night = !!game && game.teams.length === 0;
  const choices = night ? [{ id: "sports", label: t("See tonight’s games"), sub: t("Sports in Live TV") }, { id: "skip", label: t("Not tonight"), sub: "" }] : [
    { id: "corner", label: t("Watch in the corner"), sub: playing ? t("{game} keeps running, and your controller stays with it", { game: playingName }) : t("The TV picture sits in the corner") },
    { id: "full", label: t("Watch full screen"), sub: playing ? t("{game} goes to Quick Resume first", { game: playingName }) : t("Live TV plays the best channel that works") },
    { id: "skip", label: t("Not this one"), sub: "" },
  ];
  const run = (id: string) => {
    if (!game) return;
    useTip.setState({ game: null });
    if (id === "skip") { leave(undefined, !!playing); return; }
    if (id === "sports") { leave(() => openLiveGame([]), false, true); return; }
    if (id === "corner") {
      const channel = bestChannel(game.teams);
      if (channel) {
        api.log("info", "[core:livetv] quick start: in the corner");
        void openInPip({ kind: "mpv", url: channel.url, at: 0, title: channel.name }, "live-tv", t("Live TV"));
        leave(undefined, !!playing);
        return;
      }
      // Live TV hasn't read the guide yet: full screen finds the channel.
    }
    api.log("info", "[core:livetv] quick start: full screen");
    leave(() => {
      const open = () => openLiveGame(game.teams);
      if (playing) void suspendGame(playing.id).catch(() => undefined).finally(open); else open();
    }, false, true);
  };
  useInput((action, repeat) => {
    if (!game || action === "home") return false;
    if (repeat) return "silent";
    const meaning = meaningOf(action, "tap", "item");
    if (action === "up" || action === "down") { setFocus((now) => Math.max(0, Math.min(choices.length - 1, now + (action === "up" ? -1 : 1)))); return; }
    if (meaning === "select") { run(choices[focus].id); return; }
    if (meaning === "back") { useTip.setState({ game: null }); leave(undefined, !!playing); return; }
    return "silent";
  }, priority, !!game);
  useHints(game ? [["a", t(choices[focus].label)], ["b", t("Leave it")]] : [], priority, !!game);
  const minutes = game ? Math.round((game.start * 1000 - Date.now()) / 60_000) : 0;
  return <AnimatePresence>{game && <div key={game.key} className="core-tip-card" role="dialog" aria-label={game.title}>
    <small>{minutes > 0 ? t("Tonight · starts in {n} min", { n: minutes }) : t("On now")}</small>
    <h3>{game.title}</h3>
    {choices.map((choice, index) => <button key={choice.id} type="button" tabIndex={-1} className={`core-tip-choice${index === focus ? " is-focused" : ""}`}
      onClick={() => run(choice.id)}><b>{choice.label}</b>{choice.sub && <small>{choice.sub}</small>}</button>)}
  </div>}</AnimatePresence>;
}
