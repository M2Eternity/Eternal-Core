// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** A time as people say it («le sette e mezza», «quarter to eight», «halb acht») and the moment it stands for. */
type Id = "it" | "en" | "fr" | "de" | "es" | "pt";
export type Part = "am" | "pm";
/** `ask`: the time alone does not say which half of the day; "night" when the choice is between night and afternoon. */
export type When = { at: Date; ask?: undefined } | { ask: "morning" | "night"; at?: undefined };

const plain = (text: string) => text.toLowerCase().replace(/ß/g, "ss").normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ")
  .replace(/(\d)([a-z])/g, "$1 $2").replace(/([a-z])(\d)/g, "$1 $2").trim();

/** From 0 to 59, in words. */
const NUMBERS: Record<Id, Map<string, number>> = (() => {
  const count = (words: string, from = 0) => words.split(" ").map((word, i) => [word, from + i] as [string, number]);
  const tens = (words: string) => words.split(" ").map((word, i) => [word, 20 + i * 10] as [string, number]);
  const it = count("zero uno due tre quattro cinque sei sette otto nove dieci undici dodici tredici quattordici quindici sedici diciassette diciotto diciannove");
  const itTens = tens("venti trenta quaranta cinquanta");
  for (const [ten, value] of itTens) for (const [unit, n] of it.slice(1, 10)) it.push([(n === 1 || n === 8 ? ten.slice(0, -1) : ten) + unit, value + n]);
  const de = count("null eins zwei drei vier funf sechs sieben acht neun zehn elf zwolf dreizehn vierzehn funfzehn sechzehn siebzehn achtzehn neunzehn");
  const deTens = tens("zwanzig dreissig vierzig funfzig");
  for (const [ten, value] of deTens) for (const [unit, n] of de.slice(1, 10)) de.push([`${n === 1 ? "ein" : unit}und${ten}`, value + n]);
  return {
    it: new Map([...it, ...itTens, ["un", 1], ["una", 1]]),
    en: new Map([...count("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen"), ...tens("twenty thirty forty fifty")]),
    fr: new Map([...count("zero un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize"), ...tens("vingt trente quarante cinquante"), ["une", 1]]),
    de: new Map([...de, ...deTens, ["ein", 1], ["zwo", 2]]),
    es: new Map([...count("cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte veintiuno veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve"),
      ["treinta", 30], ["cuarenta", 40], ["cincuenta", 50], ["un", 1], ["una", 1], ["veintiuna", 21]]),
    pt: new Map([...count("zero um dois tres quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis dezessete dezoito dezenove"), ...tens("vinte trinta quarenta cinquenta"),
      ["uma", 1], ["duas", 2], ["catorze", 14], ["dezasseis", 16], ["dezassete", 17], ["dezanove", 19]]),
  };
})();

