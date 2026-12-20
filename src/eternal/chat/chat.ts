// Core 1.4.0 Chat (Discord) on black (signed off 20 Dec, board T14Discord). The look is chat.css; DiscordChat.tsx and
// DiscordTab.tsx take these through a few one-line hooks. Core never reads or keeps Discord's sign-in: the tab's data
// still comes from Aster's hidden Discord page, untouched.
import type { DiscordIconName } from "../../components/DiscordParts";
import { t } from "../../i18n";
import "./chat.css";

/** The four quick replies above the message box, short enough to read from the couch. */
export const CORE_QUICK_REPLIES = ["On my way!", "Give me 5 minutes", "Playing now", "Join voice?"] as const;

type Row = { key: string; label: string; icon: DiscordIconName; run: () => void; checked?: boolean };

/** ··· in a channel's header: what used to be four small buttons. */
export function channelMoreRows({ threadsOpen, pinsOpen, close, threads, pins, notifications, after }: {
  threadsOpen: boolean; pinsOpen: boolean; close: () => void; threads: () => void; pins: () => void; notifications: () => void;
  /** Where the focus goes once threads or pins open or close: back on ···. */
  after: () => void;
}): { title: string; rows: Row[] } {
  return { title: t("Channel options"), rows: [
    { key: "more:threads", label: t(threadsOpen ? "Close threads" : "Threads"), icon: "threads", run: () => { close(); threads(); after(); } },
    { key: "more:pins", label: t(pinsOpen ? "Close pinned messages" : "Pinned messages"), icon: "pins", run: () => { close(); pins(); after(); } },
    { key: "more:notify", label: t("Notification settings"), icon: "bell", run: () => { notifications(); } },
  ] };
}
