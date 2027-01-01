// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { errorText, t } from "../i18n";
import { languageNames, setGameLanguage, type GameLanguages } from "../gameLanguages";
import { toast } from "../store";
import type { Game } from "../types";
import { GameChoiceField } from "./GameChoiceField";
import { SettingsShortcutIcon } from "./SettingsShortcutIcon";

/** «Game language» among a game's Properties. Shown only for a game with more than one language (gameLanguages.ts). */
export function GameLanguageField({ game, languages, ...field }: {
  game: Game; languages: GameLanguages; selected: boolean; open: boolean;
  onOpen: () => void; onClose: () => void; onSelect: () => void;
}) {
  const name = languageNames(languages.options.map((option) => option.code));
  return <GameChoiceField id="property-language" label={t("Game language")} icon={<SettingsShortcutIcon id="install-language" />}
    value={languages.current} options={languages.options.map((option) => ({ id: option.id, label: name(option.code) }))} {...field}
    onChoose={(id) => void setGameLanguage(game, id).catch((error) => toast(errorText(error), "warn", "system", game.id))} />;
}
