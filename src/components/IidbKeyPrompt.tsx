// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { t } from "../i18n";
import { TextPrompt } from "./TextPrompt";

export function IidbKeyPrompt({ onDone }: { onDone: (value: string | null) => void }) {
  return <TextPrompt title={t("iiDB API key")} hint={t("Open Connections in iiSU Accounts. If you do not have a key, select Generate. Paste the key here. Leave blank to remove it.")}
    initial="" masked maxLength={512} onDone={onDone} />;
}
