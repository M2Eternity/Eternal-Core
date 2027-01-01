// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** The voice assistant in the first setup: whether to have it, its download, how to call it and a trial with one's own voice. */
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { create } from "zustand";
import { takeSignals } from "../assistant/conductor";
import { deviceChoices, KeysCall, PadCall, useAssistantDevices } from "../assistant/AssistantSettings";
import { TRIAL, WAKE_PHRASE } from "../assistant/examples";
import { ASSISTANT_LANGUAGES, LISTENING, assistantMemory, changeAssistant, download, followFiles, missingPacks, order, readFiles, stopDownload, useAssistantFiles, useAssistantSettings } from "../assistant/session";
import { errorText, t } from "../i18n";
import { Layer, useInput, usePadConnected } from "../input";
import { sound } from "../sound";
import { byteSize } from "../util";
import { AsterProgress } from "./AsterProgress";
import { useDirect } from "./asterScenes/director";
import { useHints, type Hint } from "./Hints";
import { PreferenceDropdown } from "./PreferenceDropdown";
import { SettingsShortcutIcon } from "./SettingsShortcutIcon";
import { SetupAction } from "./SetupAction";
import "./setup-gaming-mode.css";
import "./setup-assistant.css";

type Page = "choose" | "download" | "call" | "try" | "devices";
type Trial = { page: Page; at: number; listening: boolean; result: "yes" | "no" | null; again: boolean; done: boolean };
const START: Trial = { page: "choose", at: 0, listening: false, result: null, again: false, done: false };
/** Shared with Aster beside the page: its line and its eye follow what happens here. */
const useTrial = create<Trial>(() => START);
const change = (next: Partial<Trial>) => useTrial.setState(next);

/** Stands in the line for the buttons, which SetupGuide draws there and types like one letter. */
const BUTTONS = "\uE000";
export const withCallButtons = (text: string) => text.split(BUTTONS).map((part, i) => <Fragment key={i}>{i > 0 && <CallButtons />}{part}</Fragment>);
/** The connected pad's own Home and A; the keys when no pad is connected. */
function CallButtons() {
  const pad = usePadConnected(), keys = useAssistantFiles((files) => files.keys);
  return pad || !keys ? <PadCall /> : <KeysCall keys={keys} />;
}

export function useAssistantLines(): string[] {
  const { page, at, result, again, done } = useTrial();
  if (page === "choose") return [t("I can give you a hand while you play: just call me.")];
  if (page === "download") return [t("Give me a moment, I’m learning to talk.")];
  if (page === "call") return [t("How would you like to call me?")];
  if (page === "devices") return [t("I can’t hear you. Do you want to change the input device?")];
  return done ? [t("I understand you perfectly.")] : result === "yes" ? [t("Got it!")] : again ? [t("I didn’t understand. Try again with the same sentence.")]
    : at > 0 ? [t("Now try this one.")] : [t("Say this sentence, or press {button} and then speak.", { button: BUTTONS }), t("If I understand you, you’ll hear a sound.")];
}

const GOOD = "#35e07f", BAD = "#ff4438";
/** Aster listening: the light of its eye breathes; the eye is green when it understood, red when it did not. */
export function AssistantScene() {
  const { page, listening, result } = useTrial(), good = page === "try" && result === "yes", bad = page === "try" && result === "no";
  useDirect(good ? { mood: "smile", dot: GOOD } : bad ? { mood: "no", dot: BAD } : page === "devices" ? { mood: "look", look: { x: 0, y: .7 } } : page === "download" ? { mood: "thinking" } : { mood: "idle" });
  const light = good ? GOOD : bad ? BAD : page === "try" && listening ? "var(--accent)" : null;
  return light && <i className="setup-assistant-light" style={{ "--light": light } as CSSProperties} />;
}

const Arrow = () => <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m5 7 5 5 5-5" /></svg>;
const TITLES: Partial<Record<Page, string>> = { choose: "Talk to Aster", download: "Downloading the voice assistant", call: "Activation", devices: "Audio devices" };
const wait = (ms: number) => new Promise((done) => window.setTimeout(done, ms));

