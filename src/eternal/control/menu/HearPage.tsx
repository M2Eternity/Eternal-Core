// Core 4.1.0 (board M41Test, drawing 101, "See what the game really gets"; item 25 of his 4.0.0 tour): every console in one list with
// its last check, and the check itself: left what he presses, right what the game gets, lighting up together. Core can't see inside
// a running emulator, so this checks the setup and says so: what Core's stand-in controller sends (through the same mapping a game
// gets) and what the emulator's own settings file gives each button, where Core can read it (src-tauri control/hears.rs). When
// nothing arrives it says why, with the fix where there is one.
import { useEffect, useMemo, useRef, useState } from "react";
import { emulatorPresets } from "../../../emulator";
import { useHints } from "../../../components/Hints";
import { t } from "../../../i18n";
import { Layer, useInput } from "../../../input";
import { useStore } from "../../../store";
import { core } from "../../coreApi";
import { CONFIRM_MS } from "../../controls/map";
import { refreshReadiness, useReadiness } from "../../emulation/readiness";
import { eternalSettings, setEternal, useEternal } from "../../settings";
import { driversReady, useControl, type LivePad } from "../api";
import { activeControls } from "../controls";
import { closeControlPage, type ControlPageOptions } from "../open";
import { makeFirstPlayer } from "../widgetModel";
import { buttonsFor, consoleState, direct, heard, knowsNames, shakes, silent, trouble, type Hears, type LastGame } from "./hearModel";
import { shortDate } from "./known";
import { Icon, MenuPage, nameOfPad, PadPicture, useHere, usePads, isShells } from "./parts";
import { isStandIn, type ShownAs } from "./SeesPage";

const PRIORITY = Layer.page;
const ROWS = 9;
type Console = { id: string; name: string; preset: string; emulator: string; executable: string };

