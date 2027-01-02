// Core 4.1.1 (his 4.1.0 tour: "Discord notification doesn't bring up discord"): A on a Discord notice opens Discord where it
// came from. Runs noticeOpen.ts itself, with the two modules it calls replaced by ones that write down what was asked.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

globalThis.asked = [];
const fakes = {
  "../../discord": `export const openDiscordTab = () => asked.push("tab"); export const openDiscordSection = (s) => asked.push("section " + s);
    export const queueDiscordConversation = (id) => asked.push("chat " + id);`,
  "./open": `export const openFriends = (service, to) => asked.push(service + " " + (to?.place ?? ""));`,
};
registerHooks({
  resolve: (name, context, next) => fakes[name] ? { url: `data:text/javascript,${encodeURIComponent(fakes[name])}`, shortCircuit: true } : next(name, context),
});
const { openFriendsFor, opensFriends } = await import("./noticeOpen.ts");
const notice = (category, media) => ({ id: "1", text: "x", tone: "info", at: 1, category, media });
const pressed = (entry) => { asked.length = 0; assert.equal(opensFriends(entry), true, "A has something to open"); openFriendsFor(entry); return [...asked]; };

test("a private message opens that chat", () => {
  assert.deepEqual(pressed(notice("discord", { kind: "message", discordFrom: { channel: "123456789012345678", dm: true } })), ["chat 123456789012345678", "tab"]);
});
test("a server's message, a friend coming online and an older notice open Discord's own places", () => {
  assert.deepEqual(pressed(notice("discord", { kind: "message", discordFrom: { channel: "123456789012345678", dm: false } })), ["section servers"]);
  assert.deepEqual(pressed(notice("discord", { kind: "friend" })), ["section friends"]);
  assert.deepEqual(pressed(notice("discord", undefined)), ["section dms"]);
});
test("Steam's notices open what they did", () => {
  assert.deepEqual(pressed(notice("steamFriends", { kind: "message" })), ["steam messages"]);
  assert.equal(opensFriends(notice("system", {})), false);
});
