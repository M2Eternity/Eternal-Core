// Core 4.1.0 (M41Nuvio, drawing 112). The Rust side's own tests talk to a small stand-in server (nuvio_fake.rs).
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { awayLine, crossed, faceColour, firstStep, initial, toBring, whatIsThere } from "./nuvioRules.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8").replace(/\r\n/g, "\n");
function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { if (name !== "node_modules" && name !== "target") yield* files(path); }
    else if (/\.(rs|ts|tsx|js|mjs)$/.test(name) && !path.endsWith("nuvio.test.mjs")) yield path;
  }
}

// Calls that replace a whole list at Nuvio, or wipe a profile. Core adds, changes and takes out named rows, and nothing else.
const NEVER = ["sync_push_profiles", "sync_delete_profile_data", "sync_push_library", "sync_push_addons", "sync_push_collections",
  "sync_push_profile_settings", "sync_push_settings", "sync_push_home_catalog_settings", "sync_push_plugins"];

test("no call that replaces a whole list or deletes a profile's data is anywhere in Core's code", () => {
  const pattern = new RegExp(`\\b(${NEVER.join("|")})\\b`);
  for (const dir of ["src", "src-tauri/src"]) for (const path of files(join(root, dir))) {
    const hit = pattern.exec(readFileSync(path, "utf8"));
    assert.equal(hit, null, `${path} names ${hit?.[0]}`);
  }
});

test("Core calls only what Nuvio's public page lists, at one address", () => {
  const client = read("src-tauri/src/eternal/nuvio_client.rs");
  const called = new Set([...client.matchAll(/"(sync_\w+)"/g)].map((match) => match[1]));
  assert.deepEqual([...called].sort(), ["sync_delete_library_items", "sync_delete_watch_progress", "sync_get_library_delta_cursor", "sync_get_watch_progress_delta_cursor",
    "sync_pull_library", "sync_pull_library_delta", "sync_pull_profiles", "sync_pull_watch_progress", "sync_pull_watch_progress_delta", "sync_pull_watched_items", "sync_push_library_items", "sync_push_watch_progress"]);
  assert.deepEqual([...client.matchAll(/"https:\/\/[^"]+"/g)].map((match) => match[0]), ['"https://api.nuvio.tv"']);
  assert.match(client, /nuvio\.tv\/docs\/server-api/);
  assert.doesNotMatch(client, /\.(put|patch|delete)\(/, "no whole-row writes or deletes past the named calls");
});

test("the password and the tokens: sent once, wiped, never logged, never in a file, never back to the page", () => {
  const rust = read("src-tauri/src/eternal/nuvio.rs"), client = read("src-tauri/src/eternal/nuvio_client.rs");
  assert.match(client, /impl Drop for Secret/);
  assert.match(rust, /Secret::new\(password\)/);
  for (const line of (rust + client).split("\n").map((text) => text.slice(text.search(/log::|println|dbg!/))).filter((text) => /^(log::|println|dbg!)/.test(text))) assert.doesNotMatch(line, /\.show\(\)|password|email|access|refresh|url|address|\bwho\b/i, line.trim());
  assert.match(rust, /set_held\(TOKEN, session\.refresh\.show\(\)\)/);
  const kept = rust.slice(rust.indexOf("struct Account {"), rust.indexOf("struct Live {"));
  assert.doesNotMatch(kept, /token|password|email/i);
  const page = read("src/eternal/nuvio/NuvioSetup.tsx");
  assert.match(page, /password\.current = "";\n\s+setTyped\(0\);\n\s+const list = await/, "gone from the page before the answer comes");
  assert.doesNotMatch(page + read("src/eternal/nuvio/nuvioLink.ts"), /localStorage|console\.|api\.log/);
});

test("with no Nuvio account every call goes to Stremio as before", () => {
  const aster = read("src/asterApi.ts");
  assert.match(aster, /stremioAddons = \(\) => nuvioOn\(\) \? nuvioAddons\(\) : stremioOwnAddons\(\)/);
  assert.match(aster, /cinemaAccountLibrary = \(\) => nuvioOn\(\) \? nuvioLibrary\(\) : stremioOwnLibrary\(\)/);
  assert.match(aster, /stremioProfile: nuvio \|\| status\?\.profile \|\| "guest"/);
  assert.match(read("src/eternal/nuvio/nuvioLink.ts"), /const NONE: NuvioStatus = \{ signedIn: false, on: false/);
});

test("the setup starts where it stopped", () => {
  assert.equal(firstStep({ signedIn: false, profile: null, settled: false }), "sign-in");
  assert.equal(firstStep({ signedIn: true, profile: null, settled: false }), "profile");
  assert.equal(firstStep({ signedIn: true, profile: {}, settled: false }), "bring");
  assert.equal(firstStep({ signedIn: true, profile: {}, settled: true }), "done");
  assert.equal(firstStep({ signedIn: false, profile: {}, settled: true }), "sign-in", "its sign-in ran out");
});

const list = [
  { id: "tt1", type: "movie", name: "One", saved: true, poster: "https://p/1" },
  { id: "tt2", type: "series", name: "Two", saved: true, videoId: "tt2:1:3", position: 600, duration: 2400, lastWatched: "2026-12-30T20:00:00.000Z", poster: "https://p/2" },
  { id: "tt3", type: "movie", name: "Three", saved: false, position: 60, duration: 6000, lastWatched: "2026-12-31T20:00:00.000Z", poster: "https://p/3" },
  { id: "x", type: "channel", name: "Not a title", saved: true }];
test("what is at Stremio is counted before anything is asked", () => {
  const found = whatIsThere(list, 9);
  assert.deepEqual([found.library, found.half, found.addons], [2, 2, 9]);
  assert.deepEqual(found.pictures.map((picture) => [picture.name, picture.share]), [["Three", .01], ["Two", .25]]);
  assert.equal(toBring(list).length, 3);
  assert.equal(toBring(list)[1].watchedMs, Date.parse("2026-12-30T20:00:00.000Z"));
});

test("the films cross one after the other and are all over at the end", () => {
  assert.deepEqual([0, 1, 2].map((index) => crossed(index, 3, 0, 184)), [0, 0, 0]);
  assert.deepEqual([0, 1, 2].map((index) => crossed(index, 3, 184, 184)), [1, 1, 1]);
  assert.ok(crossed(0, 3, 60, 184) > crossed(1, 3, 60, 184));
});

test("Health says one calm line while Nuvio is away, and nothing otherwise", () => {
  const clock = () => "9:12 PM";
  assert.equal(awayLine({ on: false, awaySince: 5, again: false, waiting: 1 }, clock), null);
  assert.equal(awayLine({ on: true, awaySince: null, again: false, waiting: 0 }, clock), null);
  const line = awayLine({ on: true, awaySince: 5, again: false, waiting: 1 }, clock);
  assert.equal(line.title, "Nuvio isn't answering");
  assert.match(line.detail, /Your place goes up as soon as it's back\. Since \{time\}\./);
  assert.match(awayLine({ on: true, awaySince: 5, again: true, waiting: 0 }, clock).title, /sign in again/);
});

test("a face has a letter and a colour", () => {
  assert.equal(initial(" élan"), "É");
  assert.equal(faceColour("#1E88E5"), "#1E88E5");
  assert.equal(faceColour("url(x)"), "#E0314A");
});
