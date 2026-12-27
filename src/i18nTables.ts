// Core 3.4.0 ("Lighter and quicker"): every translation table, loaded only when a language other than English is in use.
// English is the key text itself, so Core in English never loads this file (it was 1.7 MB in the start bundle).
// i18n.ts reads these through `tables` in t() and tIn(); the order there is the order of precedence.
export { batchStrings } from "./locales/background-batches";
export { desktopStrings } from "./locales/desktop-controls";
export { de } from "./locales/de";
export { es } from "./locales/es";
export { fr } from "./locales/fr";
export { ru } from "./locales/ru";
export { it } from "./locales/it";
export { controlCenterStrings } from "./locales/control-center";
export { setupExtrasStrings } from "./locales/setup-extras";
export { gameCustomizationStrings } from "./locales/game-customization";
export { musicWelcomeStrings } from "./locales/music-welcome";
export { serviceStrings } from "./locales/services";
export { emulatorStrings } from "./locales/emulator";
export { emulationSetupStrings } from "./locales/emulation-setup";
export { discordStrings } from "./locales/discord";
export { settingsHelpStrings } from "./locales/settings-help";
export { stremioSettingsStrings } from "./locales/stremio-settings";
export { libraryViewStrings } from "./locales/library-view";
export { windowsUpdateStrings } from "./locales/windows-update";
export { networkStrings } from "./locales/network";
export { asterUpdateStrings } from "./locales/aster-update";
export { creditsStrings } from "./locales/credits";
export { navigationStrings } from "./locales/navigation-menu";
export { activityPanelStrings } from "./locales/activity-panel";
export { controllerBatteryStrings } from "./locales/controller-batteries";
export { steamDialogStrings } from "./locales/steam-dialog";
export { steamDownloadsStrings } from "./locales/steam-downloads";
export { tonightStrings } from "./locales/tonight";
export { deviceStrings } from "./locales/devices";
export { nativeEmulatorStrings } from "./locales/native-emulator";
export { nativeSettingHelpTranslations } from "./locales/native-setting-help";
export { coreStrings } from "./locales/core";
