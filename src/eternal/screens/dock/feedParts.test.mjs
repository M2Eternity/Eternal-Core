// Core 4.1.0 (his 4.0.1 tour, item 28): the monitor is sent only what changed, when it changed, and a second's look costs the
// TV next to nothing. Run with: node --test src/eternal/screens/dock/feedParts.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MOVING_WAIT_MS, partSender, remembered, waitsForHim, withParts } from "./feedParts.ts";
import { friendOrder, playedLine, startList } from "./rules.ts";
import { adultWhy, withoutAdult } from "../../adult/adultRules.ts";

const plain = (value) => JSON.parse(JSON.stringify(value));

test("a piece is made again only when something it reads changed", () => {
  let made = 0;
  const piece = remembered((list, minute) => { made++; return [...list, minute]; });
  const list = [1];
  const first = piece(list, 5);
  assert.equal(piece(list, 5), first, "the very same object, so nothing is compared further on either");
  piece(list, 6); piece([1], 6);
  assert.equal(made, 3);
});

test("the first message is whole, then only the parts that changed, then nothing", () => {
  const sent = [];
  const channel = partSender((message) => sent.push(plain(message)));
  let has = null;
  const take = () => { has = withParts(has, sent.at(-1)); };
  const windows = [{ id: "film" }];
  channel.push({ windows, songAt: 0.1, launch: null }); take();
  assert.deepEqual(has, { windows: [{ id: "film" }], songAt: 0.1, launch: null });
  const kept = has.windows;
  assert.equal(channel.push({ windows, songAt: 0.1, launch: undefined }), false, "nothing changed: nothing goes out");
  channel.push({ windows: [{ id: "film" }], songAt: 0.2, launch: null }); take();
  assert.equal(sent.length, 2);
  assert.ok(!JSON.stringify(sent[1]).includes("film"), "only the song's place travels");
  assert.equal(has.songAt, 0.2);
  assert.equal(has.windows, kept, "the monitor draws nothing again that didn't change");
  channel.push({ windows: [], songAt: 0.2, launch: null }); take();
  assert.deepEqual(has, { windows: [], songAt: 0.2, launch: null }, "a part can go empty");
  channel.reset();
  channel.push({ windows: [], songAt: 0.2, launch: null });
  assert.deepEqual(withParts(null, sent.at(-1)), has, "the monitor's window started again: whole once more");
  assert.equal(withParts(null, sent[1]), null, "a part before anything whole waits for the whole");
  assert.equal(withParts(has, null), null, "a page whose data went away");
});

test("the monitor waits while he moves, three seconds at most", () => {
  assert.equal(waitsForHim(true, 1000, 1500), true);
  assert.equal(waitsForHim(false, 1000, 1500), false);
  assert.equal(waitsForHim(true, 1000, 1000 + MOVING_WAIT_MS), false);
});

test("three games to start still come Quick Resume first, then the last played", () => {
  const now = Date.UTC(2027, 0, 1, 18);
  const game = (id, days) => ({ id, name: id, installed: true, kind: "game", playtimeMinutes: 90, lastPlayed: now / 1000 - days * 86_400 });
  assert.deepEqual(startList([game("a", 3), game("b", 1), game("c", 2), game("d", 9)], ["d"], now).map((row) => row.game.id), ["d", "b", "c"]);
  assert.deepEqual(startList([game("a", 3)], ["x"], now).map((row) => row.game.id), ["a"]);
});

