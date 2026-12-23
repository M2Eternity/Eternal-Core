// One controller scheme on every page outside a game (Core 2.0.0, Vonn's 1.4.0 tour and board T15Controls; Core 2.3.0, his
// rules of 22 Dec and board T22ControlMap, the meanings in map.ts):
//   L3 Orbit · hold L3 Home           R3 Activities · hold R3 the Activities page
//   Y search (one search, this screen's own results first) · hold Y talk to Jarvis, on every screen and page
//   View (Select) only the shortcut key: View + a button is a shortcut (shortcuts.ts); no hold View for Settings
//   L2/R2 the top or bottom of a long list (where the screen has no use of its own for them)
//   Home twice: the game and the last Core screen (home.ts)
// A, B, X, Menu, the sticks and L1/R1 stay with each screen (the Control Center's hold A, Start and hold Y are in
// controlCenter/controls.tsx and extended.tsx). Mounted once by App.tsx; it takes only the buttons above and lets every
// other press through. Aster mode keeps Aster's own R3 (its Activities panel handles it).
// Core 2.5.0 (his rule, 22 Dec: "Orbit and activities should be openable from ALL pages"): L3 and R3 no longer come through
// a layer here, which any screen ranked above could swallow. input.ts hands them to ./shellButtons.ts before every screen;
// this component gives it App's navigation (installShellButtons).
import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { coreFastNavigation, coreLeadStep, Layer, topPriority, useInput } from "../../input";
import { sound } from "../../sound";
import { useStore } from "../../store";
import { coreTopHintLabel } from "../../components/Hints";
import { useCoreMarks } from "../shell/marks";
import { openActivitiesPage } from "../activities/open";
import { pressOrHold } from "./hold";
import { installShellButtons } from "./shellButtons";
import { registerShell, watchShortcuts } from "./shortcuts";
import { searchFirstFor, toggleActivities, useCoreShell } from "./state";
import { setShellMeaning } from "./useMeanings";
import { startTalking, VoicePanel } from "./VoicePanel";

type Section = "home" | "settings";

const MAX_STEPS = 400;
const MAX_JUMP_MS = 450;

/** What's focused now, roughly: enough to tell when a move changed nothing. */
function focusSignature() {
  const focused = [...document.querySelectorAll(".is-focused, [data-focused='true'], [aria-selected='true']")];
  return [document.activeElement, ...focused].map((el) => {
    if (!el || el === document.body) return "";
    const box = el.getBoundingClientRect();
    return `${el.tagName}:${Math.round(box.top)}:${Math.round(box.left)}`;
  }).join("|");
}

/** L2/R2: as if the D-pad were held to the end of the list, instantly. False when the screen didn't move at all. */
function jumpToEnd(direction: "up" | "down") {
  const started = performance.now();
  let steps = 0;
  coreFastNavigation(true);
  try {
    let before = focusSignature();
    for (let i = 0; i < MAX_STEPS && performance.now() - started < MAX_JUMP_MS; i++) {
      let result: ReturnType<typeof coreLeadStep> = false;
      flushSync(() => { result = coreLeadStep(direction); });
      if (result === false || result === "edge") break;
      const after = focusSignature();
      if (after === before) break;
      before = after;
      steps++;
    }
  } finally { coreFastNavigation(false); }
  return steps > 0;
}

/** Core's search, with the screen's own results first (2.3.0: one search everywhere). */
export function openCoreSearch(view: string) {
  if (useStore.getState().overlay) return;
  useCoreShell.setState({ searchFirst: searchFirstFor(view) });
  useStore.setState({ overlay: "search" });
}

