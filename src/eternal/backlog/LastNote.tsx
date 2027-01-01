// Core 4.1.0 (board M41Journal, "Your last note greets you when you come back"): under a game's name, his own last words.
import { useEffect } from "react";
import { t } from "../../i18n";
import type { Game } from "../../types";
import { dayText } from "./journalData";
import { lastNote } from "./journalRules";
import { loadBacklog, useBacklog } from "./store";
import "./backlog.css";

export function LastNote({ game }: { game: Pick<Game, "id"> }) {
  const notes = useBacklog((state) => state.data.notes);
  const status = useBacklog((state) => state.data.entries[`game:${game.id}`]?.status);
  useEffect(() => { void loadBacklog(); }, []);
  const note = status === "finished" || status === "dropped" ? null : lastNote(notes, game.id, Date.now());
  if (!note) return null;
  return <div className="core-jr-last"><small>{t("Last time, in your words")}</small><b>{note.text}</b><span>{dayText(note.day)}</span></div>;
}
