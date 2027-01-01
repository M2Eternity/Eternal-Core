// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import type { ComponentPropsWithRef } from "react";
import { usePanelEntry } from "../panelMotion";

export function PanelSection({ className = "", ...props }: ComponentPropsWithRef<"section">) {
  const enter = usePanelEntry();
  return <section {...props} className={className + (enter ? " aster-screen-enter" : "")} />;
}