type Tongue = {
  tomorrow: RegExp; am: RegExp; pm: RegExp; night: RegExp;
  /** Wakes somebody up: an hour of the morning is one of the morning. */
  wake: RegExp;
  /** Two words that make one, before the sentence is read word by word. */
  join: [RegExp, string][];
  half: string; quarter: string;
  /** «quarter TO eight», «quarter PAST seven», «sette MENO un quarto». */
  before: string; after: string; less: string;
  skip: string;
};
const has = (list: string, word: string) => ` ${list} `.includes(` ${word} `);
const TONGUES: Record<Id, Tongue> = {
  it: { tomorrow: /\b(domani|domattina)\b/, am: /\b(((di|del|della|in|la|al|questa) )?(mattin[oa]|mattinata)|stamattina|domattina)\b/, pm: /\b(((di|del|della|in|nel|questa) )?(sera|serata|pomeriggio)|stasera)\b/, night: /\b((di|della|questa) )?(notte|stanotte)\b/, wake: /\b(svegli\w*|allarme)\b/,
    join: [[/\btre quarti\b/g, "QQQ"], [/\bun quarto\b/g, "quarto"], [/\bmezzogiorno\b/g, "NOON"], [/\b(mezzanotte|mezza notte)\b/g, "MIDNIGHT"]], half: "mezza mezzo mezz", quarter: "quarto", before: "", after: "", less: "meno", skip: "e le l alle all a in punto ora ore circa minuti di del" },
  en: { tomorrow: /\btomorrow\b/, am: /\b(((in )?the |this |tomorrow )?morning|a ?m)\b/, pm: /\b((in the |this )?(afternoon|evening)|tonight|p ?m)\b/, night: /\b(at )?night\b/, wake: /\b(wake\w*|alarm)\b/,
    join: [[/\b(noon|midday)\b/g, "NOON"], [/\bmidnight\b/g, "MIDNIGHT"], [/\bthree quarters\b/g, "QQQ"]], half: "half", quarter: "quarter", before: "to till before", after: "past after", less: "", skip: "oclock o clock the at a in on exactly sharp and minutes" },
  fr: { tomorrow: /\bdemain\b/, am: /\b((du |le |ce |au )?matin|matinee)\b/, pm: /\b((du |le |ce |de l |cet )?(soir|soiree|apres midi))\b/, night: /\b((de |la |cette )*nuit)\b/, wake: /\b(reveil\w*|alarme)\b/,
    join: [[/\bminuit\b/g, "MIDNIGHT"], [/\bmidi\b/g, "NOON"], [/\btrois quarts\b/g, "QQQ"], [/\b(un|le) quart\b/g, "quart"], [/\bd heure\b/g, ""]], half: "demi demie", quarter: "quart", before: "", after: "", less: "moins", skip: "heure heures h et a precises pile le l les minutes min vers" },
  de: { tomorrow: /\bmorgen\b/, am: /\b(morgens|fruh|in der fruh|am morgen|am vormittag|vormittags|heute morgen|vormittag)\b/, pm: /\b(abends|am abend|nachmittags|am nachmittag|heute abend|abend|nachmittag)\b/, night: /\b(nachts|in der nacht|heute nacht)\b/, wake: /\b(weck\w*|alarm)\b/,
    join: [[/\bmitternacht\b/g, "MIDNIGHT"], [/\bmittags?\b/g, "NOON"], [/\bdreiviertel\b/g, "QQQ"]], half: "halb halbe", quarter: "viertel", before: "vor", after: "nach", less: "", skip: "uhr um genau punkt minuten und so gegen" },
  es: { tomorrow: /\bmanana\b/, am: /\b((de|por|en) la (manana|madrugada)|temprano)\b/, pm: /\b(((de|por|en) la |esta )(tarde|noche))\b/, night: /\bNEVER\b/, wake: /\b(despi?ert\w*|alarma)\b/,
    join: [[/\b(mediodia|medio dia)\b/g, "NOON"], [/\b(medianoche|media noche)\b/g, "MIDNIGHT"], [/\bun cuarto\b/g, "cuarto"]], half: "media", quarter: "cuarto", before: "para", after: "", less: "menos", skip: "y las la en punto hora horas minutos a de el al" },
  pt: { tomorrow: /\bamanha\b/, am: /\b((da|de|pela|a) (manha|madrugada)|cedo)\b/, pm: /\b((da|de|a|hoje a) (tarde|noite))\b/, night: /\bNEVER\b/, wake: /\b(acord\w*|despert\w*|alarme)\b/,
    join: [[/\bmeio dia\b/g, "NOON"], [/\bmeia noite\b/g, "MIDNIGHT"], [/\bum quarto\b/g, "quarto"]], half: "meia", quarter: "quarto", before: "para pra pras pro", after: "", less: "menos", skip: "e as a o ao hora horas em ponto minutos da de do h" },
};

type Piece = number | "HALF" | "BEFORE" | "AFTER" | "LESS" | "QQQ";