// A second's look, before and after, with a library like his: 2,400 games (1,500 played), 260 settings, 60 friends online.
test("measured: a second's look costs the TV a hundredth of what it did, and sends a few words", () => {
  const now = Date.UTC(2027, 0, 1, 18);
  const games = Array.from({ length: 2400 }, (_, at) => ({ id: `game:${at}`, name: `Harbor Lights ${at}`, installed: at % 5 === 0 || at < 1500, hidden: false, kind: "game",
    site: null, lastPlayed: at < 1500 ? now / 1000 - at * 3600 : 0, playtimeMinutes: at * 3, art: { hero: [`D:\\Art\\hero-${at}.jpg`], cover: [`D:\\Art\\cover-${at}.jpg`] } }));
  const defaults = Object.fromEntries(Array.from({ length: 260 }, (_, at) => [`setting${at}`, at % 4 ? at : [at]]));
  const saved = { adultMarks: { "game:7": true }, setting3: 9 };
  const found = {};
  const people = Array.from({ length: 60 }, (_, at) => ({ key: `steam:${at}`, name: `Friend ${at}`, line: at % 3 ? "Online" : "In Harbor Lights 4", playing: at % 3 === 0 }));
  const settings = () => ({ ...defaults, ...saved });
  const wasAdult = (id) => adultWhy(id, settings().adultMarks ?? {}, found).adult;
  const extra = (start, friends, songAt) => ({ achievements: null, friends: friends.slice(0, 2), notices: [], windows: [], launch: null, tonight: null, start, songAt });

  // 4.0.1: everything from the whole library, once a second (its own startList wrote a line for every game played).
  let text = "";
  let sentBefore = 0;
  const before = (songAt) => {
    const adult = new Set(games.filter((game) => wasAdult(game.id)).map((game) => game.name.toLowerCase()));
    const friends = friendOrder(people.map((friend) => adult.size && [...adult].some((name) => friend.line.toLowerCase().includes(name)) ? { ...friend, line: "Playing" } : friend));
    const played = withoutAdult(games, (game) => wasAdult(game.id)).filter((game) => game.installed && !game.hidden && game.lastPlayed > 0).sort((a, b) => b.lastPlayed - a.lastPlayed)
      .map((game) => ({ id: game.id, name: game.name, line: playedLine(game.lastPlayed, game.playtimeMinutes, now), art: game.art.hero[0] })).slice(0, 3);
    const next = JSON.stringify(extra(played, friends, songAt));
    if (next !== text) { text = next; sentBefore += next.length; }
  };
  // 4.1.0: the same pieces, as DockHands.tsx makes them.
  let sentAfter = 0;
  const marks = saved.adultMarks;
  const isAdult = (game) => adultWhy(game.id, marks, found).adult;
  const names = remembered((all) => all.filter(isAdult).map((game) => game.name.toLowerCase()));
  const friendsOf = remembered((list, adult) => friendOrder(list.map((friend) => adult.length && adult.some((name) => friend.line.toLowerCase().includes(name)) ? { ...friend, line: "Playing" } : friend)));
  const start = remembered((all, _minute) => startList(withoutAdult(all, isAdult), [], now).map(({ game, line }) => ({ id: game.id, name: game.name, line, art: game.art.hero[0] })));
  const channel = partSender((message) => { sentAfter += JSON.stringify(message).length; });
  const after = (songAt, minute) => channel.push(extra(start(games, minute), friendsOf(people, names(games)), songAt));

  const time = (run) => { const from = performance.now(); run(); return performance.now() - from; };
  const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  before(0); after(0, 0); // the first look builds everything in both
  const was = [], is = [];
  for (let second = 1; second <= 30; second++) { was.push(time(() => before(second / 200))); is.push(time(() => after(second / 200, 0))); }
  const line = `a second's look: ${middle(was).toFixed(1)} ms before, ${middle(is).toFixed(3)} ms now; sent in 30 s: ${sentBefore} letters before, ${sentAfter} now`;
  console.log(`# ${line}`);
  assert.ok(middle(is) * 20 < middle(was), line);
  assert.ok(sentAfter * 5 < sentBefore, line);
});

test("the monitor's own senders use it, and both sides agree", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const hands = read("./DockHands.tsx");
  assert.doesNotMatch(hands, /state\.games\.find\(/, "no search through the library at every look");
  assert.match(hands, /\}, \[shown, launching, game, lists, history, suspended, scores, xbox, ready, games\]\);/, "the song's place is no reason to send");
  assert.match(read("./DockFeed.tsx"), /sent\.current!\.push\(feed\)/);
  const dock = read("./Dock.tsx");
  assert.match(dock, /"core-dock-feed", \(\{ payload \}\) => setFeed\(\(has\) => withParts\(has, payload\)\)/);
  assert.match(dock, /\[channel\]: withParts\(all\[channel\] \?\? null, payload\)/);
  assert.match(read("../../settings.ts"), /if \(!merged \|\| merged\.of !== of\) merged = /, "settings are put together once a change");
});
