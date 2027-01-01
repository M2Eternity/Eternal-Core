// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** Italian: numbers in words and back, small sums, times and lengths as a person says them. */
const UNITS = ["zero", "uno", "due", "tre", "quattro", "cinque", "sei", "sette", "otto", "nove", "dieci", "undici", "dodici", "tredici", "quattordici", "quindici", "sedici", "diciassette", "diciotto", "diciannove"];
const TENS = ["", "", "venti", "trenta", "quaranta", "cinquanta", "sessanta", "settanta", "ottanta", "novanta"];

export function inWords(n: number): string {
  if (n < 20) return UNITS[n];
  if (n < 100) {
    const unit = n % 10, ten = TENS[Math.floor(n / 10)];
    return unit ? (unit === 1 || unit === 8 ? ten.slice(0, -1) : ten) + (unit === 3 ? "tré" : UNITS[unit]) : ten;
  }
  const hundred = Math.floor(n / 100), rest = n % 100;
  if (n < 1000) return `${hundred === 1 ? "" : UNITS[hundred]}cento${rest ? inWords(rest) : ""}`;
  return "mille";
}

const plain = (word: string) => word.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
const BACK = new Map(Array.from({ length: 1001 }, (_, n) => [plain(inWords(n)), n]));
BACK.set("un", 1); BACK.set("una", 1);
// «centottanta» as well as «centoottanta».
for (const [word, number] of [...BACK]) if (word.includes("oo")) BACK.set(word.replace("oo", "o"), number);

export const asNumber = (word: string) => /^\d+([.,]\d+)?$/.test(word) ? Number(word.replace(",", ".")) : BACK.get(plain(word)) ?? null;

/** «12 per 8», «dodici più tre per due»: null when it is not a sum. */
export function sum(text: string): number | null {
  const signs: Record<string, string> = { piu: "+", meno: "-", per: "*", diviso: "/", volte: "*" };
  const words = plain(text.replace(/\+/g, " piu ").replace(/[-−]/g, " meno ").replace(/[×*x](?=\s*\d)/g, " per ").replace(/[/:÷]/g, " diviso "))
    .replace(/[?!]|[.,](?!\d)/g, " ").split(/\s+/).filter(Boolean);
  const row: (number | string)[] = [];
  for (const word of words) {
    const number = asNumber(word);
    if (number != null) {
      if (typeof row.at(-1) === "number") return null;
      row.push(number);
    } else if (signs[word] && typeof row.at(-1) === "number") row.push(signs[word]);
    // A number it does not know: better no answer than a wrong one.
    else if (/(mila|mille|milion[ei]|miliard[oi])$/.test(word)) return null;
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

export const written = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",").replace("-", "meno ");

export function clock(now: Date) {
  const h = now.getHours(), m = now.getMinutes();
  const hour = h === 1 ? "È l'una" : h === 0 ? "È mezzanotte" : h === 12 ? "È mezzogiorno" : `Sono le ${h}`;
  return `${hour}${m ? ` e ${m}` : h <= 1 || h === 12 ? "" : " in punto"}.`;
}

export const LOCALE = "it-IT";
export const TOMORROW = "Domani";
export const day = (now: Date) => now.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" });

/** «2 ore e 5 minuti», «un minuto»: never more than two pieces. */
export function lasting(seconds: number) {
  const whole = Math.max(1, Math.round(seconds)), h = Math.floor(whole / 3600), m = Math.floor(whole % 3600 / 60), s = whole % 60;
  const piece = (n: number, one: string, many: string) => n ? n === 1 ? one : `${n} ${many}` : "";
  const parts = h ? [piece(h, "un'ora", "ore"), piece(m, "un minuto", "minuti")] : [piece(m, "un minuto", "minuti"), piece(s, "un secondo", "secondi")];
  return parts.filter(Boolean).join(" e ");
}

export const together = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`;
