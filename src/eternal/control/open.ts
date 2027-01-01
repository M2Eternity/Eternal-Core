// Core Control's full page opens over whatever tab is showing: from the Control Center widget (Start), the game
// page's Controller tile (A, Changes apply to: this game only), Settings › Controllers, or the route "control".
import { create } from "zustand";
import { api } from "../../api";
import { useStore } from "../../store";

/** Core 4.1.0 (board M41Menu): Core Control opens on its menu ("menu", your controllers and the rows of each); every other page
 *  is opened from it, and B goes back the way he came. */
export type ControlView = "menu" | "buttons" | "menus" | "motion" | "sees" | "copy" | "hear" | "new";

export type ControlPageOptions = {
  /** 4.1.0: which page. Not given: the menu, or the buttons of the game it was opened for. */
  view?: ControlView;
  /** 4.1.0: the control the buttons page opens on ("m3:gyro"), and the kind of a controller that is off. */
  control?: string;
  kind?: import("./api").Kind;
  /** The controller to show (its key), else P1. */
  pad?: string | null;
  /** The game the page is about (Changes apply to: this game only), if any. */
  game?: { id: string; name: string } | null;
  /** Open straight on the tester. */
  tester?: boolean;
  /** Core 2.5.0: where it was opened from ("game page", "Control Center", "settings", ...), for the log and the look (over a
   *  game's page it draws on a dimmed copy of it). Worked out when not given. */
  from?: string;
  /** 4.1.0: what B out of Core Control goes back to, when that isn't simply the page under it (a game's settings). */
  after?: () => void;
};

/** Where the page is being opened from, as the log says it. */
export function openedFrom(options: ControlPageOptions, state: { detailsId: string | null; overlay: unknown; view: string }): string {
  if (options.from) return options.from;
  if (options.game || state.detailsId) return "game page";
  if (state.overlay === "menu") return "Control Center";
  return options.tester ? `${state.view} (tester)` : state.view;
}

export const useControlPage = create<{ open: boolean; options: ControlPageOptions; back: ControlPageOptions[] }>(() => ({ open: false, options: {}, back: [] }));
/** Pure: the page an opening lands on. */
export const viewOf = (options: ControlPageOptions): ControlView => options.view ?? (options.tester || options.game ? "buttons" : "menu");

/** The controller the Control Center widget shows, so hold Start opens the full page on it (2.1.0). Kept for a few
 *  seconds after the widget goes, since the Control Center closes before the page opens. */
let widgetPad: { key: string; at: number } | null = null;
const WIDGET_PAD_MS = 5000;
export function rememberWidgetPad(key: string | null) { widgetPad = key ? { key, at: Date.now() } : widgetPad && { ...widgetPad, at: Date.now() }; }

export function openControlPage(options: ControlPageOptions = {}) {
  const recent = widgetPad && Date.now() - widgetPad.at < WIDGET_PAD_MS ? widgetPad.key : null;
  const from = openedFrom(options, useStore.getState());
  api.log("info", `[core:control] page opened from ${from}`);
  useStore.setState({ overlay: null });
  const chosen = { ...options, from };
  useControlPage.setState({ open: true, back: [], options: options.pad === undefined && recent ? { ...chosen, pad: recent } : chosen });
}

/** 4.1.0: another of Core Control's pages over this one; `here`: what this one should open on again ({ pad } it was on). */
export function goControl(view: ControlView, to: Omit<ControlPageOptions, "view"> = {}, here: Partial<ControlPageOptions> = {}) {
  useControlPage.setState((state) => ({ options: { from: state.options.from, game: state.options.game, ...to, view }, back: [...state.back, { ...state.options, ...here, tester: false }] }));
}

/** B on a page: the page it was opened from, or out of Core Control. */
export function closeControlPage() {
  const { back, options } = useControlPage.getState();
  if (back.length) useControlPage.setState({ options: back[back.length - 1], back: back.slice(0, -1) });
  else { useControlPage.setState({ open: false }); options.after?.(); }
}

/** Main window only: the route "control" asked for by name (src/eternal/routes.ts). */
export function watchControlRoute() {
  window.addEventListener("core:open-route", (event) => {
    const route = (event as CustomEvent<{ route?: string }>).detail?.route;
    if (route !== "control" && route !== "control-tester") return;
    event.preventDefault();
    openControlPage({ tester: route === "control-tester" });
  });
}
