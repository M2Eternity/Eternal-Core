// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** The quick settings asked for aloud (Andrea, 30 Dec 2026). Which ones there are, what they are called and what they take comes
 *  from the controls on this PC; here are only the other words people use for them. */
import type { Control } from "../components/QuickSettingsControls";
import { loadLanguage, t, tIn } from "../i18n";
import type { AssistantLanguage } from "./session";

type Setting = Exclude<Control, { kind: "action" }>;

const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The settings whose label is a common word, by the English text it is translated from: Aster can be in another language. */
const LABELS: Record<string, string> = {
  brightness: "Brightness", resolution: "Display resolution", refresh: "Refresh rate", "display-output": "Show Aster and games on", "audio-output": "Audio output", "audio-input": "Audio input",
  "spatial-audio": "Spatial audio", volume: "Output volume", microphone: "Microphone level", sounds: "Interface sounds", music: "Background music",
  power: "Power mode", "power-plan": "Power plan", "power-downloads": "Prevent sleep during downloads", "handheld:power": "Power limit", "handheld:charge": "Protect the battery",
  "lossless:auto": "Enable Lossless Scaling for this game at launch", "lossless:frames": "Frame generation", "lossless:flow": "Flow scale", "lossless:performance": "Performance mode",
  "lossless:scaling": "Upscaling", "lossless:sharpness": "Sharpness", "lossless:fps": "Show FPS", "lossless:sync": "Vertical sync",
};
/** Names said the same everywhere. Known even where the setting is missing: «su questo PC non c'è» is an answer, silence is not. */
const EVERYWHERE: Record<string, string[]> = {
  "amd:afmf": ["AMD Fluid Motion Frames", "Fluid Motion Frames", "Fluid Motion", "Motion Frames", "AFMF"],
  "amd:rsr": ["Radeon Super Resolution", "Super Resolution", "AMD Super Resolution", "RSR"],
  "amd:antilag": ["Radeon Anti-Lag", "Anti-Lag", "Antilag", "AMD Anti-Lag"],
  "amd:boost": ["Radeon Boost", "AMD Boost"],
  "amd:chill": ["Radeon Chill", "AMD Chill", "Chill"],
  "amd:enhanced_sync": ["Radeon Enhanced Sync", "Enhanced Sync"],
  "amd:sharpening": ["Radeon Image Sharpening", "Image Sharpening", "Sharpening"],
  "lossless:frames": ["Lossless Scaling"], "nvidia:fxaa": ["FXAA"], "nvidia:vsync": ["V-Sync", "VSync", "NVIDIA V-Sync"], "lossless:sync": ["V-Sync", "VSync"],
  "power-boost": ["CPU Boost", "Turbo Boost"], "handheld:power": ["TDP"], hdr: ["HDR"],
};
/** What people call them in each language, besides the label. */
const SPOKEN: Record<AssistantLanguage, Record<string, string[]>> = {
  it: { resolution: ["Risoluzione"], refresh: ["Frequenza di aggiornamento", "Refresh rate", "Hertz"], microphone: ["Microfono", "Volume del microfono"], sounds: ["Suoni dell'interfaccia", "Effetti sonori"], power: ["Modalità energetica", "Risparmio energetico"],
    "handheld:power": ["Limite di potenza", "Consumo"], "amd:sharpening": ["Nitidezza dell'immagine"], "nvidia:vsync": ["Sincronizzazione verticale"], "lossless:sync": ["Sincronizzazione verticale"], "display-output": ["Schermo dei giochi"] },
  en: { resolution: ["Resolution"], refresh: ["Refresh rate", "Hertz"], microphone: ["Microphone", "Microphone volume", "Mic volume"], sounds: ["Interface sounds", "Sound effects"], power: ["Power mode", "Power saving"],
    "handheld:power": ["Power limit"], "amd:sharpening": ["Image sharpness"], "nvidia:vsync": ["Vertical sync"], "lossless:sync": ["Vertical sync"], "display-output": ["Game screen"] },
  fr: { resolution: ["Résolution"], refresh: ["Fréquence de rafraîchissement", "Taux de rafraîchissement", "Hertz"], microphone: ["Micro", "Microphone", "Volume du micro"], sounds: ["Sons de l'interface", "Effets sonores"], power: ["Mode d'alimentation", "Économie d'énergie"],
    "handheld:power": ["Limite de puissance"], "amd:sharpening": ["Netteté de l'image"], "nvidia:vsync": ["Synchronisation verticale"], "lossless:sync": ["Synchronisation verticale"], "display-output": ["Écran des jeux"] },
  de: { resolution: ["Auflösung"], refresh: ["Bildwiederholrate", "Bildwiederholfrequenz", "Hertz"], microphone: ["Mikrofon", "Mikrofonlautstärke", "Mikrofonpegel"], sounds: ["Oberflächentöne", "Soundeffekte"], power: ["Energiemodus", "Energiesparmodus"],
    "handheld:power": ["Leistungsgrenze", "Leistungslimit"], "amd:sharpening": ["Bildschärfe"], "nvidia:vsync": ["Vertikale Synchronisation"], "lossless:sync": ["Vertikale Synchronisation"], "display-output": ["Spielebildschirm"] },
  es: { resolution: ["Resolución"], refresh: ["Frecuencia de actualización", "Tasa de refresco", "Hercios"], microphone: ["Micrófono", "Volumen del micrófono"], sounds: ["Sonidos de la interfaz", "Efectos de sonido"], power: ["Modo de energía", "Ahorro de energía"],
    "handheld:power": ["Límite de potencia"], "amd:sharpening": ["Nitidez de la imagen"], "nvidia:vsync": ["Sincronización vertical"], "lossless:sync": ["Sincronización vertical"], "display-output": ["Pantalla de los juegos"] },
  pt: { resolution: ["Resolução"], refresh: ["Taxa de atualização", "Hertz"], microphone: ["Microfone", "Volume do microfone"], sounds: ["Sons da interface", "Efeitos sonoros"], power: ["Modo de energia", "Economia de energia"],
    "handheld:power": ["Limite de potência"], "amd:sharpening": ["Nitidez da imagem"], "nvidia:vsync": ["Sincronização vertical"], "lossless:sync": ["Sincronização vertical"], "display-output": ["Tela dos jogos"] },
};
/** Not a setting of their own: choosing which screen the others talk about. */
const LEFT_OUT = new Set(["display-monitor"]);
/** Changed as a trial by Windows, undone after ten seconds. */
const TRIALS = new Set(["resolution", "refresh"]);
const MAKERS: Record<string, string> = { amd: "AMD", nvidia: "NVIDIA", lossless: "Lossless Scaling", opensense: "OpenSense" };
const maker = (id: string) => id.includes(":") ? MAKERS[id.slice(0, id.indexOf(":"))] : undefined;

