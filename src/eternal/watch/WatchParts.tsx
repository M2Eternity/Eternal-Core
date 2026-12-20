// Core 1.4.0 Streaming tab: the controls StreamingTab.tsx draws in Core's look (boards T14StreamHome, T14StreamBrowse,
// T14StreamTitle, T14StreamSearch). Each focusable element carries data-cinema-focus, so the tab's own navigation
// moves through them like Aster's buttons. Aster mode never draws these.
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AccountCard } from "../../components/AccountCard";
import { AsterIcon } from "../../components/AsterIcon";
import { DOWNLOAD } from "../../components/Glyph";
import { SettingsPopup } from "../../components/SettingsPopup";
import type { PanelRow } from "../../components/PanelList";
import type { PreferenceOption } from "../../components/PreferenceDropdown";
import { t } from "../../i18n";
import type { StreamInfo } from "../streams/streamInfo";
import "./watch.css";

/** A glass pill: the shared `.core-pill` (glass.css), one size down for filters. */
export function WatchPill({ id, label, count, active, focused, onFocusId, onSelect }: {
  id: string; label: string; count?: number; active: boolean; focused: boolean; onFocusId: (id: string) => void; onSelect: () => void;
}) {
  return <button type="button" className={"core-pill is-filter core-watch-pill" + (active ? " is-active" : "") + (focused ? " is-focused" : "")}
    data-cinema-focus={id} aria-pressed={active} onFocus={() => onFocusId(id)} onClick={onSelect}>
    <span>{label}</span>{count !== undefined && <span className="core-watch-count">{count}</span>}
  </button>;
}

/** A strip of pills; "|" draws the hairline between two groups. */
export function WatchFilterStrip({ label, children }: { label: string; children: ReactNode }) {
  return <div className="core-watch-filters" role="group" aria-label={label}>{children}</div>;
}
export const WatchHairline = () => <span className="core-watch-hairline" aria-hidden="true" />;

/** The heading over a grid: "Trending This Week · Films and series". */
export function WatchHeading({ title, note }: { title: string; note?: string }) {
  return <h2 className="core-watch-heading">{title}{note && <small>{note}</small>}</h2>;
}

/** Calls `onVisible` when the end of a grid comes near (the next page of a quick filter). */
export function WatchMore({ onVisible, root }: { onVisible?: () => void; root: React.RefObject<HTMLElement | null> }) {
  const marker = useRef<HTMLDivElement>(null);
  const call = useRef(onVisible);
  call.current = onVisible;
  useEffect(() => {
    if (!onVisible || !marker.current || !root.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) call.current?.();
    }, { root: root.current, rootMargin: "0px 0px 70% 0px" });
    observer.observe(marker.current);
    return () => observer.disconnect();
  }, [!!onVisible, root]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={marker} className="cinema-home-end" aria-hidden="true" />;
}

type Field = { id: string; label: string; value: string; options: readonly PreferenceOption[]; onSelect: (value: string) => void };
type Action = { id: string; label: string; detail?: string; danger?: boolean; run: () => void };
const FIELD_ICONS: Record<string, string> = { type: "video", catalog: "collection", genre: "search", sort: "collection" };

/** Options (☰): Aster's drop-downs for the page, then what can be done to the title in focus (Remove…). */
export function WatchOptions({ title, fields, folder, actions, onClose }: {
  title: string; fields: Field[]; folder?: { path?: string; label: string; onPick: () => void }; actions: Action[]; onClose: () => void;
}) {
  const rows: PanelRow[] = [
    ...actions.map((action): PanelRow => ({ id: "action:" + action.id, label: action.label, detail: action.detail,
      leading: <AsterIcon name={action.danger ? "trash" : "mark"} />, run: () => { onClose(); action.run(); } })),
    ...(folder ? [{ id: "folder", label: folder.label, detail: folder.path, leading: <AsterIcon name="collection" />, run: folder.onPick }] : []),
    ...fields.map((field): PanelRow => ({ id: field.id, label: field.label, leading: <AsterIcon name={FIELD_ICONS[field.id] ?? "collection"} />,
      choice: { value: field.value, options: field.options, onSelect: field.onSelect } })),
  ];
  return <SettingsPopup label={title} heading={title} rows={rows} onClose={onClose} className="cinema-filter-options core-watch-options" closeWithMenu />;
}

