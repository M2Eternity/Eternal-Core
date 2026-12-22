// Core 2.4.0 (2.3.0 tour, "game art should be free to be whatever size it needs"): Club's art spots keep their height and
// the width follows the picture: no crop (object-fit: cover) and no black bars once a picture has loaded.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("a loaded picture sets its own width at the spot's height", () => {
  const css = readFileSync(new URL("./club.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const rule = css.slice(css.lastIndexOf(".core-club-art.has-shape img"));
  assert.match(rule, /width: auto; height: 100%/);
  assert.match(rule, /object-fit: contain; background: none/);
  const tab = readFileSync(new URL("./ClubTab.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(tab, /has-shape/);
});
