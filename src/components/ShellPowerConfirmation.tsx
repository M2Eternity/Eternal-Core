// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
import { t } from "../i18n";
import { useRuntimeMode } from "../runtimeMode";
import { requestShellPowerAction } from "../shellPower";
import { ActionConfirmation } from "./ActionConfirmation";
import { HIBERNATE_IN_SLEEPS_PLACE } from "../eternal/asterGuards"; // Core 4.1.0
import { usePowerWarning } from "../eternal/resume/powerGuard"; // Core 2.2.0

export const SYSTEM_POWER_ACTIONS = {
  sleep: { id: "system-sleep", label: "Sleep", title: "Put the PC to sleep?", confirm: "Sleep",
    description: "The PC goes to sleep. When it wakes, Aster is where you left it.", icon: "moon" },
  // Core 4.1.0: Aster 1.4's Hibernate, its own choice beside Sleep (HIBERNATE_IN_SLEEPS_PLACE), shown on a PC that can.
  hibernate: { id: "system-hibernate", label: "Hibernate", title: "Hibernate the PC?", confirm: "Hibernate",
    description: "The PC saves everything you have open, your game included, and turns off. Turn it back on and you pick up where you left off.", icon: "moon" },
  restart: { id: "system-restart", label: "Restart the system", title: "Restart the system?", confirm: "Restart",
    description: "Restart Windows after saving Aster’s settings.", icon: "rotate-clockwise" },
  shutdown: { id: "system-shutdown", label: "Shut down the system", title: "Shut down the system?", confirm: "Power off",
    description: "Shut down Windows after saving Aster’s settings.", icon: "power" },
  quit: { id: "system-quit", label: "Quit Aster", title: "Quit Aster?", confirm: "Exit",
    description: "Close Aster and leave Windows running.", icon: "logout" },
} as const;

export type SystemPowerAction = keyof typeof SYSTEM_POWER_ACTIONS;

/** The choices every menu shows, Sleep first; Hibernate only on a PC that can. In Aster it takes Sleep's place. */
export function useSystemPowerActions(): Partial<typeof SYSTEM_POWER_ACTIONS> & Omit<typeof SYSTEM_POWER_ACTIONS, "hibernate"> {
  const hibernates = useRuntimeMode((state) => !!state.mode?.hibernates);
  const { sleep, hibernate, ...rest } = SYSTEM_POWER_ACTIONS;
  if (!hibernates) return { sleep, ...rest };
  return HIBERNATE_IN_SLEEPS_PLACE ? { sleep: { ...hibernate, id: sleep.id } as unknown as typeof sleep, ...rest } : { sleep, hibernate, ...rest };
}

export function ShellPowerConfirmation({ action, close, onConfirm, priority }: {
  action: SystemPowerAction; close: () => void; onConfirm?: () => void; priority: number;
}) {
  const copy = useSystemPowerActions()[action] ?? SYSTEM_POWER_ACTIONS[action];
  const core = usePowerWarning(action); // Core 2.2.0: a suspended game is named, and the buttons say the choice
  return <ActionConfirmation title={core?.title ?? t(copy.title)} confirmLabel={core?.confirm ?? t(copy.confirm)} danger={action !== "sleep" && action !== "hibernate"} showCancel priority={priority}
    description={core?.description ?? t(copy.description)} cancelLabel={core?.cancel}
    close={close} confirm={() => { close(); onConfirm?.(); requestShellPowerAction(action, !!core); }} />;
}
