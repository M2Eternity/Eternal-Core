// Core 4.1.0 (drawing 116): where Jarvis's picks come from. New ones: the rows his own add-ons already make for him (Watchly's
// "Because you watched", suggestions, liked), his Stremio watchlist, and titles like the last one he finished (the catalogs
// Core already reads, streams/fitRules.ts). Which of them have a good source ready is asked of his add-ons exactly as the
// title's page does. The choosing itself happens on this PC (picksRules.ts).
import { useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "../../api";
import { cinemaAccountLibrary, stremioAddons } from "../../asterApi";
import { useServiceLinks } from "../../serviceLinks";
import { useStore } from "../../store";
import { CINEMETA, getCatalogPage, getManifest, getStreams, getTitleMetadata, type Manifest, type Meta, type Stream } from "../../stremio";
import { locale } from "../../i18n";
import { useFinished } from "../streams/finished";
import { lengthSeconds, pickLikeSources } from "../streams/fitRules";
import { bestMatch, streamInfo } from "../streams/streamInfo";
import { qualityWord } from "../streams/WaysHero";
import type { NewTitle, Pick } from "./picksRules";
import { backlogLog } from "./store";

export type Addon = { url: string; manifest: Manifest };
let kept: { at: number; key: string; addons: Addon[] } | null = null;
const KEEP_MS = 10 * 60_000;

/** His add-ons, as Streaming reads them. */
async function readAddons(configured: readonly string[], linked: boolean): Promise<Addon[]> {
  const key = `${linked}|${configured.join("|")}`;
  if (kept && kept.key === key && Date.now() - kept.at < KEEP_MS) return kept.addons;
  const remote = await stremioAddons().then((items) => items.map((item) => item.id), () => [] as string[]);
  const urls = [...new Set([CINEMETA, ...remote, ...configured])];
  const read = await Promise.allSettled(urls.map(async (url): Promise<Addon> => ({ url, manifest: await getManifest(url) })));
  const byId = new Map<string, Addon>();
  for (const result of read) if (result.status === "fulfilled" && !byId.has(result.value.manifest.id)) byId.set(result.value.manifest.id, result.value);
  const addons = [...byId.values()];
  if (addons.length > 1) kept = { at: Date.now(), key, addons };
  return addons;
}

const FOR_HIM = /because|since you|recommend|for you|suggest|liked|loved|similar|top picks/i;
const runtimeOf = (meta: Meta) => lengthSeconds((meta as Meta & { runtime?: unknown }).runtime);
const ratingOf = (meta: Meta) => Number((meta as Meta & { imdbRating?: unknown }).imdbRating) || undefined;
const titleOf = (meta: Meta, row?: string): NewTitle => ({ id: meta.id, type: meta.type, name: meta.name, poster: meta.poster, background: meta.background,
  genres: (meta as Meta & { genres?: string[]; genre?: string[] }).genres ?? (meta as Meta & { genre?: string[] }).genre, seconds: runtimeOf(meta), row, rating: ratingOf(meta) });

export type Offers = { addons: Addon[]; titles: NewTitle[]; ready: boolean };
let offersKept: { at: number; key: string; titles: NewTitle[] } | null = null;

/** New titles to choose from, read once an hour while the page is open. */
export function useOffers(active: boolean, watchlist: readonly NewTitle[]): Offers {
  const configured = useStore((state) => state.settings?.aster?.streamingAddons);
  const linked = useServiceLinks((state) => !!state.stremio);
  const profile = useServiceLinks((state) => state.stremioProfile);
  const last = useFinished((state) => state.list[0]);
  const [state, setState] = useState<Offers>({ addons: kept?.addons ?? [], titles: offersKept?.titles ?? [], ready: !!offersKept });
  const key = `${profile}|${linked}|${last?.id ?? ""}`;
  useEffect(() => {
    if (!active) return;
    let live = true;
    void (async () => {
      const addons = await readAddons(configured ?? [CINEMETA], linked);
      if (!live) return;
      setState((now) => ({ ...now, addons }));
      if (offersKept && offersKept.key === key && Date.now() - offersKept.at < 60 * 60_000) { setState({ addons, titles: offersKept.titles, ready: true }); return; }
      const rows = addons.flatMap((addon) => (addon.manifest.catalogs ?? []).filter((catalog) => (catalog.type === "movie" || catalog.type === "series")
        && !catalog.extra?.some((extra) => extra.isRequired) && (FOR_HIM.test(catalog.name ?? "") || /watchly|suggest/i.test(addon.manifest.name))).map((catalog) => ({ addon, catalog, row: catalog.name ?? addon.manifest.name }))).slice(0, 8);
      const like = last ? pickLikeSources(addons, last).map(({ addon, catalog, genre }) => ({ addon, catalog, genre })) : [];
      const asks = [
        ...rows.map(({ addon, catalog, row }) => getCatalogPage(addon.url, catalog as Parameters<typeof getCatalogPage>[1]).then((page) => page.items.slice(0, 20).map((meta) => titleOf(meta, row)))),
        ...like.map(({ addon, catalog, genre }) => getCatalogPage(addon.url, catalog as Parameters<typeof getCatalogPage>[1], 0, { name: "genre", value: genre }).then((page) => page.items.slice(0, 20).map((meta) => titleOf(meta)))),
      ];
      // With nothing to go by yet, what's popular stands in, so there is always something to offer.
      const cinemeta = addons.find((addon) => addon.url === CINEMETA);
      if (!rows.length || !like.length) for (const type of ["movie", "series"] as const) {
        const top = cinemeta?.manifest.catalogs?.find((catalog) => catalog.id === "top" && catalog.type === type);
        if (cinemeta && top) asks.push(getCatalogPage(cinemeta.url, top).then((page) => page.items.slice(0, 20).map((meta) => titleOf(meta))));
      }
      const titles = (await Promise.allSettled(asks)).flatMap((result) => result.status === "fulfilled" ? result.value : []);
      if (!live) return;
      if (titles.length) offersKept = { at: Date.now(), key, titles };
      backlogLog(`picks: ${titles.length} new title(s) to choose from, ${rows.length} row(s) of his add-ons`);
      setState({ addons, titles, ready: true });
    })().catch(() => { if (live) setState((now) => ({ ...now, ready: true })); });
    return () => { live = false; };
  }, [active, key, linked, configured]); // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => ({ ...state, titles: [...state.titles, ...watchlist] }), [state, watchlist]);
}

/** What a pick's page knows beyond its row: kinds, length, art, and a new show's first episode. Kept for the session. */
const details = new Map<string, Partial<NewTitle> & { firstEpisode?: string }>();
/** Whether a good source is ready, and how good: "4K", "1080p". Kept half an hour. */
const sources = new Map<string, { at: number; word: string | null }>();

const playable = (stream: Stream) => typeof stream.url === "string" && stream.url.startsWith("http");

/** Looks each of these up once, in order, and says when something new is known. */
export function usePickFacts(active: boolean, addons: readonly Addon[], picks: readonly Pick[], extra: readonly Pick[]) {
  const [tick, setTick] = useState(0);
  const run = useRef(0);
  const wanted = [...picks, ...extra.slice(0, 6)];
  const key = wanted.map((pick) => pick.key).join("|");
  useEffect(() => {
    if (!active || !addons.length) return;
    const mine = ++run.current;
    void (async () => {
      for (const pick of wanted) {
        if (mine !== run.current) return;
        if (!details.has(pick.key)) {
          const meta = await getTitleMetadata(CINEMETA, { id: pick.id, type: pick.type, name: pick.name } as Meta).then((found) => found?.meta, () => undefined);
          const first = meta?.videos?.filter((video) => Number(video.season) === 1).sort((a, b) => Number(a.episode ?? a.number ?? 0) - Number(b.episode ?? b.number ?? 0))[0];
          details.set(pick.key, meta ? { ...Object.fromEntries(Object.entries(titleOf(meta)).filter(([, value]) => value !== undefined && value !== null)), firstEpisode: first?.id } : {});
        }
        const known = sources.get(pick.key);
        if (!known || Date.now() - known.at > 30 * 60_000) {
          const id = pick.type === "movie" ? pick.id : pick.videoId ?? details.get(pick.key)?.firstEpisode;
          const found = id ? await getStreams([...addons], pick.type, id).catch(() => null) : null;
          // No answer at all (the add-ons can't be reached) isn't "no source": the title keeps its place, unchecked.
          if (found) {
            const infos = found.map((stream) => streamInfo(stream, locale()));
            const best = bestMatch(infos, found.map(playable));
            sources.set(pick.key, { at: Date.now(), word: best >= 0 ? qualityWord(infos[best]) : null });
          }
        }
        if (mine !== run.current) return;
        setTick((n) => n + 1);
      }
    })();
    return () => { run.current++; };
  }, [active, key, addons]); // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => ({
    tick,
    sourced: (pick: Pick): boolean | undefined => { const known = sources.get(pick.key); return known ? known.word !== null : undefined; },
    quality: (pick: Pick) => sources.get(pick.key)?.word ?? null,
    more: (pick: Pick) => details.get(pick.key),
    /** The titles with what was learned since, so length and kind count in the choosing. */
    learn: (titles: readonly NewTitle[]) => titles.map((title) => { const found = details.get(`${title.type === "movie" ? "film" : "show"}:${title.id}`); return found ? { ...title, ...Object.fromEntries(Object.entries(found).filter(([name]) => name === "genres" || name === "seconds" || name === "background")) } : title; }),
  }), [tick]);
}

/** Forgets what was read, for X › Look again. */
export function forgetOffers() { offersKept = null; kept = null; sources.clear(); if (isTauri) void cinemaAccountLibrary().catch(() => {}); }
