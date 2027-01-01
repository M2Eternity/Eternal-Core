// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import assert from "node:assert/strict";
import test from "node:test";
import { asHeard, choices, chosen, isTomorrow, ofAlarm, purpose, readClock, readPart, stops, told as toldBack } from "./assistant/clock.ts";

const at = (h, m = 0) => new Date(2026, 11, 29, h, m);
const told = (words, said, language, now, part) => {
  const when = readClock(words, said ?? words, language, now, part);
  if (!when) return null;
  return when.ask ?? `${when.at.getDate()} ${when.at.getHours()}:${String(when.at.getMinutes()).padStart(2, "0")}`;
};

test("a time said in words is the same as one in figures, in every language", () => {
  const night = at(23, 30);
  for (const [language, want, ...ways] of [
    ["it", "30 7:30", "7 30", "sette e mezza", "sette e mezzo", "7 e 30", "sette e trenta"], ["it", "30 7:45", "otto meno un quarto", "sette e tre quarti", "7 45", "sette e quarantacinque"], ["it", "30 7:15", "sette e un quarto"],
    ["it", "30 12:00", "mezzogiorno"], ["it", "30 0:00", "mezzanotte"], ["it", "30 19:20", "diciannove e venti", "19 20", "7 e 20 di sera"],
    ["en", "30 7:30", "7 30", "half past seven", "seven thirty", "7 30 a m", "7 30 am"], ["en", "30 7:45", "quarter to eight", "a quarter to eight", "seven forty five"], ["en", "30 8:05", "five past eight"], ["en", "30 19:00", "7 p m", "seven in the evening", "7pm"], ["en", "30 7:00", "seven oclock", "seven o clock"],
    ["fr", "30 7:30", "7h30", "sept heures et demie", "sept heures trente", "7 30"], ["fr", "30 7:45", "huit heures moins le quart", "sept heures quarante cinq"], ["fr", "30 17:00", "dix sept heures", "17h", "cinq heures du soir"], ["fr", "30 12:00", "midi"], ["fr", "30 21:21", "vingt et une heures vingt et un"],
    ["de", "30 7:30", "halb acht", "7 uhr 30", "sieben uhr dreissig", "7 30 uhr"], ["de", "30 7:45", "viertel vor acht", "dreiviertel acht"], ["de", "30 7:15", "viertel nach sieben"], ["de", "30 7:25", "funf vor halb acht"], ["de", "30 8:25", "acht uhr funfundzwanzig"], ["de", "30 19:00", "sieben uhr abends", "19 uhr"],
    ["es", "30 7:30", "siete y media", "las siete y media", "7 30", "siete y media de la manana"], ["es", "30 7:45", "ocho menos cuarto", "cuarto para las ocho"], ["es", "30 19:00", "siete de la tarde"], ["es", "30 8:35", "ocho y treinta y cinco"],
    ["pt", "30 7:30", "sete e meia", "7h30", "7 30", "sete e meia da manha"], ["pt", "30 7:45", "quinze para as oito", "oito menos quinze"], ["pt", "30 19:00", "sete da noite", "19 horas"], ["pt", "30 8:25", "oito e vinte e cinco"], ["pt", "30 12:00", "meio dia"],
  ]) for (const way of ways) assert.equal(told(way, `sveglia despiertame reveille weck wake acorda ${way}`, language, night), want, `${language}: ${way}`);
});

test("what is not a time is not one", () => {
  for (const [language, words] of [["it", "marco"], ["it", "casa"], ["en", "the shop"], ["en", "25"], ["fr", "la maison"], ["de", "hause"], ["es", "casa"], ["pt", "loja"], ["it", "7 e 80"], ["it", "1250"]]) assert.equal(told(words, words, language, at(10)), null, words);
});

