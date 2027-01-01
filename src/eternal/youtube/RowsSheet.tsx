// Core 4.1.0 (M41Tube, "Start: your rows"): the rows of Core's YouTube Home. A turns one on or off; hold A picks it up, up and
// down move it, A or B puts it down. Kept in Core's settings (youtubeRows).
import { useRef, useState } from "react";
import { t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { sound } from "../../sound";
import { setEternal, useEternal } from "../settings";
import { holdToMove } from "../ui/holdToMove";
import { OptionsSheet, SHEET_ICONS } from "../ui/OptionsSheet";
import { moveRow, rowOrder, YT_ROWS } from "./rules";

const PRIORITY = Layer.modal;
/** A row's name. "For you" is YouTube's own word here; through t() it would say Jarvis, as Aster's page of that name does. */
export const rowName = (title: string) => title === "For you" ? title : t(title);

export function RowsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const prefs = useEternal("youtubeRows");
  const order = rowOrder(prefs?.order);
  const off = prefs?.off ?? [];
  const [moving, setMoving] = useState<string | null>(null);
  const row = useRef<string>(YT_ROWS[0].id);
  const [page, setPage] = useState(0); // a move redraws the sheet's rows with the focus on the one in hand
  const toggle = (id: string) => void setEternal({ youtubeRows: { order, off: off.includes(id) ? off.filter((other) => other !== id) : [...off, id] } });
  const close = () => { setMoving(null); onClose(); };

  // Above the sheet's own layer: A is watched for a hold, and while a row is in hand everything moves it or puts it down.
  useInput((action, repeat, _phase, origin) => {
    if (!moving) {
      if (action !== "a") return false;
      if (repeat) return "silent";
      const id = row.current;
      return holdToMove(action, origin, { tap: () => { sound.select(); toggle(id); }, hold: () => { sound.open(); setMoving(id); } }) ?? false;
    }
    if (action === "up" || action === "down") {
      const next = moveRow(order, moving, action === "up" ? -1 : 1);
      if (next.join() === order.join()) return "edge";
      sound.move();
      void setEternal({ youtubeRows: { order: next, off } });
      setPage((now) => now + 1);
      return "silent";
    }
    if ((action === "a" || action === "b") && !repeat) { sound.select(); setMoving(null); }
    return action === "home" ? false : "silent";
  }, PRIORITY + 1, open);

  return <OptionsSheet open={open} title={t("Your rows")} context={t("YouTube")} priority={PRIORITY} onClose={close} page={`rows:${page}`} initialId={row.current}
    onRow={(id) => { row.current = id; }} note={moving ? t("Up and down move it. A puts it down.") : t("A turns a row on or off. Hold A to move it.")}
    sections={[{ rows: order.map((id) => {
      const entry = YT_ROWS.find((one) => one.id === id)!;
      return { id, label: rowName(entry.title), icon: moving === id ? SHEET_ICONS.move : SHEET_ICONS.eye, value: moving === id ? t("Moving") : t(off.includes(id) ? "Off" : "On"),
        run: () => { toggle(id); return "stay" as const; } };
    }) }]} />;
}
