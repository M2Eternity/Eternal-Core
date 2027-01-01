// Core 4.1.0 (board M41Journal): a note for one day of a game: said (Core's own listening engine, words only; the sound is
// never kept) or typed on Core's keyboard. Nothing is kept until he presses Save it.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { InlineKeyboard } from "../../components/InlineKeyboard";
import { t } from "../../i18n";
import { Layer } from "../../input";
import { useHubFocus } from "../jarvis/hubFocus";
import { JarvisCore } from "../jarvis/marks";
import { cancelNow, listenOnce, stopNow } from "../voice/listen";
import { CardButton, CoreCard } from "./Card";
import { saveNote } from "./store";

type Stage = "ask" | "listening" | "said" | "typing";

export function NoteCard({ gameId, day, title, sub, before = "", later, onClose, onBusy, extra }: {
  gameId: string; day: string; title: string; sub: string; /** The note already there, to change. */ before?: string; /** "Not today", or "Leave it". */ later: string;
  onClose: (saved: boolean) => void; /** He's answering: a card that goes away by itself stops counting. */ onBusy?: () => void; extra?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage>("ask");
  const [words, setWords] = useState("");
  const [heard, setHeard] = useState("");
  const [trouble, setTrouble] = useState("");
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; cancelNow(); }; }, []);
  const speak = async () => {
    onBusy?.();
    setTrouble(""); setHeard(""); setStage("listening");
    const answer = await listenOnce({ source: "key", auto: "dictate", onWords: (so) => { if (live.current) setHeard(so); } });
    if (!live.current) return;
    if (answer.text.trim()) { setWords(answer.text.trim()); setStage("said"); return; }
    setTrouble(answer.reason === "silence" ? t("I didn't hear anything.") : t("Core can't listen right now. You can type it."));
    setStage("ask");
  };
  const save = (text: string) => { saveNote(gameId, day, text); onClose(true); };
  const press = (id: string) => {
    onBusy?.();
    if (id === "say" || id === "again") return void speak();
    if (id === "type") { setWords((now) => now || before); return setStage("typing"); }
    if (id === "stop") return stopNow();
    if (id === "save") return save(words);
    if (id === "remove") return save("");
    if (id === "drop" || id === "later") return onClose(false);
  };
  const [focused, setFocused] = useHubFocus(box, stage !== "typing", press, "say", Layer.modal + 1);
  useEffect(() => { if (stage !== "typing") setFocused(stage === "said" ? "save" : stage === "listening" ? "stop" : "say"); }, [stage]); // eslint-disable-line react-hooks/exhaustive-deps
  const on = (id: string) => focused === id;
  return <CoreCard label={title} box={box} active={stage !== "typing"} onBack={() => stage === "said" ? setStage("ask") : stage === "listening" ? (cancelNow(), setStage("ask")) : onClose(false)} className="core-bl-note">
    {stage === "said" || stage === "listening" ? <div className="core-bl-said">
      <JarvisCore size="3rem" />
      <div><b className="core-bl-words">{(stage === "said" ? words : heard) ? `“${stage === "said" ? words : heard}”`.split(" ").map((word, at) => <span key={at} style={{ animationDelay: stage === "said" ? "0ms" : undefined }}>{word} </span>) : t("Listening…")}</b>
        <small className={stage === "said" ? "is-not-yet" : ""}>{stage === "said" ? t("Said, not saved yet") : t("It stops when you stop")}</small></div>
    </div> : <><h3>{title}</h3><p>{trouble || sub}</p></>}
    {stage === "ask" && before && <p className="core-bl-before">{before}</p>}
    {stage === "typing" && <div className="core-bl-typing is-inline">
      <input ref={field} className="core-bl-field" value={words} onChange={(event) => setWords(event.target.value)} placeholder={t("A line for next time")} />
      <InlineKeyboard field={field} value={words} onChange={setWords} maxLength={600} onConfirm={(text) => text.trim() ? save(text) : setStage("ask")} onCancel={() => setStage("ask")} restoreOnCancel={false} />
    </div>}
    <div className="core-bl-actions">
      {stage === "ask" && <>
        <CardButton id="say" primary icon="mic" focused={on("say")} onClick={() => press("say")}>{before ? t("Say it again") : t("Say it")}</CardButton>
        <CardButton id="type" icon="pen" focused={on("type")} onClick={() => press("type")}>{before ? t("Change it") : t("Type it")}</CardButton>
        {before && <CardButton id="remove" focused={on("remove")} onClick={() => press("remove")}>{t("Take it away")}</CardButton>}
        <CardButton id="later" focused={on("later")} onClick={() => press("later")}>{later}</CardButton></>}
      {stage === "listening" && <CardButton id="stop" primary icon="check" focused={on("stop")} onClick={() => press("stop")}>{t("That's it")}</CardButton>}
      {stage === "said" && <>
        <CardButton id="save" primary icon="check" focused={on("save")} onClick={() => press("save")}>{t("Save it")}</CardButton>
        <CardButton id="again" icon="mic" focused={on("again")} onClick={() => press("again")}>{t("Say it again")}</CardButton>
        <CardButton id="drop" focused={on("drop")} onClick={() => press("drop")}>{t("Drop it")}</CardButton></>}
    </div>
    {extra}
  </CoreCard>;
}
