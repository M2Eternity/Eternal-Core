// Core 2.2.0, Jarvis at home (owner's call 21 Dec: "Yes, one brain at home"): the pure rules, kept apart so they can be
// tested on their own (homeRules.test.mjs). home.ts asks Home Assistant; this file decides which assistant answers,
// which words never leave the TV, and what happens when home doesn't answer in time. Plain TypeScript with only
// erasable types and no imports. The same security rule is kept in Rust (home_assistant.rs `security_ask`), so the
// one command that reaches Home Assistant's conversation API refuses those words too.

export type HaAgent = { id: string; name: string };
export type HaPipeline = { id: string; name: string; agent: string | null };
export type HaAssistants = { agents: HaAgent[]; pipelines: HaPipeline[]; preferred: string | null };
/** found: an assistant named Jarvis. default: none is, so the house's preferred assistant (its default pipeline). */
export type JarvisPick = { id: string; name: string; how: "found" | "default" };

const exact = (name: string) => name.trim().toLowerCase() === "jarvis";
const loose = (name: string) => /\bjarvis\b/i.test(name);

/** Home Assistant's own (non-AI) assistant: it matches sentences to intents, so Core sends it the words alone. */
export function isBuiltInAgent(id: string | null | undefined): boolean {
  return !id || id === "homeassistant" || id === "conversation.home_assistant";
}

/**
 * Which assistant answers: the conversation agent named Jarvis (case doesn't matter), else an Assist pipeline named
 * Jarvis (its conversation agent), else one whose name has the word Jarvis in it ("Jarvis (home)"), else the house's
 * preferred pipeline's agent. Null when there's nothing to name: Core then sends no agent and Home Assistant's own
 * assistant answers.
 */
export function pickJarvis(list: HaAssistants | null | undefined): JarvisPick | null {
  if (!list) return null;
  const agents = (list.agents ?? []).filter((agent) => agent.id && agent.name);
  const pipelines = (list.pipelines ?? []).filter((pipeline) => pipeline.agent && pipeline.name);
  for (const test of [exact, loose]) {
    const agent = agents.find((entry) => test(entry.name));
    if (agent) return { id: agent.id, name: agent.name.trim(), how: "found" };
    const pipeline = pipelines.find((entry) => test(entry.name));
    if (pipeline) return { id: pipeline.agent!, name: pipeline.name.trim(), how: "found" };
  }
  const preferred = pipelines.find((entry) => entry.id === list.preferred);
  if (preferred) {
    const agent = agents.find((entry) => entry.id === preferred.agent);
    return { id: preferred.agent!, name: (agent?.name ?? preferred.name).trim(), how: "default" };
  }
  return null;
}

/** The choices for Settings › Home Assistant: every agent once, by name. */
export function assistantChoices(list: HaAssistants | null | undefined): HaAgent[] {
  const seen = new Set<string>();
  const out: HaAgent[] = [];
  for (const agent of list?.agents ?? []) {
    if (!agent.id || !agent.name || seen.has(agent.id)) continue;
    seen.add(agent.id);
    out.push({ id: agent.id, name: agent.name.trim() });
  }
  for (const pipeline of list?.pipelines ?? []) {
    if (!pipeline.agent || seen.has(pipeline.agent)) continue;
    seen.add(pipeline.agent);
    out.push({ id: pipeline.agent, name: pipeline.name.trim() });
  }
  return out.slice(0, 24);
}

// ——— Locks, the garage, the alarm: never by voice from the TV ———

const fold = (text: string) => ` ${text.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim()} `;
const has = (text: string, words: string[]) => words.some((word) => text.includes(` ${word} `));

const GARAGE = ["garage", "garages", "garage door", "carport"];
const ALARM = ["alarm", "alarms", "security", "alarm system", "security system", "alarmo"];
const ALARM_ACTS = ["arm", "arms", "armed", "arming", "disarm", "disarms", "disarmed", "disarming", "set", "turn", "switch", "activate",
  "deactivate", "enable", "disable", "silence", "off", "on", "stop", "start", "reset", "trigger", "is", "status"];