/** The minutes from midnight, and whether they can only be those. */
function minutes(words: string, language: Id): { at: number; sure: boolean } | null {
  const tongue = TONGUES[language], numbers = NUMBERS[language];
  let text = ` ${words} `;
  for (const [from, to] of tongue.join) text = text.replace(from, to);
  let sure = false;
  const row: Piece[] = [];
  let ten = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const said = numbers.get(word), last = row.at(-1);
    if (word === "NOON" || word === "MIDNIGHT") { row.push(word === "NOON" ? 12 : 0); sure = true; ten = 0; }
    else if (word === "QQQ") { row.push("QQQ"); ten = 0; }
    else if (/^\d+$/.test(word)) { if (word.length > 2) return null; row.push(Number(word)); ten = 0; }
    else if (said != null) {
      // «twenty five», «vingt et un», «dix sept»: two words, one number.
      const one = typeof last === "number" && ten === last && (said > 0 && said < 10 && last >= 20 || language === "fr" && last === 10 && said >= 7 && said < 10);
      if (one) { row[row.length - 1] = last + said; ten = 0; } else { row.push(said); ten = said % 10 === 0 ? said : 0; }
    }
    else if (has(tongue.half, word)) { row.push("HALF"); ten = 0; }
    else if (has(tongue.quarter, word)) { row.push(15); ten = 0; }
    else if (has(tongue.before, word)) { row.push("BEFORE"); ten = 0; }
    else if (has(tongue.after, word)) { row.push("AFTER"); ten = 0; }
    else if (has(tongue.less, word)) { row.push("LESS"); ten = 0; }
    else if (!has(tongue.skip, word)) return null;
    // «sette e venti cinque» would be odd, «vinte e cinco» is not; elsewhere the join is only between hour and minutes.
    else if (!(language === "fr" && word === "et" || (language === "es" || language === "pt") && (word === "y" || word === "e"))) ten = 0;
  }
  const few = (piece: Piece | undefined): number | null => piece === "HALF" ? 30 : piece === "QQQ" ? 45 : typeof piece === "number" && piece < 60 ? piece : null;
  const value = (all: Piece[]): number | null => {
    const cut = all.findIndex((piece) => piece === "BEFORE" || piece === "AFTER" || piece === "LESS");
    if (cut >= 0) {
      const sign = all[cut], hour = value(sign === "LESS" ? all.slice(0, cut) : all.slice(cut + 1)), rest = sign === "LESS" ? all.slice(cut + 1) : all.slice(0, cut);
      const by = rest.length === 1 ? few(rest[0]) : null;
      return hour == null || by == null ? null : sign === "AFTER" ? hour + by : hour - by;
    }
    const [first, second] = all;
    if (all.length === 2 && typeof second === "number" && second < 25 && (first === "HALF" || first === "QQQ") && (language === "de" || language === "en" && first === "HALF")) {
      return second * 60 + (language === "en" ? 30 : first === "HALF" ? -30 : -15);
    }
    if (typeof first !== "number" || first > 24 || all.length > 2) return null;
    if (first > 12 || first === 0) sure = true;
    const more = all.length === 2 ? few(second) : 0;
    return more == null ? null : first * 60 + more;
  };
  const at = value(row);
  return at == null ? null : { at: (at + 1440) % 1440, sure };
}

// «de la mañana» is the morning, «mañana» tomorrow.
const bare = (text: string, tongue: Tongue) => text.replace(tongue.am, " ").replace(tongue.pm, " ").replace(tongue.night, " ").replace(tongue.tomorrow, " ").replace(tongue.am, " ").replace(/\b(oggi|today|aujourd hui|heute|hoy|hoje)\b/, " ");
const isNextDay = (whole: string, language: Id) => TONGUES[language].tomorrow.test(whole.replace(language === "it" ? /NEVER/ : TONGUES[language].am, " "));

