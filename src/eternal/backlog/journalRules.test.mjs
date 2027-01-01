// Core 4.1.0 (drawing 114): the journal's days, its last note and when it may ask.
import assert from "node:assert/strict";
import test from "node:test";
import { asksForNote, dayKey, dayName, journalDays, lastNote, playedText } from "./journalRules.ts";

const at = (day, hour, minute = 0) => new Date(2027, 0, day, hour, minute).getTime();
const note = (gameId, day, text, when = at(9, 23)) => ({ id: day, gameId, day, at: when, text });
const played = (day, minutes, achievements) => ({ day, minutes, first: null, last: null, achievements });

test("a day is there when he played, took a picture or left a note; newest first", () => {
  const days = journalDays([played("2027-01-02", 240), played("2027-01-08", 190, ["Beacon"])], [{ path: "b", at: at(8, 23) }, { path: "a", at: at(8, 21) }, { path: "c", at: at(5, 20) }],
    [note("a", "2027-01-08", "mill"), note("other", "2027-01-08", "no"), note("a", "2027-01-06", "only a note")], "a");
  assert.deepEqual(days.map((day) => day.day), ["2027-01-08", "2027-01-06", "2027-01-05", "2027-01-02"]);
  assert.deepEqual(days[0].shots.map((shot) => shot.path), ["a", "b"]);
  assert.equal(days[0].note.text, "mill");
  assert.deepEqual(days[0].achievements, ["Beacon"]);
  assert.equal(journalDays([played("2027-01-02", 1), played("2027-01-08", 1)], [], [], "a", true)[0].day, "2027-01-02", "start to end after finishing");
});

test("a picture after midnight stays with the evening it belongs to", () => {
  const days = journalDays([played("2027-01-08", 190)], [{ path: "late", at: at(9, 1, 30) }, { path: "morning", at: at(9, 9) }], [], "a");
  assert.deepEqual(days.map((day) => [day.day, day.shots.length]), [["2027-01-09", 1], ["2027-01-08", 1]]);
});

test("the last note greets him, unless it's a year old", () => {
  const notes = [note("a", "2027-01-02", "old"), note("a", "2027-01-08", "new"), note("b", "2027-01-09", "no")];
  assert.equal(lastNote(notes, "a", at(9, 20)).text, "new");
  assert.equal(lastNote(notes, "c", at(9, 20)), null);
  assert.equal(lastNote(notes, "a", at(9, 20) + 400 * 86_400_000), null);
});

test("asked only for a backlog game, after ten minutes, and never over a game", () => {
  const ok = { inBacklog: true, minutes: 20, otherRunning: false, coreInFront: true };
  assert.equal(asksForNote(ok), true);
  for (const no of [{ inBacklog: false }, { minutes: 4 }, { otherRunning: true }, { coreInFront: false }]) assert.equal(asksForNote({ ...ok, ...no }), false);
});

test("words for days and times", () => {
  assert.equal(playedText(190), "3 h 10 min");
  assert.equal(playedText(240), "4 h");
  assert.equal(playedText(50.4), "50 min");
  assert.equal(dayName("2027-01-09", at(9, 20)).kind, "today");
  assert.equal(dayName("2027-01-08", at(9, 1)).kind, "yesterday");
  assert.equal(dayName("2027-01-05", at(9, 1)).kind, "date");
  assert.equal(dayKey(at(9, 1)), "2027-01-09");
});
