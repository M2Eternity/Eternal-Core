// Core 4.1.0 (drawing 113, M41Remote; motion M41Motion3 "A press on the remote"): Core Control › Your remote. Every button of his
// Sofabaton X2 and its small button, with what it does in Core. A press on the remote lights the button on the drawing at once
// and the page goes to it. A changes a line; X: the screen it works on, pair again, forget. Before it's paired: a QR code for the
// list of addresses, and the wait for the first press. No remote of anyone's is shown: the drawing is our own plain one.
import { AnimatePresence, motion } from "motion/react";
import qrcode from "qrcode-generator";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { pagePopupHost } from "../../surface";
import { meaningOf } from "../controls/map";
import { useHomeHub, refreshHub } from "../jarvis/homeHub";
import { CURVE, SEC } from "../look/motion";
import { setEternal, useEternal } from "../settings";
import { useReducedMotionSetting } from "../shell/marks";
import { Starfield } from "../Starfield";
import { OptionsSheet, SHEET_ICONS, sheetIcon, type SheetRow } from "../ui/OptionsSheet";
import { watchRemote } from "./actions";
import { actionLabel, choiceOf, firstScene, groupOf, GROUPS, groupWords, mayRun, type RemoteSlot } from "./remoteRules";
import { closeRemotePage, forgetRemote, pairRemote, refreshRemote, stopPairing, useRemote } from "./state";
import "./remote.css";

/** CoreViews mounts it once: the listener's events, and the page while it's open. */
export function RemoteLayer() {
  const open = useRemote((state) => state.open);
  useEffect(() => { watchRemote(); }, []);
  return <AnimatePresence>{open && <RemotePage key="remote" />}</AnimatePresence>;
}

const ROUND: [string, number, number, string][] = [
  ["back", 70, 500, "M9 7l-5 5 5 5M4 12h10a6 6 0 0 1 6 6"], ["home", 150, 500, "M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-5h4v5"], ["menu", 230, 500, "M5 7h14M5 12h9M5 17h5"],
  ["previous", 70, 800, "M19 6l-8 6 8 6zM9 6v12"], ["play", 150, 800, "M9 6v12M15 6v12"], ["next", 230, 800, "M5 6l8 6-8 6zM15 6v12"],
];
const ARROWS: [string, number, number, number][] = [["right", 234, 326, 0], ["left", 66, 326, 180], ["down", 150, 410, 90], ["up", 150, 242, -90]];

/** Our own plain drawing of it. `lit`: the button pressed or the group shown. */
function RemoteDrawing({ lit, group }: { lit: string | null; group: string }) {
  const on = (button: string) => lit === button || !lit && groupOf(button)?.id === group ? "is-lit" : "";
  return <svg className="core-remote-drawing" viewBox="0 0 300 900" aria-hidden="true">
    <defs><linearGradient id="core-remote-body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1d2025" /><stop offset="1" stopColor="#111317" /></linearGradient></defs>
    <rect x="1.5" y="1.5" width="297" height="897" rx="69" fill="url(#core-remote-body)" stroke="rgb(255 255 255 / .14)" strokeWidth="3" />
    <g className={group === "touch" ? "is-lit" : ""}><rect x="36" y="40" width="228" height="120" rx="26" className="core-remote-screen" /><text x="150" y="98" fontSize="38" fontWeight="700">Core</text>
      <text x="150" y="132" fontSize="17" fontWeight="600" className="is-quiet">{t("Shortcuts")}</text></g>
    <circle cx="150" cy="326" r="113" className="core-remote-ring" />
    {ARROWS.map(([id, x, y, turn]) => <g key={id} className={on(id)}><circle cx={x} cy={y} r="26" className="core-remote-dot" /><path d="m-3-6 6 6-6 6" transform={`translate(${x} ${y}) rotate(${turn}) scale(1.34)`} className="core-remote-line" strokeWidth="2.6" /></g>)}
    <g className={on("ok")}><circle cx="150" cy="326" r="53" className="core-remote-key" /><text x="150" y="339" fontSize="35" fontWeight="700">OK</text></g>
    {ROUND.map(([id, x, y, d]) => <g key={id} className={on(id)}><circle cx={x} cy={y} r="31" className="core-remote-key" /><path d={d} transform={`translate(${x - 16} ${y - 16}) scale(1.333)`} className="core-remote-line" /></g>)}
    {([["vol", "volup", "voldown", "Vol", 50], ["ch", "chup", "chdown", "Ch", 174]] as const).map(([id, up, down, word, x]) =>
      <g key={id} className={on(up) || on(down) || (id === "vol" ? on("mute") : "")}><rect x={x} y="566" width="76" height="170" rx="38" className="core-remote-key" />
        <text x={x + 38} y="609" fontSize="34">+</text><text x={x + 38} y="658" fontSize="20" className="is-quiet">{word}</text><text x={x + 38} y="713" fontSize="34">−</text></g>)}
  </svg>;
}