/** The moment a time stands for. `words`: the time alone; `said`: the whole sentence; `part`: what was answered to the question. */
export function readClock(words: string, said: string, language: Id, now: Date, part?: Part): When | null {
  const tongue = TONGUES[language], whole = plain(said);
  const read = minutes(bare(plain(words), tongue), language);
  if (!read) return null;
  const tomorrow = isNextDay(whole, language);
  let { at } = read;
  let half: Part | undefined = part ?? (tongue.pm.test(whole) ? "pm" : tongue.am.test(whole) ? "am" : undefined);
  const hour = Math.floor(at / 60);
  if (!half && tongue.night.test(whole)) half = hour >= 7 && hour < 12 ? "pm" : "am";
  if (!read.sure && half) {
    if (half === "pm" && hour < 12) at += 720;
    // «Le 12 di notte», «12 a.m.», but «las 12 de la noche» is midnight too.
    if (hour === 12 && (half === "am" || /noche|noite|sera\b|soir|abend/.test(whole) && !/tard/.test(whole))) at -= 720;
  }
  const day = (from: number, value: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + from, Math.floor(value / 60), value % 60);
  const next = (value: number) => { const today = day(0, value); return today > now ? today : day(1, value); };
  if (read.sure || half) {
    // «Tomorrow at midnight» and «at one tonight» are the night that comes.
    return { at: tomorrow ? day(1, at) : next(at) };
  }
  const wake = tongue.wake.test(whole), morning = at % 720, evening = morning + 720, h = Math.floor(morning / 60);
  const ask = (): When => ({ ask: h >= 5 ? "morning" : "night" });
  if (tomorrow) {
    if (h >= 5 && (wake || h >= 9)) return { at: day(1, morning) };
    if (h < 5 && !wake) return { at: day(1, evening) };
    return ask();
  }
  const first = next(morning) < next(evening) ? next(morning) : next(evening), early = first.getHours() < 12;
  // A wake-up in the evening and a reminder in the dead of night are odd: better a question than the wrong hour.
  if (wake ? !early || h < 4 : first.getHours() < 6) return ask();
  return { at: first };
}

/** What was answered to «Di mattina o di sera?». */
export function readPart(said: string, night: boolean): Part | null {
  const text = plain(said);
  if (/\b(1[3-9]|2[0-3])\b/.test(text) || /\b(p ?m|pomeriggio|sera|stasera|serale|evening|afternoon|tonight|soir|apres midi|abends?|nachmittags?|tarde|noche|noite)\b/.test(text) && !(night && /\b(noche|noite)\b/.test(text))) return "pm";
  if (/\b(a ?m|mattin[oa]|domattina|morning|matin|morgens?|fruh|vormittags?|manana|manha|madrugada|noche|noite)\b/.test(text)) return "am";
  if (/\b(notte|night|nuit|nachts?)\b/.test(text)) return night ? "am" : "pm";
  return null;
}

/** A time the way it is written, «Sono le 9:52», where the voice says «le 9 e 52». Only Italian says it differently. */
export function shown(text: string) {
  const two = (m: string) => m.padStart(2, "0"), some = "(\\d{1,2})\\b(?! (?:minut|second|or[ae]\\b))";
  return text
    .replace(new RegExp(`\\b(le|alle|delle|dalle) (\\d{1,2}) e ${some}`, "gi"), (_, the, h, m) => `${the} ${h}:${two(m)}`)
    .replace(new RegExp(`\\b(l'|all'|dell'|dall')una e ${some}`, "gi"), (_, the, m) => `${the}1:${two(m)}`)
    .replace(new RegExp(`È mezzogiorno e ${some}`, "g"), (_, m) => `Sono le 12:${two(m)}`).replace(new RegExp(`È mezzanotte e ${some}`, "g"), (_, m) => `Sono le 0:${two(m)}`)
    .replace(/\bSono le (\d{1,2}) in punto\b/g, "Sono le $1:00");
}

/** The night that comes is not called tomorrow. */
export const isTomorrow = (when: Date, now: Date) => when.getHours() >= 4 && new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toDateString() === when.toDateString();

