// Shared pieces of the Music tab (Core 1.4.0): focus keys, tiles, rows, shelves and the source badge.
// Every focusable thing carries data-cm="<key>"; CoreMusic.tsx moves between them with the D-pad and A clicks.
import { createContext, useContext, type MouseEvent, type ReactNode } from "react";
import { AsterIcon } from "../../components/AsterIcon";
import { Img } from "../../components/Img";
import { t } from "../../i18n";
import { musicTimeLabel } from "../../musicPlayer";
import type { MusicRef, MusicSource } from "./state";

/** `pins`: what X pins to Speed dial, by focus key (filled as tiles and rows render). */
export const FocusContext = createContext<{ focused: string; focus: (key: string) => void; pins: Map<string, MusicRef> }>({ focused: "", focus: () => {}, pins: new Map() });
export const useMusicFocus = () => useContext(FocusContext);

/** Props for a focusable element: its key, and is-focused while it has focus. */
export function useFocusProps(key: string, className = "") {
  const { focused, focus } = useMusicFocus();
  return {
    "data-cm": key,
    className: `${className}${focused === key ? " is-focused" : ""}`,
    onMouseEnter: (event: MouseEvent) => { if (event.movementX || event.movementY) focus(key); },
    tabIndex: -1,
  };
}

const SOURCE_LABEL: Record<MusicSource, string> = { pc: "PC", up: "UP", yt: "YT" };
const SOURCE_NAME: Record<MusicSource, string> = { pc: "On this PC", up: "Your YouTube Music upload", yt: "Your YouTube Music library" };
export function SourceBadge({ source }: { source: MusicSource }) {
  return <span className="cm-src" title={t(SOURCE_NAME[source])} aria-label={t(SOURCE_NAME[source])}>{SOURCE_LABEL[source]}</span>;
}

export function Art({ src, round = false, icon = "music", className = "" }: { src?: string | null; round?: boolean; icon?: string; className?: string }) {
  return <span className={`cm-art${round ? " is-round" : ""} ${className}`} aria-hidden="true">
    <AsterIcon name={icon} />
    {src && <Img srcs={[src]} lazy />}
  </span>;
}

/** A square tile: artwork, a small type or source tag, title and line under it. */
export function Tile({ id, title, subtitle, art, tag, source, round, onPress, width, pin }: {
  id: string; title: string; subtitle?: string; art?: string | null; tag?: string; source?: MusicSource; round?: boolean; onPress: () => void; width?: string; pin?: MusicRef;
}) {
  const props = useFocusProps(id, round ? "cm-tile is-round" : "cm-tile");
  const { pins } = useMusicFocus();
  if (pin) pins.set(id, pin);
  return <button type="button" {...props} style={width ? { width } : undefined} onClick={onPress} aria-label={[title, subtitle].filter(Boolean).join(", ")}>
    <span className="cm-tile-frame">
      <Art src={art} round={round} icon={round ? "artist" : "music"} />
      {tag && <span className="cm-tile-tag">{tag}</span>}
      {source && !round && <span className="cm-tile-src"><SourceBadge source={source} /></span>}
      <span className="cm-focus-line" aria-hidden="true" />
    </span>
    <strong className="cm-ell">{title}</strong>
    {(subtitle || (source && round)) && <small className="cm-ell">{source && round && <SourceBadge source={source} />}{subtitle}</small>}
  </button>;
}

/** A song row: cover, title and artist, album, source, length. */
export function SongRow({ id, title, subtitle, album, art, source, duration, trailing, onPress, dim = false, pin }: {
  id: string; title: string; subtitle?: string; album?: string; art?: string | null; source?: MusicSource; duration?: number;
  trailing?: ReactNode; onPress: () => void; dim?: boolean; pin?: MusicRef;
}) {
  const props = useFocusProps(id, album !== undefined ? "cm-row has-album" : "cm-row");
  const { pins } = useMusicFocus();
  if (pin) pins.set(id, pin);
  return <button type="button" {...props} onClick={onPress} data-dim={dim || undefined}>
    <Art src={art} className="cm-row-art" />
    <span className="cm-row-copy"><strong className="cm-ell">{title}</strong>{subtitle && <small className="cm-ell">{subtitle}</small>}</span>
    {album !== undefined && <span className="cm-row-album cm-ell">{album}</span>}
    {source && <SourceBadge source={source} />}
    {trailing ?? (duration ? <span className="cm-row-time">{musicTimeLabel(duration)}</span> : null)}
    <span className="cm-focus-line" aria-hidden="true" />
  </button>;
}

/** A titled row of tiles that steps sideways (cinema-rail keeps left and right inside it). */
export function Shelf({ title, note, children, className = "" }: { title: string; note?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`cm-section ${className}`} aria-label={title}>
    <header className="cm-head"><h2>{title}</h2>{note && <span className="cm-note">{note}</span>}</header>
    <div className="cm-rail cinema-rail">{children}</div>
  </section>;
}

export function Section({ title, note, children, className = "" }: { title: string; note?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`cm-section ${className}`} aria-label={title}>
    <header className="cm-head"><h2>{title}</h2>{note && <span className="cm-note">{note}</span>}</header>
    {children}
  </section>;
}

/** A plain pill button (filters, chips, actions). */
export function Pill({ id, active = false, filter = false, children, onPress, className = "" }: {
  id: string; active?: boolean; filter?: boolean; children: ReactNode; onPress: () => void; className?: string;
}) {
  const props = useFocusProps(id, `core-pill cm-pill${filter ? " is-filter" : ""}${active ? " is-active" : ""} ${className}`);
  return <button type="button" {...props} aria-pressed={filter ? active : undefined} onClick={onPress}>{children}</button>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="cm-empty" role="status"><strong>{title}</strong>{children && <span>{children}</span>}</div>;
}
