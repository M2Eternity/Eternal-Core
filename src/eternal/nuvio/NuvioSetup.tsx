// Core 4.1.0 (M41Nuvio, drawing 112; motion M41Motion3): Settings, Accounts, Nuvio. Three steps, once: sign in, which one is
// you, and bring Stremio's library over (or start empty, or not now). The password is held only while it's typed and sent;
// nothing is changed or deleted at Stremio. Signing up is his, at Nuvio.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { pagePopupHost } from "../../surface";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { stremioOwnAddons, stremioOwnLibrary, stremioStatus, type CinemaAccountEntry } from "../../asterApi";
import { isTauri } from "../../api";
import { useHints } from "../../components/Hints";
import { TextPrompt } from "../../components/TextPrompt";
import { errorText, t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { sound } from "../../sound";
import { useMeanings } from "../controls/useMeanings";
import { CURVE, SEC } from "../look/motion";
import { CoreStarfield } from "../Starfield";
import { nuvioCall, refreshNuvio, useNuvio, type NuvioProfile } from "./nuvioLink";
import { crossed, faceColour, firstStep, initial, STEPS, toBring, whatIsThere, type Step } from "./nuvioRules";
import "./nuvio.css";

const PRIORITY = Layer.overlay + 2;
type Found = ReturnType<typeof whatIsThere> & { list: CinemaAccountEntry[] };
type Done = { library: number; places: number; addons: number; missing: number; watched?: number };

const SCREEN = <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="12" rx="2" /><path d="M9 20h6" /></svg>;
const HANDHELD = <svg viewBox="0 0 28 24" aria-hidden="true"><rect x="2" y="6" width="24" height="12" rx="3" /><rect x="8" y="8.5" width="12" height="7" rx="1" /><path d="M5 10v2M23 12v2" /></svg>;
const CLOUD = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 18a4 4 0 0 1-.6-7.95 5.5 5.5 0 0 1 10.5-.9A4.4 4.4 0 0 1 17 18z" /></svg>;

export function NuvioSetup({ onClose, start }: { onClose: () => void; start?: Step }) {
  const status = useNuvio();
  const reduced = !!useReducedMotion();
  const [step, setStep] = useState<Step | "crossing" | "done">(() => { const first = firstStep(status); return start ?? (first === "done" ? "profile" : first); });
  const [at, setAt] = useState(0);
  const [typing, setTyping] = useState<"email" | "password" | null>(null);
  const [email, setEmail] = useState("");
  const password = useRef("");
  const [typed, setTyped] = useState(0);
  const [profiles, setProfiles] = useState<NuvioProfile[] | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const [bring, setBring] = useState({ done: 0, total: 0 });
  const [done, setDone] = useState<Done | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; password.current = ""; }; }, []);

  const go = (next: typeof step) => { setStep(next); setAt(0); setLine(null); };
  const during = async (words: string, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(words);
    setLine(null);
    try { await work(); } catch (error) { if (live.current) { setLine(errorText(error)); sound.edge(); } }
    finally { if (live.current) setBusy(null); }
  };

  const signIn = () => during("Signing in", async () => {
    const args = { email: email.trim(), password: password.current };
    password.current = "";
    setTyped(0);
    const list = await nuvioCall<NuvioProfile[]>("nuvio_sign_in", args);
    if (!live.current) return;
    setProfiles(list);
    await refreshNuvio();
    sound.success();
    // The same account again, after its sign-in ran out: nothing more to ask.
    if (firstStep(useNuvio.getState()) === "done") { await stremioStatus(); onClose(); return; }
    go("profile");
  });
  useEffect(() => {
    if (step !== "profile" || profiles || !isTauri) return;
    void during("Reading your profiles", async () => { const list = await nuvioCall<NuvioProfile[]>("nuvio_profiles"); if (live.current) setProfiles(list); });
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (profile: NuvioProfile) => during("Choosing", async () => {
    await nuvioCall("nuvio_choose", { index: profile.profile_index });
    const now = await refreshNuvio();
    await stremioStatus();
    if (!live.current) return;
    sound.success();
    if (now.settled) onClose(); else go("bring");
  });
  // Count first: what is at Stremio, before anything is asked.
  useEffect(() => {
    if (step !== "bring" || found) return;
    void Promise.all([stremioOwnLibrary(), stremioOwnAddons()]).then(([list, addons]) => { if (live.current) setFound({ ...whatIsThere(list, addons.length), list }); },
      () => { if (live.current) { setFound({ ...whatIsThere([], 0), list: [] }); setLine(t("Stremio isn't answering, so nothing can come over just now.")); } });
  }, [step, found]);
  const bringOver = () => during("Bringing it over", async () => {
    if (!found) return;
    go("crossing");
    let stop: (() => void) | undefined;
    try {
      const { listen } = await import("@tauri-apps/api/event");
      stop = await listen<{ done: number; total: number }>("core-nuvio-bring", ({ payload }) => setBring(payload));
      const answer = await nuvioCall<Done>("nuvio_bring", { list: toBring(found.list) });
      await refreshNuvio();
      await stremioStatus();
      if (!live.current) return;
      setDone(answer);
      sound.success();
      go("done");
    } catch (error) {
      if (live.current) { go("bring"); setLine(`${errorText(error)} ${t("What came over stays. Press again and it goes on from there.")}`); }
    } finally { stop?.(); }
  });
  const startEmpty = () => during("Starting", async () => { await nuvioCall("nuvio_start_empty"); await refreshNuvio(); await stremioStatus(); onClose(); });

  const buttons: { label: string; run: () => void; off?: boolean }[] = step === "sign-in"
    ? [{ label: "Email", run: () => setTyping("email") }, { label: "Password", run: () => setTyping("password") }, { label: "Sign in", run: () => void signIn(), off: !email || !typed }]
    : step === "profile" ? (profiles ?? []).map((profile) => ({ label: profile.name, run: () => void choose(profile), off: !!profile.pin_enabled }))
    : step === "bring" ? [{ label: "Bring it over", run: () => void bringOver(), off: !found || (!found.library && !found.half && !found.addons) }, { label: "Start empty", run: () => void startEmpty() }, { label: "Not now", run: onClose }]
    : step === "done" ? [{ label: "Done", run: onClose }] : [];
  const focus = Math.min(at, Math.max(0, buttons.length - 1));
  const press = (index: number) => {
    const button = buttons[index];
    if (!button || busy) return;
    setAt(index);
    if (button.off) { sound.edge(); if (step === "profile") setLine(t("That profile has a PIN at Nuvio, and Core can't ask for it. Pick another one, or take the PIN off there.")); return; }
    sound.select();
    button.run();
  };
  useInput((action) => {
    if (typing) return false;
    const [back, on] = step === "sign-in" ? ["up", "down"] : ["left", "right"];
    if (action !== back && action !== on) return ["up", "down", "left", "right"].includes(action) ? "silent" : false;
    const next = focus + (action === back ? -1 : 1);
    if (next < 0 || next >= buttons.length) return "silent";
    setAt(next);
    sound.move();
  }, PRIORITY, !typing);
  useMeanings("screen", { select: () => press(focus), back: () => { if (step === "crossing") return "silent"; if (step === "bring" || step === "done" || step === "sign-in" || start) onClose(); else if (!profiles || status.settled) onClose(); else go("sign-in"); } }, PRIORITY, !typing);
  useHints(typing || step === "crossing" ? [] : [["a", buttons[focus]?.label ?? "Select"], ["b", "Back"]], PRIORITY, !typing);

  const titleOf: Record<typeof step, string> = { "sign-in": "Sign in to Nuvio", profile: "Which one is you?", bring: "Bring your library over?", crossing: "Bringing your library over", done: "It's all there" };
  const number = step === "sign-in" ? 0 : step === "profile" ? 1 : 2;
  let body: ReactNode;
  if (step === "sign-in") body = <div className="core-nv-sign">
    <div className="core-nv-fields">
      {(["email", "password"] as const).map((field, index) => <button key={field} type="button" tabIndex={-1} className={`core-nv-field${focus === index ? " is-focus" : ""}`} onClick={() => press(index)}>
        <small>{t(field === "email" ? "Email" : "Password")}</small><b>{field === "email" ? email || "\u00a0" : "•".repeat(Math.min(24, typed)) || "\u00a0"}</b></button>)}
      <button type="button" tabIndex={-1} className={`core-nv-btn is-main${focus === 2 ? " is-focus" : ""}${buttons[2].off ? " is-off" : ""}`} onClick={() => press(2)}>{t(busy ?? "Sign in")}</button>
    </div>
    <div className="core-nv-aside"><p>{t("Typed with Core's keyboard. Core doesn't keep the password; Windows keeps a key to the account.")}</p>
      <p>{t("The account is yours to open, at nuvio.tv, if you don't have one yet.")}</p></div>
  </div>;
  else if (step === "profile") body = <div className="core-nv-faces">{(profiles ?? []).map((profile, index) => <button key={profile.profile_index} type="button" tabIndex={-1}
    className={`core-nv-face${focus === index ? " is-focus" : ""}${profile.pin_enabled ? " is-off" : ""}`} onClick={() => press(index)}>
    <span style={{ backgroundColor: faceColour(profile.avatar_color_hex) }}>{initial(profile.name)}</span><b>{profile.name}</b>{profile.pin_enabled && <small>{t("Has a PIN")}</small>}</button>)}</div>;
  else if (step === "crossing") body = <Crossing pictures={found?.list.filter((entry) => entry.poster).slice(0, 6).map((entry) => entry.poster!) ?? []} done={bring.done} total={bring.total} reduced={reduced} />;
  else if (step === "done") body = <div className="core-nv-done"><p>{done && (done.library + done.places > 0
    ? t("{library} titles and {places} places came over. {addons} add-ons stay on this PC.", { library: done.library, places: done.places, addons: done.addons })
    : t("Everything was there already."))}</p>
    {!!done?.watched && <p>{t("{n} were already watched at Nuvio, so it kept them that way.", { n: done.watched })}</p>}
    {!!done?.missing && <p>{t("Nuvio didn't take {n} places. They're still at Stremio.", { n: done.missing })}</p>}
    <p>{t("Stremio is exactly as it was. Settings, Accounts is the way back.")}</p></div>;
  else body = <div className="core-nv-bring">
    <div className="core-nv-left">
      <div className="core-nv-counts">{([["library", "in your library", "Films and shows you saved"], ["half", "half watched", "With your place in each"], ["addons", "add-ons", "Your sources stay, on this PC"]] as const).map(([key, name, sub]) =>
        <div key={key}><strong>{found ? found[key].toLocaleString() : "…"}</strong><b>{t(name)}</b><small>{t(sub)}</small></div>)}</div>
      {!!found?.pictures.length && <div className="core-nv-pictures">{found.pictures.map((picture) => <div key={picture.id} aria-label={picture.name}><img src={picture.poster} alt="" draggable={false} /><i style={{ transform: `scaleX(${picture.share})` }} /></div>)}</div>}
    </div>
    <div className="core-nv-after"><h3>{t("After this")}</h3>{([[SCREEN, "This TV", "Ready in a minute"], [HANDHELD, "Your handhelds", "The same library and place"], [CLOUD, "Stremio's account", "Left exactly as it is"]] as const).map(([icon, name, sub]) =>
      <div key={name}>{icon}<span><b>{t(name)}</b><small>{t(sub)}</small></span></div>)}</div>
  </div>;

  // In the page's own popup place, so Core's keyboard (one step higher there) comes up over it.
  return createPortal(<motion.div className="core-nv-page" role="dialog" aria-modal="true" aria-label={t("Nuvio")} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: SEC.base } }} exit={{ opacity: 0 }}>
    <CoreStarfield />
    <div className={`core-nv-frame${typing ? " is-typing" : ""}`}>
      <span className="core-nv-crumb">{t("Stremio · Setting up")}</span>
      <h2>{t(titleOf[step])}</h2>
      <div className="core-nv-steps" aria-label={t("Step {n} of 3", { n: number + 1 })}>{STEPS.map((name, index) => <i key={name} className={index === number ? "is-now" : index < number ? "is-past" : ""} />)}</div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step} className="core-nv-body" initial={reduced ? { opacity: 0 } : { opacity: 0, x: 36 }} animate={{ opacity: 1, x: 0, transition: { duration: SEC.move, ease: CURVE.out } }} exit={{ opacity: 0, transition: { duration: .12 } }}>
          {body}
          {(step === "bring" || step === "done") && <div className="core-nv-row">{buttons.map((button, index) => <button key={button.label} type="button" tabIndex={-1}
            className={`core-nv-btn${index === 0 ? " is-main" : ""}${focus === index ? " is-focus" : ""}${button.off ? " is-off" : ""}`} onClick={() => press(index)}>{t(button.label)}</button>)}</div>}
          <p className={`core-nv-line${line ? " is-wrong" : ""}`} role="status">{line ?? (busy && step !== "crossing" && step !== "sign-in" ? t(busy) : step === "bring" || step === "crossing" ? t("Nothing is deleted at Stremio. It stays as your way back.") : "")}</p>
        </motion.div>
      </AnimatePresence>
    </div>
    {typing && <TextPrompt key={typing} title={t(typing === "email" ? "Email" : "Password")} hint={typing === "password" ? t("Sent to Nuvio once. Core doesn't keep it.") : t("The one your Nuvio account has.")}
      initial={typing === "email" ? email : ""} masked={typing === "password"} maxLength={254} inputPriority={PRIORITY + 5} onDone={(value) => {
        if (value !== null) { if (typing === "email") setEmail(value); else { password.current = value; setTyped(value.length); } setAt(typing === "email" ? 1 : 2); }
        setTyping(null);
      }} />}
  </motion.div>, pagePopupHost());
}

/** M41Motion3: the films cross from Stremio to Nuvio, the ones at Stremio stay, and the count is the real one. */
function Crossing({ pictures, done, total, reduced }: { pictures: string[]; done: number; total: number; reduced: boolean }) {
  const row = useMemo(() => pictures, [pictures]);
  return <div className="core-nv-cross">
    <div className="core-nv-side"><b>{t("Stremio")}</b></div><div className="core-nv-side is-there"><b>{t("Nuvio")}</b></div>
    {!reduced && row.map((poster, index) => { const share = crossed(index, row.length, done, total || 1);
      return <span key={poster + index} style={{ "--i": index } as React.CSSProperties}><img src={poster} alt="" /><b className="is-copy" style={{ transform: `translateX(${share * 100}%)`, opacity: share > 0 ? 1 : 0 }}><img src={poster} alt="" /></b></span>; })}
    <div className="core-nv-number"><strong>{done.toLocaleString()}</strong><small>{total ? t("of {n}", { n: total.toLocaleString() }) : t("Counting")}</small></div>
  </div>;
}
