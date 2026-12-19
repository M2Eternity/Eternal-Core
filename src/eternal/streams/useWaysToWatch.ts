// The state behind "Ways to watch" (StreamingTab.tsx): each source read in plain words, the Best match,
// and the quality filter LB/RB switch (Best first / 4K / 1080p / 720p). A new title starts on Best first.
import { useEffect, useMemo, useState } from "react";
import type { Stream } from "../../stremio";
import { bestMatch, orderStreams, QUALITY_FILTERS, streamInfo, type QualityFilter } from "./streamInfo";

/** `all` and `provider`: the title's sources and Aster's source button (All sources or one add-on), as StreamingTab filters them. */
export function useWaysToWatch(all: Stream[], provider: string, sourceId: string | undefined, locale: string, playable: (stream: Stream) => boolean) {
  const streams = useMemo(() => provider && all.some((stream) => stream.provider === provider) ? all.filter((stream) => stream.provider === provider) : all,
    [all, provider]);
  const [quality, setQuality] = useState<QualityFilter>("best");
  useEffect(() => { setQuality("best"); }, [sourceId]);
  const infos = useMemo(() => streams.map((stream) => streamInfo(stream, locale)), [streams, locale]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const best = useMemo(() => bestMatch(infos, streams.map(playable)), [infos, streams]);
  const order = useMemo(() => orderStreams(infos, quality, best), [infos, quality, best]);
  /** LB/RB: the filter before or after; "edge" at either end. */
  const step = (direction: 1 | -1) => {
    const next = QUALITY_FILTERS[QUALITY_FILTERS.findIndex(({ id }) => id === quality) + direction];
    if (!next) return "edge" as const;
    setQuality(next.id);
  };
  /** The source a row's focus id points at ("stream:…:<index>:watch"). */
  const indexOf = (focusId: string) => {
    const match = /^stream:.*:(\d+):(?:watch|download)$/.exec(focusId);
    const index = match ? Number(match[1]) : -1;
    return index >= 0 && index < streams.length ? index : -1;
  };
  return { infos, best, order, quality, setQuality, step, indexOf };
}
