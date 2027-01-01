// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** What the assistant does once it has understood. Each command answers with a line of answers.txt and the real data in it. */
import { listen } from "@tauri-apps/api/event";
import { api, isTauri } from "../api";
import { invoke } from "../asterApi";
import { controllerBatteriesSnapshot, displayedControllerPercent } from "../controllerBatteryState";
import { DISCORD_HOME, discordMessagePreview, discordSnapshot, discordVoice, openDiscordFriend, openDiscordTab, queueDiscordPerson, readDiscordExcerpts, refreshDiscordState } from "../discord";
import { discordApi } from "../discordData";
import { finishDisplayMode, readDisplayModes, setDisplayHdr } from "../displayModes";
import { readAchievementList } from "../gameInfo";
import { AUDIO_ENDPOINT_CHANGE } from "../interfaceMusic";
import { scaleGame } from "../losslessScaling";
import { useLastMusicSource } from "../musicLastSource";
import { openAsterSettings, type SettingsCategory } from "../settingsRoute";
import { requestShellPowerAction } from "../shellPower";
import { closeRunning, gamesRunning, isGame, launch, launchFromDetails, openGameDetails, pauseSteamTransfer, resumeSteamTransfer, switchTo, useStore, type View } from "../store";
import type { Game } from "../types";
import { byteSize } from "../util";
import { fetchWeatherForecast, searchWeatherPlaces, weatherConditionName, weatherCoordinates } from "../weatherLocations";
import { addAlert, alerts, removeAlerts } from "./alerts";
import type { Answers, Details, Line } from "./answers";
import { choices, chosen, ofAlarm, purpose, readClock, told, wantsAll, type Part } from "./clock";
import type { Open } from "./decide";
import { inFront } from "./front";
import * as english from "./english";
import * as french from "./french";
import * as german from "./german";
import * as spanish from "./spanish";
import * as portuguese from "./portuguese";
import * as italian from "./italian";
import * as player from "./music";
import { allApps, allGames, best, findGame, friends, likeness, openGame, readFriends, type Friend } from "./names";
import { isTool } from "../eternal/utilities"; // Core 4.1.0 (item 29)
import { gameMinutes } from "../eternal/steamTypeRules";
import { loadLanguage, t, tIn } from "../i18n";
import * as settings from "./settings";
import type { AssistantLanguage } from "./session";

/** `after`: done when it has been said. `keep`: the sentence may be kept for next time. */
export type Outcome = { line: Line; how: "done" | "lost" | "ask"; open?: Open; after?: () => void; private?: boolean };
const SPOKEN = { it: italian, en: english, fr: french, de: german, es: spanish, pt: portuguese };
type Context = { answers: Answers; said: string; language: AssistantLanguage };

const ringing = new Map<string, true>();
if (isTauri) void listen<{ channel?: unknown; ringing?: unknown }>("aster-discord-call", ({ payload }) => {
  if (typeof payload?.channel !== "string") return;
  if (payload.ringing === true) ringing.set(payload.channel, true); else ringing.delete(payload.channel);
}).catch(() => {});

const SECONDS: Record<string, number> = { second: 1, minute: 60, hour: 3600 };
const PAGES: Record<string, View | undefined> = { home: "home", library: "library", settings: "settings", store: "steam", news: "news", cinema: "streaming", emulation: "emulation" };
const SECTIONS: Record<string, SettingsCategory> = { controlcenter: "center", general: "appearance" };
/** The address an app of the library opens, or the start of its name. */
const SITES: Record<string, { site: string; name: string; shown?: string }> = {
  youtube: { site: "youtube.com", name: "YouTube" }, twitch: { site: "twitch.tv", name: "Twitch" }, netflix: { site: "netflix.com", name: "Netflix" },
  prime: { site: "primevideo.com", name: "Prime Video" }, disney: { site: "disneyplus.com", name: "Disney+" }, stremio: { site: "", name: "Stremio" },
};

function show(view: View) {
  const hidden = useStore.getState().settings?.aster?.hiddenTabs?.includes(view as never) ?? false;
  useStore.setState({ view, overlay: null, detailsId: null, detailsBackToSearch: false, resumeSearch: false, mediaFromHome: hidden, mediaFolderId: null });
}

/** The volume before Aster muted the PC. */
let before = 30;

