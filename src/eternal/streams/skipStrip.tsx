// Core 3.4.0 (drawing 24, board M34Skip): "Hold left or right, and see where you'll land". While he holds, the film waits,
// dimmed; a strip shows one picture for every 10 seconds around where he'd land, with the time under each. A plays from
// there, B goes back to where he was (the red mark). A picture drops in when it arrives; until then the time still shows.
// Pictures come one at a time, nearest first, only while the film waits (skip_preview.rs), and are cleared with the film.
import { useEffect, useRef, useState } from "react";
import { isTauri } from "../../api";
import { t } from "../../i18n";
import { core } from "../coreApi";
import { clock, KEEP, stripTimes, wantedTimes } from "./skipRules";
import "./skip.css";

export type SkipState = { from: number; target: number; fourK: boolean };
/** One film's pictures by time, and the times that gave none (not asked again for that film). */
export type SkipPictures = { pictures: Map<number, string>; failed: Set<number> };
export const newSkipPictures = (): SkipPictures => ({ pictures: new Map(), failed: new Set() });

const usable = (link: string) => /^https?:\/\//i.test(link);

export function SkipStrip({ skip, duration, link, store }: { skip: SkipState; duration: number; link: string; store: SkipPictures }) {
  const times = stripTimes(skip.target, duration);
  const [, setTick] = useState(0);
  const asking = useRef(false);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  useEffect(() => {
    if (!isTauri || !usable(link) || asking.current) return;
    const have = new Set([...store.pictures.keys(), ...store.failed]);
    const next = wantedTimes(times, skip.target, skip.fourK, have)[0];
    if (next === undefined) return;
    asking.current = true;
    void core<string>("stremio_skip_frame", { link, at: next, width: 320 }).then((picture) => {
      store.pictures.set(next, picture);
      if (store.pictures.size > KEEP) store.pictures.delete(store.pictures.keys().next().value as number);
    }, () => { store.failed.add(next); }).finally(() => {
      asking.current = false;
      if (live.current) setTick((value) => value + 1);
    });
  });
  const left = duration > 0 ? duration - skip.target : 0;
  const fraction = (time: number) => duration > 0 ? Math.max(0, Math.min(1, time / duration)) : 0;
  return <div className="core-skip" role="dialog" aria-label={t("Preview pictures while you skip")}>
    <div className="core-skip-strip">
      {times.map((time) => {
        const picture = store.pictures.get(time);
        return <div key={time} className={`core-skip-cell${time === Math.round(skip.target / 10) * 10 ? " is-here" : ""}`}>
          <div className="core-skip-pic">{picture ? <img src={picture} alt="" /> : null}</div>
          <span>{clock(time)}</span>
        </div>;
      })}
    </div>
    <div className="core-skip-bar">
      <b>{clock(skip.target)}</b>
      <div className="core-skip-track">
        <i className="core-skip-fill" style={{ transform: `scaleX(${fraction(skip.target)})` }} />
        <i className="core-skip-was" style={{ left: `${fraction(skip.from) * 100}%` }} />
        <i className="core-skip-land" style={{ left: `${fraction(skip.target) * 100}%` }} />
      </div>
      {duration > 0 && <small>-{clock(left)}</small>}
    </div>
  </div>;
}