function SmallButton({ lit }: { lit: boolean }) {
  return <svg className="core-remote-small" viewBox="0 0 200 200" aria-hidden="true"><g className={lit ? "is-lit" : ""}><rect x="2" y="2" width="196" height="196" rx="46" className="core-remote-key" /><circle cx="100" cy="100" r="42" className="core-remote-loop" /></g></svg>;
}

function Code({ url }: { url: string }) {
  const { n, d } = useMemo(() => {
    const code = qrcode(0, "M");
    code.addData(url); code.make();
    const n = code.getModuleCount();
    let d = "";
    for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) if (code.isDark(row, col)) d += `M${col} ${row}h1v1h-1z`;
    return { n, d };
  }, [url]);
  return <div className="core-remote-code" role="img" aria-label={t("A code for your phone's camera")}><svg viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" aria-hidden="true"><path d={d} /></svg></div>;
}

const LINE = { screen: "M3 5h18v11H3zM9 20h6M12 16v4", pad: "M7 8h10a4 4 0 0 1 4 4.5c-.3 3-1.3 5.5-3 5.5-1.5 0-2-2-3.5-2h-5C8 16 7.5 18 6 18c-1.7 0-2.7-2.5-3-5.5A4 4 0 0 1 7 8z" };

function RemotePage() {
  const state = useRemote((all) => all.state);
  const last = useRemote((all) => all.last);
  const screen = useRemote((all) => all.screen);
  const chosen = useEternal("remoteButtons");
  const hub = useHomeHub((all) => all.hub);
  const reduced = useReducedMotionSetting();
  const [groupId, setGroupId] = useState("channel");
  const [focus, setFocus] = useState(0);
  const [pick, setPick] = useState<RemoteSlot | null>(null);
  const [menu, setMenu] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const group = GROUPS.find((one) => one.id === groupId)!;
  const others = GROUPS.filter((one) => one.id !== groupId);
  const phase = state?.phase ?? "off";
  const ready = phase === "ready";
  const things = hub?.entities.filter(mayRun) ?? [];
  const sceneName = (action: string) => action === "scene:auto" ? firstScene(things)?.name ?? t("Play and pause") : things.find((one) => one.id === action.slice(6))?.name ?? t("Something at home");
  const words = (action: string) => action.startsWith("scene:") ? sceneName(action) : t(actionLabel(action));

  useEffect(() => { void refreshRemote(); void refreshHub(); return () => { if (useRemote.getState().state?.phase === "waiting") void stopPairing(); }; }, []);
  // A press on the remote: its group comes up, unless it is one that moves this page.
  useEffect(() => {
    if (!last) return;
    setNow(Date.now());
    const timer = window.setTimeout(() => setNow(Date.now()), 4000);
    const pressed = groupOf(last.button);
    if (last.kind !== "paired" && pressed && pressed.id !== "arrows" && pressed.id !== "back") { setGroupId(pressed.id); setFocus(Math.max(0, pressed.slots.findIndex((slot) => slot.id === last.button))); }
    return () => window.clearTimeout(timer);
  }, [last]);
  const fresh = !!last && now - last.at < 4000;
  const justPressed = fresh && groupOf(last!.button)?.id === groupId;
  const lit = fresh && last!.kind !== "paired" ? last!.button : null;

  const slots = group.slots, wide = slots.length > 3;
  const total = slots.length + others.length;
  const at = Math.min(focus, total - 1);
  const move = (way: "up" | "down" | "left" | "right"): boolean => {
    let next = at;
    if (at < slots.length) {
      const per = wide ? 2 : 1;
      if (way === "left" || way === "right") { if (per === 1 || (way === "left") === (at % 2 === 0)) return false; next = at + (way === "left" ? -1 : 1); if (next >= slots.length) return false; }
      else { next = at + (way === "up" ? -per : per); if (next >= slots.length) next = slots.length + (wide ? at % 2 : 0); }
    } else {
      const cell = at - slots.length;
      if (way === "left" || way === "right") { if ((way === "left") === (cell % 2 === 0)) return false; next = at + (way === "left" ? -1 : 1); }
      else next = way === "down" ? at + 2 : cell < 2 ? slots.length - 1 : at - 2;
    }
    if (next < 0 || next >= total) return false;
    setFocus(next);
    return true;
  };

  useInput((action) => {
    const meaning = meaningOf(action, "tap", "item");
    if (meaning === "back") { if (phase === "waiting") void stopPairing(); else closeRemotePage(); return; }
    if (meaning === "options") { if (ready) setMenu(true); return "silent"; }
    if (!ready) { if (meaning === "select") void pairRemote(); return "silent"; }
    if (action === "up" || action === "down" || action === "left" || action === "right") return move(action) ? undefined : "edge";
    if (meaning === "select") {
      if (at < slots.length) { if (slots[at].choices.length > 1) setPick(slots[at]); }
      else { setGroupId(others[at - slots.length].id); setFocus(0); }
      return;
    }
    return "silent";
  }, Layer.modal + 1, !pick && !menu);

  const choose = (slot: RemoteSlot, id: string) => { void setEternal({ remoteButtons: { ...chosen, [slot.id]: id } }); };
  const pickRows: SheetRow[] = !pick ? [] : [...pick.choices, ...(pick.home ? things.map((thing) => `scene:${thing.id}`) : [])].map((id) => ({
    id, label: id === "scene:auto" ? (firstScene(things) ? t("Your movie lights") : t("A scene at home")) : words(id), sub: id === "scene:auto" ? sceneName(id) : undefined,
    chosen: choiceOf(pick.id, chosen) === id, run: () => choose(pick, id) }));
  const menuRows: SheetRow[] = [
    { id: "screen", icon: sheetIcon(<><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>), label: t("It works on"), sub: t("Home twice swaps it, like a controller"), value: screen === "tv" ? t("TV") : t("Monitor"), run: () => { useRemote.setState({ screen: screen === "tv" ? "monitor" : "tv" }); return "stay"; } },
    { id: "pair", icon: SHEET_ICONS.refresh, label: t("Pair it again"), sub: t("The addresses in its app stay the same"), run: () => void pairRemote() },
    { id: "forget", icon: SHEET_ICONS.trash, label: t("Forget this remote"), sub: t("Core stops listening. Its addresses stop working for good"), danger: true, run: () => void forgetRemote() },
  ];

  return createPortal(<motion.div className={`core-remote${reduced ? " is-still" : ""}`} role="dialog" aria-label={t("Your remote")}
    initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: SEC.base, ease: CURVE.out }}>
    <Starfield density="sparse" backdrop="#000000" className="core-remote-sky" paused={reduced} />
    <header className="core-remote-head"><span>{t("Core Control")}</span><h1>{t("Your remote")}</h1></header>
    <div className="core-remote-left">
      {ready && groupId === "small" ? <SmallButton lit={!!lit} /> : <RemoteDrawing lit={lit} group={ready ? groupId : ""} />}
    </div>
    {!ready ? <section className="core-remote-setup">
      <h2>{t("Set up once, in two steps")}</h2>
      <p>{t("Core listens to this one remote only, at home only.")}</p>
      {phase === "waiting" && state?.list ? <div className="core-remote-steps">
        <Code url={state.list} />
        <ol>
          <li><b>{t("1. Scan this with your phone")}</b><span>{t("It opens the list for the remote's app.")}</span></li>
          <li><b>{t("2. Press OK on the remote")}</b><span className="is-waiting">{t("Waiting for the first press…")}</span></li>
        </ol>
      </div> : <button type="button" tabIndex={-1} className="core-remote-go is-focused" onClick={() => void pairRemote()}>{t("Pair the remote")}</button>}
      <ul className="core-remote-notes">
        {state?.trouble === "network" && <li className="is-warn">{t("This PC isn't on a home network right now.")}</li>}
        {state?.trouble === "port" && <li className="is-warn">{t("Another program on this PC uses Core's place on the network (41610).")}</li>}
        {state?.blocked && <li className="is-warn">{t("Windows' firewall keeps Core closed to your home network. Settings › Video › TV opens the right page in Windows.")}</li>}
        <li>{t("Windows may ask once if Core may use your home network. Choose Allow, for private networks.")}</li>
        {state?.address && <li>{t("In your router, keep this PC on the same address: {address}", { address: state.address })}</li>}
        <li>{t("A sleeping PC can't hear it. Waking goes through Home Assistant.")}</li>
      </ul>
    </section> : <section className="core-remote-main">
      <p className="core-remote-say">{t("Press a button on the remote to jump to it.")}</p>
      <motion.div key={groupId} className="core-remote-group" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: reduced ? SEC.fast : 0.18, ease: CURVE.std }}>
        <h2>{t(group.label)}</h2>
        <span className={`core-remote-just${justPressed ? " is-on" : ""}`}>{t("You just pressed this one")}</span>
        <div className={`core-remote-slots${wide ? " is-wide" : ""}`}>
          {slots.map((slot, index) => <div key={slot.id} className={`core-remote-row${at === index ? " is-focused" : ""}`}>
            <b>{slot.id.startsWith("touch") ? t("Shortcut {n}", { n: index + 1 }) : t(slot.label)}</b>
            <span>{words(choiceOf(slot.id, chosen))}</span>
            {slot.choices.length > 1 ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg> : <i />}
          </div>)}
        </div>
      </motion.div>
      <h3>{t("All of its buttons")}</h3>
      <div className="core-remote-grid">
        {others.map((one, index) => <div key={one.id} className={`core-remote-cell${at === slots.length + index ? " is-focused" : ""}`}>
          <b>{t(one.label)}</b><span>{groupWords(one, chosen, t, sceneName)}</span>
        </div>)}
      </div>
      <div className="core-remote-limits">
        <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d={LINE.screen} /></svg>{screen === "tv" ? t("It works on the TV. Home twice swaps it") : t("It works on the monitor. Home twice swaps it")}</span>
        <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d={LINE.pad} /></svg>{t("While a game runs: music, volume and the small button only")}</span>
        {state?.stranger && <span className="is-warn">{t("A press came from a new address. If that's your remote, pair it again with X")}</span>}
        {state?.trouble && <span className="is-warn">{t("Core can't hear it right now")}</span>}
      </div>
    </section>}
    <OptionsSheet open={!!pick} title={pick ? t(group.label) : ""} context={pick ? t(pick.label) : undefined} initialId={pick ? choiceOf(pick.id, chosen) : undefined}
      note={pick?.home ? t("Never a lock, the garage or the alarm.") : undefined} sections={[{ rows: pickRows }]} onClose={() => setPick(null)} priority={Layer.modal + 6} />
    <OptionsSheet open={menu} title={t("Your remote")} sections={[{ rows: menuRows }]} onClose={() => setMenu(false)} priority={Layer.modal + 6} />
  </motion.div>, pagePopupHost());
}
