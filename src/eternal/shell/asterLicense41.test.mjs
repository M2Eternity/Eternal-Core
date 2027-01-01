// Core 4.1.0: what Aster's license asks of Core (NOTICE.md, section 7 terms 1, 2 and 4), kept true.
// Run with: node --test src/eternal/shell/asterLicense41.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the Credits page is Core's, says what Core is based on, and that it's changed", () => {
  const page = read("src/components/AsterCredits.tsx");
  assert.match(page, /const BASED_ON = "Based on Aster by LoZazaMastro";/);
  assert.match(page, /const ASTER_PAGE = "https:\/\/github\.com\/LoZazaMastro\/Aster";/);
  assert.match(page, />\{BASED_ON\}<\/SetupAction>/, "said as it is, never through t(), which would write Core for Aster");
  assert.match(page, /<CoreOrb /);
  assert.doesNotMatch(page, /AccentedAsterLogo/);
  assert.match(read("src/eternal/shell/ChangedLine.tsx"), /Core is a changed version of it/);
});

test("Aster mode keeps Core's logo and name", () => {
  const marks = read("src/eternal/shell/marks.ts");
  assert.match(marks, /export const useCoreLogo = \(\): boolean => true;/);
  for (const file of ["AsterEye", "AsterLoader", "AsterIntro", "AsterListening", "AsterSearching", "asterScenes/LettersScene"]) {
    assert.match(read(`src/components/${file}.tsx`), /useCoreLogo as useCoreMarks/, file);
  }
  assert.match(read("src/eternal/shell/icons.ts"), /return coreLogoOn\(\) \?/);
});

test("the README is Core's own page: no picture or download of Aster's, and the credit with its link", () => {
  const page = read("README.md");
  assert.match(page, /Based on Aster by LoZazaMastro, https:\/\/github\.com\/LoZazaMastro\/Aster/);
  assert.match(page, /\(NOTICE\.md\)/);
  assert.match(page, /M2Eternity\/Eternal-Core\/releases/);
  assert.match(page, /Core-Setup\.exe/);
  assert.doesNotMatch(page, /docs\/readme|docs\/screens|Aster-Setup|ko-fi/i);
});
