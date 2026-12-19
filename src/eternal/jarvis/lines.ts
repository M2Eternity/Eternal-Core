// Jarvis's words on the Jarvis tab (Vonn, 19 Dec 2026): a bank of lines per situation in place of Aster's one
// fixed sentence per reason, filled with what Core actually knows (the game, hours played, achievements, when it
// was last played, HowLongToBeat's time). A line that needs a figure Core doesn't have is never used, so nothing
// is made up. Voice: composed and dry, "sir" now and then, at most one light remark, never a joke on a joke.
// The picker never shows any of the last eight lines again, remembered across restarts (memory.ts).
// Live lines written by Jarvis himself come with Jarvis as a pillar (Mark 2); this bank stays as the fallback.

/** The situations Jarvis speaks to. The first twelve are Aster's recommendation reasons (src/tonight.ts). */
export type JarvisSituation = "resume" | "leaving" | "almost" | "complete" | "unfinished" | "fresh" | "trending"
  | "released" | "favorite" | "genre" | "backlog" | "classic" | "time" | "surprise" | "any" | "greeting";

/** What Core knows for one line; every field is optional and a line names the ones it needs. */
export type JarvisFacts = {
  name?: string;
  /** Time played, already worded ("12 hours"). */
  played?: string;
  unlocked?: number;
  total?: number;
  percent?: number;
  /** Achievements still to unlock (total known). */
  left?: number;
  /** When it was last played, for "... {when}": "yesterday", "3 days ago", "in October". */
  when?: string;
  /** How long it has been, for "... {since}": "for 3 weeks", "since October". */
  since?: string;
  /** When it arrived on this PC: "today", "3 days ago", "last week". */
  added?: string;
  /** HowLongToBeat, main story ("12 hours"), the whole thing ("60 hours"), what's left of the story for you. */
  beat?: string;
  full?: string;
  storyLeft?: string;
  genre?: string;
  /** On disk ("48 GB"). */
  size?: string;
  /** Where it's trending. */
  trend?: "played" | "steam" | "pass";
  neverPlayed?: boolean;
  installed?: boolean;
  /** The hour, 0 to 23. */
  hour?: number;
};

type Need = Exclude<keyof JarvisFacts, "trend" | "hour" | "neverPlayed" | "installed">;
export type JarvisLine = { id: string; text: string; needs?: Need[]; when?: (facts: JarvisFacts) => boolean };

const morning = (f: JarvisFacts) => f.hour != null && f.hour >= 5 && f.hour < 12;
const afternoon = (f: JarvisFacts) => f.hour != null && f.hour >= 12 && f.hour < 18;
const evening = (f: JarvisFacts) => f.hour != null && f.hour >= 18 && f.hour < 23;
const night = (f: JarvisFacts) => f.hour != null && (f.hour >= 23 || f.hour < 5);
const pastMidnight = (f: JarvisFacts) => f.hour != null && f.hour < 5;

function bank(situation: JarvisSituation, lines: (string | Omit<JarvisLine, "id">)[]): JarvisLine[] {
  return lines.map((line, n) => ({ id: `${situation}.${n + 1}`, ...(typeof line === "string" ? { text: line } : line) }));
}

