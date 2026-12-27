// Core 3.4.0 (Trakt): Settings › Stremio › Trakt. The sign-in sheet in Core's own sheet style: a code and a QR code of
// Trakt's activate page, approved on his phone; the sheet moves on by itself. Before Core has its Trakt app keys it says
// what's missing and takes them (Credential Manager). Connected, it offers Disconnect.
import qrcode from "qrcode-generator";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { TextPrompt } from "../../components/TextPrompt";
import { errorText, t } from "../../i18n";
import { toast } from "../../store";
import { saveCoreSecret } from "../coreApi";
import { OptionsSheet, SHEET_ICONS, type SheetRow } from "../ui/OptionsSheet";
import { readTraktPlaces, refreshTrakt, traktDisconnect, traktPoll, traktStart, useTrakt, type TraktCode } from "./trakt";
import "./trakt.css";

export { TRAKT_FLOW } from "./trakt";

type Phase = "starting" | "showing" | "done" | "denied" | "expired" | "failed";

export function TraktFlow({ onClose }: { onClose: () => void }) {
  const { configured, connected } = useTrakt();
  const [typing, setTyping] = useState<"trakt-client-id" | "trakt-client-secret" | null>(null);
  const [phase, setPhase] = useState<Phase>("starting");
  const [code, setCode] = useState<TraktCode | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const [open, setOpen] = useState(true);
  const live = useRef(true);
  const asking = configured && !connected && phase !== "done";

  const begin = () => {
    setPhase("starting"); setLine(null); setCode(null);
    void traktStart().then((answer) => { if (live.current) { setCode(answer); setPhase("showing"); } },
      (error) => { if (live.current) { setLine(errorText(error)); setPhase("failed"); } });
  };
  useEffect(() => { live.current = true; void refreshTrakt(); return () => { live.current = false; }; }, []);
  useEffect(() => { if (asking && phase === "starting" && !code && !line) begin(); }, [asking]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (phase !== "showing" || !code) return;
    let wait = code.interval * 1000;
    let timer = 0;
    const tick = () => {
      void traktPoll().then((word) => {
        if (!live.current) return;
        if (word === "connected") { setPhase("done"); void refreshTrakt().then(() => readTraktPlaces(true)); return; }
        if (word === "expired" || word === "denied") { setPhase(word); return; }
        if (word === "slow") wait += 1000;
        timer = window.setTimeout(tick, wait);
      }, (error) => { if (live.current) { setLine(errorText(error)); setPhase("failed"); } });
    };
    timer = window.setTimeout(tick, wait);
    return () => window.clearTimeout(timer);
  }, [phase, code]);

  const qr = useMemo(() => {
    if (!code?.verification_url) return null;
    const image = qrcode(0, "M");
    image.addData(code.verification_url);
    image.make();
    return image.createDataURL(6, 0);
  }, [code?.verification_url]);

  const close = () => setOpen(false);
  if (typing) return <TextPrompt title={typing === "trakt-client-id" ? t("Trakt Client ID") : t("Trakt Client Secret")} masked={typing === "trakt-client-secret"} initial=""
    hint={t("From Core's app on trakt.tv, under Settings › Your API Apps. It's kept in Windows' Credential Manager. Leave it empty to remove it.")}
    onDone={(value) => {
      const name = typing;
      setTyping(null);
      if (value === null) return;
      void saveCoreSecret(name, value).then(refreshTrakt).catch((error) => toast(errorText(error), "warn"));
    }} />;

  let rows: SheetRow[];
  let lead: ReactNode;
  if (!configured) {
    lead = <div className="core-trakt-lead"><b>{t("Trakt needs Core's own app keys first")}</b>
      <small>{t("Make an app for Core on trakt.tv (Settings › Your API Apps), then type its Client ID and Client Secret here. Nothing is sent until you connect.")}</small></div>;
    rows = [
      { id: "id", label: t("Client ID"), icon: SHEET_ICONS.key, run: () => { setTyping("trakt-client-id"); return "stay"; } },
      { id: "secret", label: t("Client Secret"), icon: SHEET_ICONS.key, run: () => { setTyping("trakt-client-secret"); return "stay"; } },
    ];
  } else if (connected && phase !== "showing") {
    lead = <div className="core-trakt-lead"><b>{phase === "done" ? t("Trakt is connected") : t("Connected to Trakt")}</b>
      <small>{t("What you watch here shows in Nuvio, and Nuvio's paused places show in Continue watching. The newer one wins.")}</small></div>;
    rows = [
      { id: "done", label: t("Done"), icon: SHEET_ICONS.check, run: close },
      { id: "disconnect", label: t("Disconnect Trakt"), sub: t("Core stops telling Trakt what you watch. Your Trakt history stays."), icon: SHEET_ICONS.power,
        run: () => void traktDisconnect().then(() => toast(t("Trakt disconnected"), "info")).catch((error) => toast(errorText(error), "warn")) },
    ];
  } else {
    const title = phase === "denied" ? t("Trakt said no") : phase === "expired" ? t("The code ran out") : phase === "failed" ? t("That didn't work")
      : t("Approve it on your phone");
    lead = <div className="core-trakt-lead is-code">
      <div className={`core-trakt-qr${qr ? "" : " is-none"}`}>{qr ? <img src={qr} alt={t("A code your phone can scan")} /> : null}</div>
      <div>
        <b>{title}</b>
        {phase === "showing" && code ? <>
          <small>{t("Scan it, or open trakt.tv/activate on your phone, and enter")}</small>
          <div className="core-trakt-code">{code.user_code}</div>
          <small className="core-trakt-dim">{t("This sheet moves on by itself.")}</small>
        </> : <small>{phase === "starting" ? t("Asking Trakt for a code…") : phase === "denied" ? t("Nothing changed. New code asks again.")
          : phase === "expired" ? t("Codes last ten minutes. New code asks for another.") : line ?? t("New code tries again.")}</small>}
      </div>
    </div>;
    rows = [
      { id: "new", label: t("New code"), icon: SHEET_ICONS.refresh, run: () => { begin(); return "stay"; } },
      { id: "keys", label: t("Change Core's app keys"), icon: SHEET_ICONS.key, run: () => { setTyping("trakt-client-id"); return "stay"; } },
    ];
  }
  return <OptionsSheet open={open} title={t("Trakt")} lead={lead} onClose={close} onClosed={onClose}
    note={t("Only what you play in Core is sent. The sign-in is kept in Windows' Credential Manager.")} sections={[{ rows }]} />;
}
