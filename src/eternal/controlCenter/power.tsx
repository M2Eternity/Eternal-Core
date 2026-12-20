// The Control Center's power button in Core (1.3.0): a press puts the PC to sleep; holding A on it powers
// off, with a crimson ring filling around the button (about 1.5 s) and the line "Keep holding to power off".
// Letting go early does nothing. Restart stays its own button. Aster mode keeps Aster's Power off (press
// twice), so this only answers while Core's marks are on.
import { errorText, t } from "../../i18n";
import { useInput, type Action } from "../../input";
import { requestShellPowerAction } from "../../shellPower";
import { flushSettings, toast } from "../../store";
import { core } from "../coreApi";
import { HoldRing, usePressHold } from "../hold";
import { useCoreMarks } from "../shell/marks";
import { coreAfterSleep, coreBeforeSleep } from "../motion/power";

/** How long A is held to power off. */
export const POWER_OFF_MS = 1500;
export const CORE_POWER_ID = "shutdown";

/** Saves settings, then sleeps. Pauses nothing else: Windows does that, and the session wakes as it was. */
export async function sleepPc() {
  await flushSettings();
  await coreBeforeSleep(); // 1.4.0: the sleep animation, then the LG TV turns off (src/eternal/motion)
  try { await core("power_sleep"); } finally { coreAfterSleep(); }
  await import("../system/homeAssistant").then(({ haGoingToSleep }) => haGoingToSleep()).catch(() => {}); // 1.4.0: Home Assistant hears it first
  await core("power_sleep");
}

/**
 * Wires the power button. `selected`: the button has the focus in the Control Center's footer.
 * `leave(run)` closes the Control Center and then runs the action (QuickMenu's leave).
 */
export function useCorePowerButton(selected: boolean, priority: number, leave: (run: () => void) => void) {
  const on = useCoreMarks();
  const hold = usePressHold({
    action: "a", ms: POWER_OFF_MS,
    onTap: () => leave(() => void sleepPc().catch((error) => toast(errorText(error), "warn"))),
    onDone: () => leave(() => requestShellPowerAction("shutdown")),
  });
  useInput((action: Action, repeat, phase, origin, key) => action === "a" ? hold.handle(repeat, phase, origin, key) : false,
    priority, on && selected, hold.holdRepeat);
  return {
    on,
    holding: hold.holding,
    /** The button's tooltip: what a press does, and what holding is doing. */
    tooltip: hold.holding ? t("Keep holding to power off") : t("Sleep · hold to power off"),
    label: t("Sleep"),
    /** Spread on the button: a mouse or touch can hold it too. */
    pointer: hold.pointer,
    /** The button's click (QuickMenu's activate): a click with no pointer press before it sleeps. */
    click: hold.click,
    ring: <HoldRing state={hold} className="core-power-ring" />,
  };
}
