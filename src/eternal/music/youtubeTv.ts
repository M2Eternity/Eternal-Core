// Apps › YouTube signs in from the phone (Core 1.4.0, src-tauri/src/eternal/youtube_tv.rs). When YouTube's TV page
// tries Google's sign-in page, which Google refuses inside Core's browser, Core stays put and says how instead.
import { listen } from "@tauri-apps/api/event";
import { isTauri } from "../../api";
import { t } from "../../i18n";
import { toast } from "../../store";

export function watchYouTubeTvSignIn() {
  if (!isTauri) return;
  void listen("core-youtube-phone-sign-in", () => {
    toast(t("Sign in from your phone: choose Sign in with your phone on YouTube, then type the code at youtube.com/activate."), "info");
  }).catch(() => undefined);
}