export function CoreControls({ available, booting, fullScreenVideo, dashboard, orbitAvailable, view, shellShortcuts, navigationOpen,
  navigationClosing, openNavigation, closeNavigation, goTo }: {
  /** Core can take the shell's buttons: loaded, past setup and the welcome, nothing launching, no text being typed. Since
   *  2.5.0 also over the Control Center, the window manager, a dialog or a call. */
  available: boolean;
  /** 2.5.0: boot, setup, the update screen, the welcome, a launch (his exception: L3 and R3 stay with them). */
  booting: boolean;
  /** 2.5.0: Aster's full-screen cinema player is up (his exception). */
  fullScreenVideo: boolean;
  /** 2.5.0: the window manager (hold Home) is open. */
  dashboard: boolean;
  /** 2.5.0: Orbit can open now (App's openNavigation answers to the same). */
  orbitAvailable: boolean;
  view: string;
  /** The tab itself is in front (no page, menu or overlay over it). Since 2.3.0 Y and hold Y work on pages too. */
  shellShortcuts: boolean;
  navigationOpen: boolean;
  navigationClosing: boolean;
  openNavigation: () => void;
  closeNavigation: () => void;
  goTo: (section: Section) => void;
}) {
  const core = useCoreMarks();
  const latest = useRef({ goTo, openNavigation, closeNavigation, navigationOpen, view, available, shellShortcuts, booting, fullScreenVideo,
    dashboard, orbitAvailable, core });
  latest.current = { goTo, openNavigation, closeNavigation, navigationOpen, view, available, shellShortcuts, booting, fullScreenVideo,
    dashboard, orbitAvailable, core };

  useEffect(() => {
    useCoreShell.setState({ ready: true, available, navigationBusy: navigationOpen || navigationClosing });
  }, [available, navigationOpen, navigationClosing]);

  // 2.3.0: what the shell's actions do, for stand-ins (small pads' View, View + ↑) and shortcuts (shortcuts.ts).
  useEffect(() => {
    const ready = () => latest.current.available;
    const orbit = () => { if (!ready()) return; if (latest.current.navigationOpen) latest.current.closeNavigation(); else latest.current.openNavigation(); };
    const home = () => { if (ready()) latest.current.goTo("home"); };
    const activities = () => { if (!ready() || !core) return; if (latest.current.navigationOpen) latest.current.closeNavigation(); toggleActivities(); };
    const activitiesPage = () => { if (!ready() || !core) return; if (latest.current.navigationOpen) latest.current.closeNavigation(); openActivitiesPage(); };
    registerShell({ orbit, home, activities, activitiesPage, jarvis: startTalking, search: () => openCoreSearch(latest.current.view),
      settings: () => { if (ready()) latest.current.goTo("settings"); } });
    setShellMeaning("jarvis", () => { startTalking(); });
    watchShortcuts();
  }, [core]);

  // 2.5.0: L3 and R3 from every screen (./shellButtons.ts, ahead of every layer in input.ts).
  useEffect(() => {
    const now = () => latest.current;
    installShellButtons({
      l3: {
        tap: () => {
          if (now().navigationOpen) { now().closeNavigation(); return true; }
          if (!now().available || !now().orbitAvailable) return false;
          now().openNavigation();
          return true;
        },
        hold: () => latest.current.goTo("home"),
      },
      r3: {
        tap: () => {
          if (!now().available || !now().core) return false;
          if (now().navigationOpen) now().closeNavigation();
          toggleActivities();
          return true;
        },
        hold: () => { if (!now().available || !now().core) return; if (now().navigationOpen) now().closeNavigation(); openActivitiesPage(); },
      },
      booting: () => now().booting,
      fullScreenVideo: () => now().fullScreenVideo,
      dashboard: () => now().dashboard,
      orbitOpen: () => now().navigationOpen,
      ready: () => now().available,
      where: () => now().view,
    });
    return () => installShellButtons(undefined);
  }, []);

  useInput((action, repeat, _phase, origin) => {
    if (action !== "y" && action !== "search") return false;
    if (repeat) return false;
    // Every tab and page and Orbit (2.3.0), but not over a menu, a sheet or a dialog, which keep their own buttons.
    // Aster mode keeps Aster's own Y (App.tsx).
    const state = useStore.getState();
    if (!core || state.overlay || !navigationOpen && topPriority() >= Layer.overlay) return false;
    // A screen that still gives Y a job of its own (Install on a RomM game) keeps it until its slice moves it to X.
    const said = coreTopHintLabel("y");
    if (said && !/search|jarvis/i.test(said)) return false;
    pressOrHold(action, origin, {
      tap: () => { if (latest.current.navigationOpen) latest.current.closeNavigation(); openCoreSearch(latest.current.view); },
      hold: () => { if (latest.current.navigationOpen) latest.current.closeNavigation(); if (action === "y") startTalking(); },
    });
    return "silent";
  }, Layer.update - 3, available, undefined, undefined, true);

  // L2/R2, last of all: only a screen that has no use of its own for them gets here.
  useInput((action, repeat) => {
    if (action !== "lt" && action !== "rt") return false;
    if (view === "home") return false; // Home's rail and hero aren't a list
    if (repeat) return "silent";
    if (!jumpToEnd(action === "lt" ? "up" : "down")) return false;
    sound.move();
    return "silent";
  }, Layer.base + 1, available, undefined, undefined, true);

  return <VoicePanel />;
}
