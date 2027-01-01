// Core 4.1.0 (drawing 47): many ways of asking for a game, and what comes back.
import assert from "node:assert/strict";
import test from "node:test";
import { answerAsk, isGameAsk, parseAsk, pillWords, shorter, toggled, without } from "./askRules.ts";

const say = (pill) => { const { text, values } = pillWords(pill); return text.replace(/\{(\w+)\}/g, (_, key) => values[key]); };
const pills = (words) => parseAsk(words).map(say).join(", ");

test("the sentence becomes pills, however he says it", () => {
  for (const [words, expected] of [
    ["Something from my backlog, an RPG, under 15 hours", "Backlog, RPG, Under 15 hours"],
    ["A racing RPG under 5 hours", "RPG, Racing, Under 5 hours"],
    ["under 10 hours and not started", "Under 10 hours, Not started"],
    ["two players tonight", "Two players"],
    ["an rpg under fifteen hours", "RPG, Under 15 hours"],
    ["a role-playing game that's less than twenty hours", "RPG, Under 20 hours"],
    ["a JRPG", "JRPG"],
    ["something short", "Under 8 hours"],
    ["something quick and scary", "Horror, Under 8 hours"],
    ["a shooter with no more than 12 hours", "Shooter, Under 12 hours"],
    ["platformer, 10 hours or less, already installed", "Platformer, Under 10 hours, Installed only"],
    ["a long open world game", "Open world, Over 40 hours"],
    ["more than 30 hours", "Over 30 hours"],
    ["something between 5 and 10 hours", "5 to 10 hours"],
    ["five to ten hours", "5 to 10 hours"],
    ["a puzzle game I haven't played", "Puzzle, Not started"],
    ["something I never started", "Not started"],
    ["something I haven't started yet, racing", "Racing, Not started"],
    ["something unplayed", "Not started"],
    ["something I can finish in one evening", "Under 5 hours"],
    ["a game for this weekend", "Under 12 hours"],
    ["co-op with a friend", "Two players"],
    ["couch co op for four players", "4 players"],
    ["a game to play with my wife", "Two players"],
    ["single player strategy", "Strategy, Single player"],
    ["no horror, something relaxing", "No horror, Relaxed"],
    ["an adventure but not a shooter", "No shooter, Adventure"],
    ["an old N64 game", "Nintendo 64"],
    ["something retro", "Retro"],
    ["a PlayStation 2 rpg", "RPG, PlayStation 2"],
    ["a super nintendo platformer", "Platformer, SNES"],
    ["something not too long", "Under 15 hours"],
    ["I only have half an hour", "Under 2 hours"],
    ["a couple of hours", "Under 3 hours"],
    ["a 10 hour game", "7 to 13 hours"],
    ["around 20 hours", "14 to 26 hours"],
    ["1.5 hours", "Under 2 hours"],
    ["something I've started, nearly done", "Started"],
    ["what should I play", ""],
    ["a metroidvania ready to play", "Metroidvania, Installed only"],
    ["a rhythm game", "Music"],
    ["play something again, a fighting game", "Fighting, Finished before"],
    ["", ""],
  ]) assert.equal(pills(words), expected, words);
});

test("asks for a game are told from asks for the house, a song or a film", () => {
  for (const yes of ["what should I play", "find me an RPG under 15 hours", "something from my backlog", "show me a short game", "give me a racing game", "I want to play something scary", "something to play with a friend"]) assert.equal(isGameAsk(yes), true, yes);
  for (const no of ["play some music", "turn on the lights", "what's the weather", "play a movie", "is there anything on tv", "volume up", "open Hades", "how long is Okami", "remind me in 2 hours", "pick up my dry cleaning"]) assert.equal(isGameAsk(no), false, no);
  assert.equal(isGameAsk("an RPG", true), true, "on the Play tab a pill is enough");
  assert.equal(isGameAsk("turn off the lights", true), false);
});

const game = (id, more = {}) => ({ id, name: id, genres: ["RPG"], features: ["Single-player"], hours: 12, minutes: 0, installed: false, console: null, backlog: null, finished: false, since: 2024, ...more });

test("three to five of his own, each with one line of why", () => {
  const all = [game("Lantern", { backlog: "first" }), game("Paper", { hours: 14 }), game("Amber", { hours: 9 }), game("Harbor", { hours: 11, installed: true }), game("Mystery", { hours: null }), game("Long", { hours: 60 }), game("Done", { finished: true }), game("Left", { dropped: true }), game("Race", { genres: ["Racing"] }), game("Nokind", { genres: [] })];
  const answer = answerAsk(all, parseAsk("an rpg under 15 hours"));
  assert.deepEqual(answer.games.map(({ game }) => game.name), ["Lantern", "Harbor", "Amber", "Paper", "Mystery"]);
  assert.deepEqual(answer.games.map(({ why }) => why.kind), ["next", "installed", "never", "never", "unknown"]);
  assert.equal(answer.dropped, null);
  assert.equal(answer.unknown, 1, "a game whose kind Core doesn't know yet is counted, not guessed");
  assert.equal(answerAsk(all, parseAsk("an rpg under 15 hours"), [{ name: "Quiet Orbit", genres: ["RPG"] }]).games.at(-2).why.name, "Quiet Orbit");
});

test("nothing fits: he says which rule he let go, the closest first", () => {
  const all = [game("Neon", { genres: ["Racing", "RPG"], hours: 7 }), game("Tide", { genres: ["Racing", "RPG"], hours: 10 }), game("Paper", { hours: 14 })];
  const answer = answerAsk(all, parseAsk("a racing rpg under 5 hours"));
  assert.equal(say(answer.dropped), "Under 5 hours");
  assert.deepEqual(answer.games.map(({ game, why }) => [game.name, why.kind, why.hours]), [["Neon", "over", 2], ["Tide", "over", 5]]);
  const either = answerAsk([game("Wheels", { genres: ["Racing"], hours: 10 }), game("Paper", { hours: 14 })], parseAsk("a racing rpg under 5 hours"));
  assert.deepEqual(either.games.map(({ game, why }) => [game.name, why.kind, why.has]), [["Wheels", "only", "Racing"], ["Paper", "only", "RPG"]]);
  assert.equal(answerAsk([], parseAsk("an rpg")).none, true);
  assert.equal(answerAsk([game("Race", { genres: ["Racing"] })], parseAsk("an rpg")).none, true, "one rule and nothing for it: he says so, and shows nothing wrong");
});

test("players: only games that say so; a finished game comes back only when asked for", () => {
  const all = [game("Couch", { features: ["Shared/Split Screen Co-op"] }), game("Solo"), game("Unsaid", { features: [] }), game("Old", { finished: true })];
  assert.deepEqual(answerAsk(all, parseAsk("two players")).games.map(({ game }) => game.name), ["Couch"]);
  assert.deepEqual(answerAsk(all, parseAsk("something to play again")).games.map(({ game }) => game.name), ["Old"]);
});

test("a pill off, Shorter and Installed only change the row in place", () => {
  let now = parseAsk("an rpg under 15 hours");
  now = shorter(now);
  assert.equal(now.map(say).join(", "), "RPG, Under 12 hours");
  assert.equal(shorter([{ kind: "genre", genre: "rpg" }]).map(say).join(", "), "RPG, Under 10 hours");
  assert.equal(shorter([{ kind: "length", under: 2 }]), null);
  assert.equal(without(now, { kind: "genre", genre: "rpg" }).map(say).join(), "Under 12 hours");
  assert.equal(toggled(toggled(now, { kind: "installed" }), { kind: "installed" }).length, now.length);
});
