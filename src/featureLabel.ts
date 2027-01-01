// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { t } from "./i18n";

/** A store's «Steam Achievements» (in any language, also in details cached before) is just «Achievements». */
const STEAM_ACHIEVEMENTS = /achievement|obiettiv|errungenschaft|succès|logros|conquistas|достижени/i;
export const featureLabel = (feature: string) => STEAM_ACHIEVEMENTS.test(feature) ? t("Achievements") : t(feature);
