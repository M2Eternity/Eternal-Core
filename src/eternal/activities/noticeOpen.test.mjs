// Core 3.5.0 (his 3.4.0 tour 32, board T34Activities): a game on TV is a notice in Needs you, and A plays what it carries.
import assert from "node:assert/strict";
import test from "node:test";
import { noticeOpener, registerNoticeOpen, runNoticeOpener } from "./noticeOpen.ts";
import { needsYou } from "./sortRules.ts";

test("a watch notice waits in Needs you and A runs its opener", () => {
  const notice = { id: "w", text: "Pistons at Timberwolves", category: "system", tone: "info", at: 1, media: { open: "core-watch", eventId: "nba:1" } };
  assert.equal(needsYou(notice), true);
  assert.equal(noticeOpener(notice), undefined, "nothing registered yet: an ordinary notice");
  let ran = null;
  registerNoticeOpen("core-watch", { label: "Watch", run: (n) => { ran = n.media.eventId; } });
  assert.equal(noticeOpener(notice).label, "Watch");
  assert.equal(runNoticeOpener(notice), true);
  assert.equal(ran, "nba:1");
  assert.equal(runNoticeOpener({ ...notice, media: { open: "aster-update" } }), false, "Aster's own words aren't openers");
});
