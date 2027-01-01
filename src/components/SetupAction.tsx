// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import type { ComponentPropsWithRef } from "react";

type Props = ComponentPropsWithRef<"button"> & { compact?: boolean; focused?: boolean };

export function SetupAction({ compact = false, focused = false, className = "", type = "button", ...props }: Props) {
  return <button type={type}
    className={`setup-action ${compact ? "" : "setup-text-action"} ${focused ? "is-focused" : ""} ${className}`.trim()}
    {...props} />;
}
