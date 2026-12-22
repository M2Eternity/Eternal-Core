// Core 2.4.0 (2.3.0 tour, "What would Activities look like with the time and date?", board T23Activities): the clock opens
// up. R3 slides the top bar's time and date down into the drop, where they become its header: the big time, the weekday
// and date, the weather on the right and the Christmas line under them. The bar's clock fades meanwhile (never shown
// twice; CoreActivities sets data-core-clock-open on the root). The Activities page (hold R3) has the same header at its
// top left. His clock setting (12 or 24 hours) is kept.
import { motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useShellWeather } from "../../components/TopBarWeather";
import { WeatherMark } from "../../components/WeatherMark";
import { language, t } from "../../i18n";
import { useStore } from "../../store";
import { weatherConditionName } from "../../weatherLocations";
import { CanonCountdownLine } from "../motion/canon";
import { headerLines } from "./timeRules";

function useNow(every: number) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), every); return () => window.clearInterval(timer); }, [every]);
  return now;
}

/** The header. `from` is where the bar's clock was (the drop's own glide starts there); none on the page. */
export function ClockHeader({ size, from, reduced }: { size: "drop" | "page"; from?: DOMRect | null; reduced?: boolean | null }) {
  const now = useNow(5000);
  const format = useStore((state) => state.settings?.aster?.timeFormat);
  const showWeather = useStore((state) => state.settings?.aster?.showClockWeather !== false);
  const weather = useShellWeather();
  const lines = headerLines(now.getTime(), format, language());
  const time = useRef<HTMLDivElement>(null);

  // The time slides down out of the bar into its place here (a FLIP from the bar's clock), on the drop only.
  useLayoutEffect(() => {
    const node = time.current;
    if (size !== "drop" || reduced || !node || !from?.width) return;
    const to = node.getBoundingClientRect();
    if (!to.width) return;
    const scale = Math.min(1, from.height / Math.max(1, to.height));
    const animation = node.animate([
      { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${scale})`, opacity: .6 },
      { transform: "none", opacity: 1 },
    ], { duration: 300, easing: "cubic-bezier(.2, .8, .2, 1)" });
    return () => animation.cancel();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return <motion.header className={`core-clockhead is-${size}`} aria-label={`${lines.time}, ${lines.date}`}
    initial={reduced || size === "page" ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: .2, delay: .06 }}>
    <div className="core-clockhead-top">
      <div ref={time} className="core-clockhead-when">
        <time className="core-clockhead-time" dateTime={now.toISOString()}>{lines.time}</time>
        <div className="core-clockhead-date">{lines.date}</div>
      </div>
      {showWeather && weather && <div className="core-clockhead-weather">
        <div className="core-clockhead-temp"><WeatherMark code={weather.code} isDay={weather.isDay} />{weather.temperature}</div>
        <div className="core-clockhead-sky">{t(weatherConditionName(weather.code))}</div>
      </div>}
    </div>
    <CanonCountdownLine />
  </motion.header>;
}
