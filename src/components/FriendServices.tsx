// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import type { FriendService } from "../friendsModel";
import { t } from "../i18n";
import { useStore } from "../store";
import { onlySteamFriends } from "../widgetList";
import { AsterIcon } from "./AsterIcon";
import { Glyph } from "./Glyph";
import "./friend-services.css";

/* Which service's friends the Friends widget shows: one choice for the card and for the expanded widget, as the
   music widget keeps its source. */

type Entry = { id: FriendService; label: string };
const ALL: readonly Entry[] = [{ id: "discord", label: "Discord" }, { id: "steam", label: "Steam" }, { id: "xbox", label: "Xbox" }];
const storageKey = "aster.controlCenter.friendService";
function stored(): FriendService | undefined {
  try { return ALL.find(({ id }) => id === localStorage.getItem(storageKey))?.id; } catch { return undefined; }
}

let picked: FriendService | undefined;
const watchers = new Set<() => void>();
function watch(changed: () => void) {
  watchers.add(changed);
  return () => { watchers.delete(changed); };
}
function pick(next: FriendService) {
  if (picked === next) return;
  picked = next;
  watchers.forEach(changed => changed());
}

/** The services signed in, the one shown, and how to change it: kept for the next time. */
export function useFriendServices() {
  const discord = useStore(state => state.accounts?.discordLinked === true);
  const steam = useStore(state => !!state.accounts?.steam?.connected);
  const xbox = useStore(state => !!state.accounts?.xboxGamertag?.trim());
  const steamFirst = useStore(state => onlySteamFriends(state.settings?.aster?.widgets));
  const chosen = useSyncExternalStore(watch, () => picked) ?? stored() ?? (steamFirst ? "steam" : undefined);
  // Whoever kept only Steam's widget finds Steam in the one that replaced it, also once the old list is gone.
  useLayoutEffect(() => {
    if (!steamFirst || stored()) return;
    try { localStorage.setItem(storageKey, "steam"); } catch { /* as below */ }
  }, [steamFirst]);
  const services = ALL.filter(({ id }) => ({ discord, steam, xbox })[id]);
  const service: FriendService = services.find(({ id }) => id === chosen)?.id ?? services[0]?.id ?? "discord";
  const choose = (next: FriendService) => {
    pick(next);
    try { localStorage.setItem(storageKey, next); } catch { /* full or unavailable: this session only */ }
  };
  return { services, service, choose };
}

/** A call that starts brings its service forward, once: whoever then looks at another one stays there. `call` tells one
 *  call from the next, so a line that drops and comes back is still the same one. `null`: no call; `undefined`: not known. */
const followed: Partial<Record<FriendService, string>> = {};
export function useFollowedCall(service: FriendService, call: string | null | undefined) {
  useLayoutEffect(() => {
    if (call === undefined) return;
    const before = followed[service];
    if (!call) { delete followed[service]; return; }
    followed[service] = call;
    if (!before || (before !== call && before !== UNNAMED_CALL && call !== UNNAMED_CALL)) pick(service);
  }, [service, call]);
}
/** A call known only to be there, without its channel. */
export const UNNAMED_CALL = "call";

/** Another service fades in where the previous one was. `refocus`: the pad was on something that is gone with it, the
 *  icon of a service just signed out included. `count`: how many services there are. */
export function useServiceChange(icons: RefObject<HTMLElement | null>, service: FriendService, count: number, refocus = false) {
  const shown = useRef(service);
  const counted = useRef(count);
  // With one service left there are no icons: the card is the one they were in.
  const card = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const frame = icons.current?.closest<HTMLElement>("[data-widget], .cc-widget-page") ?? card.current;
    card.current = frame;
    const changed = shown.current !== service;
    if (!changed && counted.current === count) return;
    shown.current = service;
    counted.current = count;
    const view = frame?.isConnected && frame.ownerDocument.defaultView;
    if (!frame || !view) return;
    const body = frame.matches(".cc-widget-page") ? frame : frame.querySelector(".cc-discord-preview, .sf-mini");
    if (changed && !view.matchMedia("(prefers-reduced-motion: reduce)").matches) body?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
    const active = frame.ownerDocument.activeElement;
    if (!refocus || (active && active !== frame && active !== frame.ownerDocument.body)) return;
    const controls = Array.from(frame.querySelectorAll<HTMLElement>("button[data-cc-widget-control]:not(:disabled)"))
      .filter(control => !control.dataset.ccWidgetControl!.startsWith("source-"));
    (controls.find(control => control.getAttribute("aria-current") === "true") ?? controls[0] ?? frame).focus({ preventScroll: true });
  }, [service, count]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** `page`: in the expanded widget only the triggers and the mouse reach them, so the triggers are drawn beside them. */
export function FriendServiceIcons({ host, services, service, choose, open, page = false }: { host?: RefObject<HTMLDivElement | null>;
  services: readonly Entry[]; service: FriendService; choose: (service: FriendService) => void;
  /** What the icon of the service already shown does: with nobody online it is the only control of the card. */
  open?: () => void; page?: boolean }) {
  return <div ref={host} className={"cc-friend-sources" + (page ? " is-page" : "")} role="group" aria-label={t("Friends")}>
    {page && <Glyph b="lt" size={.9} />}
    {services.map(({ id, label }) => <button key={id} type="button" className="cc-friend-source" aria-pressed={service === id} aria-label={label}
      data-cc-widget-control={page ? undefined : "source-" + id} tabIndex={page ? -1 : undefined}
      onMouseDown={page ? event => event.preventDefault() : undefined} onClick={() => id === service && open ? open() : choose(id)}>
      <AsterIcon name={id} />
    </button>)}
    {page && <Glyph b="rt" size={.9} />}
  </div>;
}
