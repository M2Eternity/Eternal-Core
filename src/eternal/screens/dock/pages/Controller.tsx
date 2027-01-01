// Core 4.0.0 (play slice, board M40Map, left side): "What each button does, when you ask for it". A page he opens himself (the
// mark "Controller"), never one that shows up by itself. His own picture of the controller in his hands (it stays on his PC)
// with the game's names from Steam, joined by thin lines; a button the game doesn't name is left out, never guessed. It stands
// still beside a game unless "Live on the monitor" is on (4.1.0, board M41Copy: each press lights up where it is, with what it does). Data arrives on "core-dock-controller" (achievements/dockFeeder.ts, rules in
// controllerMap.ts); nothing here calls Tauri.
import { useEffect } from "react";
import type { ControllerData } from "../../../achievements/controllerMap.ts";
import { mapPlaces } from "../../../achievements/controllerMap.ts";
import type { DockPageDef, DockPageProps } from "./contract.ts";
import "./Controller.css";

const px = (value: number) => `calc(${value} * var(--pu))`;

function ControllerPage({ data, ask }: DockPageProps<ControllerData>) {
  // 4.1.0: the main window reads the controller only while this page is up.
  useEffect(() => { ask("play:pad", { on: true }); return () => ask("play:pad", { on: false }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  const { box, places } = mapPlaces(data.lines, data.picture);
  const on = new Set(data.pressed?.map((press) => press.control));
  return <div className={`play-page play-map${data.pressed ? "" : " is-still"}`}>
    {!places.length && !data.namesOff && <p className="play-quiet">{data.gameName} doesn&rsquo;t say what its buttons do, so nothing is guessed here.</p>}
    {box && data.picture && <img className="play-map-picture" src={data.picture.src} alt=""
      style={{ left: px(box.x), top: px(box.y), width: px(box.w), height: px(box.h) }} />}
    {box && <svg className="play-map-lines" viewBox="0 0 1920 984" preserveAspectRatio="none" aria-hidden="true">
      {places.filter((place) => place.from && place.to).map((place) => <g key={place.control} className={on.has(place.control) ? "is-on" : undefined}>
        <path d={`M${place.from![0]} ${place.from![1]}L${place.to![0]} ${place.to![1]}`} />
        <circle cx={place.to![0]} cy={place.to![1]} r="8" />
      </g>)}
    </svg>}
    {box && data.picture && data.pressed?.map((press) => press.spot && <i key={press.control} className="play-map-press" aria-hidden="true"
      style={{ left: px(box.x + press.spot[0] / data.picture!.w * box.w), top: px(box.y + press.spot[1] / data.picture!.h * box.h) }} />)}
    {places.map((place) => <div key={place.control} className={`play-map-line is-${place.side}${on.has(place.control) ? " is-on" : ""}`} style={{ top: px(place.y) }}>
      <span>{place.label}</span><strong>{place.name}</strong>
    </div>)}
  </div>;
}

export const controllerPage: DockPageDef = {
  id: "controller", mark: "Controller", channel: "core-dock-controller", order: 50,
  shows: (context) => context.hasData,
  Page: ControllerPage as DockPageDef["Page"],
};