export function HearPage({ active, options }: { active: boolean; options: ControlPageOptions }) {
  const here = useHere(active);
  const ready = useReadiness((state) => state.list);
  const profiles = useStore((state) => state.settings?.aster?.emulatorProfiles);
  const checks = useEternal("hearChecks");
  const [files, setFiles] = useState<Record<string, Hears>>({});
  const [last, setLast] = useState<Record<string, LastGame>>({}); // what the last game on each console really got
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState<Console | null>(null);
  useEffect(() => { void refreshReadiness(); }, []);
  useEffect(() => { if (here) void core<Record<string, LastGame>>("control_last_games").then(setLast).catch(() => {}); }, [here]);
  const consoles = useMemo(() => (ready ?? []).flatMap((item): Console[] => {
    const profile = profiles?.find((entry) => entry.id === item.profileId) as { preset?: string; executable?: string; name?: string } | undefined;
    return profile?.executable && profile.preset ? [{ id: item.console, name: item.name, preset: profile.preset, emulator: emulatorPresets.find((entry) => entry.id === profile.preset)?.name ?? profile.name ?? profile.preset, executable: profile.executable }] : [];
  }), [ready, profiles]);
  useEffect(() => {
    let live = true;
    for (const item of consoles) void core<Hears>("control_hears", { platform: item.id, preset: item.preset, executable: item.executable })
      .then((found) => { if (live) setFiles((all) => ({ ...all, [item.id]: found })); }).catch(() => {});
    return () => { live = false; };
  }, [consoles, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const free = here && !open;
  useInput((action) => {
    if (isShells(action)) return false;
    if (action === "b") { closeControlPage(); return; }
    if (action === "up" || action === "down") { const next = at + (action === "up" ? -1 : 1); if (next < 0 || next >= consoles.length) return "edge"; setAt(next); return; }
    if (action === "a" && consoles[at]) { setOpen(consoles[at]); return; }
    return "silent";
  }, PRIORITY, free);
  useHints([["a", "Check"], ["b", "Back"]], PRIORITY, free);
  const from = Math.max(0, Math.min(at - ROWS + 2, consoles.length - ROWS));
  if (open) return <HearCheckPage key={open.id} active={here} console={open} hears={files[open.id] ?? null} last={last[open.id]} padKey={options.pad ?? null} onLeave={() => setOpen(null)} />;
  return <MenuPage over={t("Core Control")} title={t("What emulators hear")} className="core-cm-hear">
    <p className="core-cm-lead">{t("One check covers every game on that console. Core asks again after an emulator update.")}</p>
    {!consoles.length && <p className="core-cm-none">{ready ? t("No console has an emulator set up yet.") : t("Looking at your consoles…")}</p>}
    <div className="core-cm-consoles"><div className="core-cm-lines" style={{ transform: `translateY(-${from * 5.5}rem)` }}>
      {consoles.map((item, n) => { const now = consoleState(checks[item.id], item.preset, files[item.id]?.updated ?? 0, (when) => shortDate(when), last[item.id]);
        return <button key={item.id} type="button" tabIndex={-1} onClick={() => { setAt(n); setOpen(item); }} className={`core-cm-row is-${now.tone}${n === at ? " is-focused" : ""}`}>
          <Icon name={now.tone === "good" ? "check" : now.tone === "again" ? "clock" : "ear"} /><span><strong>{item.name}</strong><small>{item.emulator} · {t(now.words)}</small></span><em>{t(now.value)}</em></button>; })}
    </div></div>
  </MenuPage>;
}

function HearCheckPage({ active: here, console: item, hears, last, padKey, onLeave }: { active: boolean; console: Console; hears: Hears | null; last?: LastGame; padKey: string | null; onLeave: () => void }) {
  const pads = usePads(here, 33).filter((pad) => pad.kind !== "wiimote" && pad.kind !== "guitar");
  const state = useControl((s) => s.state);
  const [key, setKey] = useState<string | null>(padKey);
  // The controller he presses is the one being checked.
  const pressing = pads.find((pad) => pad.buttons !== 0)?.key;
  useEffect(() => { if (pressing) setKey(pressing); }, [pressing]);
  const pad: LivePad | undefined = pads.find((entry) => entry.key === key) ?? pads.find((entry) => entry.player === 1) ?? pads[0];
  const lead = pads.find((entry) => entry.player === 1);
  const [shown, setShown] = useState<ShownAs | null>(null);
  useEffect(() => {
    let live = true;
    void core<ShownAs | null>("control_shown_as", { game: { id: `core-check:${item.id}`, name: item.name, source: "emulation", sourceId: "", emulationPlatform: item.id } }).then((next) => { if (live) setShown(next); }).catch(() => {});
    return () => { live = false; };
  }, [item.id, lead?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const real = !!shown?.inGame && !isStandIn(shown.inGame) && shown.inHands?.kind === pad?.kind;
  const why = trouble({ emulator: item.emulator, pad: pad ? nameOfPad(pad.kind, pad.name) : null, player: pad?.player ?? 0, leader: lead ? nameOfPad(lead.kind, lead.name) : null,
    drivers: driversReady(state), real, showAll: !!state?.showAll, hears });
  const buttons = useMemo(() => buttonsFor(item.id, item.preset, hears?.map), [item, hears]);
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const padId = pad?.key;
  const listening = here && !why && !!padId;
  useEffect(() => {
    if (!listening || real) return;
    let live = true, busy = false;
    const timer = window.setInterval(() => {
      if (busy) return;
      busy = true;
      core<string[]>("control_sends", { key: padId }).then((now) => { if (live) setSent((old) => old.size === now.length && now.every((id) => old.has(id)) ? old : new Set(now)); }).catch(() => {}).finally(() => { busy = false; });
    }, 40);
    return () => { live = false; window.clearInterval(timer); setSent(new Set()); };
  }, [listening, real, padId]);
  const now = useMemo(() => why ? new Set<string>() : heard(buttons, real ? direct(pad) : sent), [buttons, sent, real, why, pad?.buttons, pad?.axes]); // eslint-disable-line react-hooks/exhaustive-deps
  const [got, setGot] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { setGot(new Set()); }, [padId]);
  useEffect(() => { if ([...now].some((id) => !got.has(id))) setGot(new Set([...got, ...now])); }, [now, got]);
  const all = got.size === buttons.length;
  useEffect(() => {
    if (!all || !pad) return;
    void setEternal({ hearChecks: { ...eternalSettings().hearChecks, [item.id]: { at: Date.now(), pad: nameOfPad(pad.kind, pad.name), emulator: item.preset, updated: hears?.updated ?? 0 } } });
    if (shakes(item.id)) void core("pad_check_rumble", { id: pad.id }).catch(() => {});
  }, [all]); // eslint-disable-line react-hooks/exhaustive-deps

  // Every press belongs to the check, so B is held to leave; once it's done, or nothing can arrive, a press of B is enough.
  const loose = all || !!why;
  const [held, setHeld] = useState(0);
  const bDown = here && !loose && !!pad && Math.floor(pad.buttons / 2) % 2 === 1;
  const leave = useRef(onLeave);
  leave.current = onLeave;
  useEffect(() => {
    if (!bDown) { setHeld(0); return; }
    const began = performance.now();
    const timer = window.setInterval(() => { const amount = (performance.now() - began) / CONFIRM_MS; setHeld(amount < .15 ? 0 : Math.min(1, amount)); if (amount >= 1) { window.clearInterval(timer); leave.current(); } }, 40);
    return () => window.clearInterval(timer);
  }, [bDown]);
  const [choice, setChoice] = useState(0);
  const again = () => { setGot(new Set()); setChoice(0); void refreshReadiness(); };
  const fixes = why?.fix === "player" ? [{ label: "Make this one player 1", run: () => { if (pad) { makeFirstPlayer(pads, pad.key); setGot(new Set()); } } }, { label: "Try again", run: again }] : [{ label: "Try again", run: again }];
  useInput((action, _repeat, _phase, origin) => {
    if (action === "home") return false;
    if (action === "b") { if (loose || origin === "interface") onLeave(); return "silent"; }
    if (why) {
      if (action === "left" || action === "right") { const next = choice + (action === "left" ? -1 : 1); if (next < 0 || next >= fixes.length) return "edge"; setChoice(next); return; }
      if (action === "a") { fixes[choice]?.run(); return; }
    }
    return "silent";
  }, PRIORITY + 1, here);
  useHints([...(why ? [["a", "Select"] as ["a", string]] : []), ["b", loose ? "Back" : "Hold to leave"]], PRIORITY + 1, here);

  const pressed = pad ? activeControls(pad.buttons, pad.axes) : new Set<string>();
  const okFrom = new Set(buttons.filter((button) => got.has(button.id)).map((button) => button.from));
  const name = pad ? nameOfPad(pad.kind, pad.name) : "";
  return <MenuPage over={`${item.name} · ${item.emulator}`} title={t("Does the game hear you?")} className="core-cm-check">
    <p className="core-cm-lead">{t("Press each button once. Left is your controller, right is what the game gets.")}</p>
    {pad && <div className="core-cm-left"><PadPicture kind={pad.kind} padKey={pad.key} width={780} height={480} lit={pressed} ok={okFrom} /></div>}
    <div className="core-cm-gets">
      <div className="core-cm-getshead"><span>{t("The game gets")}</span><b className={all ? "is-good" : undefined}>{t("{n} of {all}", { n: got.size, all: buttons.length })}</b></div>
      <div className={`core-cm-tiles${buttons.length > 9 ? " is-many" : ""}`}>{buttons.map((button) => <span key={button.id} className={`${now.has(button.id) ? "is-now" : ""}${got.has(button.id) ? " is-got" : ""}`}>{t(button.label)}<Icon name="check" /></span>)}</div>
      {why ? <div className="core-cm-player is-trouble"><div><strong><Icon name="warn" />{t(why.title)}</strong><p>{t(why.words)}</p>
        <div className="core-cm-fixes">{fixes.map((fix, n) => <button key={fix.label} type="button" tabIndex={-1} onClick={fix.run} className={`${n === 0 ? "is-main" : ""}${n === choice ? " is-focused" : ""}`}>{t(fix.label)}</button>)}</div></div></div>
      : <div className="core-cm-player"><Icon name="pad" /><div><strong>{all ? t("It hears every button") : t("{name}, player 1", { name })}</strong>
        <p>{all ? shakes(item.id) ? t("It should have rumbled just now. Saved for {console}.", { console: item.name }) : t("Saved for {console}.", { console: item.name })
          : real ? t("{emulator} gets the real one", { emulator: item.emulator }) : t("{emulator} gets it through Core's own controller", { emulator: item.emulator })}</p></div></div>}
      <p className="core-cm-quiet">{hears?.read ? t("This checks the setup and {emulator}'s own settings file, not the running emulator.", { emulator: item.emulator })
        : knowsNames(item.id, item.preset) ? t("This checks the setup, not the running emulator. {emulator}'s own file isn't read, so the names are where Core puts them.", { emulator: item.emulator })
        : t("This checks what Core sends, not the running emulator. Core doesn't set {emulator}'s buttons, so these are the controller's own names.", { emulator: item.emulator })}</p>
      {last && <p className={`core-cm-quiet${silent(last) ? " is-silent" : ""}`}>{silent(last) ? t("You last played {game}, and none of your presses reached it.", { game: last.name })
        : t("You last played {game}, and {n} of your presses reached it.", { game: last.name, n: last.sent })}</p>}
    </div>
    <span className="core-cm-hold" aria-hidden="true" style={{ opacity: held ? 1 : 0 }}><i style={{ transform: `scaleX(${held})` }} /></span>
  </MenuPage>;
}