export function SetupAssistant({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const present = useIsPresent(), reduced = !!useReducedMotion();
  const { page, at, listening, result, done } = useTrial();
  const settings = useAssistantSettings(), files = useAssistantFiles(), audio = useAssistantDevices(page === "devices");
  const [level, setLevel] = useState(settings.level);
  const [focus, setFocus] = useState<string>("download");
  const [open, setOpen] = useState<"language" | "input" | "output" | null>(null);
  const [option, setOption] = useState("");
  const [problem, setProblem] = useState("");
  const screen = useRef<HTMLElement>(null), stopped = useRef(false);
  // Kept here until the download: whoever skips the page leaves everything as it was.
  const [own, setOwn] = useState(settings.language), sentences = TRIAL[own], chosen = { ...settings, language: own };
  const go = (next: Page) => { setOpen(null); setProblem(""); change({ ...START, page: next }); setFocus({ choose: "download", download: "again", call: "wake", try: "next", devices: "input" }[next]); };

  useEffect(() => { followFiles(); useTrial.setState(START); return () => { stopped.current = true; if (useTrial.getState().page === "download") void stopDownload().catch(() => {}); }; }, []);
  const size = (id: string) => files.packs.find((pack) => pack.id === id)?.bytes ?? 0, left = (id: string) => files.packs.find((pack) => pack.id === id)?.left ?? 0;

  // ---- The download: the voice first, then the AI.
  const [part, setPart] = useState({ id: "", before: 0, left: 0 });
  const all = useRef(0);
  async function begin() {
    stopped.current = false;
    const wanted = missingPacks(true, level, own).map((id) => ({ id, left: left(id) }));
    all.current = wanted.reduce((sum, one) => sum + one.left, 0);
    let before = 0;
    setPart({ id: "", before, left: 0 });
    if (wanted.length) go("download");
    try {
      for (const one of wanted) {
        setPart({ ...one, before });
        if (!await download(one.id) || stopped.current) return;
        before += one.left;
        setPart({ id: "", before, left: 0 });
      }
      await readFiles();
      await changeAssistant({ enabled: true, level, language: own });
      if (!stopped.current) go("call");
    } catch (error) { if (!stopped.current) setProblem(errorText(error)); }
  }
  const cancel = () => { stopped.current = true; void stopDownload().catch(() => {}); go("choose"); };
  // What was already here from an earlier try is not counted.
  const now = files.download, received = Math.min(all.current, part.before + (now?.total && now.pack === part.id ? Math.max(0, now.received - (now.total - part.left)) : 0));

  // ---- The trial: what is heard comes here, and nothing is carried out.
  useEffect(() => {
    if (!present) return;
    // On the other pages a call is only taken away from the real assistant: nothing is carried out during setup.
    if (page !== "try") { takeSignals(() => {}); return () => takeSignals(null); }
    let live = true;
    const listen = () => {
      const state = useTrial.getState();
      if (state.listening || state.result || state.done) return;
      change({ listening: true });
      const cue = (name: string) => void order({ do: "cue", name }).catch(() => {});
      cue("wake");
      void order({ do: "listen" }).catch(() => { if (live) go("devices"); });
    };
    const finish = async (good: boolean) => {
      change({ listening: false, result: good ? "yes" : "no", again: !good });
      void order({ do: "cue", name: good ? "done" : "lost" }).catch(() => {});
      void order({ do: "rest" }).catch(() => {});
      await wait(good ? 1300 : 1600);
      if (!live) return;
      const next = useTrial.getState().at + 1;
      if (!good) change({ result: null });
      else if (next < sentences.length) change({ at: next, result: null });
      else change({ done: true, result: null });
    };
    takeSignals((signal) => {
      if (signal.event === "pressed" || signal.event === "called") listen();
      else if (!useTrial.getState().listening) return;
      else if (signal.event === "heard") void finish(signal.intent === sentences[useTrial.getState().at]?.intent);
      else if (signal.event === "silence" || signal.event === "deaf" || signal.event === "gone") { void order({ do: "rest" }).catch(() => {}); go("devices"); }
    });
    return () => { live = false; takeSignals(null); void order({ do: "cancel" }).catch(() => {}); void order({ do: "rest" }).catch(() => {}); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, present, own]);

  const devices = { language: ASSISTANT_LANGUAGES.map(([id, name]): [string, string] => [id, name]), input: deviceChoices("input", audio, settings.input), output: deviceChoices("output", audio, settings.output) };
  const pick = (id: string) => { if (open === "language") setOwn(id as typeof own); else if (open) void changeAssistant({ [open]: id === "system" ? "" : id }); setOpen(null); };
  const show = (kind: "language" | "input" | "output") => { setOption(chosen[kind] || "system"); setOpen(open === kind ? null : kind); };
  const actions: Record<string, () => void> = {
    basic: () => setLevel("basic"), ai: () => setLevel("ai"), download: () => void begin(), no: () => { if (settings.enabled) void changeAssistant({ enabled: false }); onNext(); },
    again: () => void begin(),
    wake: () => void changeAssistant({ wake: !settings.wake }), pad: () => {}, keys: () => {}, call: () => go("try"),
    next: onNext, language: () => show("language"), input: () => show("input"), output: () => show("output"), retry: () => go("try"),
  };
  const places: Record<Page, string[]> = {
    choose: ["basic", "ai", "language", "download", "no"], download: problem ? ["again"] : [], call: ["wake", "pad", ...files.keys ? ["keys"] : [], "call"], try: done ? ["next"] : [], devices: ["input", "output", "retry"],
  };
  const here = places[page], position = Math.max(0, here.indexOf(focus));
  const act = (id: string) => { setFocus(id); sound.select(); actions[id](); };
  useInput((action) => {
    if (open) {
      const rows = devices[open].map(([id]) => id || "system"), row = rows.indexOf(option);
      if (action === "up" || action === "down") { const next = rows[row + (action === "up" ? -1 : 1)]; return next ? setOption(next) : "edge"; }
      if (action === "a") pick(option); else if (action === "b") setOpen(null);
      return "silent";
    }
    // While Aster listens or answers no button changes the page.
    if (page === "try" && !done && (listening || result)) return "silent";
    if (action === "b") { if (page === "download") cancel(); else if (page === "choose") onBack(); else go(page === "call" ? "choose" : "call"); return; }
    if (action === "y" && page !== "download") return onNext();
    if (action === "x" && page === "try" && !done) return go("devices");
    if (action === "a") { if (here.length) act(here[position]); return "silent"; }
    if (action === "up" || action === "left" || action === "down" || action === "right") {
      const next = here[position + (action === "up" || action === "left" ? -1 : 1)];
      return next ? setFocus(next) : "edge";
    }
    return "silent";
  }, Layer.setup + 1, present);
  const hints: Hint[] = page === "download" ? [...problem ? [["a", "Select"] as Hint] : [], ["b", "Cancel"]]
    : page === "try" && !done ? [["x", "Change microphone"], ["b", "Back"], ["y", "Skip", true]] : [["a", "Select"], ["b", "Back"], ["y", "Skip", true]];
  useHints(hints, Layer.setup + 1, present);
  useLayoutEffect(() => { if (!open) screen.current?.querySelector<HTMLButtonElement>("button.is-focused")?.focus({ preventScroll: true }); }, [focus, page, open, done, problem]);

  const current = here[position];
  const button = (id: string, label: string) => <SetupAction focused={current === id} onFocus={() => setFocus(id)} onClick={() => act(id)}>{label}</SetupAction>;
  const row = (id: string, icon: string, label: string, value: ReactNode, on?: boolean) => <button type="button" className={`aster-row setup-gaming-row${current === id ? " is-focused" : ""}`}
    role={on == null ? undefined : "switch"} aria-checked={on} onFocus={() => setFocus(id)} onClick={() => act(id)}>
    <SettingsShortcutIcon id={icon} /><span>{label}</span>
    {on == null ? <span className="setup-gaming-delay-value aster-row-value">{value}</span> : <span className={`switch${on ? " on" : ""}`} aria-hidden="true"><span /></span>}
  </button>;
  const device = (kind: "language" | "input" | "output", label: string) => <PreferenceDropdown id={`setup-assistant-${kind}`} label={label} selected={chosen[kind] || "system"}
    options={devices[kind].map(([id, name]) => ({ id: id || "system", label: name }))} open={open === kind} focused={current === kind} optionFocus={option}
    onOpen={() => act(kind)} onFocus={() => setFocus(kind)} onFocusOption={setOption} onSelect={pick} onDismiss={() => setOpen(null)}
    trigger={(attributes) => <button type="button" {...attributes} className={`aster-row setup-gaming-row${current === kind && !open ? " is-focused" : ""}`}>
      <SettingsShortcutIcon id={`assistant-${kind}`} /><span>{label}</span><span className="setup-gaming-delay-value aster-row-value">{devices[kind].find(([id]) => id === chosen[kind])?.[1]}<Arrow /></span>
    </button>} />;
  const card = (id: "basic" | "ai", icon: string, label: string, text: string, bytes: number, memory: string) => <div className="setup-startup-choice">
    <SettingsShortcutIcon id={icon} /><SetupAction aria-pressed={level === id} focused={current === id} onFocus={() => setFocus(id)} onClick={() => act(id)}>{label}
      <svg className="setup-startup-check" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 10 4 4 8-8" /></svg></SetupAction>
    <small>{text}</small><small>{bytes > 0 && <>{t("Download: about {size}", { size: byteSize(bytes) })}<br /></>}{memory}</small></div>;
  const phrase = WAKE_PHRASE[own], title = TITLES[page], ease = [.16, 1, .3, 1] as const;

  return <section ref={screen} className={`setup-extra setup-gaming-mode setup-assistant is-${page} ${page === "choose" || page === "download" ? "setup-two-choice" : "setup-gaming-config"}`} aria-label={t("Voice assistant")} inert={!present}>
    <div className="setup-extra-heading setup-guided-heading"><div className="setup-guide-slot is-start" aria-hidden="true" /><div className="setup-guide-say" aria-hidden="true" /></div>
    <div className="setup-startup-stage">{title && <h1 className="setup-startup-title">{t(title)}</h1>}<div className="setup-startup-body">
      {page === "choose" && <>
        <div className="setup-startup-cards" role="group" aria-label={t("Assistant level")}>
          {card("basic", "assistant-on", t("Voice assistant"), t("Recognizes commands and answers the questions it knows, without using AI."), size(own), t("RAM: about {size}, only during the search and the answer", { size: byteSize(assistantMemory(own)) }))}
          {card("ai", "ask-chat", t("Voice assistant with AI"), t("If Aster doesn’t understand a question, it passes it to an AI that runs on your PC and looks for the answer on Wikipedia."), size(own) + size("ai"),
            t("RAM: about {size}, only while the AI answers", { size: byteSize(2 * 1024 ** 3) }))}
        </div>
        <div className="setup-startup-open setup-assistant-language">{device("language", t("Assistant language"))}</div>
        <div className="setup-gaming-actions setup-assistant-pair">{button("download", t(files.read && !missingPacks(true, level, own).length ? "Continue" : "Download"))}{button("no", t("No, thanks"))}</div>
      </>}
      {page === "download" && <>
        <div className="setup-assistant-bar"><AsterProgress label={t("Download")} value={received} total={all.current || undefined} />
          <small role={problem ? "alert" : undefined}>{problem || t("{done} of {total}", { done: byteSize(received), total: byteSize(all.current) })}</small></div>
        {problem && <div className="setup-gaming-actions">{button("again", t("Try again"))}</div>}
      </>}
      {page === "call" && <>
        <div className="setup-gaming-options" role="group">
          {row("wake", "assistant-wake", t("Say “{phrase}”", { phrase }), null, settings.wake)}
          {row("pad", "assistant-pad", t("With the controller"), <PadCall />)}
          {files.keys > 0 && row("keys", "assistant-keys", t("With the keyboard"), <KeysCall keys={files.keys} />)}
        </div>
        <small className="setup-assistant-note">{t("Aster will activate when you say “{phrase}”. While it listens, it will use about {size} of RAM and {percent}% of a single processor core.", { phrase, size: byteSize(LISTENING.memory), percent: LISTENING.core })}</small>
        <div className="setup-gaming-actions">{button("call", t("Continue"))}</div>
      </>}
      {page === "try" && <div className="setup-assistant-sentence">
        <AnimatePresence mode="wait" initial={false}>
          <motion.h1 key={done ? "done" : at} className="setup-startup-title" initial={{ opacity: 0, y: reduced ? 0 : 18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: done || reduced ? 0 : -18 }} transition={{ duration: .28, ease }}>{done ? t("Perfect!") : sentences[at]?.say}</motion.h1>
        </AnimatePresence>
        <div className="setup-assistant-result"><AnimatePresence mode="wait" initial={false}>
          {done ? <motion.div key="next" initial={{ opacity: 0, y: reduced ? 0 : 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .32, delay: .3, ease }}>{button("next", t("Continue"))}</motion.div>
            : result === "yes" ? <motion.svg key={`yes${at}`} className="setup-assistant-check" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
              initial={{ scale: reduced ? 1 : .6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0, transition: { duration: .28, ease } }} transition={{ type: "spring", stiffness: 420, damping: 22 }}>
              <motion.path d="m4 10 4 4 8-8" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: .3, ease: "easeOut" }} /></motion.svg> : null}
        </AnimatePresence></div>
      </div>}
      {page === "devices" && <>
        <div className="setup-gaming-options" role="group">{device("input", t("Input device"))}{device("output", t("Sound output device"))}</div>
        <div className="setup-gaming-actions">{button("retry", t("Try again"))}</div>
      </>}
    </div></div>
  </section>;
}
/** The guide's bubble starts again at each of these. */
export const useAssistantBubble = () => useTrial(({ page, at, result, again, done }) => `assistant:${page}:${at}:${result}:${again}:${done}`);
