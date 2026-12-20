// Settings › System › Backup › Restore points (Core 1.4.0, board T13Backup): settings and saves on one timeline,
// newest first. A opens a point; there, Restore settings and Restore saves… (one game, or one emulator, without
// touching the rest). Whatever is there now is kept in a point of its own first, so a restore can be undone.
// X changes what the timeline shows (All, Settings, Saves).
import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { Layer, useInput } from "../../input";
import type { Hint } from "../../components/Hints";
import { PanelRowAction, type PanelRow } from "../../components/PanelList";
import { SettingsPopup } from "../../components/SettingsPopup";
import { useEternal } from "../settings";
import { pointDetail, pointTitle, refreshBackups, restoreSaves, restoreSettings, useBackups, type RestorePoint } from "./backup";
import "./system.css";

const FILTERS = [["all", "All"], ["settings", "Settings"], ["saves", "Saves"]] as const;
type Filter = typeof FILTERS[number][0];

const when = (at: number) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(at * 1000);

export function RestorePointsPage({ onClose }: { onClose: () => void }) {
  const listing = useBackups((s) => s.listing);
  const keep = useEternal("backupKeep");
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<RestorePoint | null>(null);
  const [savesOf, setSavesOf] = useState<RestorePoint | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void refreshBackups(); }, []);
  useInput((action, repeat) => {
    if (repeat || open || action !== "x") return false;
    setFilter((current) => FILTERS[(FILTERS.findIndex(([id]) => id === current) + 1) % FILTERS.length][0]);
  }, Layer.modal + 1);
  const run = async (key: string, work: () => Promise<unknown>) => {
    if (busy) return;
    if (armed !== key) { setArmed(key); return; }
    setArmed(null);
    setBusy(true);
    try { await work(); } finally { setBusy(false); }
  };
  const back = () => {
    setArmed(null);
    if (savesOf) setSavesOf(null);
    else if (open) setOpen(null);
    else onClose();
  };

  if (savesOf) {
    const rows: PanelRow[] = [
      ...savesOf.emulators.map((preset, index): PanelRow => ({ id: `emulator:${preset}`, label: preset, sectionTitle: index === 0 ? t("Emulators") : undefined,
        detail: t("Every save and state this emulator keeps"),
        value: <PanelRowAction label={armed === `emulator:${preset}` ? t("Press again to put them back") : t("Put back")} />,
        run: () => void run(`emulator:${preset}`, () => restoreSaves(savesOf, `emulator:${preset}`)) })),
      ...savesOf.games.map((game, index): PanelRow => ({ id: `game:${game}`, label: game, sectionTitle: index === 0 ? t("Games") : undefined,
        value: <PanelRowAction label={armed === game ? t("Press again to put them back") : t("Put back")} />,
        run: () => void run(game, () => restoreSaves(savesOf, game)) })),
    ];
    return <SettingsPopup label={t("Restore saves")} heading={t("Restore saves")} listKey={`saves-${savesOf.id}`}
      intro={t("From {when}. The saves there now are kept first.", { when: when(savesOf.at) })}
      rows={rows.length ? rows : [{ id: "none", label: t("No saves in this restore point"), readOnly: true }]} onClose={back} />;
  }

  if (open) {
    const rows: PanelRow[] = [];
    if (open.settings) rows.push({ id: "restore-settings", label: t("Restore settings"),
      detail: t("Your settings as they are now are saved first, so a restore can be undone."),
      value: <PanelRowAction label={armed === "settings" ? t("Press again to restore") : t("Restore")} />,
      run: () => void run("settings", () => restoreSettings(open)) });
    if (open.games.length || open.emulators.length) rows.push({ id: "restore-saves", label: t("Restore saves…"),
      detail: t("One game's saves, without touching the rest"), run: () => { setArmed(null); setSavesOf(open); } });
    if (open.artwork) rows.push({ id: "artwork", label: t("Artwork and Launch Curtains"),
      detail: t("Restore them with Choose a backup, under Aster backup"), readOnly: true });
    return <SettingsPopup label={pointTitle(open)} heading={pointTitle(open)} listKey={`point-${open.id}`}
      intro={`${when(open.at)} · ${pointDetail(open)}`} rows={rows} onClose={back} />;
  }

  const points = (listing?.points ?? []).filter((point) => filter === "all" || (filter === "settings" ? point.settings : point.games.length || point.emulators.length));
  const day = (at: number) => new Date(at * 1000).toDateString();
  const rows: PanelRow[] = points.map((point, index) => ({
    id: point.id,
    sectionTitle: index === 0 || day(points[index - 1].at) !== day(point.at)
      ? new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric" }).format(point.at * 1000) : undefined,
    leading: <span className={`core-point-dot is-${point.kind}`} aria-hidden="true" />,
    label: pointTitle(point),
    detail: `${new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(point.at * 1000)} · ${pointDetail(point)}`,
    run: () => { setArmed(null); setOpen(point); },
  }));
  const hints: Hint[] = [["x", `${t("Show")}: ${t(FILTERS.find(([id]) => id === filter)![1])}`]];
  const count = listing?.points.length ?? 0;
  const intro = listing?.folderUnreachable
    ? t("The home server folder can't be reached, so only this PC's points show.")
    : t("{n} of {keep} kept · settings and saves on one timeline", { n: count, keep });
  return <SettingsPopup label={t("Restore points")} heading={t("Restore points")} intro={intro} listKey={`points-${filter}`}
    rows={rows.length ? rows : [{ id: "none", label: listing ? t("No restore points yet") : t("Looking…"),
      detail: listing ? t("Back up now makes the first one.") : undefined, readOnly: true }]}
    extraHints={hints} onClose={back} />;
}
