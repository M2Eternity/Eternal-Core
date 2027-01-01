// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** French: the same things italian.ts knows, as a person says them in French. */

/** What each word is worth: «soixante», «dix» and «sept» are three words of one number. */
const WORDS: Record<string, number> = {
  zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16,
  vingt: 20, vingts: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, septante: 70, huitante: 80, octante: 80, nonante: 90,
};
const SCALES: Record<string, number> = { cent: 100, cents: 100, mille: 1000, million: 1_000_000, millions: 1_000_000 };
const plain = (word: string) => word.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

/** «quatre vingt treize», from the words at the start of the row: the number and how many of them it takes. */
function number(words: string[]): [number, number] | null {
  let total = 0, part: number | null = null, at = 0;
  if (/^\d+(,\d+)?$/.test(words[0] ?? "")) {
    // «2 millions», «3 mille».
    const value = Number(words[0].replace(",", ".")), scale = SCALES[words[1]] ?? 0;
    return scale >= 1000 ? [value * scale, 2] : [value, 1];
  }
  for (; at < words.length; at++) {
    const word = words[at], value = WORDS[word], scale = SCALES[word];
    // «vingt et un», «soixante et onze».
    if (word === "et" && part != null && part % 100 >= 20 && [1, 11].includes(WORDS[words[at + 1]])) continue;
    if (scale) {
      if (scale === 100) { if (part != null && part > 9) break; part = (part || 1) * 100; }
      else { if (part == null && scale > 1000) break; total += (part || 1) * scale; part = 0; }
      continue;
    }
    if (value == null) break;
    const low: number = (part ?? 0) % 100;
    if (part == null || part === 0) { if (part === 0 && !total) break; part = value; }
    else if (low === 4 && value === 20) part += 76;
    else if (low === 0 || low >= 20 && low % 10 === 0 && value < ([60, 80].includes(low) ? 20 : 10) || low === 10 && value > 6 && value < 10 || [70, 90].includes(low) && value > 6 && value < 10) part += value;
    else break;
  }
  return part == null ? null : [total + part, at];
}

/** «12 fois 8», «douze plus trois fois deux»: null when it is not a sum. */
export function sum(text: string): number | null {
  const signs: Record<string, string> = { plus: "+", moins: "-", fois: "*", multiplie: "*", x: "*", divise: "/", sur: "/" };
  const words = plain(text).replace(/(\d)[.\s\u00a0\u202f](?=\d{3}(?!\d))/g, "$1").replace(/\+/g, " plus ").replace(/(\d)\s*[-−]/g, "$1 moins ").replace(/[-−]/g, " ").replace(/[×*]|(?<=\d)\s*x\s*(?=\d)/g, " fois ").replace(/[/:÷]/g, " divise ")
    .replace(/(\d)\.(?=\d)/g, "$1,").replace(/[?!']|[.,](?!\d)/g, " ").split(/\s+/).filter(Boolean);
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
    else if (/^(milliard|billion|trillion)s?$/.test(words[at - 1])) return null;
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

export const written = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",").replace("-", "moins ");

export function clock(now: Date) {
  const h = now.getHours(), m = String(now.getMinutes()).padStart(2, "0");
  if (m === "00" && h % 12 === 0) return h ? "Il est midi." : "Il est minuit.";
  return `Il est ${h}:${m}.`;
}

export const LOCALE = "fr-FR";
export const TOMORROW = "Demain";
/** «mardi 29 décembre», «vendredi 1er janvier». */
export const day = (now: Date) => now.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" }).replace(/ 1 /, " 1er ");

/** «2 heures et 5 minutes», «une minute»: never more than two pieces. */
export function lasting(seconds: number) {
  const whole = Math.max(1, Math.round(seconds)), h = Math.floor(whole / 3600), m = Math.floor(whole % 3600 / 60), s = whole % 60;
  const piece = (n: number, one: string, many: string) => n ? n === 1 ? one : `${n} ${many}` : "";
  const parts = h ? [piece(h, "une heure", "heures"), piece(m, "une minute", "minutes")] : [piece(m, "une minute", "minutes"), piece(s, "une seconde", "secondes")];
  return parts.filter(Boolean).join(" et ");
}

export const together = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} et ${names.at(-1)}`;
