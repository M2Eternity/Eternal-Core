// Core 4.1.0 (board M41Words, motion M41Motion2): the line of words for the game on focus: its name and at most two facts. It
// changes with the cover, always in the same place: the old words lift away as the new ones come up. wordRules.ts picks them.
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { t } from "../../i18n";
import { isGame, isPassTitle, useStore } from "../../store";
import { useGameUpdate } from "../../storeUpdates";
import type { Game, InstallProgress } from "../../types";
import { size as sizeText, timeLeft } from "../../util";
import { coveredTitle, useCovered } from "../adult/adult";
import { allDown, steamPhase, steamPhaseMark } from "../devices/steamPhase";
import { consoleShortName } from "../emulation/consoleShort";
import { emulationConsoleName } from "../../components/EmulationConsoleMark";
import { aboutSize, useSizeBefore } from "../game/sizeBefore";
import { useSourceInstall } from "../home/rail";
import { CURVE, SEC } from "../look/motion";
import { useRommInstall } from "../romm/rommLibrary";
import { comingLabel } from "../store";
import { isTool } from "../utilities";
import { gameWords, readsOn, type WordFacts } from "./wordRules";
import "./covers.css";

/** A download's percent, or null while it hasn't a figure yet (queued, starting, waiting on Steam). */
export function downloadPercent(install: InstallProgress): number | null {
  if (install.state === "pending" || install.state === "client") return null;
  return install.total > 0 || install.percent > 0 ? install.percent : null;
}

/** The same step the download's own row names (2.1.0, board T20Library): Starting, 42%, Installing, 2nd in line. */
function installFacts(install: InstallProgress): NonNullable<WordFacts["install"]> {
  const percent = downloadPercent(install);
  if (install.state === "installing") return { step: "Installing", percent };
  if (install.state === "paused") return { step: "Paused", percent };
  if (install.state === "pending" || install.state === "client") {
    const mark = install.id.startsWith("steam:") ? steamPhaseMark(install.id) : undefined;
    if (install.id.startsWith("steam:") && allDown(install)) return { step: mark ?? "Downloaded", percent: null };
    return { step: mark ?? (steamPhase(install.id)?.phase === "queued" ? "Waiting" : "Starting"), percent: null };
  }
  const left = install.speed && install.speed > 0 && install.total > install.downloaded ? timeLeft((install.total - install.downloaded) / install.speed) : undefined;
  return { percent, left };
}

/** The game's download from any store, RomM or My sources. */
export function useAnyInstall(id: string | undefined): InstallProgress | undefined {
  const romm = useRommInstall(id);
  const source = useSourceInstall(id ?? "");
  return useStore((state) => id ? state.installs[id] : undefined) ?? romm ?? source;
}

/** The facts for a game, as words in his language. `mixed`: the tab mixes consoles, so a console game names its own. */
export function useGameWords(game: Game | undefined, { running = false, suspended = false, mixed = false, played = true, installs = true }: {
  running?: boolean; suspended?: boolean; mixed?: boolean; played?: boolean; installs?: boolean;
} = {}): string[] {
  const install = useAnyInstall(game?.id);
  const update = useGameUpdate(game?.installed && !install ? game.id : undefined);
  const before = useSizeBefore(game && !install ? game : null, true);
  const pass = useStore(() => !!game && isPassTitle(game));
  if (!game) return [];
  const real = isGame(game) && !isTool(game);
  const words = gameWords({
    playing: running && real, suspended: suspended && real,
    install: install && installs ? installFacts(install) : null,
    installed: game.installed || (!!install && !installs),
    size: game.sizeBytes ? sizeText(game.sizeBytes) : before ? aboutSize(before) : undefined,
    update: !!update,
    pass: game.tags?.includes("leaving") ? "leaving" : game.tags?.includes("new") ? "new" : pass && !game.installed ? "on" : null,
    coming: comingLabel(game),
    tag: game.userTag,
    lastPlayed: played && game.lastPlayed ? game.lastPlayed * 1000 : null,
    console: mixed && game.emulationPlatform ? consoleShortName(game.emulationPlatform, emulationConsoleName(game.emulationPlatform)) : null,
  }, Date.now());
  return words.map((word, index) => { const said = word.own ? word.text : t(word.text, word.values); return index && !word.own ? readsOn(said) : said; });
}

/** The facts alone, the first white, the second after a dot. */
export function Facts({ words }: { words: readonly string[] }) {
  return <>{words.map((word, index) => <span key={index} className={`core-words-fact${index ? " is-second" : ""}`}>{index > 0 && <i aria-hidden="true" />}{word}</span>)}</>;
}

/** The whole line: the name, then the facts. `name` false leaves the facts alone (Home, under the big name). */
export function GameLine({ game, words, name = true, className = "" }: { game: Game | undefined; words: readonly string[]; name?: boolean; className?: string }) {
  const reduced = useReducedMotion();
  const covered = useCovered(game);
  const travel = reduced ? 0 : 6;
  return <div className={`core-words ${className}`} aria-live="polite">
    <AnimatePresence initial={false}>
      {game && (name || words.length > 0) && <motion.div key={name ? game.id : `${game.id}:${words.join("|")}`} className="core-words-line"
        initial={{ opacity: 0, y: travel }} animate={{ opacity: 1, y: 0, transition: { duration: SEC.base, ease: CURVE.out } }}
        exit={{ opacity: 0, y: -travel, transition: { duration: SEC.fast, ease: CURVE.in } }}>
        {name && <b className="core-words-name">{covered ? coveredTitle() : game.name}</b>}
        <Facts words={words} />
      </motion.div>}
    </AnimatePresence>
  </div>;
}

/** A cover's foot while it downloads: a thin line, as far as the download is. The percent is in the words. */
export function CoreCoverFoot({ install }: { install: InstallProgress | undefined }) {
  if (!install) return null;
  const percent = downloadPercent(install) ?? 0;
  return <span className="core-cover-foot" aria-hidden="true"><i style={{ transform: `scaleX(${Math.max(0, Math.min(100, percent)) / 100})` }} /></span>;
}
