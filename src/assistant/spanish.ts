// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** Spanish: the same things italian.ts knows, as a person says them in Spanish. */
import type { TimeFormat } from "../clock";

const UNITS = ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece", "catorce", "quince", "dieciseis", "diecisiete", "dieciocho", "diecinueve",
  "veinte", "veintiuno", "veintidos", "veintitres", "veinticuatro", "veinticinco", "veintiseis", "veintisiete", "veintiocho", "veintinueve"];
const TENS = ["", "", "veinte", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const HUNDREDS = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"];
const bare = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** The value of one word below a thousand: «veintidós», «treinta», «doscientas». */
function small(word: string): number | null {
  if (word === "un" || word === "una") return 1;
  if (word === "veintiun" || word === "veintiuna") return 21;
  if (word === "cien") return 100;
  const unit = UNITS.indexOf(word), ten = TENS.indexOf(word), hundred = HUNDREDS.indexOf(word.replace(/ientas$/, "ientos"));
  return unit >= 0 ? unit : ten > 1 ? ten * 10 : hundred > 0 ? hundred * 100 : null;
}

/** «ciento veintitrés», «tres coma cinco», from the words at the start of the row: the number and how many of them it takes. */
function number(words: string[]): [number, number] | null {
  if (/^\d+(\.\d+)?$/.test(words[0] ?? "")) return [Number(words[0]), 1];
  let total = 0, thousands = 0, part: number | null = null, open = true, at = 0;
  for (; at < words.length; at++) {
    const word = words[at], value = small(word), last = (part ?? 0) % 100;
    if (word === "mil" && !thousands) { thousands = (part || 1) * 1000; part = 0; open = true; }
    else if (/^millon(es)?$/.test(word) && part != null && !total) { total = (thousands + part) * 1_000_000; thousands = 0; part = 0; open = true; }
    // «Treinta y cinco»: only a unit follows the «y».
    else if (word === "y" && part != null && last >= 20 && last % 10 === 0 && (small(words[at + 1] ?? "") ?? 0) > 0 && small(words[at + 1])! < 10) part += small(words[++at])!;
    else if (value == null) break;
    else if (open) { part = value; open = false; }
    else if (part != null && part >= 100 && part % 100 === 0 && value > 0 && value < 100) part += value;
    else break;
  }
  if (part == null) return null;
  let found = total + thousands + part;
  // «Tres coma catorce», «tres coma cero cinco».
  if (words[at] === "coma") {
    let zeros = "", next = at + 1;
    while (words[next] === "cero") { zeros += "0"; next++; }
    const rest = number(words.slice(next));
    if (rest && Number.isInteger(rest[0])) { found = Number(`${found}.${zeros}${rest[0]}`); at = next + rest[1]; }
    else if (zeros) at = next;
  }
  return [found, at];
}

/** «12 por 8», «doce más tres por dos», «el 20 por ciento de 50»: null when it is not a sum. */
export function sum(text: string): number | null {
  const signs: Record<string, string> = { mas: "+", menos: "-", por: "*", multiplicado: "*", x: "*", entre: "/", dividido: "/", porciento: "%" };
  const words = bare(text).replace(/(\d)\.(?=\d{3}(?!\d))/g, "$1").replace(/(\d),(?=\d)/g, "$1.").replace(/\+/g, " mas ").replace(/(\d)\s*[-−]/g, "$1 menos ").replace(/[-−]/g, " ").replace(/[×*]|(?<=\d)\s*x\s*(?=\d)/g, " por ").replace(/[/÷]/g, " entre ")
    .replace(/%/g, " por ciento ").replace(/[¿?¡!:;]|[.,](?!\d)/g, " ").replace(/\bpor\s+cien(to)?\s+del?\b/g, " porciento ").split(/\s+/).filter(Boolean);
  // «El veinte por ciento», and nothing after it: not a product by a hundred.
  if (words.at(-1) === "ciento" && words.at(-2) === "por") return null;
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
    else if (/^(b|tr)illon(es)?$/.test(words[at - 1])) return null;
  }
  if (row.length < 3 || row.length % 2 === 0) return null;
  for (const now of ["*/%", "+-"]) {
    for (let i = 1; i < row.length;) {
      const sign = row[i] as string;
      if (!now.includes(sign)) { i += 2; continue; }
      const a = row[i - 1] as number, b = row[i + 1] as number;
      if (sign === "/" && b === 0) return null;
      row.splice(i - 1, 3, sign === "*" ? a * b : sign === "/" ? a / b : sign === "%" ? a * b / 100 : sign === "+" ? a + b : a - b);
    }
  }
  return row[0] as number;
}

export const written = (n: number) => String(Math.round(n * 100) / 100).replace("-", "menos ").replace(".", ",");

/** As the person keeps Aster's clock: «Son las 3:45 de la tarde» or «Son las 15:45». */
export function clock(now: Date, kept?: TimeFormat) {
  const twelve = kept === "12" || kept !== "24" && !!new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12;
  const h = now.getHours(), m = String(now.getMinutes()).padStart(2, "0");
  if (m === "00" && h % 12 === 0) return h ? "Es mediodía." : "Es medianoche.";
  const said = twelve ? h % 12 || 12 : h;
  const part = !twelve ? "" : h === 0 || h > 20 ? " de la noche" : h < 6 ? " de la madrugada" : h < 12 ? " de la mañana" : " de la tarde";
  return `${said === 1 ? "Es la" : "Son las"} ${said}:${m}${part}.`;
}

export const LOCALE = "es-ES";
export const TOMORROW = "Mañana";
export const day = (now: Date) => now.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" });

/** «2 horas y 5 minutos», «un minuto»: never more than two pieces. */
export function lasting(seconds: number) {
  const whole = Math.max(1, Math.round(seconds)), h = Math.floor(whole / 3600), m = Math.floor(whole % 3600 / 60), s = whole % 60;
  const piece = (n: number, one: string, many: string) => n ? n === 1 ? one : `${n} ${many}` : "";
  const parts = h ? [piece(h, "una hora", "horas"), piece(m, "un minuto", "minutos")] : [piece(m, "un minuto", "minutos"), piece(s, "un segundo", "segundos")];
  return parts.filter(Boolean).join(" y ");
}

/** «Ana, Luis e Irene»: the «y» becomes «e» before the same sound. */
export const together = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${/^h?i(?![aeou])/.test(bare(names.at(-1)!)) ? "e" : "y"} ${names.at(-1)}`;
