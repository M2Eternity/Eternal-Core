// Run with: node --test src/eternal/youtube/youtube41.test.mjs
// Core 4.1.0: the YouTube page's other rows, a channel's page, his own order (M41Tube, item 19) and the way back to the card
// after a video (item 18).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { afterVideo, channelRows, findCard, homeRows, moveRow, NO_MORE, rowOrder, shownMore, startedLine, tenMinutes, YT_ROWS } from "./rules.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const video = (id, extra = {}) => ({ id, title: id, channel: "Slow Miles", channelId: "UCa", seconds: 1800, published: "Today", progress: null, thumb: null, section: "", live: false, ...extra });
const lists = { keep: [video("k", { progress: 0.5 })], subscriptions: [video("s1", { seconds: 500 }), video("s2")], later: [video("l")] };
const more = { forYou: [video("f", { seconds: 300 }), video("k")], live: [], channels: [{ id: "UCa", name: "Slow Miles", thumb: null, live: false }], like: [video("m")], playlists: [{ id: "PL1", title: "Trains", count: "3 videos", thumb: null }] };

test("Home's rows in the drawing's order; an empty row hides, and one YouTube didn't hand over is left out", () => {
  assert.deepEqual(homeRows(lists, more).map((row) => row.id), ["keep", "subscriptions", "later", "forYou", "channels", "ten", "like", "playlists"], "no one is live: no row");
  assert.deepEqual(homeRows(lists, NO_MORE).map((row) => row.id), ["keep", "subscriptions", "later", "ten"]);
  assert.deepEqual(homeRows(lists, more).find((row) => row.id === "forYou").items.map((one) => one.id), ["f"], "what he started isn't offered as new");
  assert.equal(homeRows(lists, more, undefined, "The last one").find((row) => row.id === "like").note, "The last one");
});

test("ten minutes: short, not started, not live, once each", () => {
  const short = tenMinutes({ keep: [], subscriptions: [video("a", { seconds: 600 }), video("b", { seconds: 600, progress: 0.3 }), video("c", { seconds: 0, live: true }), video("d", { seconds: 60 })], later: [video("a", { seconds: 600 })] }, NO_MORE);
  assert.deepEqual(short.map((one) => one.id), ["a"]);
});

test("his own order and the rows he turned off", () => {
  assert.deepEqual(rowOrder([]), YT_ROWS.map((row) => row.id));
  const moved = moveRow(rowOrder([]), "ten", -1);
  assert.ok(moved.indexOf("ten") < moved.indexOf("channels"));
  assert.deepEqual(moveRow(moved, moved[0], -1), moved, "the first can't go higher");
  assert.deepEqual(rowOrder(["later", "nonsense", "later", "keep"]).slice(0, 3), ["later", "keep", "subscriptions"], "a row he never placed comes after");
  assert.ok(!homeRows(lists, more, { order: [], off: ["playlists"] }).some((row) => row.id === "playlists"));
});

test("after a video its card shows where he is, in every row; a finished one leaves Keep watching (item 18)", () => {
  const begun = afterVideo({ lists, more }, "s2", 900, 1800);
  assert.deepEqual(begun.lists.keep.map((one) => one.id), ["s2", "k"]);
  assert.equal(begun.lists.subscriptions[1].progress, 0.5);
  assert.deepEqual(afterVideo({ lists, more }, "k", 1790, 1800).lists.keep, []);
  assert.equal(afterVideo({ lists, more }, "k", 10, 0).lists, lists, "no length known: nothing changes");
});

test("the focus goes back to the same card, also when it moved", () => {
  const rows = (list, extra = more) => homeRows(list, extra);
  const before = rows(lists);
  assert.deepEqual(findCard(before, { row: "subscriptions", item: "s2" }, { row: 0, col: 0 }), { row: 1, col: 1 });
  const after = rows(afterVideo({ lists, more }, "s2", 900, 1800).lists);
  const at = findCard(after, { row: "subscriptions", item: "s2" }, { row: 1, col: 1 });
  assert.equal(after[at.row].items[at.col].id, "s2");
  assert.deepEqual(findCard(before, { row: "gone", item: "gone" }, { row: 99, col: 99 }), { row: before.length - 1, col: 0 });
  assert.deepEqual(findCard([], null, { row: 3, col: 2 }), { row: 0, col: 0 });
});

test("a channel's page: what he started first, then new, then most watched when YouTube has it", () => {
  const page = channelRows("UCa", { newest: [video("n1"), video("n2", { progress: 0.4 })], popular: [] }, [...lists.keep, video("other", { channelId: "UCb", progress: 0.5 })]);
  assert.deepEqual(page.rows.map((row) => row.id), ["started", "new"]);
  assert.deepEqual(page.rows[0].items.map((one) => one.id), ["k", "n2"]);
  assert.equal(startedLine(page.started), "Two videos you haven't finished");
  assert.equal(startedLine(1), "One video you haven't finished");
  assert.equal(startedLine(0), "");
});

test("what he hid stays hidden in the new rows", () => assert.deepEqual(shownMore(more, { m: 1 }).like, []));

test("leaving the video Core opened closes the page; All of YouTube stays in YouTube (item 18)", () => {
  const rules = (0, eval)(read("../../../src-tauri/src/eternal/yt_skip.js"))({ rulesOnly: true });
  assert.equal(rules.leaves("#/watch?v=AAAAAAAAAAA", 10), false, "still a video (the next one, say)");
  assert.equal(rules.leaves("#/browse?c=FEwhat_to_watch", 300), true, "B just before");
  assert.equal(rules.leaves("#/browse?c=UCabc", 60_000), false, "he opened the channel from the video");
  assert.equal(rules.leaves("#/", 60_000), true, "YouTube's own front, however he got there");
  const site = read("../../components/YouTubeSite.tsx");
  assert.ok(site.indexOf("await beforeYouTube(!!videoId)") > 0 && site.indexOf("await beforeYouTube(!!videoId)") < site.indexOf('invoke("open_youtube_site"'), "said before it opens");
  const store = read("./youtube.ts");
  assert.match(store, /openAllOfYouTube[\s\S]*youtubeSiteVideo: undefined/);
});

test("YouTube's For you isn't renamed to Jarvis", () => {
  assert.match(read("./RowsSheet.tsx"), /title === "For you" \? title : t\(title\)/);
  assert.match(read("./YouTubePage.tsx"), /\{rowName\(entry\.title\)\}/);
});
