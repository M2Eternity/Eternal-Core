// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import "./iidb-logo.css";

export function IidbLogo({ label }: { label?: string }) {
  return <span className="iidb-logo" role={label ? "img" : undefined} aria-label={label} aria-hidden={!label || undefined} />;
}
