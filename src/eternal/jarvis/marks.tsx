// Jarvis's core, drawn from the final Mark V files (mark-v-final/svg/jarvis-orb-micro-alone.svg): the bezel
// and the five-bar heart, with the heart in Jarvis's cyan (the only cyan in Core). Inline, so it takes no
// file and follows the size it's given. `speaking` brightens it while the bubble is open.
import type { CSSProperties } from "react";

export const JARVIS_CYAN = "#3FD0E0";

export function JarvisCore({ size = "1em", speaking = false, className = "", title }: {
  size?: string;
  speaking?: boolean;
  className?: string;
  title?: string;
}) {
  return <svg className={`core-jarvis-core${speaking ? " is-speaking" : ""}${className ? " " + className : ""}`} viewBox="0 0 256 256"
    style={{ width: size, height: size } as CSSProperties} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
    <circle cx="128" cy="128" r="83" fill="none" stroke="#DCE4EE" strokeWidth="18" />
    <g transform="translate(128 128) scale(1.66)" fill="var(--core-jarvis-cyan, #3FD0E0)">
      <rect x="-28.4" y="-8" width="8.8" height="16" rx="4.4" />
      <rect x="-16.4" y="-18" width="8.8" height="36" rx="4.4" />
      <rect x="-4.4" y="-26" width="8.8" height="52" rx="4.4" />
      <rect x="7.6" y="-18" width="8.8" height="36" rx="4.4" />
      <rect x="19.6" y="-8" width="8.8" height="16" rx="4.4" />
    </g>
  </svg>;
}
