// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** German: the same things italian.ts knows, as a person says them in German. */
const UNITS = ["null", "eins", "zwei", "drei", "vier", "funf", "sechs", "sieben", "acht", "neun", "zehn", "elf", "zwolf", "dreizehn", "vierzehn", "funfzehn", "sechzehn", "siebzehn", "achtzehn", "neunzehn"];
const TENS = ["", "", "zwanzig", "dreissig", "vierzig", "funfzig", "sechzig", "siebzig", "achtzig", "neunzig"];
const MORE: Record<string, number> = { ein: 1, eine: 1, einen: 1, einer: 1, zwo: 2, anderthalb: 1.5, eineinhalb: 1.5, zweieinhalb: 2.5 };
const LARGE: Record<string, number> = { million: 1e6, millionen: 1e6, milliarde: 1e9, milliarden: 1e9 };

const plain = (word: string) => word.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/ß/g, "ss");

/** «fünfunddreißig», «dreihundertzwölf», «zweitausend»: one word, already plain. */
function inFigures(word: string): number | null {
  if (/^\d+([.,]\d+)?$/.test(word)) return Number(word.replace(",", "."));
  const unit = UNITS.indexOf(word), ten = TENS.indexOf(word);
  if (unit >= 0) return unit;
  if (ten > 1) return ten * 10;
  if (Object.hasOwn(MORE, word)) return MORE[word];
  for (const [scale, value] of [["tausend", 1000], ["hundert", 100]] as const) {
    const at = word.indexOf(scale);
    if (at < 0) continue;
    const before = at ? inFigures(word.slice(0, at)) : 1, after = word.slice(at + scale.length).replace(/^und(?=.)/, ""), rest = after ? inFigures(after) : 0;
    return before == null || rest == null || rest >= value ? null : before * value + rest;
  }
  const two = /^(.+?)und(.+)$/.exec(word);
  if (!two) return null;
  const small = inFigures(two[1]), large = TENS.indexOf(two[2]);
  return small != null && small > 0 && small < 10 && large > 1 ? large * 10 + small : null;
}

/** «12 mal 8», «zwölf plus drei mal zwei»: null when it is not a sum. */
export function sum(text: string): number | null {
  const signs: Record<string, string> = { plus: "+", minus: "-", mal: "*", multipliziert: "*", x: "*", geteilt: "/", dividiert: "/", durch: "/" };
  const words = plain(text.replace(/(\d)\.(?=\d{3}(?!\d))/g, "$1").replace(/\+/g, " plus ").replace(/[-−]/g, " minus ").replace(/[×*]|(?<=\d)\s*x\s*(?=\d)/g, " mal ").replace(/[/:÷]/g, " durch "))
    .replace(/[?!]|[.,](?!\d)/g, " ").split(/\s+/).filter(Boolean)
    // «dreimal acht» is written as one word too.
    .flatMap((word) => word.endsWith("mal") && inFigures(word.slice(0, -3)) != null ? [word.slice(0, -3), "mal"] : [word]);
  const row: (number | string)[] = [];
  let below = false;
  for (let at = 0; at < words.length; at++) {
    const word = words[at], last = row.at(-1), before = words[at - 1] ?? "";
    let number = inFigures(word);
    if (number != null) {
      // «zwei Komma fünf»: what follows are the decimals, one after the other.
      if (words[at + 1] === "komma") {
        let decimals = "";
        for (at += 2; at < words.length; at++) { const next = inFigures(words[at]); if (next == null || !Number.isInteger(next)) break; decimals += next; }
        at--;
        if (!decimals) return null;
        number = Number(`${number}.${decimals}`);
      }
      if (typeof last === "number") {
        if (before in LARGE && number < LARGE[before]) { row[row.length - 1] = last < 0 ? last - number : last + number; continue; }
        // «Was ergibt eine 12 mal 8»: the article is not the first number.
        if (!/^eine?n?$/.test(before)) return null;
        row.pop();
      }
      row.push(below ? -number : number);
      below = false;
    } else if (word in LARGE) { if (typeof last !== "number") return null; row[row.length - 1] = last * LARGE[word]; }
    else if (Object.hasOwn(signs, word)) { if (typeof last === "number") row.push(signs[word]); else if (word === "minus") below = true; }
    // A number it does not know: better no answer than a wrong one.
    else if (/(illion|illiarde)(en|n)?$|^prozent$/.test(word)) return null;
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

export const written = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",").replace("-", "minus ");

export const clock = (now: Date) => `Es ist ${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")} Uhr.`;

export const LOCALE = "de-DE";
export const TOMORROW = "Morgen";
export const day = (now: Date) => `${now.toLocaleDateString(LOCALE, { weekday: "long" })}, der ${now.toLocaleDateString(LOCALE, { day: "numeric", month: "long" })}`;

/** «2 Stunden und 5 Minuten», «eine Minute»: never more than two pieces. */
export function lasting(seconds: number) {
  const whole = Math.max(1, Math.round(seconds)), h = Math.floor(whole / 3600), m = Math.floor(whole % 3600 / 60), s = whole % 60;
  const piece = (n: number, one: string, many: string) => n ? n === 1 ? one : `${n} ${many}` : "";
  const parts = h ? [piece(h, "eine Stunde", "Stunden"), piece(m, "eine Minute", "Minuten")] : [piece(m, "eine Minute", "Minuten"), piece(s, "eine Sekunde", "Sekunden")];
  return parts.filter(Boolean).join(" und ");
}

export const together = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} und ${names.at(-1)}`;
