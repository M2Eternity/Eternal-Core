// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** Portuguese: the same things italian.ts knows, as a person says them in Brazil. */
import type { TimeFormat } from "../clock";

const plain = (word: string) => word.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

const UNITS = ["zero", "um", "dois", "tres", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const TENS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const HUNDREDS = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];
const SMALL = new Map<string, number>([
  ...UNITS.map((word, n): [string, number] => [word, n]), ...TENS.slice(2).map((word, n): [string, number] => [word, (n + 2) * 10]),
  ...HUNDREDS.slice(1).flatMap((word, n): [string, number][] => [[word, (n + 1) * 100], [word.replace(/os$/, "as"), (n + 1) * 100]]),
  // The feminine, and the ways of Portugal.
  ["uma", 1], ["duas", 2], ["catorze", 14], ["dezasseis", 16], ["dezassete", 17], ["dezanove", 19], ["cem", 100],
]);
const SCALES: Record<string, number> = { mil: 1000, milhao: 1_000_000, milhoes: 1_000_000 };

/** «cento e vinte e três», from the words at the start of the row: the number and how many of them it takes. */
function number(words: string[]): [number, number] | null {
  let total = 0, part: number | null = null, at = 0;
  for (; at < words.length; at++) {
    const word = words[at], scale = SCALES[word], value: number | undefined = /^\d+(\.\d+)?$/.test(word) ? Number(word) : SMALL.get(word);
    if (word === "e" && (part != null || total) && SMALL.has(words[at + 1] ?? "") ) continue;
    // «Mil» alone is one thousand, «um milhão» needs its one.
    if (scale) { if (part == null && scale !== 1000) break; total += (part ?? 1) * scale; part = null; }
    else if (value == null) break;
    else if (part == null) part = value;
    // Hundreds, then tens, then units: «vinte trinta» are two numbers.
    else if (value > 0 && (part >= 100 && part % 100 === 0 && value < 100 || part % 100 >= 20 && part % 10 === 0 && value < 10)) part += value;
    else break;
  }
  return part == null && !total ? null : [total + (part ?? 0), at];
}

/** «12 vezes 8», «doze mais três vezes dois»: null when it is not a sum. */
export function sum(text: string): number | null {
  const signs: Record<string, string> = { mais: "+", menos: "-", vezes: "*", multiplicado: "*", x: "*", dividido: "/", sobre: "/" };
  const words = plain(text.replace(/(\d)\.(?=\d{3}(?!\d))/g, "$1").replace(/(\d),(?=\d)/g, "$1.").replace(/\+/g, " mais ").replace(/[-−]/g, " menos ")
    .replace(/[×*]|(?<=\d)\s*x\s*(?=\d)/gi, " vezes ").replace(/[/:÷]/g, " dividido "))
    .replace(/[?!]|[.,](?!\d)/g, " ").split(/\s+/).filter(Boolean);
  const row: (number | string)[] = [];
  for (let at = 0; at < words.length;) {
    const found = number(words.slice(at));
    if (found) {
      if (typeof row.at(-1) === "number") return null;
      row.push(found[0]);
      at += found[1];
      continue;
    }
    const sign = signs[words[at++]];
    if (sign && typeof row.at(-1) === "number") row.push(sign);
    // A number it does not know: better no answer than a wrong one.
    else if (/^(mil|milh(ao|oes)|bilh(ao|oes)|trilh(ao|oes)|meia|metade)$/.test(words[at - 1])) return null;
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

export const written = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",").replace("-", "menos ");

/** «São 15:45.», or «São 3:45 da tarde.» for whoever keeps Aster's clock on twelve hours: that is how it is said aloud too. */
export function clock(now: Date, kept?: TimeFormat) {
  const h = now.getHours(), m = String(now.getMinutes()).padStart(2, "0"), twelve = kept === "12" && h % 12 !== 0;
  if (m === "00" && h % 12 === 0) return h ? "É meio-dia." : "É meia-noite.";
  const hour = twelve ? h % 12 : h, part = h < 6 ? "da madrugada" : h < 12 ? "da manhã" : h < 18 ? "da tarde" : "da noite";
  return `${hour <= 1 ? "É" : "São"} ${hour}:${m}${twelve ? ` ${part}` : ""}.`;
}

export const LOCALE = "pt-BR";
export const TOMORROW = "Amanhã";
/** «terça-feira, 29 de dezembro»; the first of the month is said as an ordinal. */
export const day = (now: Date) => now.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" }).replace(/, 1º? de /, ", 1º de ");

/** «2 horas e 5 minutos», «um minuto»: never more than two pieces. */
export function lasting(seconds: number) {
  const whole = Math.max(1, Math.round(seconds)), h = Math.floor(whole / 3600), m = Math.floor(whole % 3600 / 60), s = whole % 60;
  const piece = (n: number, one: string, many: string) => n ? n === 1 ? one : `${n} ${many}` : "";
  const parts = h ? [piece(h, "uma hora", "horas"), piece(m, "um minuto", "minutos")] : [piece(m, "um minuto", "minutos"), piece(s, "um segundo", "segundos")];
  return parts.filter(Boolean).join(" e ");
}

export const together = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`;
