// Core 1.4.0 Settings › Streaming: Vibepollo on this PC (src-tauri/src/eternal/vibepollo.rs). Core reads and changes it
// only through Vibepollo's own local page, with the login Vonn types once (kept in Windows' Credential Manager).
// Everything here works with nothing set up: without Vibepollo or its login the page says so calmly.
import { create } from "zustand";
import { isTauri } from "../../api";
import { t } from "../../i18n";
import { toast, useStore } from "../../store";
import { core } from "../coreApi";

export type HostState = { service?: string | null; running: boolean; streaming: boolean; login: boolean };
type Client = { name: string; uuid?: string };
type App = { name: string };

type Vibepollo = {
  host?: HostState;
  config?: Record<string, string>;
  apps?: App[];
  clients?: Client[];
  /** Why the page couldn't be read, in Core's words. */
  error?: string;
  busy: boolean;
  /** A change waits for Vibepollo's restart to take hold. */
  restartDue: boolean;
};
export const useVibepollo = create<Vibepollo>(() => ({ busy: false, restartDue: false }));

const PORT = 47990;
const port = () => PORT;

function text(error: unknown) {
  return error instanceof Error ? error.message : typeof error === "string" ? error : t("Something went wrong");
}

/** Reads Vibepollo's state; with a login, its settings, apps and paired devices too. */
export async function refreshVibepollo() {
  if (!isTauri) return;
  try {
    const host = await core<HostState>("vibepollo_state");
    useVibepollo.setState({ host });
    if (!host.login || !host.running) { useVibepollo.setState({ config: undefined, apps: undefined, clients: undefined, error: undefined }); return; }
    const [config, apps, clients] = await Promise.allSettled([
      core<Record<string, unknown>>("vibepollo_read", { what: "config", port: port() }),
      core<{ apps?: App[] }>("vibepollo_read", { what: "apps", port: port() }),
      core<{ named_certs?: Client[]; clients?: Client[] }>("vibepollo_read", { what: "clients", port: port() }),
    ]);
    const failed = [config, apps, clients].find((result) => result.status === "rejected") as PromiseRejectedResult | undefined;
    useVibepollo.setState({
      config: config.status === "fulfilled" ? Object.fromEntries(Object.entries(config.value ?? {}).map(([key, value]) => [key, String(value)])) : undefined,
      apps: apps.status === "fulfilled" ? (apps.value?.apps ?? []).filter((app) => typeof app?.name === "string") : undefined,
      clients: clients.status === "fulfilled" ? (clients.value?.named_certs ?? clients.value?.clients ?? []).filter((client) => typeof client?.name === "string") : undefined,
      error: failed ? text(failed.reason) : undefined,
    });
  } catch (error) {
    useVibepollo.setState({ error: text(error) });
  }
}

async function step(run: () => Promise<unknown>, done?: string) {
  if (useVibepollo.getState().busy) return;
  useVibepollo.setState({ busy: true });
  try {
    await run();
    if (done) toast(done, "good");
  } catch (error) {
    toast(text(error), "warn");
  } finally {
    useVibepollo.setState({ busy: false });
    void refreshVibepollo();
  }
}

/** Starts or stops Vibepollo's service. */
export const setVibepolloRunning = (on: boolean) => step(() => core("vibepollo_service", { on }),
  on ? t("Vibepollo is starting.") : t("Vibepollo is off."));

/** Changes Vibepollo's settings; they take hold on its next restart. */
export const configureVibepollo = (changes: Record<string, string>) => step(async () => {
  await core("vibepollo_configure", { changes, port: port() });
  useVibepollo.setState({ restartDue: true });
});

export const restartVibepollo = () => step(async () => {
  await core("vibepollo_restart", { port: port() });
  useVibepollo.setState({ restartDue: false });
}, t("Vibepollo is restarting with the new settings."));

export const pairDevice = (pin: string) => step(() => core("vibepollo_pair", { pin: pin.trim(), name: "", port: port() }), t("Paired."));

/** Puts Core and the installed Steam games on Vibepollo's app list (only what isn't there yet). */
export const addLibraryApps = () => step(async () => {
  const games = useStore.getState().games.filter((game) => game.installed && !game.hidden && game.kind !== "app" && game.source === "steam" && (game.steamAppId ?? 0) > 0);
  const apps = [{ name: "Core", core: true }, ...games.map((game) => ({ name: game.name, steamAppId: game.steamAppId }))];
  const added = await core<number>("vibepollo_add_apps", { apps, port: port() });
  toast(added ? t(added === 1 ? "{n} app added to Vibepollo." : "{n} apps added to Vibepollo.", { n: added }) : t("Vibepollo already has them all."), "good");
});
