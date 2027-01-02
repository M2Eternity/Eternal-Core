// Core 4.1.0 (board M41Words: "On Home the words join the line under the big name"): the facts for Home's game, under its logo or
// name. What the figures below it already say (a download's progress) isn't said twice. 4.1.1 (his 4.1.0 tour: "last played
// shouldn't be here"): never when it was last played; 4.1.0 said it here exactly when Home info's Last played was off.
import type { Game } from "../../types";
import { agoText } from "../resume/api";
import { Facts, useGameWords } from "./Words";

export function HomeWords({ game, running, suspendedAt }: { game: Game; running: boolean; suspendedAt: number | null }) {
  const words = useGameWords(game, { running, suspended: !!suspendedAt, played: false, installs: false });
  // Suspended keeps how long ago, as Home has said it since 2.2.0.
  const line = suspendedAt && words.length ? [`${words[0]} ${agoText(suspendedAt)}`, ...words.slice(1)] : words;
  if (!line.length) return null;
  return <div className="core-words-home" aria-label={line.join(", ")}><Facts words={line} /></div>;
}
