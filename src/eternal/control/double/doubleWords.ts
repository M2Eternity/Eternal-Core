// Core 4.1.0 (board M41Double, "No more presses that count twice"): what Core says just before a game starts, from Rust's look
// (src-tauri/src/eternal/control/double.rs). Pure, so node tests read it. No finding, no card.

export type DoubleProgram = { id: string; name: string };
export type DoubleCheck = { program: DoubleProgram | null; steam: boolean; pad: string; pinnedOff: string | null; instead: string | null };
type Words = (text: string, vars?: Record<string, string | number>) => string;

/** What he can press. "close" closes the program and plays; "core" and "steam" are kept for that game. */
export type DoublePick = "close" | "anyway" | "not-now" | "again" | "core" | "steam";
export type DoubleChoice = { pick: DoublePick; label: string };
export type DoubleCardModel = {
  kind: "program" | "stays" | "steam" | "pinned";
  title: string;
  body: string;
  /** The program beside Core in the drawing ("program" only). */
  program?: string;
  choices: DoubleChoice[];
};

/** The card for what was found, the most pressing first. `stays`: the program he closed still runs or came back. Null: start. */
export function doubleCard(found: DoubleCheck, game: string, stays: boolean, t: Words): DoubleCardModel | null {
  const { program } = found;
  const notNow: DoubleChoice = { pick: "not-now", label: t("Not now") };
  const anyway: DoubleChoice = { pick: "anyway", label: t("Play anyway") };
  if (program && stays) return { kind: "stays", title: t("{program} is still running", { program: program.name }),
    body: t("It's set to come back by itself. Turn that off in {program}.", { program: program.name }),
    choices: [{ pick: "again", label: t("Check again") }, anyway] };
  if (program) return { kind: "program", program: program.name, title: t("Each press would count twice"),
    body: found.pad ? t("{program} and Core are both reading your {pad}.", { program: program.name, pad: found.pad })
      : t("{program} and Core are both reading your controller.", { program: program.name }),
    choices: [{ pick: "close", label: t("Close {program} and play", { program: program.name }) }, anyway, notNow] };
  if (found.steam) return { kind: "steam", title: t("Steam's own layout is on too"), body: t("In {game}, Steam also reads your controller.", { game }),
    choices: [{ pick: "core", label: t("Use Core's") }, { pick: "steam", label: t("Use Steam's") }, notNow] };
  if (found.pinnedOff) return { kind: "pinned", title: t("{pad} is off", { pad: found.pinnedOff }),
    body: t("It's always player 1 in {game}. Turn it on, or play with another one.", { game }),
    choices: [{ pick: "again", label: t("Check again") },
      { pick: "anyway", label: found.instead ? t("Play with {pad}", { pad: found.instead }) : t("Play anyway") }, notNow] };
  return null;
}

/** What is left to ask once he answered: each thing once in a start. */
export function afterPick(found: DoubleCheck, card: DoubleCardModel): DoubleCheck {
  if (card.kind === "program" || card.kind === "stays") return { ...found, program: null };
  if (card.kind === "steam") return { ...found, steam: false };
  return { ...found, pinnedOff: null };
}

/** How long a start waits for Rust's look. */
export const LOOK_MS = 3000;
/** The answer, or null when it fails or doesn't come in time: nothing is asked then. */
export function within<T>(answer: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const late = setTimeout(() => resolve(null), ms);
    answer.then(resolve, () => resolve(null)).finally(() => clearTimeout(late));
  });
}

/** The button he presses, as his controller names it. */
export const pressWord = (pad: string) => (/dualsense|dualshock/i.test(pad) ? "\u2715" : "A");
