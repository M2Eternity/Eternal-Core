import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// The page script that reads Discord's data runs here over stand-in stores holding sample data.
const source = readFileSync(new URL("../src-tauri/src/discord_api.js", import.meta.url), "utf8");
const me = "100000000000000001", known = "100000000000000002", unknown = "100000000000000003";
const guild = "200000000000000001", room = "200000000000000002";

function client({ states = {}, heard, connected = true } = {}) {
  const users = { [me]: { id: me, username: "me" }, [known]: { id: known, username: "marco" } }, sent = [];
  const flux = { dispatch: event => { sent.push(event); if (event.type === "GUILD_MEMBERS_REQUEST") users[unknown] = { id: unknown, username: "giulia" }; } };
  const channel = { id: room, type: 2, name: "Lounge", guild_id: guild };
  const store = (name, methods) => ({ getName: () => name, addChangeListener() {}, _dispatcher: flux, ...methods });
  const modules = [
    store("UserStore", { getCurrentUser: () => users[me], getUser: id => users[id] }),
    store("GuildStore", { getGuild: id => ({ id, name: "Server" }) }),
    store("ChannelStore", { getChannel: id => id === room ? channel : undefined, getMutableGuildChannelsForGuild: () => ({ [room]: channel }) }),
    store("PermissionStore", { can: () => true }),
    store("GuildMemberStore", { getMember: (_guild, id) => id === me ? { userId: me, roles: [] } : undefined }), // Core: its own roles tell whether that answer counts
    store("SelectedChannelStore", { getVoiceChannelId: () => connected ? room : null }),
    store("VoiceStateStore", { getVoiceStatesForChannel: id => id === room ? states : {}, getVoiceStates: () => ({}) }),
    store("RTCConnectionStore", { getChannelId: () => room, getState: () => "RTC_CONNECTED", getUserIds: () => heard && new Set(heard) }),
  ];
  const window = { __asterRequire: { c: Object.fromEntries(modules.map((exports, id) => [id, { exports }])) } };
  const context = vm.createContext({ window, location: { origin: "https://discord.com" }, document: {}, setTimeout, BigInt, Date, URLSearchParams });
  let last = 0;
  return { sent, async read(op, more = {}) {
    const job = "job" + ++last;
    vm.runInContext("(" + source.trim().replace(/;$/, "") + ")", context)({ job, op, ...more });
    while (!window.__asterJobs[job].done) await new Promise(resolve => setTimeout(resolve, 1));
    const { ok, data, error } = window.__asterJobs[job].result;
    assert.ok(ok, error);
    return data;
  } };
}

test("the server on screen is followed, once and not at every read", async () => {
  const discord = client({ connected: false, states: { [known]: { userId: known, channelId: room } } });
  const { channels } = await discord.read("channels", { guild });
  await discord.read("channels", { guild });
  assert.deepEqual(discord.sent.map(event => ({ ...event })), [{ type: "GUILD_SUBSCRIPTIONS", guildId: guild }]);
  assert.equal(channels[0].voiceUsers.map(user => user.name).join(), "marco");
});

test("whoever is heard in the call is shown even without an entry", async () => {
  const discord = client({ states: { [me]: { userId: me, channelId: room } }, heard: [me, known, unknown] });
  assert.equal((await discord.read("voice")).users.map(user => user.name).join(), "me,marco,giulia");
  assert.equal((await discord.read("voice")).users.length, 3);
  assert.equal(discord.sent.filter(event => event.type === "GUILD_MEMBERS_REQUEST").length, 1);
  assert.equal(discord.sent.filter(event => event.type === "GUILD_SUBSCRIPTIONS").length, 1);
});

test("nobody is added to a call that is not connected", async () => {
  const discord = client({ connected: false, heard: [known] });
  assert.equal((await discord.read("voice")).users.length, 0);
  assert.equal(discord.sent.length, 0);
});