/** What each one is called, kept from one talk to the next: the listener is told again only what is new. */
const labels = new Map<string, string>();
let controls: Setting[] = [], finish: (keep: boolean) => void = () => {}, since = 0, signature = "";
/** Every name, plain, and the settings that answer to it; the ones this PC has come first. */
let known = new Map<string, Set<string>>(), language: AssistantLanguage = "en";

/** The controls as they are now, from the page that holds them. True: they are not the ones of before. */
export function provide(next: Control[], keep: (keep: boolean) => void) {
  since ||= performance.now();
  controls = next.filter((control): control is Setting => control.kind !== "action" && !LEFT_OUT.has(control.id));
  finish = keep;
  for (const { id, label } of controls) labels.set(id, label);
  const now = controls.map(({ id, label }) => `${id}\n${label}`).join("\n");
  if (now === signature) return false;
  signature = now;
  return true;
}
/** The talk is over: what was read is old by the next one. */
export function withdraw() { controls = []; finish = () => {}; since = 0; signature = ""; }

const current = (id: string) => controls.find((control) => control.id === id);
export const has = (id: string) => !!current(id);

/** «Nitidezza» alone when there is one, «Nitidezza Lossless Scaling» when there are two. */
export function fullName(id: string) {
  const label = current(id)?.label ?? id, brand = maker(id);
  return brand && controls.some((other) => other.id !== id && plain(other.label) === plain(label)) ? `${label} ${brand}` : label;
}