/** «domani alle 7 e 30 del mattino»: always with its half of the day, so that a wrong one is noticed at once. */
export function told(when: Date, now: Date, language: Id): string {
  const h = when.getHours(), m = when.getMinutes(), hour = h % 12 || 12, two = String(m).padStart(2, "0"), sharp = h % 12 === 0 && !m;
  const one = (...names: string[]) => names[h < 4 ? 0 : h < 12 ? 1 : h < 18 ? 2 : 3];
  const said = {
    it: () => sharp ? h ? "a mezzogiorno" : "a mezzanotte" : `${hour === 1 ? "all'una" : `alle ${hour}`}${m ? ` e ${m}` : ""} ${one("di notte", "del mattino", "del pomeriggio", "di sera")}`,
    en: () => sharp ? h ? "at noon" : "at midnight" : `at ${hour}:${two} ${h < 12 ? "AM" : "PM"}`,
    fr: () => sharp ? h ? "à midi" : "à minuit" : `à ${hour}:${two} ${one("du matin", "du matin", "de l'après-midi", "du soir")}`,
    de: () => sharp ? h ? "um 12 Uhr mittags" : "um Mitternacht" : `um ${hour}:${two} Uhr ${one("nachts", "morgens", "nachmittags", "abends")}`,
    es: () => sharp ? h ? "al mediodía" : "a medianoche" : `${hour === 1 ? "a la" : "a las"} ${hour}:${two} ${h < 6 ? "de la madrugada" : h < 12 ? "de la mañana" : h < 21 ? "de la tarde" : "de la noche"}`,
    pt: () => sharp ? h ? "ao meio-dia" : "à meia-noite" : `${hour === 1 ? "à" : "às"} ${hour}:${two} ${h < 6 ? "da madrugada" : h < 12 ? "da manhã" : h < 18 ? "da tarde" : "da noite"}`,
  }[language]();
  return isTomorrow(when, now) ? `${{ it: "domani", en: "tomorrow", fr: "demain", de: "morgen", es: "mañana", pt: "amanhã" }[language]} ${said}` : said;
}

/** What rings: a timer has the seconds it was set for, an alarm has none. */
export type Alert = { at: number; what?: string; length?: number };

const CHOICE: Record<Id, { all: RegExp; order: RegExp[]; last: RegExp; or: string; stop: RegExp }> = {
  it: { all: /\b(tutt[ei]|entramb[ei]|ogni|le (mie )?sveglie|i (miei )?(timer|promemoria))\b/, order: [/\bprim[ao]\b/, /\bsecond[ao]\b/, /\bterz[ao]\b/, /\bquart[ao]\b/, /\bquint[ao]\b/], last: /\bultim[ao]\b/, or: "o", stop: /^(stop\w*|basta|ferm\w*|spegni\w*|spento|zitt[ao]|silenzio|smettila|annulla\w*|togli\w*|ok|okay|grazie|sveglio|sveglia|capito)$/ },
  en: { all: /\b(all|every|both|alarms|timers|reminders)\b/, order: [/\bfirst\b/, /\bsecond\b/, /\bthird\b/, /\bfourth\b/, /\bfifth\b/], last: /\blast\b/, or: "or", stop: /^(stop\w*|enough|quiet|silence|off|shush|hush|cancel|dismiss|ok|okay|thanks|awake)$/ },
  fr: { all: /\b(tous|toutes|les deux|(les|mes) (reveils|alarmes|minuteurs|timers|rappels))\b/, order: [/\bpremiere?\b/, /\b(deuxieme|seconde?)\b/, /\btroisieme\b/, /\bquatrieme\b/, /\bcinquieme\b/], last: /\bderniere?\b/, or: "ou", stop: /^(stop\w*|arrete\w*|assez|suffit|sufit?|silence|coupe\w*|chut|eteins|annule|ok|okay|merci|reveille)$/ },
  de: { all: /\b(alle|alles|beide|(die|meine) (wecker|timer|erinnerungen|alarme))\b/, order: [/\berste[nr]?\b/, /\bzweite[nr]?\b/, /\bdritte[nr]?\b/, /\bvierte[nr]?\b/, /\bfunfte[nr]?\b/], last: /\bletzte[nr]?\b/, or: "oder", stop: /^(stop\w*|halt|aus|ruhe|genug|still|leise|aufhoren|schluss|ok|okay|danke|wach)$/ },
  es: { all: /\b(todas|todos|ambas|ambos|las dos|los dos|(las|los|mis) (alarmas|temporizadores|timers|recordatorios))\b/, order: [/\bprimer[ao]?\b/, /\bsegund[ao]\b/, /\btercer[ao]?\b/, /\bcuart[ao]\b/, /\bquint[ao]\b/], last: /\bultim[ao]\b/, or: "o", stop: /^(stop\w*|para|parar|basta|callate|calla|silencio|apaga\w*|quita\w*|vale|ok|okay|gracias|despierto|despierta)$/ },
  pt: { all: /\b(todas|todos|ambas|ambos|as duas|os dois|(os|meus) (alarmes|timers|temporizadores|lembretes))\b/, order: [/\bprimeir[ao]\b/, /\bsegund[ao]\b/, /\bterceir[ao]\b/, /\bquart[ao]\b/, /\bquint[ao]\b/], last: /\bultim[ao]\b/, or: "ou", stop: /^(stop\w*|para|parar|pare|chega|basta|cala|silencio|desliga\w*|cancela|ok|okay|obrigad[ao]|valeu|acordei|acordad[ao])$/ },
};