export const JARVIS_LINES: Record<JarvisSituation, JarvisLine[]> = {
  resume: bank("resume", [
    { text: "{name} awaits, sir. You were in it {when}.", needs: ["name", "when"] },
    { text: "Back to {name}, I'd say. You were there {when}.", needs: ["name", "when"] },
    { text: "{played} into {name} so far. I'd carry on.", needs: ["name", "played"] },
    { text: "{played} in {name} and {unlocked} achievements to show for it. Shall we improve the ratio?", needs: ["name", "played", "unlocked"], when: (f) => (f.unlocked ?? 0) > 1 },
    { text: "You're in the middle of {name}. I'd pick it up where you left it.", needs: ["name"] },
    { text: "{name}, sir. About {storyLeft} of the main story left, by HowLongToBeat's reckoning.", needs: ["name", "storyLeft"] },
    { text: "Unfinished business: {name}. Last played {when}.", needs: ["name", "when"] },
  ]),
  leaving: bank("leaving", [
    { text: "{name} leaves Game Pass soon. I'd play it while it's here.", needs: ["name"] },
    { text: "Last call for {name} on Game Pass, sir.", needs: ["name"] },
    { text: "{name} is on its way out of Game Pass. Now or never, more or less.", needs: ["name"] },
    { text: "{name} won't be on Game Pass much longer. About {beat} to beat, if you start now.", needs: ["name", "beat"] },
    { text: "{name} is leaving Game Pass. Worth an evening before it goes.", needs: ["name"] },
  ]),
  almost: bank("almost", [
    { text: "{name} is {left} achievements from complete. A tidy evening's work.", needs: ["name", "left"], when: (f) => (f.left ?? 0) > 1 },
    { text: "{name} is one achievement from complete, sir.", needs: ["name", "left"], when: (f) => f.left === 1 },
    { text: "So close to 100% in {name} it would be rude not to finish.", needs: ["name"] },
    { text: "{percent}% of {name}'s achievements are yours. The rest are within reach.", needs: ["name", "percent"] },
    { text: "{unlocked} of {total} in {name}. I'd see it through.", needs: ["name", "unlocked", "total"] },
    { text: "{name} is very nearly done, sir. {left} to go.", needs: ["name", "left"], when: (f) => (f.left ?? 0) > 1 },
    { text: "The finish line in {name} is in sight. I'd cross it.", needs: ["name"] },
  ]),
  complete: bank("complete", [
    { text: "{name} is {percent}% done by the achievements. What's left is the extras.", needs: ["name", "percent"] },
    { text: "The bulk of {name} is behind you. I'd go back for the rest.", needs: ["name"] },
    { text: "{played} in {name} so far. Worth returning for what's left.", needs: ["name", "played"] },
    { text: "{name}, sir: {left} achievements still on the table.", needs: ["name", "left"], when: (f) => (f.left ?? 0) > 1 },
    { text: "Completionists finish {name} in about {full}. You're {played} in.", needs: ["name", "full", "played"] },
    { text: "I'd go back to {name} and tidy up what's left.", needs: ["name"] },
  ]),
  unfinished: bank("unfinished", [
    { text: "{name} has been waiting {since}, sir. Patiently.", needs: ["name", "since"] },
    { text: "You set {name} aside {when}. It deserves another go.", needs: ["name", "when"] },
    { text: "{played} in, then nothing {since}. {name} could use an ending.", needs: ["name", "played", "since"] },
    { text: "{name} is exactly where you left it. One of the advantages of games.", needs: ["name"] },
    { text: "I'd give {name} another chance. You've put {played} into it already.", needs: ["name", "played"] },
    { text: "About {storyLeft} of the main story left in {name}, if HowLongToBeat is to be believed.", needs: ["name", "storyLeft"] },
  ]),
  fresh: bank("fresh", [
    { text: "{name} arrived {added}. Unplayed, as yet.", needs: ["name", "added"] },
    { text: "{name} is installed and untouched. Shall we change that?", needs: ["name"] },
    { text: "New on the shelf: {name}. About {beat} to beat.", needs: ["name", "beat"] },
    { text: "{name} is ready when you are, sir. It hasn't been opened yet.", needs: ["name"] },
    { text: "Just in: {name}. I'd give it an evening.", needs: ["name"] },
  ]),
  trending: bank("trending", [
    { text: "{name} is among the most played games on Steam right now. You could join them.", needs: ["name"], when: (f) => f.trend === "played" },
    { text: "{name} is among Steam's best sellers at the moment. You have it already.", needs: ["name"], when: (f) => f.trend === "steam" },
    { text: "{name} is among the most played on Game Pass right now.", needs: ["name"], when: (f) => f.trend === "pass" },
    { text: "{name} is having a moment, sir. And it's on this PC.", needs: ["name"], when: (f) => !!f.installed },
    { text: "Plenty of people are in {name} right now. You have it already.", needs: ["name"] },
    { text: "{name} is popular at the moment. About {beat} to beat, should you join in.", needs: ["name", "beat"] },
  ]),
  released: bank("released", [
    { text: "{name} is newly released. I'd try it while people are still talking about it.", needs: ["name"] },
    { text: "{name} is fresh out, and you have it already.", needs: ["name"] },
    { text: "Recently released: {name}. About {beat} to beat.", needs: ["name", "beat"] },
    { text: "{played} in {name} so far. It's new; there's plenty left.", needs: ["name", "played"] },
    { text: "{name}, sir. New, and waiting.", needs: ["name"] },
  ]),
  favorite: bank("favorite", [
    { text: "{name} is one of your favourites, and you haven't opened it {since}.", needs: ["name", "since"] },
    { text: "A favourite of yours, {name}. It's been a while.", needs: ["name"] },
    { text: "{name}, sir. Marked as a favourite, last played {when}.", needs: ["name", "when"] },
    { text: "You gave {name} a star for a reason. Perhaps it's time to revisit it.", needs: ["name"] },
    { text: "{played} in {name}, and a place among your favourites.", needs: ["name", "played"] },
  ]),
  genre: bank("genre", [
    { text: "You've favoured {genre} lately. {name} would suit.", needs: ["name", "genre"] },
    { text: "More {genre}, sir? {name} is waiting.", needs: ["name", "genre"] },
    { text: "{name}: {genre}, as you've been playing lately.", needs: ["name", "genre"] },
    { text: "You've played a good deal of {genre} recently. I'd try {name}.", needs: ["name", "genre"] },
    { text: "Given your recent taste for {genre}, {name} makes sense.", needs: ["name", "genre"] },
  ]),
  backlog: bank("backlog", [
    { text: "{name} has been waiting for you. You never started it.", needs: ["name"] },
    { text: "{name} is installed and unplayed, sir. It's been patient.", needs: ["name"] },
    { text: "Never started: {name}. About {beat} to beat.", needs: ["name", "beat"] },
    { text: "{name} takes up {size} and has never been opened.", needs: ["name", "size"] },
    { text: "Perhaps today is the day for {name}.", needs: ["name"] },
  ]),
  classic: bank("classic", [
    { text: "{name}, sir. {played} together, and not a visit {since}.", needs: ["name", "played", "since"] },
    { text: "You gave {name} {played}. Another round?", needs: ["name", "played"] },
    { text: "An old love: {name}. Last played {when}.", needs: ["name", "when"] },
    { text: "{name} hasn't seen you {since}. It might be time.", needs: ["name", "since"] },
    { text: "{played} in {name}. Some things are worth repeating.", needs: ["name", "played"] },
  ]),
  time: bank("time", [
    { text: "Good morning, sir. A few ideas for the day.", when: morning },
    { text: "Morning. Here's what I'd play first.", when: morning },
    { text: "Good morning. Something to start the day, perhaps.", when: morning },
    { text: "Morning, sir. I've picked a few.", when: morning },
    { text: "Good afternoon, sir. A few suggestions.", when: afternoon },
    { text: "This afternoon, I'd play one of these.", when: afternoon },
    { text: "Afternoon. Here's what I'd consider.", when: afternoon },
    { text: "Good afternoon. The shortlist, sir.", when: afternoon },
    { text: "Good evening, sir. Tonight's shortlist.", when: evening },
    { text: "Evening. I'd play one of these tonight.", when: evening },
    { text: "Good evening. A few ideas for tonight.", when: evening },
    { text: "Tonight, sir, I'd suggest one of these.", when: evening },
    { text: "It's late, sir. Something short, perhaps.", when: night },
    { text: "At this hour I'd keep it brief.", when: night },
    { text: "Still up, sir? A few ideas.", when: night },
    { text: "A late one. Here's what I'd play.", when: night },
    { text: "It's past midnight. Something short, perhaps.", when: pastMidnight },
    { text: "Past midnight. One of these, and then bed, perhaps.", when: pastMidnight },
  ]),
  // Greetings that suit any hour: with the time of day's own, never fewer than nine to choose from.
  greeting: bank("greeting", [
    "A few ideas, sir.",
    "Here's what I'd play.",
    "I've picked a few for you.",
    "Some suggestions, sir.",
    "Here's the shortlist.",
  ]),
  surprise: bank("surprise", [
    { text: "I've chosen for you, sir. No refunds on fate.", needs: ["name"] },
    { text: "{name}. You haven't played it {since}.", needs: ["name", "since"] },
    { text: "Chance says {name}. I'm inclined to agree.", needs: ["name"] },
    { text: "Your surprise: {name}. Installed and waiting.", needs: ["name"] },
    { text: "{name}, sir. Not played {since}; that seems long enough.", needs: ["name", "since"] },
    { text: "Never played, as it happens: {name}.", needs: ["name"], when: (f) => !!f.neverPlayed },
    { text: "The draw says {name}.", needs: ["name"] },
    { text: "{name}, picked at random. About {beat} to beat.", needs: ["name", "beat"] },
  ]),
  // For any game, whatever the reason: with the situation's own, never fewer than nine to choose from.
  any: bank("any", [
    { text: "{name}, sir. I'd start there.", needs: ["name"] },
    { text: "I'd play {name}.", needs: ["name"] },
    { text: "{name} seems a sound choice.", needs: ["name"] },
    { text: "My suggestion: {name}.", needs: ["name"] },
    { text: "{name}. A reasonable way to spend an hour or two.", needs: ["name"] },
    { text: "Consider {name}, sir.", needs: ["name"] },
    { text: "{name} is worth your time.", needs: ["name"] },
    { text: "If you're asking me, {name}.", needs: ["name"] },
    { text: "{name}. You could do worse.", needs: ["name"] },
    { text: "{name} is ready when you are.", needs: ["name"] },
  ]),
};
