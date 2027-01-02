// Core 4.1.0 (drawing 108, board M41Forge; his tour: "recomps don't show up"): Forge's own page, three tabs on L1/R1. Your
// games: every game with mods, the newest first. Updates: the ones with something new. PC versions: the PC versions of
// console games he has, then the ones he could add and which game file each needs, checked against his library and his
// server. A on one he could add is one card with all its steps; RecompLauncher does the set-up in its own window, and only
// RecompLauncher. X on one of his: Play, its mods, its update, and which version Play starts.
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../../api";
import { Img } from "../../../components/Img";
import { Glyph } from "../../../components/Glyph";
import { useHints } from "../../../components/Hints";
import { t } from "../../../i18n";
import { Layer, useInput } from "../../../input";
import { launchFromDetails, openGameDetails, toast, useStore } from "../../../store";
import { updateRecomp } from "../../../storeInstall";
import { useStoreUpdates } from "../../../storeUpdates";
import type { Game } from "../../../types";
import { size } from "../../../util";
import { CardButton, CoreCard, Ico } from "../../backlog/Card";
import { useMeanings } from "../../controls/useMeanings";
import { useHubFocus } from "../../jarvis/hubFocus";
import { useTopBarFree } from "../../jarvis/topBarFree";
import { CURVE, SEC, useTabDirection } from "../../look/motion";
import { portOpen } from "../../newgames/api";
import { CoreStarfield } from "../../Starfield";
import { OptionsSheet, SHEET_ICONS, type SheetRow } from "../../ui/OptionsSheet";
import { refreshOverview, useForgeTiles } from "../api";
import { openForge } from "../tile";
import { closeForgeHub, useForgeHub, type HubTab } from "../hubOpen";
import { addVersion, chooseVersion, usePcData, usePcVersions } from "./pcData";
import type { Could, Region, Yours } from "./pcRules";
import "../../backlog/backlog.css";
import "./hub.css";

const PRIORITY = Layer.page + 1;
const TABS: { id: HubTab; label: string }[] = [{ id: "games", label: "Your games" }, { id: "updates", label: "Updates" }, { id: "pc", label: "PC versions" }];
const REGION: Record<Region, string> = { us: "US", eu: "European", jp: "Japanese", world: "worldwide" };
const modsLine = (on: number) => on === 1 ? t("1 mod on") : t("{n} mods on", { n: on });