const ARM_TARGETS = ["house", "home", "system", "away", "night", "stay", "vacation", "everything", "perimeter", "zones", "zone"];
const DOORS = ["door", "doors", "front door", "back door", "side door", "deadbolt", "deadbolts", "smart lock", "smart locks",
  "the gate", "front gate", "driveway gate", "garden gate", "porch door", "patio door"];
const LOCK_ACTS = ["lock", "locks", "locked", "locking", "unlock", "unlocks", "unlocked", "unlocking", "open", "opens", "opened", "opening",
  "close", "closes", "closed", "closing", "shut", "secure", "bolt", "unbolt", "let"];
const LOCK_VERBS = ["lock", "unlock", "locked", "unlocked", "locking", "unlocking"];
const HOUSE = ["house", "home", "up", "the place", "the doors"];
const LOCK_NOUNS = ["locks", "the lock", "the locks", "door lock", "door locks"];
const LOCK_NOUN_ACTS = ["unlock", "unlocked", "locked", "open", "opened", "close", "closed", "shut", "secure", "check", "status", "are"];

/**
 * True when the words reach for a lock, a door, the garage or the alarm: Core doesn't send those to Home Assistant at
 * all (security actions are confirmed on the phone, never by voice). Errs on the side of not sending: "is the garage
 * open" stays on the TV too, while "how do I unlock the secret ending" is a game question and goes.
 */
export function securityAsk(words: string): boolean {
  const text = fold(words);
  if (text.trim().length === 0) return false;
  if (has(text, GARAGE)) return true;
  if (has(text, ALARM) && has(text, ALARM_ACTS)) return true;
  if (has(text, ["arm", "disarm"]) && has(text, ARM_TARGETS)) return true;
  if (has(text, DOORS) && has(text, LOCK_ACTS)) return true;
  if (has(text, LOCK_VERBS) && has(text, HOUSE)) return true;
  if (has(text, LOCK_NOUNS) && has(text, LOCK_NOUN_ACTS)) return true;
  return false;
}

/** What Jarvis says instead, calmly, never the same line twice in a row. */
export const SECURITY_LINES = [
  "Locks, the garage and the alarm are for your phone, sir. It will ask you to confirm there.",
  "That one goes through your phone, with a confirmation. I don't do doors from the sofa.",
  "Security stays on your phone, sir. Confirm it there and the house will follow.",
] as const;

export function securityLine(last: string | null, random = Math.random): string {
  const options = SECURITY_LINES.filter((line) => line !== last);
  return options[Math.floor(random() * options.length) % options.length];
}

// ——— Home, or the TV's own answer ———

export type Answer = { text: string; from: "home" | "tv" | "guard" };

/**
 * Asks home, with a time limit. Whatever goes wrong (not set up, no answer in time, an error, an empty reply), the
 * TV's own reply stands in, without a word about it: the player sees an answer either way.
 */
export async function askWithFallback(
  ask: (() => Promise<string | null>) | null,
  local: () => string,
  timeoutMs: number,
): Promise<Answer> {
  if (!ask) return { text: local(), from: "tv" };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((done) => { timer = setTimeout(() => done(null), timeoutMs); });
  try {
    const text = await Promise.race([ask().catch(() => null), late]);
    const clean = typeof text === "string" ? text.trim() : "";
    return clean ? { text: clean, from: "home" } : { text: local(), from: "tv" };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** The short screen context sent with the words: what's on screen and playing, nothing personal. */
export type ScreenContext = { page?: string | null; playing?: string | null; suspended?: string[]; player?: string | null };

export function contextLine(context: ScreenContext): string {
  const clip = (text: string, length: number) => text.replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, length);
  const parts: string[] = [];
  if (context.page) parts.push(`page: ${clip(context.page, 40)}`);
  if (context.playing) parts.push(`playing: ${clip(context.playing, 80)}`);
  const suspended = (context.suspended ?? []).filter(Boolean).slice(0, 3).map((name) => clip(name, 60));
  if (suspended.length) parts.push(`suspended: ${suspended.join(", ")}`);
  if (context.player) parts.push(`player: ${clip(context.player, 100)}`);
  return parts.join("; ").slice(0, 380);
}