/** What the ear writes for such a short word when it gets it wrong: it counts only when nothing else was said. */
const NEARLY: Record<Id, RegExp> = {
  it: /^(s?t[oau][pb]+|sop+|stai|stoff?|stable|sb|bast\w*)$/, en: /^(s?t[oau][pb]+|sop+|stoff?|stable)$/, fr: /^(s?t[oau][pb]+|sop+|stoff?|all|alright|right|arrey?)$/,
  de: /^(s?t[oau][pb]+|sop+|stoff?|hor|hore|auf)$/, es: /^(s?t[oau][pb]+|sop+|stoff?|[pbvt]a[rdn]a|bast\w*)$/, pt: /^(s?t[oau][pb]+|sop+|stoff?|[pbvt]a[rdn]a|[cs]hi?[eci]?[gc]a|bast\w*)$/,
};
/** «Stop», said while it rings: a short sentence, so that a chat in the room does not turn it off. */
export function stops(said: string, language: Id) {
  const all = plain(said.replace(/стоп/gi, "stop")).split(" ").filter((word) => word && !/^(ehi|hey|ei|hei|he|e|aster|asta|ester|esther|oi|hola|salut|hallo)$/.test(word));
  const words = [...new Set(all)];
  return halts(said, language) || words.length > 0 && words.length < 5 && (words.some((word) => CHOICE[language].stop.test(word)) || words.every((word) => NEARLY[language].test(word)));
}
/** The ways to send Aster away, as a whole sentence: «chiudi il gioco» and «annulla il timer» are something else. «A nulla» is
 *  how the ear writes «annulla». */