export function ForgeHub({ active }: { active: boolean }) {
  const tab = useForgeHub((state) => state.tab);
  const box = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const barFree = useTopBarFree();
  const games = useStore((state) => state.games);
  const tiles = useForgeTiles((state) => state.byId);
  const updates = useStoreUpdates((state) => state.list);
  const pc = usePcVersions(active && tab === "pc");
  const adding = usePcData((state) => state.adding);
  const [card, setCard] = useState<Could | null>(null);
  const [sheet, setSheet] = useState<Yours | null>(null);
  useEffect(() => { void refreshOverview(); }, []);
  // After 4.1.0: his log couldn't say whether this page, or its PC versions tab, was ever opened.
  useEffect(() => { api.log("info", `[core:forge] Forge's page: ${tab}`); }, [tab]);
  const modded = Object.entries(tiles).flatMap(([id, tile]) => { const game = games.find((item) => item.id === id); return game && !game.hidden && tile.summary && tile.summary.total > 0 ? [{ game, summary: tile.summary }] : []; })
    .sort((a, b) => b.summary.updates - a.summary.updates || (b.game.lastPlayed ?? 0) - (a.game.lastPlayed ?? 0));
  const fresh = modded.filter((item) => item.summary.updates > 0);
  const gameOf = (tile: Yours) => games.find((game) => game.id === tile.versions[tile.at]?.gameId);
  const play = (tile: Yours) => {
    const game = gameOf(tile), version = tile.versions[tile.at];
    if (game) { openGameDetails(game); closeForgeHub(); void launchFromDetails(game); }
    else if (version?.shortcut) void portOpen(version.shortcut).catch(() => toast(t("Could not open {name}", { name: version.name }), "warn"));
  };
  const openGame = (game: Game) => { closeForgeHub(); openGameDetails(game); };
  const list = tab === "updates" ? fresh : modded;
  const free = active && !card && !sheet;
  const press = (id: string) => {
    if (id.startsWith("mod:")) { const item = list.find(({ game }) => `mod:${game.id}` === id); if (item) openForge(item.game, tab === "updates" ? "updates" : undefined); return; }
    const mine = pc.yours.find((tile) => `yours:${tile.key}` === id);
    if (mine) { const game = gameOf(mine); return game ? openGame(game) : play(mine); }
    const could = pc.could.find((item) => item.key === id);
    if (could) setCard(could);
  };
  const [focused] = useHubFocus(box, free, press, null, PRIORITY + 1);
  useInput((action) => action === "b" ? closeForgeHub() : false, PRIORITY, free);
  const current = pc.yours.find((tile) => `yours:${tile.key}` === focused);
  useMeanings("screen", {
    tabs: (side) => { const at = TABS.findIndex((item) => item.id === tab) + side; const next = TABS[(at + TABS.length) % TABS.length]; if (next) useForgeHub.setState({ tab: next.id }); },
    options: () => { if (tab === "pc" && current) setSheet(current); else if (focused && !focused.startsWith("yours:")) press(focused); else return "edge"; },
  }, PRIORITY + 1, free);
  useHints([["a", tab === "pc" ? "Open" : "Mods"], [["lb", "rb"], "Tabs"], ...(current ? [["x", "Options"]] as [string, string][] : []), ["b", "Back"]] as Parameters<typeof useHints>[0], PRIORITY + 1, free);
  const dir = useTabDirection(tab, TABS.map((item) => item.id), "forge-hub");
  const on = (id: string) => free && focused === id ? " is-focused" : "";
  const updateFor = (game: Game | undefined) => game ? updates.find((item) => item.id === game.id) : undefined;
  const sheetGame = sheet ? gameOf(sheet) : undefined;
  const summary = sheetGame ? tiles[sheetGame.id]?.summary : undefined;
  const update = updateFor(sheetGame) as (ReturnType<typeof updateFor> & { bytes?: number | null }) | undefined;
  const rows: SheetRow[] = sheet ? [
    { id: "play", label: t("Play"), icon: SHEET_ICONS.play, run: () => play(sheet) },
    ...(sheetGame ? [{ id: "mods", label: t("Mods for this version"), sub: summary?.modsOn ? modsLine(summary.modsOn) : t("None yet"), icon: SHEET_ICONS.library, value: t("Open"), run: () => openForge(sheetGame) }] : []),
    ...(sheetGame && sheet.versions[sheet.at]?.recomp ? [{ id: "update", label: t("Update"), sub: update ? t("A newer one is out") : t("This is the newest Core knows of"), icon: SHEET_ICONS.download, disabled: !update, value: update?.bytes ? size(update.bytes) : undefined,
      run: () => { void updateRecomp(sheetGame.id).catch(() => toast(t("RecompLauncher didn't open."), "warn")); } }] : []),
  ] : [];
  const versions: SheetRow[] = sheet && sheet.versions.length > 1 && sheet.romId ? sheet.versions.map((version, n) => ({ id: `v:${version.name}`, label: version.name, chosen: n === sheet.at, run: () => chooseVersion(sheet.romId!, version.name) })) : [];
  return <motion.section ref={box} className="core-fh" aria-label={t("Forge")} data-core-tab-dir={dir} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: SEC.base }}>
    <CoreStarfield />
    <nav className="core-hub-sections" data-quiet={!active || !barFree || undefined} aria-label={t("Sections")}><Glyph b="lb" />
      {TABS.map((item) => <button key={item.id} type="button" tabIndex={-1} className={`core-pill core-hub-section${item.id === tab ? " is-active" : ""}`} aria-current={item.id === tab ? "page" : undefined} onClick={() => useForgeHub.setState({ tab: item.id })}>{t(item.label)}</button>)}<Glyph b="rb" /></nav>
    <div className="core-fh-body" data-core-tab-swap="" key={tab}>
      {tab !== "pc" ? list.length ? <div className="core-fh-grid">
        {list.map(({ game, summary: each }) => <button key={game.id} type="button" data-hub-item={`mod:${game.id}`} className={`core-fh-tile${on(`mod:${game.id}`)}`} onClick={() => press(`mod:${game.id}`)}>
          <span className="core-fh-cover"><Img srcs={game.art.cover} /></span>
          <span><b>{game.name}</b><em>{modsLine(each.modsOn)}</em>{each.updates > 0 ? <i className="is-new"><Ico name="download" />{each.updates === 1 ? t("1 update") : t("{n} updates", { n: each.updates })}</i> : <i><Ico name="check" />{t("Up to date")}</i>}</span></button>)}
      </div> : <div className="core-fh-none"><b>{tab === "updates" ? t("Every mod is up to date") : t("No mods yet")}</b><p>{tab === "updates" ? t("New ones show here as soon as Core sees them.") : t("Open a game and press its anvil: Forge finds its mods.")}</p></div>
      : <>
        {pc.yours.length > 0 && <><h3>{t("Yours")}</h3><div className="core-fh-grid is-yours">
          {pc.yours.map((tile) => { const game = gameOf(tile); const mods = game ? tiles[game.id]?.summary?.modsOn ?? 0 : 0; const newer = updateFor(game);
            return <motion.button key={tile.key} type="button" data-hub-item={`yours:${tile.key}`} className={`core-fh-tile${on(`yours:${tile.key}`)}`} onClick={() => press(`yours:${tile.key}`)}
              initial={reduced || !adding[tile.key] ? false : { opacity: 0, y: 200 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .7, ease: CURVE.out }}>
              <span className="core-fh-cover"><Img srcs={game?.art.cover ?? games.find((item) => item.id === tile.romId)?.art.cover ?? []} /></span>
              <span><b>{tile.title}</b><em>{tile.versions[tile.at]?.name}</em><i className="is-good"><Ico name="check" />{t("Ready to play")}</i>
                <small>{[mods ? modsLine(mods) : "", newer ? t("A newer one is out") : "", tile.versions.length > 1 ? t("{n} versions", { n: tile.versions.length }) : ""].filter(Boolean).join(" · ")}</small></span></motion.button>; })}
        </div></>}
        <h3>{t("You could add")}<small>{t("Made by fans, from a game you own")}</small></h3>
        <div className="core-fh-grid">
          {pc.could.map((item) => <button key={item.key} type="button" data-hub-item={item.key} className={`core-fh-tile is-could${on(item.key)}`} onClick={() => setCard(item)}>
            <span className="core-fh-cover"><Img srcs={[...(item.cover ? [item.cover] : []), ...(games.find((game) => game.id === item.romId)?.art.cover ?? [])]} fallback={<span>{item.title}</span>} /></span>
            <span><b>{item.title}</b><em>{item.version}</em>{adding[item.key] ? <i className="is-busy"><Ico name="download" />{t("RecompLauncher has it")}</i> : <FileLine item={item} />}</span></button>)}
        </div>
        <p className="core-fh-foot">{t("Yours also show in the Library, as games.")}</p>
      </>}
    </div>
    <OptionsSheet open={active && !!sheet} title={sheet?.title} context={sheet?.versions[sheet.at]?.name} onClose={() => setSheet(null)} sections={[{ rows }, ...(versions.length ? [{ title: t("Play starts"), rows: versions }] : [])]} />
    <AnimatePresence>{active && card && <AddCard key={card.key} item={pc.could.find((item) => item.key === card.key) ?? card} launcher={pc.launcher} looking={pc.looking} look={pc.lookOnServer} close={() => setCard(null)} />}</AnimatePresence>
  </motion.section>;
}

