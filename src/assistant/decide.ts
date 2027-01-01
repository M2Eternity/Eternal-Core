// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import type { Answers, Details, Line } from "./answers";
import { anyAll, readPart } from "./clock";

/** A sentence as the listener understood it: a command with its names, a question it has an answer for, or neither. */
export type Heard = { said: string; text?: string; intent?: string; details?: Record<string, string>; ask?: boolean; or?: string | null; question?: string; answers?: string[] };
/** What Aster asked and is waiting for. */
export type Open = { intent: string; details: Details; want: "service" | "message" | "yes" | "part" | "clock" | "which" | "choice" | "pick"; or?: string; again?: boolean;
  /** `pick`: the settings that answer to the same name, one of which is meant. */
  names?: string[] };
export type Step =
  | { kind: "ask"; line: Line; open: Open }
  | { kind: "say"; line: Line; how: "done" | "lost" }
  | { kind: "do"; intent: string; details: Details }
  | { kind: "mind"; question: string };

/** Nothing of these happens without a yes. */
const ALWAYS = new Set(["game.close", "pc.off", "pc.restart", "pc.hibernate", "friends.write"]);
const SERVICES: [RegExp, string][] = [[/spoti/i, "spotify"], [/you ?tube|iu ?tub|\byt\b/i, "ytmusic"], [/local|miei file|mia musica|my files|my music|mes fichiers|ma musique|meine dateien|meine musik|mis archivos|mi m[uú]sica|meus arquivos|meus ficheiros|minha m[uú]sica|lokal/i, "local"]];

/** The words of a message as they were said: the grammar gives them back without accents and capitals. */
export function asSaid(said: string, words: string) {
  const all = said.trim().replace(/[.]$/, "").split(/\s+/), count = words.split(/\s+/).length;
  // An apostrophe makes two words of one: the tail begins where the letters of the message do.
  const letters = (text: string) => text.toLowerCase().normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "");
  const wanted = letters(words);
  for (let from = Math.max(0, all.length - count - 2); from < all.length; from++) {
    const tail = all.slice(from).join(" ");
    if (letters(tail) === wanted) return tail[0].toUpperCase() + tail.slice(1);
  }
  return words[0].toUpperCase() + words.slice(1);
}

/** The name meant by a few of its words: the ones the others do not have. */
function pickOne(said: string, names: string[]) {
  const words = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const heard = words(said), own = names.map((name) => words(name).filter((word) => heard.includes(word) && names.some((other) => !words(other).includes(word))).length);
  const most = Math.max(...own);
  return most > 0 && own.filter((count) => count === most).length === 1 ? names[own.indexOf(most)] : null;
}