const HALT: Record<Id, string> = {
  it: "basta|ferm(?:a|ati|o)|(?:stai )?zitt[ao]|silenzio|smettila|a?n+ul+a(?:re|to)?|a nul+a|lascia(?:mi|mo)? (?:star|perder)e?|[ck]h?iudi(?:ti| ti)?|(?:non )?fa (?:niente|nulla)|non importa|niente|vai via|vattene|sparisci|esci",
  en: "enough|(?:be )?quiet|silence|shush|hush|shut up|cancel(?: that| it)?|never ?mind|forget (?:it|about it)|close|dismiss|go away|leave it|nothing|no thanks",
  fr: "arrete(?:r|s|z|(?: |-)toi)?|assez|silence|chut|tais toi|annul(?:e|er|ez)|laisse(?:z)?(?: tomber)?|ferme(?:r| toi)?|(?:c est |ce n est )?pas grave|tant pis|rien|oublie(?: ca)?|va t en",
  de: "halt|genug|ruhe|sei still|schluss|(?:hor )?auf(?:horen)?|abbrechen|abbruch|brich ab|lass (?:es|gut sein|stecken|mal)|vergiss es|schliess(?:en|e)?|macht nichts|egal|weg|geh weg|nichts",
  es: "para|basta|callate|silencio|cancela(?:r|lo)?|dejalo(?: estar)?|deja|cierra(?:te)?|cerrar|no importa|no pasa nada|da igual|olvidalo|nada|vete",
  pt: "para|pare|chega|basta|cala te|silencio|cancela(?:r)?|deixa(?: pra la| para la| estar)?|fecha(?:r|(?: |-)te)?|nao importa|nao faz mal|tanto faz|esquece|nada|vai embora",
};
const HALTS = Object.fromEntries((Object.keys(HALT) as Id[]).map((id) => [id, new RegExp(`^(?:(?:${HALT[id]}|stop\\w*|s?t[oau][pb]+)(?: |$))+$`)])) as Record<Id, RegExp>;
/** «Stop», «annulla», «lascia stare», «chiudi» and nothing else, at any moment: whatever Aster is doing, it goes. */
export function halts(said: string, language: Id) {
  const text = plain(said.replace(/стоп/gi, "stop")).split(" ").filter((word) => !/^(ehi|hey|ei|hei|he|aster|asta|ester|esther|adesso|ora|now|ok|okay|dai|grazie|please|thanks|merci|danke|gracias|obrigad[ao]|jetzt|ahora|agora)$/.test(word));
  return text.length > 0 && text.length < 8 && HALTS[language].test(text.join(" "));
}
/** Somebody calls Aster by name while it rings. */
export const calls = (said: string) => /\b(e?aster|asta|esth?er)\b/i.test(said);

/** The sentence speaks of an alarm, not of a timer. */
export const ofAlarm = (said: string, language: Id) => TONGUES[language].wake.test(plain(said)) || /\bsveglie\b|\balarms\b|\breveils\b|\balarmes\b|\balarmas\b/.test(plain(said));
export const wantsAll = (said: string, language: Id) => CHOICE[language].all.test(plain(said));
export const anyAll = (said: string) => (Object.keys(CHOICE) as Id[]).some((language) => wantsAll(said, language));

/** «Avvisami alle 9 di sera»: the half of the day is not what the reminder is for. */
const HALF_FIRST = /^(del |della |de la |da |la |in the )?(sera|mattina|mattino|notte|pomeriggio|manana|tarde|noche|madrugada|manha|noite)\b ?(di |d |che devo |che |de |que |of )?/;
/** The words of a reminder as they were said: the grammar gives them back without accents. Undefined when there are none. */
export function purpose(said: string, words: string | undefined) {
  const what = plain(words ?? "").replace(HALF_FIRST, "").trim();
  return what ? asHeard(said, what) : undefined;
}

export function asHeard(said: string, words: string) {
  const all = said.trim().split(/\s+/), wanted = plain(words).replace(/ /g, "");
  for (let from = 0; from < all.length; from++) for (let to = from + 1; to <= all.length; to++) {
    const piece = all.slice(from, to).join(" ");
    if (plain(piece).replace(/ /g, "") === wanted) return piece.replace(/[.,;:!?]+$/, "");
  }
  return words;
}

