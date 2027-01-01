// Core 2.4.0 (2.3.0 tour, "What would Activities look like with the time and date?", board T23Activities): the clock opens
// up. R3 slides the top bar's time and date down into the drop, where they become its header: the big time, the weekday
// and date, the weather on the right and the Christmas line under them. The bar's clock fades meanwhile (never shown
// twice; CoreActivities sets data-core-clock-open on the root). The Activities page (hold R3) has the same header at its
// top left. His clock setting (12 or 24 hours) is kept.
// Core 2.5.0 (2.4.0 tour, his correction 22 Dec: "the clock should be apart of the drop down, just still in its current size
// and position"; board T24Activities): no second, bigger clock any more. The drop's header is the top bar's own clock,
// drawn again at exactly its size and place inside the box (DropClockHead: a copy of the bar's clock, refreshed as it
// changes, while the bar's own hides under it), with one small line under it (the date when the bar doesn't show it, the
// sky, the Christmas line) and, while the level changes, the volume. The page keeps ClockHeader.
import { useEffect, useState } from "react";
import { useVolumeNow, VolumeMeter } from "../shell/NoticeDrop";
import { useShellWeather } from "../../components/TopBarWeather";
import { WeatherMark } from "../../components/WeatherMark";
import { language, t } from "../../i18n";
import { useStore } from "../../store";
import { weatherConditionName } from "../../weatherLocations";
import { CanonCountdownLine } from "../motion/canon";
import { headerLines } from "./timeRules";
import { BatteryChips } from "../pads/BatteryChips"; // Core 3.1.0 (A3)

function useNow(every: number) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), every); return () => window.clearInterval(timer); }, [every]);
  return now;
}

/** The header of the Activities page (hold R3). */
export function ClockHeader() {
  const now = useNow(5000);
  const format = useStore((state) => state.settings?.aster?.timeFormat);
  const showWeather = useStore((state) => state.settings?.aster?.showClockWeather !== false);
  const weather = useShellWeather();
  const lines = headerLines(now.getTime(), format, language());

  return <header className="core-clockhead is-page" aria-label={`${lines.time}, ${lines.date}`}>
    <div className="core-clockhead-top">
      <div className="core-clockhead-when">
        <time className="core-clockhead-time" dateTime={now.toISOString()}>{lines.time}</time>
        <div className="core-clockhead-date">{lines.date}</div>
      </div>
      {showWeather && weather && <div className="core-clockhead-weather">
        <div className="core-clockhead-temp"><WeatherMark code={weather.code} isDay={weather.isDay} />{weather.temperature}</div>
        <div className="core-clockhead-sky">{t(weatherConditionName(weather.code))}</div>
      </div>}
    </div>
    <CanonCountdownLine />
  </header>;
}

/** The lines at the top of the drop: the date when the bar doesn't show it, the countdowns, the controllers' batteries and the
 *  volume while it changes. 4.1.0 (M41Activities A): the clock stays in the bar above the box, so the box no longer draws a copy
 *  of it, and the sky's name went (the bar shows its picture and degrees). */
export function DropHead() {
  const now = useNow(30_000);
  const showDate = useStore((state) => !!state.settings?.aster?.showDate);
  const format = useStore((state) => state.settings?.aster?.timeFormat);
  const volume = useVolumeNow();
  const lines = headerLines(now.getTime(), format, language());
  return <header className="core-drophead" aria-label={`${lines.time}, ${lines.date}`}>
    {!showDate && <div className="core-drophead-line"><span className="core-drophead-words">{lines.date}</span></div>}
    {/* 3.0.0 (2.5.0 tour, review L6, board Tour25Small (b)): the Canon Events countdown on its own line under the date,
        "Christmas in 2 days · New Year in 9", dot-separated and never cut short (core-activities.css). */}
    <div className="core-drophead-canon"><CanonCountdownLine /></div>
    <BatteryChips where="drop" />{/* Core 3.1.0 (A3, board Tour30Battery): a chip per controller under the clock */}
    {volume && <div className="core-drophead-volume" role="img" aria-label={t("Volume {n}", { n: volume.level })}><VolumeMeter level={volume.level} /></div>}
  </header>;
}