test("morning or evening: understood when it can only be one, asked when it can be both", () => {
  const it = (words, said, now, part) => told(words, said, "it", now, part);
  assert.equal(it("7", "svegliami alle 7", at(23)), "30 7:00");
  assert.equal(it("7", "svegliami alle 7", at(16)), "morning");
  assert.equal(it("7", "svegliami alle 7", at(16), "am"), "30 7:00");
  assert.equal(it("7", "svegliami alle 7", at(16), "pm"), "29 19:00");
  assert.equal(it("7", "svegliami domani alle 7", at(16)), "30 7:00");
  assert.equal(it("7 di sera", "sveglia alle 7 di sera", at(10)), "29 19:00");
  assert.equal(it("7 di domani mattina", "svegliami alle 7 di domani mattina", at(10)), "30 7:00");
  assert.equal(it("19", "avvisami alle 19", at(10)), "29 19:00");
  assert.equal(it("7", "avvisami alle 7", at(10)), "29 19:00");
  assert.equal(it("3", "avvisami alle 3", at(23)), "night");
  assert.equal(it("3", "avvisami alle 3", at(23), "pm"), "30 15:00");
  assert.equal(it("8", "ricordami domani alle 8 di chiamare", at(23)), "morning");
  assert.equal(it("9 di sera", "avvisami domani alle 9 di sera", at(23)), "30 21:00");
  assert.equal(it("11 di notte", "avvisami alle 11 di notte", at(20)), "29 23:00");
  assert.equal(it("2 di notte", "svegliami alle 2 di notte", at(20)), "30 2:00");
  assert.equal(told("siete de la manana", "despiertame a las siete de la manana", "es", at(5)), "29 7:00");
  assert.equal(told("siete", "despiertame manana a las siete", "es", at(5)), "30 7:00");
  assert.equal(told("7 uhr morgens", "weck mich um 7 uhr morgens", "de", at(5)), "29 7:00");
  assert.equal(told("7 uhr", "weck mich morgen um 7 uhr", "de", at(5)), "30 7:00");
  assert.equal(told("7 uhr", "weck mich morgen fruh um 7 uhr", "de", at(5)), "30 7:00");
  assert.equal(told("doce de la noche", "avisame a las doce de la noche", "es", at(20)), "30 0:00");
  assert.equal(told("12 a m", "wake me at 12 a m", "en", at(20)), "30 0:00");
  assert.equal(told("12 p m", "wake me at 12 p m", "en", at(20)), "30 12:00");
});

test("the answer to the question", () => {
  for (const said of ["Di mattina", "Del mattino.", "In the morning", "Le matin", "Morgens", "Am Morgen", "Por la mañana", "De manhã", "AM"]) assert.equal(readPart(said, false), "am", said);
  for (const said of ["Di sera", "Stasera", "In the evening", "Le soir", "Abends", "Por la tarde", "Por la noche", "À noite", "PM", "Alle 19"]) assert.equal(readPart(said, false), "pm", said);
  for (const said of ["Di notte", "At night", "La nuit", "Nachts", "De la noche", "Da madrugada"]) assert.equal(readPart(said, true), "am", said);
  for (const said of ["Di pomeriggio", "In the afternoon", "L'après-midi", "Nachmittags", "Por la tarde", "À tarde"]) assert.equal(readPart(said, true), "pm", said);
  assert.equal(readPart("non lo so", false), null);
});

