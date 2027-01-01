import test from "node:test";
import assert from "node:assert/strict";
import { streamGain, streamKeptUntil } from "./gameStream.ts";

const now = 1_798_000_000_000;
const address = (seconds) => "https://rr1---sn-a.googlevideo.com/videoplayback?expire=" + (now / 1000 + seconds) + "&id=1";

test("an address is kept until shortly before it expires, never past four hours", () => {
  assert.equal(streamKeptUntil(address(3600), now), now + 45 * 60_000);
  assert.equal(streamKeptUntil(address(6 * 3600), now), now + 240 * 60_000);
  assert.ok(streamKeptUntil(address(600), now) <= now);
  assert.equal(streamKeptUntil("https://rr1---sn-a.googlevideo.com/videoplayback", now), now + 15 * 60_000);
  assert.equal(streamKeptUntil("nothing", now), now + 15 * 60_000);
});

test("a louder track is lowered, a quieter one raised, an unknown one left alone", () => {
  assert.ok(Math.abs(streamGain(-2.1) - 1) < .001);
  assert.ok(Math.abs(streamGain(3.9) - 10 ** (-6 / 20)) < .001);
  assert.ok(streamGain(-9) > 1);
  assert.equal(streamGain(40), .15);
  assert.equal(streamGain(-60), 3.2);
  assert.equal(streamGain(undefined), 1);
  assert.equal(streamGain(NaN), 1);
});
