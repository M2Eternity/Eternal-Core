// Core 4.1.0: Core Control's calm lines for Activities, from Rust's "core-control-notice" (control/mod.rs `notice`): a program that
// started mid game and reads his controller too (never a card over a game), and a stand-in controller Windows never listed.
import { isTauri } from "../../api";
import { t } from "../../i18n";
import { notify } from "../../notifications";
import { noticeWords } from "./noticeWords.ts";

let watching = false;
export function watchControlNotices() {
  if (!isTauri || watching) return;
  watching = true;
  void import("@tauri-apps/api/event").then(({ listen }) => listen<{ kind: string; name: string }>("core-control-notice", ({ payload }) => {
    const words = payload && noticeWords(payload.kind, payload.name, t);
    if (words) notify(words.text, words.warn ? "warn" : "info", "system", false, { detail: words.detail });
  })).catch(() => { watching = false; });
}