export function decide(heard: Heard, waiting: Open | null, answers: Answers, last: Line | null): Step {
  const details: Details = { ...heard.details }, intent = heard.intent, nothing = answers.line("nothing")!;
  if (details.message) details.message = asSaid(heard.said, details.message);
  const ask = (open: Open, id = open.intent): Step | null => {
    const line = answers.line(id, open.details, true);
    return line && { kind: "ask", line, open };
  };
  // About an alarm or a timer: «di sera», «alle 7», «la prima» mean nothing by themselves, or something else.
  if (waiting && (waiting.want === "part" || waiting.want === "clock" || waiting.want === "which")) {
    const all = anyAll(heard.said);
    if (intent === "reply" && details.yes === "no" || intent === "hush" || intent === "goodbye" && !all) return { kind: "say", line: answers.line("cancelled")!, how: "done" };
    if (intent === "again" && last) return { kind: "ask", line: last, open: waiting };
    if (!intent || /^(reply|music|timer|alarm|goodbye)/.test(intent)) {
      const known = waiting.details, whole = `${known.said ?? ""} ${heard.said}`;
      if (waiting.want === "clock") return { kind: "do", intent: waiting.intent, details: { ...known, clock: heard.said, said: whole } };
      if (waiting.want === "which") return { kind: "do", intent: waiting.intent, details: { ...known, which: heard.said, yes: intent === "reply" ? "yes" : undefined } };
      const part = readPart(heard.said, known.night != null);
      if (part) return { kind: "do", intent: waiting.intent, details: { ...known, part } };
      if (!waiting.again) return { kind: "ask", line: last ?? nothing, open: { ...waiting, again: true } };
      return { kind: "say", line: answers.line("cancelled")!, how: "done" };
    }
  }
  // About a setting: how it is wanted, or which one of those with that name.
  if (waiting && (waiting.want === "choice" || waiting.want === "pick") && intent !== "again") {
    if (intent === "reply" && details.yes === "no" || intent === "hush" || intent === "goodbye") return { kind: "say", line: answers.line("cancelled")!, how: "done" };
    const setting = waiting.want === "pick" ? pickOne(heard.said, waiting.names ?? []) : null;
    if (setting) return { kind: "do", intent: waiting.intent, details: { ...waiting.details, setting } };
    // «Massime prestazioni» would be something else by itself: a few words are the answer to what was asked.
    if (waiting.want === "choice" && !details.setting && heard.said.trim().split(/\s+/).length < 7) return { kind: "do", intent: waiting.intent, details: { ...waiting.details, choice: heard.said } };
  }
  if (waiting) {
    if (waiting.want === "service") {
      const service = details.service ?? SERVICES.find(([named]) => named.test(heard.said))?.[1];
      if (service && (!intent || intent === "reply" || intent === waiting.intent || heard.said.split(/\s+/).length < 5)) {
        return { kind: "do", intent: waiting.intent, details: { ...waiting.details, service } };
      }
    }
    if (intent === "reply" && details.yes === "no" || intent === "goodbye") return { kind: "say", line: answers.line("cancelled")!, how: "done" };
    if (intent === "again" && last) return { kind: "ask", line: last, open: waiting };
    if (waiting.want === "message") {
      const message = heard.said.trim().replace(/[.]$/, "");
      return ask({ ...waiting, details: { ...waiting.details, message }, want: "yes" })!;
    }
    if (intent === "reply" && waiting.want === "yes") return { kind: "do", intent: waiting.intent, details: waiting.details };
    if (waiting.or) {
      const names = [waiting.or, waiting.details.game ?? ""].map((name) => name.toLowerCase());
      const said = heard.said.toLowerCase(), one = names.findIndex((name, i) => said.includes(name)
        || name.split(" ").some((word) => word.length > 1 && !names[1 - i].split(" ").includes(word) && said.split(/[^\p{L}\p{N}]+/u).includes(word)));
      if (one >= 0) return { kind: "do", intent: waiting.intent, details: { ...waiting.details, game: one ? waiting.details.game : waiting.or } };
    }
    // Once more, before letting it go.
    if (!intent && !heard.question && !waiting.again) return { kind: "ask", line: nothing, open: { ...waiting, again: true } };
  }
  if (heard.question && heard.answers?.length) {
    const others = heard.answers.filter((text) => text !== last?.text), from = others.length ? others : heard.answers;
    return { kind: "say", line: { text: from[Math.floor(Math.random() * from.length)], named: false }, how: "done" };
  }
  if (!intent) return { kind: "mind", question: heard.said };
  if (intent === "reply") return { kind: "say", line: nothing, how: "lost" };
  if (intent === "again") return { kind: "say", line: last ?? nothing, how: "done" };
  if (intent === "goodbye" || intent === "hush") return { kind: "say", line: answers.line(intent)!, how: "done" };
  if (intent === "friends.write" && !details.message) return ask({ intent, details, want: "message" }, "friends.write:text")!;
  // Whether the other name is another setting, or the same one, only the list of this PC tells.
  if (details.setting && heard.or) return { kind: "do", intent, details: { ...details, or: heard.or } };
  if (details.setting && heard.ask) return ask({ intent, details, want: "yes" }, "setting")!;
  if (heard.or && details.game) {
    return { kind: "ask", line: answers.line("which", { game: details.game, or: heard.or })!, open: { intent, details, want: "yes", or: heard.or } };
  }
  if (heard.ask || ALWAYS.has(intent)) {
    const question = ask({ intent, details, want: "yes" });
    if (question) return question;
  }
  return { kind: "do", intent, details };
}