function FileLine({ item }: { item: Could }) {
  if (item.file === "fits" || item.file === "unsaid") return <i className="is-good"><Ico name="check" />{t("You have the game file")}</i>;
  if (item.file === "server") return <i className="is-good"><Ico name="check" />{t("The game file is on your server")}</i>;
  return <i className="is-warn"><Ico name="warn" />{item.needs === "us" ? t("Needs the US version") : t("Needs the game file")}</i>;
}

/** All of it on one card: whether his file fits, whether RecompLauncher is here, and Add it. */
function AddCard({ item, launcher, looking, look, close }: { item: Could; launcher: boolean; looking: boolean; look: () => Promise<void>; close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [looked, setLooked] = useState(false);
  const ready = item.file === "fits" || item.file === "unsaid";
  const press = (id: string) => {
    if (id === "add") { void addVersion(item.key, item.offer, true); return close(); }
    if (id === "about") { void addVersion(item.key, item.offer, false); return close(); }
    if (id === "look" && !looking) void look().then(() => setLooked(true));
    if (id === "server") { close(); closeForgeHub(); useStore.setState({ view: "emulation", detailsId: null }); }
  };
  const [focused] = useHubFocus(box, true, press, ready && launcher ? "add" : item.file === "server" ? "server" : "look", Layer.modal + 1);
  const button = (id: string, label: string, primary = false) => <CardButton key={id} id={id} primary={primary} focused={focused === id} onClick={() => press(id)}>{label}</CardButton>;
  return <CoreCard label={item.title} box={box} onBack={close} className="core-fh-card">
    <h3>{item.title}</h3>
    {item.file === "server" ? <>
      <p className="core-fh-step is-good"><Ico name="check" />{item.needs === "us" ? t("The US version is on your server") : t("The game is on your server")}</p>
      <p>{t("Install it from there first. Then it's ready for this one.")}</p></>
    : ready ? <><div className="core-fh-steps"><div>
        <p className="core-fh-step is-good"><Ico name="check" />{item.file === "fits" ? t("Your game file fits") : t("You have the game file")}</p>
        <p className={`core-fh-step ${launcher ? "is-good" : "is-warn"}`}><Ico name={launcher ? "check" : "warn"} />{launcher ? t("RecompLauncher is here") : t("RecompLauncher isn't on this PC")}</p></div>
      <div><p>{item.file === "unsaid" ? t("Its name doesn't say which version. RecompLauncher checks it.") : t("Takes a few minutes.")}</p><p>{t("Your file is only read.")}</p></div></div>
      {item.about && <p>{item.about}</p>}
      <p>{launcher ? t("RecompLauncher asks once in its own window, then sets it up. It joins your games by itself.") : t("It sets these up. Get it from recomplauncher.com, then come back here.")}</p></>
    : <><p className="core-fh-step is-warn"><Ico name="warn" />{item.have && item.file === "wrong" ? t("Yours is the {region} version", { region: t(REGION[item.have]) }) : t("You don't have this game yet")}</p>
      <p>{looking ? t("Looking on your server…") : `${item.needs === "us" ? t("This one needs the US version.") : t("This one is made from the original game's file.")} ${looked ? t("Your server doesn't have it either.") : ""} ${t("Core can't get it for you.")}`}</p></>}
    <div className="core-bl-actions">
      {item.file === "server" ? [button("server", t("Show me in Emulation"), true)]
        : ready ? [...(launcher ? [button("add", t("Add it"), true), ...(item.offer ? [button("about", t("About it"))] : [])] : [])]
        : looked ? [] : [button("look", t("Look on your server"), true)]}
    </div>
  </CoreCard>;
}