/** Those meant by «quella delle 7», «la prima», «tutte», «il secondo da 20 minuti»; empty when none is. Timers come in the order they were set. */
export function chosen(said: string, all: Alert[], language: Id): Alert[] {
  // «The one at seven», «the 6 PM one»: no number there.
  const text = language === "en" ? plain(said).replace(/^(the|that) one\b/, "").replace(/\b(am|pm|m|oclock|morning|evening|\d+) one$/, "$1") : plain(said);
  const { order, last } = CHOICE[language], tongue = TONGUES[language], place = order.findIndex((way) => way.test(text));
  if (wantsAll(said, language)) return all;
  const words = text.split(" ").filter(Boolean);
  if (all[0]?.length == null) {
    const half = tongue.pm.test(text) ? "pm" : tongue.am.test(text) ? "am" : null, next = isNextDay(text, language), left = bare(text, tongue).split(" ").filter(Boolean);
    // The longest piece of it that is a time.
    for (let size = left.length; size > 0; size--) for (let from = left.length - size; from >= 0; from--) {
      const read = minutes(left.slice(from, from + size).join(" "), language);
      if (!read) continue;
      const here = all.filter((one) => {
        const when = new Date(one.at), at = when.getHours() * 60 + when.getMinutes();
        return (read.sure ? at === read.at : at % 720 === read.at % 720 && (!half || (half === "pm") === at >= 720)) && (!next || isTomorrow(when, new Date()));
      });
      if (here.length) return here.slice(0, 1);
    }
    const one = next ? all.filter((alert) => isTomorrow(new Date(alert.at), new Date())) : [];
    if (one.length === 1) return one;
  } else if (place < 0) {
    const figures = words.map((word) => /^\d+$/.test(word) ? Number(word) : NUMBERS[language].get(word) ?? NaN);
    const one = all.find((alert) => words.some((word) => has(tongue.half, word)) ? alert.length === 1800 : figures.some((n) => alert.length === n * 60 || alert.length === n * 3600 || alert.length === n))
      ?? all.find((alert) => alert.what && plain(alert.what).split(" ").some((word) => word.length > 3 && words.includes(word)));
    if (one) return [one];
  }
  if (last.test(text)) return all.slice(-1);
  return place >= 0 ? all.slice(place, place + 1) : [];
}

/** «Il primo da», «the second one for»: timers of the same length are told apart by their place. */
const PLACES: Record<Id, { names: string[]; none: string; of: string }> = {
  it: { names: ["il primo", "il secondo", "il terzo", "il quarto", "il quinto"], none: "quello", of: "da" }, en: { names: ["the first one", "the second one", "the third one", "the fourth one", "the fifth one"], none: "the one", of: "for" },
  fr: { names: ["le premier", "le deuxième", "le troisième", "le quatrième", "le cinquième"], none: "celui", of: "de" }, de: { names: ["den ersten", "den zweiten", "den dritten", "den vierten", "den fünften"], none: "den", of: "über" },
  es: { names: ["el primero", "el segundo", "el tercero", "el cuarto", "el quinto"], none: "el", of: "de" }, pt: { names: ["o primeiro", "o segundo", "o terceiro", "o quarto", "o quinto"], none: "o", of: "de" },
};
/** «Quella delle 7 del mattino o quella delle 11 di sera», «Il primo da 10 minuti o il secondo da 30 secondi». `lasting`: how that language says a length. */
export function choices(all: Alert[], now: Date, language: Id, lasting: (seconds: number) => string) {
  const said = all.map((alert, i) => {
    if (alert.length != null) return `${PLACES[language].names[i] ?? PLACES[language].none} ${PLACES[language].of} ${lasting(alert.length)}`;
    const when = new Date(alert.at), text = told(when, now, language), next = isTomorrow(when, now);
    return {
      it: () => `quella ${next ? `di ${text}` : text.replace(/^alle /, "delle ").replace(/^all'/, "dell'").replace(/^a /, "di ")}`,
      en: () => `the one ${text}`, fr: () => `celui de ${next ? text : text.replace(/^à /, "")}`, de: () => `den ${text}`,
      es: () => `la ${next ? `de ${text}` : text.replace(/^al /, "del ").replace(/^a /, "de ")}`,
      pt: () => `o ${next ? `de ${text}` : text.replace(/^às /, "das ").replace(/^à /, "da ").replace(/^ao /, "do ")}`,
    }[language]();
  });
  const text = said.length < 2 ? said.join("") : `${said.slice(0, -1).join(", ")} ${CHOICE[language].or} ${said.at(-1)}`;
  return text[0].toUpperCase() + text.slice(1);
}
