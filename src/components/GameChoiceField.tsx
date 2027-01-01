// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { useLayoutEffect, useState, type ReactNode } from "react";
import { Layer, useInput } from "../input";
import { useHints } from "./Hints";
import { PreferenceDropdown } from "./PreferenceDropdown";

/** A dropdown among a game's Properties. */
export function GameChoiceField({ id, label, detail, icon, value, options, selected, open, onOpen, onClose, onSelect, onChoose }: {
  id: string; label: string; detail?: string; /* Core 4.1.0 */ icon: ReactNode; value: string; options: { id: string; label: string }[]; selected: boolean; open: boolean;
  onOpen: () => void; onClose: () => void; onSelect: () => void; onChoose: (value: string) => void;
}) {
  const [focus, setFocus] = useState(value);
  // With the pad the page opens it, not show(): either way it opens on the choice in use, not on the last one looked at.
  useLayoutEffect(() => { if (open) setFocus(value); }, [open]);
  const choose = (next: string) => {
    onClose();
    if (next !== value) onChoose(next);
  };
  const show = () => {
    onSelect();
    onOpen();
  };
  useInput((action) => {
    if (action === "b") return onClose();
    if (action === "a") return choose(focus);
    if (action === "up" || action === "down") {
      const at = options.findIndex((option) => option.id === focus);
      const next = options[at + (action === "up" ? -1 : 1)];
      return next ? setFocus(next.id) : "edge";
    }
    return "silent";
  }, Layer.modal, open);
  useHints([["a", "Select"], ["b", "Back"]], Layer.modal, open);
  return <div className={`game-launch-options-control${selected ? " is-focused" : ""}`} data-game-menu-action={id}
    onClick={({ target, currentTarget }) => {
      // The whole row opens it, like the rows beside it; the list and its own button take their clicks themselves.
      if (!open && target instanceof Element && currentTarget.contains(target) && !target.closest(".setup-input-field")) show();
    }}>
    <PreferenceDropdown id={id} label={label} detail={detail} leading={icon}
      selected={value} options={options} open={open} focused={selected} optionFocus={focus}
      onOpen={() => open ? onClose() : show()} onFocus={onSelect} onFocusOption={setFocus} onSelect={choose} onDismiss={onClose} />
  </div>;
}