/** «Fluid Motion» of «AMD Fluid Motion Frames»: the pieces of a long name that begin and end with a word that says something. */
function pieces(label: string) {
  const words = label.split(/\s+/), all: string[] = [];
  if (words.length < 3) return all;
  for (let from = 0; from < words.length; from++) for (let to = from + 2; to <= words.length; to++) {
    if (to - from < words.length && plain(words[from]).length > 3 && plain(words[to - 1]).length > 3) all.push(words.slice(from, to).join(" "));
  }
  return all;
}

/** What the listener is told: the labels, what is left of them without the maker, their pieces, and the words of every day. */
export async function settingNames(spoken: AssistantLanguage): Promise<string[]> {
  const catalog = spoken === "pt" ? "pt-BR" : spoken;
  await loadLanguage(catalog).catch(() => {});
  const names = new Map<string, string>(), owners = new Map<string, Set<string>>(), parts = new Map<string, { name: string; ids: Set<string> }>();
  const add = (id: string, name: string) => {
    const key = plain(name);
    if (!key) return;
    if (!names.has(key)) names.set(key, name);
    owners.set(key, (owners.get(key) ?? new Set()).add(id));
  };
  for (const [id, label] of labels) {
    const brand = maker(id);
    for (const one of [label, ...LABELS[id] ? [tIn(catalog, LABELS[id])] : []]) {
      const bare = one.replace(/\b(amd|radeon|nvidia|geforce|windows)\b/gi, "").replace(/\s+/g, " ").trim();
      add(id, one);
      add(id, bare);
      if (brand) add(id, `${bare} ${brand}`);
      for (const piece of pieces(bare)) {
        const key = plain(piece), part = parts.get(key) ?? { name: piece, ids: new Set<string>() };
        part.ids.add(id);
        parts.set(key, part);
      }
    }
  }
  for (const [id, more] of [...Object.entries(EVERYWHERE), ...Object.entries(SPOKEN[spoken])]) for (const name of more) add(id, name);
  // A piece that two settings share tells nothing.
  for (const [key, { name, ids }] of parts) if (ids.size === 1 && !owners.has(key)) add([...ids][0], name);
  known = owners;
  language = spoken;
  return [...names.values()];
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** The settings of this PC with that name. Asked just after the call, their list may still be on its way. */
export async function find(name: string): Promise<string[]> {
  for (;;) {
    const ids = [...known.get(plain(name)) ?? []], here = ids.filter(has);
    const labelled = here.filter((id) => plain(fullName(id)) === plain(name));
    // Its whole name tells it from the ones that only answer to it.
    if (labelled.length === 1) return labelled;
    if (here.length || since && performance.now() - since > 3000) return here;
    since ||= performance.now();
    await wait(150);
    await settingNames(language);
  }
}

/** Off, whatever the driver calls it. */
const off = (option: { id: string; label: string }) => /^(off|none|disabled)$/i.test(option.id) || plain(option.label) === plain(t("Off")) || plain(option.label) === "off";
/** The choices that have a name to say. */
const optionsOf = (control: Extract<Setting, { kind: "choice" }>) => control.options.flatMap(({ id, label }) => typeof label === "string" ? [{ id, label }] : []);
const shown = (control: Setting) => control.kind === "toggle" ? t(control.checked ? "On" : "Off") : control.kind === "choice" ? optionsOf(control).find(({ id }) => id === control.value)?.label ?? ""
  : at(control, control.value);
const span = (control: Extract<Setting, { kind: "level" }>) => control.scale ?? { max: 100, step: 1, text: (value: number) => `${value}%` };
const at = (control: Extract<Setting, { kind: "level" }>, value: number) => span(control).text(value);
const figure = (text: string) => Number(/-?\d+(?:[.,]\d+)?/.exec(text)?.[0].replace(",", ".") ?? NaN);

/** Done when the control shows it and keeps showing it: a driver that refuses puts the old value back a moment later. */
async function holds(id: string, right: (control: Setting) => boolean) {
  const from = performance.now();
  let good = 0;
  while (performance.now() - from < 6000) {
    const control = current(id);
    if (!control || !right(control)) good = 0;
    else if (!good) good = performance.now();
    else if (performance.now() - good >= 700) return true;
    await wait(120);
  }
  return false;
}

const MOST = /^(massim|maximum|max|maxim|piu alt|highest|hochst|maximal|plus haut|mas alt|mais alt)/, LEAST = /^(minim|minimum|min|piu bass|lowest|niedrigst|plus bas|mas baj|mais baix)/;
const SIZES: [RegExp, number][] = [[/\b(4 ?k|uhd|ultra hd)\b/, 2160], [/\b(2 ?k|qhd|1440p)\b/, 1440], [/\b(full ?hd|1080p)\b/, 1080], [/\b(hd|720p)\b/, 720]];

/** The choice meant by what was said: its name, a part of it, a number, «al massimo». */
function choose<O extends { id: string; label: string }>(options: readonly O[], said: string, number: (text: string) => number | null): O | null {
  const words = plain(said), exact = options.find((option) => plain(option.label) === words);
  if (exact) return exact;
  const figures = options.map((option) => [...option.label.matchAll(/\d+(?:[.,]\d+)?/g)].map(([text]) => Number(text.replace(",", "."))));
  if (options.length > 1 && figures.every((row) => row.length)) {
    const bare = words.replace(/^(al|alla|il|la|the|au|le|auf|das|el|o|ao|no) /, ""), size = (row: number[]) => row.length > 1 ? row[0] * row[1] : row[0];
    const rank = options.map((_, i) => i).sort((a, b) => size(figures[a]) - size(figures[b]));
    if (MOST.test(bare)) return options[rank.at(-1)!];
    if (LEAST.test(bare)) return options[rank[0]];
    const wanted = SIZES.find(([name]) => name.test(words))?.[1] ?? number(said);
    if (wanted == null) return null;
    // «1080» is a height, and a width when no screen is that tall; 60 is also 59.94 Hz.
    const last = (row: number[]) => Math.abs(row.at(-1)! - wanted), near = rank.reverse().filter((i) => last(figures[i]) < 1.01).sort((a, b) => last(figures[a]) - last(figures[b]))[0];
    return near != null ? options[near] : options[figures.findIndex((row) => row[0] === wanted)] ?? null;
  }
  // «Prestazioni» for «Prestazioni migliori», «bilanciata» for «Bilanciato»: the roots, and only one choice that has them.
  const root = (word: string) => word.slice(0, Math.max(3, Math.min(6, word.length - 1))), heard = new Set(words.split(" ").map(root));
  const scores = options.map((option) => plain(option.label).split(" ").filter((word) => heard.has(root(word)) && (word.length > 2 || /\d/.test(word))).length / plain(option.label).split(" ").length);
  const top = Math.max(0, ...scores);
  return top > 0 && scores.filter((score) => score === top).length === 1 ? options[scores.indexOf(top)] : null;
}

export type Change = { how: "done"; on?: boolean; value: string; trial?: boolean } | { how: "failed" } | { how: "which"; values: string[] };

/** Turns it on or off, up or down (`by` in the units it shows, 0: a step), or to a value. "which": what was said is not one it has. */
export async function change(id: string, to: { on?: boolean; up?: boolean; by?: number; to?: string }, number: (text: string) => number | null): Promise<Change> {
  const control = current(id);
  if (!control) return { how: "failed" };
  if (control.kind === "toggle") {
    const names = [{ id: "on", label: t("On") }, { id: "off", label: t("Off") }];
    const on = to.on ?? to.up ?? (to.to == null ? null : choose(names, to.to, number)?.id === "on" ? true : choose(names, to.to, number) ? false : null);
    if (on == null) return { how: "which", values: names.map(({ label }) => label) };
    if (control.checked !== on) control.run();
    return await holds(id, (now) => now.kind === "toggle" && now.checked === on) ? { how: "done", on, value: "" } : { how: "failed" };
  }
  if (control.kind === "choice") {
    const { value } = control, options = optionsOf(control), none = options.find(off), here = options.findIndex((option) => option.id === value);
    const wanted = to.on != null ? !none ? null : !to.on ? none : value !== none.id ? options[here] : options.find((option) => option.id.toLowerCase() === "on" || plain(option.label) === plain(t("On"))) ?? options.find((option) => option !== none)
      : to.to != null ? choose(options, to.to, number) : to.up == null ? null : beside(options, here, to.up);
    if (!wanted) return { how: "which", values: options.slice(0, 6).map(({ label }) => label) };
    if (wanted.id !== value) { control.onOpen?.(); control.select(wanted.id); }
    if (!await holds(id, (now) => now.kind === "choice" && now.value === wanted.id)) return { how: "failed" };
    return { how: "done", on: to.on, value: wanted.label, trial: TRIALS.has(id) && wanted.id !== value };
  }
  const { max, step, text } = span(control), count = Math.max(1, Math.round(max / step)), places = Array.from({ length: Math.min(count, 1000) + 1 }, (_, i) => Math.min(max, i * step));
  const nearest = (wanted: number) => places.reduce((best, place) => Math.abs(figure(text(place)) - wanted) < Math.abs(figure(text(best)) - wanted) ? place : best, places[0]);
  let next: number | null = null;
  if (to.up != null) {
    const sign = to.up ? 1 : -1;
    next = to.by ? nearest(figure(text(control.value)) + sign * to.by) : control.value + sign * step * (count <= 20 ? 1 : Math.round(count / 10));
  } else if (to.to != null) {
    const words = plain(to.to), amount = number(to.to);
    next = amount != null ? nearest(amount) : /massim|maxim|\bmax|hochst/.test(words) ? max : /minim|\bmin\b|niedrigst/.test(words) ? 0 : null;
  }
  if (next == null) return { how: "which", values: [text(0), text(max)] };
  const wanted = Math.max(0, Math.min(max, Math.round(next / step) * step));
  if (wanted !== control.value) control.set(wanted);
  return await holds(id, (now) => now.kind === "level" && Math.abs(now.value - wanted) < step) ? { how: "done", value: at(control, wanted) } : { how: "failed" };
}

/** The next one up or down, when they are in an order: numbers, not names. */
function beside<O extends { label: string }>(options: readonly O[], here: number, up: boolean): O | null {
  const sizes = options.map(({ label }) => [...label.matchAll(/\d+/g)].reduce((all, [n]) => all * Number(n), 1)), numbers = options.every(({ label }) => /\d/.test(label));
  if (!numbers || here < 0) return null;
  const further = options.map((_, i) => i).filter((i) => up ? sizes[i] > sizes[here] : sizes[i] < sizes[here]).sort((a, b) => up ? sizes[a] - sizes[b] : sizes[b] - sizes[a]);
  return options[further[0] ?? here];
}

/** «Va bene così»: the trial becomes the real thing, if Windows has not undone it in the meantime. */
export async function keep(id: string) {
  const before = current(id), value = before && shown(before);
  if (!before) return false;
  finish(true);
  return holds(id, (now) => shown(now) === value);
}
