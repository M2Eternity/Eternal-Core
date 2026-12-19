// Core: guards the Discord channel list against a live read that comes back far shorter than the
// list last seen for that server (Vonn's Uzi Tracker case: every channel showed, then all but one
// vanished). The saved list is kept for up to a minute while Discord catches up; a real loss of
// access shows after that. Each read also logs which permission route Discord's page used.
import { api } from "../api";
import type { DiscordEntry } from "../discord";

const HOLD_MS = 60_000;
const shortSince = new Map<string, number>();
const logged = new Map<string, string>();

export function guardDiscordChannels(guild: string, live: DiscordEntry[], saved: DiscordEntry[] | undefined,
  route?: string, rolesKnown?: boolean): DiscordEntry[] {
  const note = `route=${route ?? "?"} roles=${rolesKnown ? "known" : "missing"} live=${live.length} saved=${saved?.length ?? 0}`;
  if (logged.get(guild) !== note) {
    logged.set(guild, note);
    api.log("info", `[core] discord channels ${guild}: ${note}`);
  }
  const short = !!saved && saved.length >= 6 && live.length * 3 < saved.length;
  if (!short) { shortSince.delete(guild); return live; }
  const since = shortSince.get(guild) ?? Date.now();
  shortSince.set(guild, since);
  return Date.now() - since < HOLD_MS ? saved! : live;
}
