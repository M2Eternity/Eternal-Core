// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** English: the same things italian.ts knows, as a person says them in English. */
import type { TimeFormat } from "../clock";

const UNITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES: Record<string, number> = { hundred: 100, thousand: 1000, million: 1_000_000 };
const small = (word: string) => { const unit = UNITS.indexOf(word), ten = TENS.indexOf(word); return unit >= 0 ? unit : ten > 1 ? ten * 10 : word === "a" || word === "an" ? 1 : null; };

/** «a hundred and twenty three», from the words at the start of the row: the number and how many of them it takes. */
function number(words: string[]): [number, number] | null {
  if (/^\d+(\.\d+)?$/.test(words[0] ?? "")) return [Number(words[0]), 1];
  let total = 0, part: number | null = null, at = 0;
  for (; at < words.length; at++) {
    const word = words[at], value = small(word), scale = SCALES[word];
    if (word === "and" && part != null && part >= 100 && small(words[at + 1] ?? "") != null) continue;
    if (scale) { if (part == null) break; if (scale === 100) part *= 100; else { total += part * scale; part = 0; } }
    else if (value == null) break;
    else if (part == null || part === 0 && total) part = value;
    else if (part % 100 === 0 || part % 10 === 0 && part % 100 >= 20 && value > 0 && value < 10) part += value;
    else break;
  }
  return part == null ? null : [total + part, at];
}

/** «12 times 8», «twelve plus three times two»: null when it is not a sum. */
export function sum(text: string): number | null {
  const signs: Record<string, string> = { plus: "+", minus: "-", times: "*", multiplied: "*", x: "*", divided: "/", over: "/" };
  const words = text.toLowerCase().replace(/(\d),(?=\d{3})/g, "$1").replace(/\+/g, " plus ").replace(/(\d)\s*[-−]/g, "$1 minus ").replace(/[-−]/g, " ").replace(/[×*]|(?<=\d)\s*x\s*(?=\d)/g, " times ").replace(/[/÷]/g, " divided ")
    .replace(/[?!]|[.,](?!\d)/g, " ").split(/\s+/).filter(Boolean);
  const row: (number | string)[] = [];
  for (let at = 0; at < words.length;) {
    const found = number(words.slice(at));
    if (found) {
      // «What's a 12 times 8»: the article is not the first number.
      if (typeof row.at(-1) === "number") { if (words[at - 1] === "a") row.pop(); else return null; }
      row.push(found[0]);
      at += found[1];
      continue;
    }
    const sign = signs[words[at++]];
    if (sign && typeof row.at(-1) === "number") row.push(sign);
    // A number it does not know: better no answer than a wrong one.
    else if (/^(b|tr)illions?$/.test(words[at - 1])) return null;
  }
  if (row.length < 3 || row.length % 2 === 0) return null;
  for (const now of ["*/", "+-"]) {
    for (let i = 1; i < row.length;) {
      const sign = row[i] as string;
      if (!now.includes(sign)) { i += 2; continue; }
      const a = row[i - 1] as number, b = row[i + 1] as number;
      if (sign === "/" && b === 0) return null;
      row.splice(i - 1, 3, sign === "*" ? a * b : sign === "/" ? a / b : sign === "+" ? a + b : a - b);
    }
  }
  return row[0] as number;
}

export const written = (n: number) => String(Math.round(n * 100) / 100).replace("-", "minus ");

/** As the person keeps Aster's clock: «It's 3:45 PM» or «It's 15:45». */
export function clock(now: Date, kept?: TimeFormat) {
  const twelve = kept === "12" || kept !== "24" && !!new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12;
  const h = now.getHours(), m = String(now.getMinutes()).padStart(2, "0");
  if (m === "00" && h % 12 === 0) return `It's ${h ? "noon" : "midnight"}.`;
  return `It's ${twelve ? `${h % 12 || 12}:${m} ${h < 12 ? "AM" : "PM"}` : `${h}:${m}`}.`;
}

export const LOCALE = "en-US";
export const TOMORROW = "Tomorrow";
export const day = (now: Date) => now.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" });

/** «2 hours and 5 minutes», «a minute»: never more than two pieces. */
export function lasting(seconds: number) {
  const whole = Math.max(1, Math.round(seconds)), h = Math.floor(whole / 3600), m = Math.floor(whole % 3600 / 60), s = whole % 60;
  const piece = (n: number, one: string, many: string) => n ? n === 1 ? one : `${n} ${many}` : "";
  const parts = h ? [piece(h, "an hour", "hours"), piece(m, "a minute", "minutes")] : [piece(m, "a minute", "minutes"), piece(s, "a second", "seconds")];
  return parts.filter(Boolean).join(" and ");
}

export const together = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