export function actions({ answers, said, language }: Context) {
  const { clock, day, lasting, sum, together, written, LOCALE, TOMORROW } = SPOKEN[language];
  const say = (id: string, details: Details = {}, more: Partial<Outcome> = {}): Outcome => ({ line: answers.line(id, details)!, how: "done", private: /^(friends|search)/.test(id), ...more });
  const lost = (id: string, details: Details = {}): Outcome => say(id, details, { how: "lost" });
  const ask = (id: string, open: Open, details: Details = open.details, asking = true): Outcome => ({ line: answers.line(id, details, asking)!, how: "ask", open });
  const imperial = () => !!useStore.getState().settings?.aster?.weatherImperial;

  // ---- Music
  async function music(intent: "music.play" | "music.any" | "music.mood", details: Details): Promise<Outcome> {
    const from = await player.sources(), linked = (["spotify", "ytmusic"] as const).filter((service) => from[service]);
    // Which one is asked only when more than one is in use.
    const active = linked.filter((service) => service !== "spotify" || !from.spotifyRefused);
    let service = details.service;
    // «i Depeche Mode e Spotify»: the little word before the service was heard badly, the service was not.
    const tail = !service && /^(.+?)(?:\s+\S{1,4})?\s+(spotify|you ?tube(?: music)?)$/i.exec(details.music ?? "");
    if (tail) { service = /^s/i.test(tail[2]) ? "spotify" : "ytmusic"; details = { ...details, music: tail[1], service }; }
    if (service && service !== "local" && !from[service as "spotify"]) return lost("music:off", { service: player.SERVICE[service as "spotify"] });
    if (!service) {
      const last = useLastMusicSource.getState().source, usual = last === "youtubeMusic" ? "ytmusic" : last ?? "";
      if (!linked.length && !from.local) return lost("music:nowhere");
      // Which one is asked only for something that must be found; anything else comes from the last one used.
      if (intent === "music.play" && active.length > 1) return ask("music.play", { intent, details, want: "service" });
      service = [usual === "spotify" && from.spotifyRefused ? "" : usual, ...active, "local", ...linked].find((id) => from[id as "spotify"])!;
    }
    if (service === "local" && !from.local) return lost("music:nowhere");
    if (intent === "music.any") return await player.anything(service, from.folders) ? say(intent) : lost("music:nowhere");
    if (intent === "music.mood") return await player.mood(service, details.mood ?? "", from.folders) ? say(intent) : lost("failed");
    const kinds = { artist: "artist", album: "album", song: "track", playlist: "playlist" } as const;
    const slot = (Object.keys(kinds) as (keyof typeof kinds)[]).find((id) => details[id]), wanted = (slot && details[slot]) || details.music;
    if (!wanted) return music("music.any", { service });
    let found = await player.play(service, wanted, slot ? kinds[slot] : null, from.folders);
    // Nobody named a service: what one does not have is looked for in the others there are.
    for (const other of details.service ? [] : [...active, ...from.local ? ["local"] : []]) {
      if (!found && other !== service) found = await player.play(other, wanted, slot ? kinds[slot] : null, from.folders).catch(() => null);
    }
    if (!found) return lost("music.play:missing", { wanted });
    return say("music.play", { [{ track: "song", artist: "artist", album: "album", playlist: "playlist" }[found.kind]]: found.title });
  }
  const transport = async (intent: string, action: "pause" | "play" | "next" | "previous") => await player.control(action) ? say(intent) : lost("music:none");

  // ---- Sound
  /** The game's window has a volume of its own, the one of the dashboard's cards. */
  async function gameLoudness(): Promise<{ level: number; set: (level: number) => unknown } | null> {
    type Window = { handle: number; pid: number; created?: string; gameId?: string | null };
    const id = openGame()?.id ?? gamesRunning(useStore.getState())[0]?.id;
    const windows = (await invoke<Window[]>("dashboard_windows", {})).filter((one) => one.gameId && one.gameId === id);
    for (const { handle, pid, created } of windows) {
      const ask = (level: number | null) => invoke<number | null>("dashboard_window_volume", { handle, pid, created: created ?? "", level });
      const level = await ask(null).catch(() => null);
      if (level != null) return { level, set: ask };
    }
    return null;
  }
  async function volume(intent: string, details: Details): Promise<Outcome> {
    if (details.sound === "game" && !gamesRunning(useStore.getState()).length) return lost("game:none");
    const alone = details.sound === "game" ? await gameLoudness() : details.sound === "music" ? await player.loudness() : "whole";
    if (!alone) return lost(details.sound === "game" ? "volume:silent" : "music:none");
    if (alone !== "whole") {
      const by = Number(details.number) || 10, to = intent === "volume.up" ? alone.level + by : intent === "volume.down" ? alone.level - by : Number(details.number ?? 100);
      await alone.set(Math.round(Math.max(0, Math.min(100, to))));
      return intent === "volume.set" ? say(intent, { number: String(Math.min(100, to)) }) : say(intent);
    }
    const level = (await api.quickStatus()).volume;
    if (level == null) return lost("failed");
    const by = Number(details.number) || 10, asked = details.number == null ? 100 : Number(details.number);
    const next = intent === "volume.up" ? level + by : intent === "volume.down" ? level - by : asked;
    await api.setVolume(Math.round(Math.max(0, Math.min(100, next))));
    return intent !== "volume.set" ? say(intent) : details.number == null ? say("volume.set:most") : say(intent, { number: String(Math.min(100, asked)) });
  }
  async function mute(off: boolean): Promise<Outcome> {
    const { volume: level, muted } = await api.quickStatus();
    if (off) { if (level) before = level; if (!muted) await api.setVolume(0); return say("volume.mute"); }
    await api.setVolume(level || before);
    return say("volume.unmute");
  }
  async function output(details: Details): Promise<Outcome> {
    const { outputs } = await api.audioEndpoints(), found = best(details.output ?? "", outputs, (one) => one.name, .3);
    if (!found) return lost("volume.output:missing");
    await api.setAudioEndpoint("output", found.id);
    window.dispatchEvent(new Event(AUDIO_ENDPOINT_CHANGE));
    return say("volume.output", { output: found.name });
  }
  async function microphone(on: boolean): Promise<Outcome> {
    await refreshDiscordState(false);
    const now = discordSnapshot();
    if (!now?.inCall) return lost("microphone:nocall");
    if (!!now.muted !== on || await discordVoice("mic")) return say(on ? "microphone.on" : "microphone.off");
    return lost("failed");
  }

  // ---- Games
  function start(game: Game): Outcome {
    if (gamesRunning(useStore.getState()).some((one) => one.id === game.id)) return say("game.play:back", { game: game.name }, { after: () => void switchTo(game.id) });
    if (!game.installed) return ask("game.play:download", { intent: "game.install", details: { game: game.name }, want: "yes" });
    inFront(() => { openGameDetails(game); void launchFromDetails(game); }, "launch");
    return say("game.play", { game: game.name });
  }
  async function trophies(game: Game): Promise<Outcome> {
    const kept = game.achievements, list = kept?.total ? null : await readAchievementList(game.id, game.source, true).catch(() => null);
    const read = list && "list" in list && Array.isArray(list.list) ? list.list as { unlocked?: unknown }[] : [];
    const total = kept?.total || read.length, unlocked = kept?.total ? kept.unlocked : read.filter((one) => one.unlocked).length;
    if (!total) return lost("game.trophies:none", { game: game.name });
    return unlocked >= total ? say("game.trophies:all", { game: game.name }) : say("game.trophies", { game: game.name, number: String(unlocked), total: String(total) });
  }
  async function length(game: Game): Promise<Outcome> {
    const year = Number(game.releaseDate?.match(/\b(?:19|20)\d{2}\b/)?.[0]) || null;
    const found = await invoke<{ estimates: ({ hours: number } | null)[] } | null>("game_playtime", { title: game.name, year }).catch(() => null);
    const hours = found?.estimates.find((one) => one)?.hours;
    return hours ? say("game.length", { game: game.name, time: lasting(hours >= 2 ? Math.round(hours) * 3600 : hours * 3600) }) : lost("game.length:none", { game: game.name });
  }
  function suggest(): Outcome {
    // One not opened for a while, or never; the ones of the last days are already known.
    const week = Date.now() / 1000 - 7 * 86400, installed = allGames().filter((game) => game.installed);
    if (!installed.length) return lost("game.suggest:none");
    const rested = installed.filter((game) => (game.lastPlayed ?? 0) < week), from = rested.length ? rested : installed;
    const game = from[Math.floor(Math.random() * from.length)];
    return ask("game.suggest", { intent: "game.play", details: { game: game.name }, want: "yes" });
  }

  // ---- Downloads
  function downloads(intent: string): Outcome {
    const { installs, games, catalog } = useStore.getState();
    const all = Object.values(installs).filter((one) => ["pending", "downloading", "installing", "paused"].includes(one.state));
    const now = all.find((one) => one.state === "downloading") ?? all.find((one) => one.state === "paused") ?? all[0];
    if (!now) return lost("downloads:none");
    if (intent !== "downloads.status") {
      if (!now.id.startsWith("steam:")) return lost("failed");
      if (intent === "downloads.pause") pauseSteamTransfer(now.id); else resumeSteamTransfer(now.id);
      return say(intent);
    }
    const game = [...games, ...catalog].find((one) => one.id === now.id)?.name ?? "", percent = now.total > 0 ? now.downloaded / now.total * 100 : now.percent;
    return say(now.state === "paused" ? "downloads.status:paused" : intent, { game, number: String(Math.floor(percent)), count: all.length > 1 ? String(all.length - 1) : undefined });
  }

  // ---- Pages and searches
  function page(name: string): Outcome {
    if (name === "downloads") return downloads("downloads.status");
    if (name === "friends") { inFront(openDiscordTab); return say("open.page"); }
    if (name === "achievements") {
      const game = openGame() ?? allGames().find((one) => one.lastPlayed);
      if (!game) return lost("game.which");
      inFront(() => openGameDetails(game));
      return say("open.page");
    }
    const last = useLastMusicSource.getState().source, view = name === "music" ? last === "spotify" || last === "youtubeMusic" ? last : "music" : PAGES[name];
    if (!view) return lost("open.page:none");
    inFront(() => show(view));
    return say("open.page");
  }
  function site(name: string, query?: string): Outcome {
    if (name === "tv") { inFront(() => show("streaming")); return say("open.page"); }
    const wanted = SITES[name], app = useStore.getState().games.find((one) => !isGame(one) && (wanted.site && one.site === wanted.site || likeness(wanted.name, one.name) >= .75));
    if (name === "youtube" && query) {
      inFront(() => useStore.setState({ youtubeSiteOpen: true, youtubeSiteBackground: false, youtubeSiteSearch: query, overlay: null, gameMenu: null }), "youtube");
      return say("search.video", { site: wanted.name, query });
    }
    if (name === "stremio") { inFront(() => show("streaming")); return say("open.site", { site: wanted.name }); }
    if (!app) return lost("open.site:none", { site: wanted.name });
    inFront(() => void launch(app), app.site === "youtube.com" ? "youtube" : "launch");
    return say("open.site", { site: wanted.name });
  }
  function search(query: string): Outcome {
    inFront(() => useStore.setState({ overlay: "search", detailsId: null, searchAsk: query }));
    return say("search.all", { query });
  }

  // ---- Friends
  async function friend(details: Details): Promise<Friend | null> {
    await readFriends();
    const all = friends().filter((one) => !details.network || one.network === details.network);
    const rows = all.filter((one) => likeness(details.friend ?? "", one.name) >= .6).sort((a, b) => Number(b.online) - Number(a.online));
    return best(details.friend ?? "", rows, (one) => one.name) ?? null;
  }
  const connected = () => !!discordSnapshot() || !!useStore.getState().accounts?.steam?.connected || !!useStore.getState().accounts?.xboxGamertag;
  async function online(details: Details): Promise<Outcome> {
    if (!connected()) return lost("friends:off");
    await readFriends();
    const names = new Map(friends().filter((one) => one.online && (!details.network || one.network === details.network)).sort((a, b) => Number(!!b.playing) - Number(!!a.playing)).map((one) => [one.name, one]));
    const all = [...names.values()];
    if (!all.length) return lost("friends.online:none");
    if (all.length === 1) return say("friends.online", { friend: all[0].name, game: all[0].playing }, { private: true });
    return say("friends.online:some", { number: String(all.length), friends: together(all.slice(0, 6).map((one) => one.name)) }, { private: true });
  }
  async function call(details: Details): Promise<Outcome> {
    if (!connected()) return lost("friends:off");
    const person = await friend(details);
    if (!person) return lost("friends:missing", { friend: details.friend });
    if (person.network === "xbox") return lost("friends.call:discord");
    if (person.network === "steam") {
      const { changeSteamCall } = await import("../components/SteamFriendsWidget");
      return say("friends.call", { friend: person.name }, { private: true, after: () => void changeSteamCall(person.id, true) });
    }
    if (!person.conversation) { queueDiscordPerson(person.id); openDiscordTab(); return lost("failed"); }
    const channel = person.conversation;
    return say("friends.call", { friend: person.name }, { private: true, after: () => {
      openDiscordFriend({ id: channel, name: person.name, url: `${DISCORD_HOME}/${channel}` });
      void discordApi("call-start", { channel }).catch(() => {});
    } });
  }
  async function answer(accept: boolean): Promise<Outcome> {
    const channel = [...ringing.keys()][0];
    if (!channel) return lost("friends.ring:none");
    const send = () => void discordApi(accept ? "call-accept" : "call-decline", { channel }).then(() => refreshDiscordState(false)).catch(() => {});
    // The microphone is let go first: the call needs it.
    return say(accept ? "friends.answer" : "friends.decline", {}, { after: send });
  }
  async function hangUp(): Promise<Outcome> {
    const { changeSteamCall, steamCall } = await import("../components/SteamFriendsWidget"), key = steamCall();
    if (key) { await changeSteamCall(key, false); return say("friends.hangup"); }
    await refreshDiscordState(false);
    if (!discordSnapshot()?.inCall) return lost("friends.hangup:none");
    return await discordVoice("leave") ? say("friends.hangup") : lost("failed");
  }
  async function write(details: Details): Promise<Outcome> {
    const person = await friend(details);
    if (!person || !details.message) return lost("friends:missing", { friend: details.friend });
    if (person.network === "discord" && person.conversation) await discordApi("send", { guild: "@me", channel: person.conversation, text: details.message });
    else if (person.network === "steam") await invoke("steam_chat_send", { key: person.id, text: details.message });
    else return lost("failed");
    return say("friends.write", { friend: person.name }, { private: true });
  }
  async function read(details: Details): Promise<Outcome> {
    await refreshDiscordState(true);
    const account = discordSnapshot()?.accountId;
    const wanted = friends().filter((one) => one.network === "discord" && one.conversation && (details.friend ? likeness(details.friend, one.name) >= .6 : one.unread))[0];
    if (!account || !wanted?.conversation) return lost("friends.read:none");
    await readDiscordExcerpts(account, wanted.conversation);
    const text = (discordMessagePreview(account, wanted.conversation) as { text?: string } | undefined)?.text?.replace(/\s+/g, " ").trim();
    return text ? say("friends.read", { friend: wanted.name, message: text.length > 240 ? `${text.slice(0, 240)}…` : text }, { private: true }) : lost("friends.read:none");
  }

  // ---- Time and weather
  async function weather(details: Details): Promise<Outcome> {
    const prefs = useStore.getState().settings?.aster;
    let place = prefs?.weatherPlace;
    if (details.place) {
      place = (await searchWeatherPlaces(details.place, language))[0];
      if (!place) return lost("weather:missing", { place: details.place });
    }
    const city = prefs?.weatherCity?.trim();
    if (!place && !city) return lost("weather:none");
    const forecast = await fetchWeatherForecast(place ? weatherCoordinates(place) : city!, language, imperial());
    const catalog = language === "pt" ? "pt-BR" : language;
    await loadLanguage(catalog).catch(() => {});
    const name = place?.name ?? forecast.place, sky = (code: number) => tIn(catalog, weatherConditionName(code));
    const ahead = details.day === "tomorrow" ? 1 : details.day === "after" ? 2 : details.day === "weekend" ? (6 - new Date().getDay() + 7) % 7 : 0;
    if (!ahead) return say("weather", { place: name, now: String(Math.round(forecast.current.temperature_2m)), sky: sky(forecast.current.weather_code) });
    const { daily } = forecast;
    if (daily.weather_code[ahead] == null) return lost("failed");
    const when = new Date(Date.now() + ahead * 86400_000).toLocaleDateString(LOCALE, { weekday: "long" });
    return say("weather:day", { day: ahead === 1 ? TOMORROW : when[0].toUpperCase() + when.slice(1), place: name, sky: language === "de" ? sky(daily.weather_code[ahead]) : sky(daily.weather_code[ahead]).toLowerCase(),
      low: String(Math.round(daily.temperature_2m_min[ahead])), high: String(Math.round(daily.temperature_2m_max[ahead])) });
  }
  // ---- Timers and alarms
  function setTimer(details: Details): Outcome {
    const seconds = details.half ? 1800 : Number(details.number) * SECONDS[details.unit ?? "minute"];
    if (!(seconds > 0) || seconds > 24 * 3600) return lost("timer.set:how");
    addAlert({ at: Date.now() + seconds * 1000, length: seconds, what: purpose(said, details.what) });
    return say("timer.set", { time: lasting(seconds) });
  }
  function setAlarm(details: Details): Outcome {
    const whole = details.said ?? said, now = new Date();
    if (!details.clock) return ask("alarm.set:when", { intent: "alarm.set", details: { ...details, said: whole }, want: "clock" });
    const when = readClock(details.clock, whole, language, now, details.part as Part | undefined);
    if (!when) return lost("alarm.set:how");
    if (when.ask) {
      const night = when.ask === "night";
      return ask(night ? "alarm.set:night" : "alarm.set", { intent: "alarm.set", details: { ...details, said: whole, night: night ? "yes" : undefined }, want: "part" });
    }
    addAlert({ at: when.at.getTime(), what: purpose(whole, details.what) });
    return say("alarm.set", { at: told(when.at, now, language) });
  }
  /** The alarms or the timers, whichever was named; the others when there are none of those. */
  function meant(whole: string) {
    const kind = (alarm: boolean) => alerts().filter((one) => (one.length == null) === alarm);
    const named = ofAlarm(whole, language), alarm = kind(named).length ? named : !named;
    return { named, alarm, all: kind(alarm) };
  }
  function cancelAlert(details: Details): Outcome {
    const whole = details.said ?? said, { named, alarm, all } = meant(whole), now = new Date();
    if (!all.length) return lost(named ? "alarm:none" : "timer:none");
    const which = details.which ?? (details.clock != null || wantsAll(whole, language) ? whole : "");
    const gone = all.length === 1 && (!which || details.yes) ? all : chosen(which, all, language);
    if (!gone.length) {
      // Asked twice already: better to leave them all than to cancel the wrong one.
      if (details.again) return lost("cancelled");
      return ask(alarm ? "alarm.cancel" : "timer.cancel", { intent: "timer.cancel", details: { said: whole, again: details.which ? "yes" : undefined }, want: "which" }, { list: choices(all, now, language, lasting) });
    }
    removeAlerts(gone);
    if (gone.length > 1) return say(alarm ? "alarm.cancel:all" : "timer.cancel:all");
    return alarm ? say("alarm.cancel", { at: told(new Date(gone[0].at), now, language) }) : say("timer.cancel:one", { time: lasting(gone[0].length!) });
  }
  function tellAlerts(): Outcome {
    const { named, alarm, all } = meant(said), now = new Date(), next = [...all].sort((a, b) => a.at - b.at);
    if (!next.length) return lost(named ? "alarm:none" : "timer:none");
    if (!alarm) return say("timer.left", { time: lasting((next[0].at - now.getTime()) / 1000) });
    return say(next.length > 1 ? "alarm.when:more" : "alarm.when", { at: together(next.map((one) => told(new Date(one.at), now, language))) });
  }

  // ---- The PC
  async function brightness(intent: string, details: Details): Promise<Outcome> {
    const level = (await api.quickStatus()).brightness;
    if (level == null) return lost("brightness:none");
    const by = Number(details.number) || 10, next = intent === "brightness.up" ? level + by : intent === "brightness.down" ? level - by : details.number == null ? 100 : Number(details.number);
    await api.setBrightness(Math.round(Math.max(0, Math.min(100, next))));
    return say("brightness.set");
  }
  async function hdr(on: boolean): Promise<Outcome> {
    const modes = await readDisplayModes(), screen = modes.displays?.find((one) => one.id === modes.selectedDisplay) ?? modes.displays?.[0];
    if (!screen || screen.hdr == null) return lost("hdr:none");
    // Windows' change is a trial of ten seconds: said aloud it is meant, and it stays.
    if (screen.hdr !== on && (await setDisplayHdr(screen.id, screen.hdr, on)).preview) await finishDisplayMode(true, screen.id);
    return say(on ? "hdr.on" : "hdr.off");
  }
  /** «Centoventi hertz», «1.080p»: the number in the words, as this language says it. */
  function numberIn(text: string) {
    const figures = /\d+/.exec(text.replace(/(\d)[.\s](?=\d{3}\b)/g, "$1"));
    return figures ? Number(figures[0]) : text.split(/\s+/).map((word) => sum(word + " + 0")).find((n) => n != null) ?? null;
  }
  /** Any quick setting of this PC, by its name. */
  async function setting(intent: string, details: Details): Promise<Outcome> {
    const name = details.setting ?? "", found = await settings.find(name);
    if (!found.length) return lost("setting:none", { setting: name });
    const all = [...new Set([...found, ...details.or ? await settings.find(details.or) : []])];
    if (all.length > 1) {
      const names = all.map(settings.fullName);
      return ask("which", { intent, details: { ...details, or: undefined }, want: "pick", names }, { game: names.slice(0, -1).join(", "), or: names.at(-1) }, false);
    }
    const id = all[0], full = settings.fullName(id), up = intent === "setting.up";
    if (id === "hdr" && (intent === "setting.on" || intent === "setting.off")) return hdr(intent === "setting.on");
    if (intent === "setting.keep") return await settings.keep(id) ? say(intent) : lost("failed");
    const done = await settings.change(id, intent === "setting.on" ? { on: true } : intent === "setting.off" ? { on: false }
      : intent === "setting.set" ? { to: details.number ?? details.choice } : { up, by: Number(details.number ?? 0) }, numberIn);
    if (done.how === "failed") return lost("failed");
    if (done.how === "which") {
      const list = together(done.values);
      if (details.again) return lost("setting.set:none", { setting: full, list });
      return ask("setting.set", { intent: "setting.set", details: { setting: full, again: "yes" }, want: "choice" }, { setting: full, list });
    }
    // The picture may not come back by itself: Windows' change is undone after ten seconds, or when the talk ends.
    if (done.trial) return ask("setting.keep", { intent: "setting.keep", details: { setting: full }, want: "yes" }, { setting: full, value: done.value });
    return done.on == null ? say("setting.set", { setting: full, value: done.value }) : say(done.on ? "setting.on" : "setting.off", { setting: full });
  }
  async function lossless(intent: string, details: Details): Promise<Outcome> {
    const on = intent !== "lossless.off", upscale = details.with === "upscale", part = !!details.with || !!details.times;
    const how = await scaleGame(on, !part ? {} : upscale ? { upscale: on } : { frames: on && (Number(details.times) || true) });
    // Without Lossless Scaling the frames are the graphics card's.
    if (how === "missing" && part && !upscale && !details.lossless && settings.has("amd:afmf")) return setting(on ? "setting.on" : "setting.off", { setting: "AMD Fluid Motion Frames" });
    if (how === "missing") return lost("setting:none", { setting: "Lossless Scaling" });
    if (how === "nogame") return lost("lossless:nogame");
    if (how === "failed") return lost("failed");
    if (on) return say("lossless.on", { number: details.times && details.times + "X" });
    return part ? say("setting.off", { setting: t(upscale ? "Upscaling" : "Frame generation") }) : say("lossless.off");
  }
  function openApp(name: string): Outcome {
    const app = best(name, allApps(), (one) => one.name);
    if (!app) return lost("open.site:none", { site: name });
    inFront(() => void launch(app), app.site === "youtube.com" ? "youtube" : "launch");
    return say("open.site", { site: app.name });
  }
  async function battery(): Promise<Outcome> {
    const pads = controllerBatteriesSnapshot(), told = pads.map((pad) => pad.battery).find((one) => one.kind === "percent");
    if (told?.kind === "percent") return say(told.charging ? "pc.battery:charging" : "pc.battery", { number: String(displayedControllerPercent(told.percent)) });
    const pc = pads.length ? null : await api.powerStatus();
    return pc?.hasBattery && pc.percent != null ? say("pc.battery:pc", { number: String(pc.percent) }) : lost("pc.battery:none");
  }
  async function performance(): Promise<Outcome> {
    const none = () => null, playing = gamesRunning(useStore.getState()).length > 0;
    const [load, more, fps] = await Promise.all([
      invoke<{ cpu?: number | null; gpu?: number | null }>("system_monitor_glance").catch(none),
      invoke<{ gpuTemperature?: number | null }>("system_monitor_sample", { includeProcesses: false }).catch(none),
      playing ? invoke<number | null>("assistant_fps").catch(none) : null,
    ]);
    const round = (value?: number | null) => value == null ? undefined : String(Math.round(value));
    const line = answers.line("pc.performance", { fps: round(fps), cpu: round(load?.cpu), gpu: round(load?.gpu), heat: round(more?.gpuTemperature) });
    return line ? { line, how: "done", private: true } : lost("failed");
  }
  async function screenshot(): Promise<Outcome> {
    const now = new Date(), two = (n: number) => String(n).padStart(2, "0");
    await invoke("assistant_screenshot", { title: `${openGame()?.name ?? "Aster"} ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}` });
    return say("screenshot");
  }
  const power = (intent: string, action: "shutdown" | "sleep" | "restart" | "desktop") => say(intent, {}, { after: () => requestShellPowerAction(action) });

  return async function act(intent: string, details: Details): Promise<Outcome> {
    const named = details.game ? findGame(details.game, details.platform) : null;
    if (details.game && !named) return lost("game:missing", { game: details.game });
    const game = named ?? (intent === "game.play" || intent === "game.install" ? null : openGame());
    switch (intent) {
      case "music.play": case "music.any": case "music.mood": return music(intent, details);
      case "music.pause": return transport(intent, "pause");
      case "music.resume": return transport(intent, "play");
      case "music.next": return transport(intent, "next");
      case "music.previous": return transport(intent, "previous");
      case "music.what": { const now = await player.now(); return now ? say(intent, { title: now.title, artist: now.artist }) : lost("music:none"); }
      case "music.shuffle": return await player.order({ shuffle: true }) ? say(intent) : lost("music.cannot");
      case "music.repeat": return await player.order({ repeat: "one" }) ? say(intent) : lost("music.cannot");
      case "volume.up": case "volume.down": case "volume.set": return volume(intent, details);
      case "volume.mute": return mute(true);
      case "volume.unmute": return mute(false);
      case "volume.output": return output(details);
      case "microphone.off": return microphone(false);
      case "microphone.on": return microphone(true);
      case "game.play": return game ? start(game) : suggest();
      case "game.resume": {
        const last = openGame() ?? allGames().find((one) => one.installed && one.lastPlayed);
        if (!last) return lost("game.resume:none");
        const started = start(last);
        return started.how === "ask" ? started : { ...started, line: answers.line(intent)! };
      }
      case "game.close": {
        const running = gamesRunning(useStore.getState())[0];
        if (!running) return lost("game:none");
        // A big game takes seconds to end: Aster answers at once. closeRunning says by itself when it could not.
        void closeRunning(running.id);
        return say(intent);
      }
      case "game.suggest": return suggest();
      case "game.time": {
        if (!game) return say(intent, { time: lasting(gameMinutes(allGames(), isTool) * 60) });
        return game.playtimeMinutes > 0 ? say(intent, { game: game.name, time: lasting(game.playtimeMinutes * 60) }) : lost("game.time:none", { game: game.name });
      }
      case "game.trophies": return game ? trophies(game) : lost("game.which");
      case "game.length": return game ? length(game) : lost("game.which");
      case "game.install": {
        if (!game) return lost("game.which");
        if (game.installed) return say("game.install:already", { game: game.name });
        inFront(() => { openGameDetails(game); useStore.setState({ installAsk: { id: game.id, anyway: true } }); });
        return say(intent, { game: game.name });
      }
      case "game.installed": {
        const count = allGames().filter((one) => one.installed).length;
        return count > 1 ? say(intent, { number: String(count) }) : say(count ? "game.installed:one" : "game.installed:none");
      }
      case "pc.space": return say(intent, { size: byteSize((await api.installedDrives()).reduce((all, drive) => all + (drive.freeBytes ?? 0), 0)) });
      case "downloads.status": case "downloads.pause": case "downloads.resume": return downloads(intent);
      case "open.page": return page(details.page ?? "home");
      case "open.settings": inFront(() => openAsterSettings(SECTIONS[details.section ?? ""] ?? details.section as SettingsCategory ?? "appearance")); return say(intent);
      case "open.site": return site(details.site ?? "youtube");
      case "search.video": return details.query ? site(details.site === "youtube" || !details.site ? "youtube" : details.site, details.query) : lost("nothing");
      case "search.all": return details.query ? search(details.query) : lost("nothing");
      case "friends.online": return online(details);
      case "friends.call": return call(details);
      case "friends.answer": return answer(true);
      case "friends.decline": return answer(false);
      case "friends.hangup": return hangUp();
      case "friends.write": return write(details);
      case "friends.read": return read(details);
      case "time": return say(intent, { time: clock(new Date(), useStore.getState().settings?.aster?.timeFormat).replace(/\.$/, "") });
      case "date": return say(intent, { date: day(new Date()) });
      case "weather": return weather(details);
      case "timer.set": return setTimer(details);
      case "alarm.set": return setAlarm(details);
      case "timer.cancel": return cancelAlert(details);
      case "timer.left": return tellAlerts();
      case "sum": { const total = sum(details.sum ?? said); return total == null ? lost("sum:none") : say(intent, { number: written(total) }); }
      case "brightness.up": case "brightness.down": case "brightness.set": return brightness(intent, details);
      case "screenshot": return screenshot();
      case "setting.on": case "setting.off": case "setting.up": case "setting.down": case "setting.set": case "setting.keep": return setting(intent, details);
      case "lossless.on": case "lossless.off": case "lossless.set": return lossless(intent, details);
      case "open.app": return openApp(details.app ?? "");
      case "hdr.on": return hdr(true);
      case "hdr.off": return hdr(false);
      case "pc.battery": return battery();
      case "pc.performance": return performance();
      case "pc.off": return power(intent, "shutdown");
      case "pc.hibernate": return power(intent, "sleep");
      case "pc.restart": return power(intent, "restart");
      case "pc.desktop": return power(intent, "desktop");
      case "pc.home": inFront(() => show("home")); return say(intent);
      case "help": return say(intent);
      default: return lost("nothing");
    }
  };
}

