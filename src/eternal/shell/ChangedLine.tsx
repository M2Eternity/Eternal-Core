// Core 4.1.0 (NOTICE.md 2, "mark a changed version as changed"): the line under Aster's credit on the Credits page.
import { t } from "../../i18n";
import "./credits-page.css";

export function ChangedLine() {
  return <span className="core-credits-changed">{t("Core is a changed version of it, under the same license: GNU GPL, version 3 or later.")}</span>;
}
