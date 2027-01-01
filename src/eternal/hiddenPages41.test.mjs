// Core 4.1.0 (his 4.0.1 tour, item 27: Core stopped answering for 2 to 6 s, often 90 s apart). Every 90 s the friends list
// made two hidden Steam pages and threw them away, each on Core's main thread. These read the Rust sources: Steam's reads
// share one kept page, a hidden page is made in turn and in a still moment, and every other hidden page has a name for the
// watch. A file that starts making hidden pages must do one of the two. Run with: node --test src/eternal/hiddenPages41.test.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../src-tauri/src/", import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), "utf8").replace(/\r\n/g, "\n");
/** Outside pages he sees or asks for himself (sign-ins, an article, a shop): none of them comes round by itself. */
const ASKED_FOR = new Set(["artwork_account.rs", "amazon_signin.rs", "ea_library.rs", "epic_signin.rs", "external_stores.rs", "spotify_web.rs", "discord_account.rs", "news_article.rs",
  "guide.rs", "youtube_music.rs", "ubisoft_direct/signin.rs", "eternal/shop_window.rs"]);

function files(dir = "") {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const path = dir ? `${dir}/${name}` : name;
    return statSync(join(ROOT, path)).isDirectory() ? files(path) : name.endsWith(".rs") ? [path] : [];
  });
}

test("every page made out of sight is made in turn or named", () => {
  const unnamed = files().filter((path) => {
    const text = read(path);
    return /Webview(Window)?Builder::new/.test(text) && /WebviewUrl::External/.test(text) && /\.visible\(false\)/.test(text) && !/hidden_view::(turn|making)\(/.test(text) && !ASKED_FOR.has(path);
  });
  assert.deepEqual(unnamed, [], "wrap the making in hidden_view::turn (reads that come round) or hidden_view::making");
});

test("Steam's reads share one kept page and never destroy it after an answer", () => {
  const reads = read("steam_account_web.rs");
  assert.match(reads, /crate::eternal::steam_reader::open\(app, &url,/);
  assert.match(reads, /if !login \{ crate::eternal::steam_reader::done\(app, &window, result\.is_ok\(\)\); return result; \}/);
  const kept = read("eternal/steam_reader.rs");
  assert.match(kept, /if KEPT\.swap\(false, Ordering::AcqRel\) \{\n\s+if let Some\(window\) = app\.get_webview_window\(LABEL\) \{ if window\.navigate\(url\.clone\(\)\)\.is_ok\(\) \{ return Ok\(window\); \} \}/);
  const keep = Number(/const KEEP: Duration = Duration::from_secs\((\d+) \* 60\)/.exec(kept)[1]) * 60;
  assert.ok(keep > 90, "the friends are read about every 90 s: the page outlives the gap");
  assert.match(read("lib.rs"), /eternal::steam_reader::close_window\(window\.app_handle\(\)\)/, "Core closing closes it");
});

test("the watch sees a hold of a quarter of a second and says what made it", () => {
  assert.match(read("eternal/hang_watch.rs"), /pub const SHORT_MS: u64 = 250;/);
  assert.match(read("eternal/main_watch.rs"), /hidden_view::being_made\(\)/);
  assert.match(read("guide.rs"), /hidden_view::pad_seen\(buttons, &axes\)/);
});
