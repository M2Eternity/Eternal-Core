// The capture toast and the REC pill (board T14MediaButton): small, bottom left, gone in about four seconds;
// Y opens Media while it shows. The REC pill sits top right with its timer while a clip records. Core's main
// window shows them while Core is in front; the overlay window (overlays.tsx) shows the same above a game.
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Glyph } from "../../components/Glyph";
import { thumbSrc } from "../../artLoader";
import { t } from "../../i18n";
import { Layer, useInput } from "../../input";
import { useReducedMotionSetting } from "../shell/marks";
import { clipTime, useCapture } from "./capture";
import "./media.css";

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 500); return () => window.clearInterval(timer); }, []);
  return <>{clipTime((now - since) / 1000)}</>;
}

/** `interactive`: the main window, where Y opens Media; the overlay above a game takes no input. */
export function CaptureToast({ interactive, onOpen }: { interactive: boolean; onOpen?: (path?: string | null) => void }) {
  const toast = useCapture((state) => state.toast);
  const since = useCapture((state) => state.recordingSince);
  const reduced = useReducedMotionSetting();
  const saved = toast && toast.kind !== "failed";
  useInput((action) => {
    if (action !== "y" || !saved) return false;
    useCapture.setState({ toast: null });
    onOpen?.(toast?.path);
    return undefined;
  }, Layer.update + 5, interactive && !!saved && !!onOpen, undefined, undefined, true);
  const title = !toast ? "" : toast.kind === "shot" ? t("Screenshot saved")
    : toast.kind === "clip" ? t("Clip saved · {time}", { time: clipTime(toast.seconds ?? 0) })
    : t("Capture didn't work");
  const detail = !toast ? "" : toast.kind === "failed" ? toast.message ?? "" : [t("Media"), toast.game].filter(Boolean).join(" · ");
  const fade = reduced ? { initial: false, animate: { opacity: 1 }, exit: { opacity: 0, transition: { duration: 0 } } }
    : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0 }, transition: { duration: .22 } };
  return <div className="core-capture-layer" aria-live="polite">
    <AnimatePresence>
      {since && <motion.div key="rec" className="core-rec" {...fade}>
        <span className="core-rec-pill"><i className="core-rec-dot" aria-hidden="true" />{t("REC")} <Elapsed since={since} /></span>
        <span className="core-rec-hint">{t("Press again to stop")}</span>
      </motion.div>}
    </AnimatePresence>
    <AnimatePresence>
      {toast && <motion.div key={toast.id} className={`core-capture-toast${toast.kind === "failed" ? " is-failed" : ""}`} role="status" {...fade}>
        {toast.kind === "shot" && toast.path ? <img className="core-capture-thumb" src={thumbSrc(toast.path, 256)} alt="" />
          : toast.kind === "clip" && toast.path ? <video className="core-capture-thumb" src={localVideo(toast.path)} muted preload="metadata" />
          : <span className="core-capture-thumb is-empty" aria-hidden="true" />}
        <span className="core-capture-text">
          <span className="core-capture-title">{title}</span>
          {detail && <span className="core-capture-sub">{detail}</span>}
        </span>
        {saved && interactive && onOpen && <span className="core-capture-open"><Glyph b="y" />{t("Open")}</span>}
      </motion.div>}
    </AnimatePresence>
  </div>;
}

/** A local video file as the page can play it (Tauri's asset protocol; Rust allowed the folder). */
export function localVideo(path: string) {
  const internals = (window as unknown as { __TAURI_INTERNALS__?: { convertFileSrc?: (path: string, protocol?: string) => string } }).__TAURI_INTERNALS__;
  return internals?.convertFileSrc ? internals.convertFileSrc(path, "asset") + "#t=0.5" : path;
}
