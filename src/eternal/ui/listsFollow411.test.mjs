// Core 4.1.1 (his 4.1.0 tour: "Emulation graphics menu doesn't scroll"): a list longer than its box keeps to the page and brings
// the row with the focus into view. Measured in Chromium with Core's own CSS at 1280x720: before, 17 rows made the list's box 926 px
// tall on a 720 px page with nothing to scroll; now it is 530 px and scrolls its last 396 px.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("Emulation graphics: the list is no taller than the room under the heading", () => {
  const css = read("../emulation/emulation.css");
  assert.match(css, /\.emulation-graphics-settings:not\(\.is-embedded\) \.setup-emulation-graphics \{ grid-template-rows: minmax\(0, 1fr\);/);
  assert.match(css, /\.emulation-graphics-settings:not\(\.is-embedded\) \.setup-emulation-scroll \{ max-height: 100%; \}/);
});
test("lists that clip what doesn't fit follow the focus", () => {
  for (const [file, ref] of [["../emulation/MoveFromEmuDeck.tsx", "list"], ["../saves/HandheldsPage.tsx", "cards"]]) {
    const source = read(file);
    assert.match(source, new RegExp(`${ref}\\.current\\?\\.children\\[focus(\\.at)?\\]\\?\\.scrollIntoView\\(\\{ block: "nearest" \\}\\)`), file);
    assert.match(source, new RegExp(`ref=\\{${ref}\\}`), file);
  }
});
