// The Core logo at the top left (Orbit's start), in the place of Aster's «a». Pressing it, or R3, opens the
// Activities panel (CoreActivities.tsx). It lives as the orb: Rest breathing when idle, the small Confirm
// flare (mood 10) for a new notice, the larger Success flare (mood 8) only when a download or update
// finishes. No count on it (Vonn, 19 Dec: Core's Notifications widget shows it). Reduced motion: stills.
import { useEffect, useRef, useState, type RefObject } from "react";
import { create } from "zustand";
import { useActivityRows } from "../../activityRows";
import { t } from "../../i18n";
import { useNotifications, type Notice } from "../../notifications";
import { CoreOrb, type CoreMood } from "./CoreOrb";

/** Presses of the logo, handed to the panel (which decides whether it can open). */
export const useCoreActivitiesToggle = create(() => ({ presses: 0 }));
export const pressCoreLogo = () => useCoreActivitiesToggle.setState((state) => ({ presses: state.presses + 1 }));

const FRESH_MS = 15_000;
const finished = (notice: Notice) => (notice.category === "installs" || notice.category === "stremio") && notice.tone === "good";

function useLogoMood(): { mood: CoreMood; key: number } {
  const [flare, setFlare] = useState<{ mood: CoreMood; key: number }>({ mood: "rest", key: 0 });
  const fire = (mood: CoreMood) => setFlare((current) => ({ mood, key: current.key + 1 }));
  // A notice that's new now (banner or history): Confirm; a download or update done: Success.
  useEffect(() => {
    const seen = new Set<string>();
    const state = useNotifications.getState();
    state.history.forEach((notice) => seen.add(notice.id));
    state.banners.forEach((notice) => seen.add(notice.id));
    return useNotifications.subscribe((next) => {
      const fresh = [...next.banners, ...next.history].filter((notice) => !seen.has(notice.id));
      fresh.forEach((notice) => seen.add(notice.id));
      const recent = fresh.filter((notice) => Date.now() - notice.at < FRESH_MS && notice.id !== "volume" && !notice.media?.controller);
      if (!recent.length) return;
      fire(recent.some(finished) ? "success" : "confirm");
    });
  }, []);
  // A transfer that leaves the list at its end (no notice for it, e.g. RomM): Success.
  const rows = useActivityRows();
  const last = useRef(rows);
  useEffect(() => {
    const now = new Set(rows.map((row) => row.id));
    const done = last.current.some((row) => !now.has(row.id) && row.state !== "stopping" && row.progress
      && row.progress.total > 0 && row.progress.done / row.progress.total >= .98);
    last.current = rows;
    if (done) fire("success");
  }, [rows]);
  return flare;
}

export function CoreBrandButton({ buttonRef, disabled, expanded }: {
  buttonRef: RefObject<HTMLButtonElement | null>; disabled: boolean; expanded?: boolean;
}) {
  const { mood, key } = useLogoMood();
  return <button ref={buttonRef} className="aster-brand core-brand" type="button" onClick={pressCoreLogo} disabled={disabled}
    aria-label={t("Activities")} aria-expanded={expanded} data-guide-target="navigation-brand">
    <span className="accented-aster-logo aster-brand-icon" aria-hidden="true">
      <span className="accented-aster-logo-head"><CoreOrb key={key} mood={mood} className="aster-eye" /></span>
    </span>
  </button>;
}