/** In Library on a title page asks before anything leaves the Library. */
export function WatchRemoveConfirm({ name, onRemove, onClose }: { name: string; onRemove: () => void; onClose: () => void }) {
  const host = document.querySelector(".app") ?? document.body;
  return createPortal(<AccountCard compact role="alertdialog" className="core-watch-confirm" title={t("Remove from Library?")}
    intro={t("{name} leaves your Library. Anything you've downloaded stays.", { name })} actionsInRow backLabel="Keep it"
    actions={[{ id: "remove", icon: "trash", label: t("Remove"), danger: true, run: () => { onClose(); onRemove(); } },
      { id: "keep", icon: "check", label: t("Keep it"), run: onClose }]} initialAction="keep" onClose={onClose} />, host);
}

// ---- Ways to Watch ------------------------------------------------------------------------------------

type SourceAction = { id: string; onClick: () => void; disabled?: boolean };
const STAR = <path d="m12 4 2.4 5 5.6.8-4 3.9 1 5.5-5-2.7-5 2.7 1-5.5-4-3.9 5.6-.8z" fill="currentColor" />;
const BOLT = <path d="M13 3 5 14h6l-1 7 8-11h-6z" />;
const CLOCK = <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>;
const Svg = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;

/** "4K · DV · Atmos": resolution, the best HDR it has, then Atmos or the channels. */
export function specLine(info: StreamInfo): string {
  const resolution = info.height === undefined ? undefined : info.height > 2160 ? "8K" : info.height >= 2160 ? "4K"
    : info.height >= 1440 ? "1440p" : info.height >= 1080 ? "1080p" : info.height >= 720 ? "720p" : "SD";
  const hdr = info.dolbyVision ? "DV" : info.hdr10Plus ? "HDR10+" : info.hdr10 ? "HDR10" : info.hlg ? "HLG" : undefined;
  const sound = info.atmos ? "Atmos" : info.channels === "2.0" ? t("Stereo") : info.channels === "1.0" ? t("Mono") : info.channels;
  return [resolution, hdr, sound].filter(Boolean).join(" · ");
}

const SPEED: Record<NonNullable<StreamInfo["speed"]>, string> = { fast: "Fast", pause: "May pause", slow: "Slow to start" };

/** One way to watch: the whole row plays (A), the round icon at its right downloads. */
export function CoreWayRow({ info, best, focusedAction, watch, download, onFocus }: {
  info: StreamInfo; best: boolean; focusedAction?: "watch" | "download"; watch: SourceAction; download?: SourceAction; onFocus: (id: string) => void;
}) {
  const spec = specLine(info) || info.provider || t("Watch");
  return <div className={"core-way" + (focusedAction === "watch" ? " is-focused" : "")} data-best={best || undefined}>
    <button type="button" className="core-way-main" data-cinema-focus={watch.id} disabled={watch.disabled}
      aria-label={[spec, best ? t("Best match") : "", info.size, info.provider].filter(Boolean).join(", ")}
      onFocus={() => onFocus(watch.id)} onClick={() => { onFocus(watch.id); watch.onClick(); }}>
      <span className="core-way-spec">{spec}{best && <span className="core-way-badge"><Svg>{STAR}</Svg>{t("Best Match")}</span>}</span>
      <span className="core-way-sub">
        {info.size && <span>{info.size}</span>}
        {info.speed && <span className="core-way-speed" data-speed={info.speed}><Svg>{info.speed === "fast" ? BOLT : CLOCK}</Svg>{t(SPEED[info.speed])}</span>}
        {info.provider && <span>{info.provider}</span>}
      </span>
      {focusedAction === "watch" && <span className="core-way-hint" aria-hidden="true">{t("Play")}</span>}
    </button>
    {download && <button type="button" className={"core-way-download" + (focusedAction === "download" ? " is-focused" : "")} data-cinema-focus={download.id}
      aria-label={t("Download")} disabled={download.disabled} onFocus={() => onFocus(download.id)} onClick={() => { onFocus(download.id); download.onClick(); }}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{DOWNLOAD}</svg>
    </button>}
  </div>;
}

/** Under a card: its name and one quiet line. */
export function WatchCaption({ title, line }: { title: string; line?: string }) {
  return <span className="core-watch-caption"><span className="core-watch-caption-title">{title}</span>{line && <small>{line}</small>}</span>;
}