test("a time is told back with its half of the day", () => {
  const seven = new Date(2026, 11, 30, 7, 30), evening = new Date(2026, 11, 29, 19, 0), noon = new Date(2026, 11, 30, 12, 0);
  for (const [language, morning, later, midday] of [
    ["it", "domani alle 7 e 30 del mattino", "alle 7 di sera", "domani a mezzogiorno"], ["en", "tomorrow at 7:30 AM", "at 7:00 PM", "tomorrow at noon"], ["fr", "demain à 7:30 du matin", "à 7:00 du soir", "demain à midi"],
    ["de", "morgen um 7:30 Uhr morgens", "um 7:00 Uhr abends", "morgen um 12 Uhr mittags"], ["es", "mañana a las 7:30 de la mañana", "a las 7:00 de la tarde", "mañana al mediodía"], ["pt", "amanhã às 7:30 da manhã", "às 7:00 da noite", "amanhã ao meio-dia"],
  ]) assert.deepEqual([seven, evening, noon].map((when) => toldBack(when, at(10), language)), [morning, later, midday]);
  // What Aster says is understood when it is said to it.
  for (const language of ["it", "en", "fr", "de", "es", "pt"]) for (const hour of [1, 3, 7, 11, 13, 15, 19, 22]) {
    const when = new Date(2026, 11, 30, hour, 25), text = toldBack(when, at(23), language);
    assert.equal(told(text.replace(/^(domani|tomorrow|demain|morgen|mañana|amanhã) /, "").replace(/^(all'|a la |a las |\S+ )/, ""), text, language, at(23)), `30 ${hour}:25`, text);
  }
});

test("the midnight that comes is not called tomorrow", () => {
  assert.equal(isTomorrow(new Date(2026, 11, 30, 0, 0), at(20)), false);
  assert.equal(isTomorrow(new Date(2026, 11, 30, 7, 0), at(20)), true);
  assert.equal(isTomorrow(new Date(2026, 11, 29, 21, 0), at(20)), false);
});

test("which alarm: by its time, its place or all of them", () => {
  const alarms = [[29, 23, 0], [30, 7, 0], [30, 18, 0]].map(([day, h, m]) => ({ at: +new Date(2026, 11, day, h, m) })), hours = (said, language) => chosen(said, alarms, language).map((one) => new Date(one.at).getHours()).join();
  for (const [language, seven, six, first, last, all] of [
    ["it", "quella delle 7", "Quella delle 18", "la prima", "l'ultima", "tutte"], ["en", "the one at 7", "the 6 PM one", "the first one", "the last one", "all of them"], ["fr", "celui de 7 heures", "celui de 18 heures", "le premier", "le dernier", "tous"],
    ["de", "den um 7 Uhr", "den um 18 Uhr", "den ersten", "den letzten", "alle"], ["es", "la de las siete", "la de las seis de la tarde", "la primera", "la última", "todas"], ["pt", "o das sete", "o das seis da tarde", "o primeiro", "o último", "todos"],
  ]) assert.deepEqual([seven, six, first, last, all].map((said) => hours(said, language)), ["7", "18", "23", "18", "23,7,18"], language);
  assert.equal(hours("quella delle 9", "it"), "");
  assert.equal(choices(alarms, at(20), "it"), "Quella delle 11 di sera, quella di domani alle 7 del mattino o quella di domani alle 6 di sera");
  assert.equal(choices(alarms.slice(0, 2), at(20), "es"), "La de las 11:00 de la noche o la de mañana a las 7:00 de la mañana");
});

test("which timer: by its length or by what it is for", () => {
  const timers = [{ at: 1, length: 600 }, { at: 2, length: 1200, what: "buttare la pasta" }, { at: 3, length: 1800 }], length = (said, language = "it") => chosen(said, timers, language).map((one) => one.length).join();
  assert.deepEqual([length("quello da 10 minuti"), length("quello da venti"), length("quello della pasta"), length("quello da mezz'ora"), length("the half an hour one", "en"), length("tutti")], ["600", "1200", "1200", "1800", "1800", "600,1200,1800"]);
  assert.equal(choices(timers.slice(0, 2), at(20), "it", (seconds) => `${seconds / 60} minuti`), "Il primo da 10 minuti o il secondo da 20 minuti");
  const twins = [{ at: 1, length: 600 }, { at: 2, length: 600 }, { at: 3, length: 30 }], which = (said, language = "it") => chosen(said, twins, language).map((one) => one.at).join();
  assert.deepEqual([which("il secondo da 10 minuti"), which("il terzo"), which("quello da 30 secondi"), which("the second one", "en"), which("the 30 seconds one", "en"), which("den zweiten", "de"), which("celui de trente secondes", "fr"), which("o segundo", "pt")], ["2", "3", "3", "2", "3", "2", "3", "2"]);
});

test("stop stops it, a chat in the room does not", () => {
  for (const [language, ...ways] of [["it", "Stop", "Ehi Aster, stop.", "Basta!", "Ferma la sveglia", "Spegnila"], ["en", "Stop", "Hey Aster, stop", "Turn it off"], ["fr", "Stop", "Arrête", "Arrête-toi"], ["de", "Stopp", "Mach das aus", "Ruhe"], ["es", "Para", "Apágala"], ["pt", "Para", "Desliga isso"]]) for (const way of ways) assert.ok(stops(way, language), way);
  for (const way of ["Ma tu ieri sera a che ora sei tornato a casa?", "Che bello", "Ehi Aster"]) assert.ok(!stops(way, "it"), way);
});

test("alarms are told from timers, and a reminder keeps its accents", () => {
  assert.ok(ofAlarm("Cancella tutte le sveglie", "it") && ofAlarm("Delete my alarms", "en") && !ofAlarm("Cancella il timer", "it"));
  assert.equal(asHeard("Ricordami di portare giù il caffè tra 10 minuti.", "portare giu il caffe"), "portare giù il caffè");
  for (const [said, language] of [["Стоп, стоп, стоп.", "it"], ["Stab", "it"], ["Top.", "en"], ["All right.", "fr"], ["Hör auf!", "de"], ["Bada, para", "es"], ["Shega. Shega.", "pt"]]) assert.ok(stops(said, language), said);
  for (const [said, language] of [["Passami il sale per favore", "it"], ["Oh.", "en"], ["What a top player", "en"], ["", "it"], ["Ehi Aster", "it"]]) assert.ok(!stops(said, language), said);
  assert.equal(purpose("Avvisami alle 9 di sera", "sera"), undefined);
  assert.equal(purpose("Avísame a las 9 de la noche", "la noche"), undefined);
  assert.equal(purpose("Ricordami alle 9 di sera di chiamare Nicolò", "sera di chiamare nicolo"), "chiamare Nicolò");
  assert.equal(purpose("Ricordami di uscire alle 9", "uscire"), "uscire");
});
