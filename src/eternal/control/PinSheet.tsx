// Core 4.1.0 (board M41Double): which controller is always player 1 in this game. The connected ones, the pinned one even while
// it is off, and "Whichever you pick up" (as it always was). Mounted once in CoreViews.
import { useEffect } from "react";
import { t } from "../../i18n";
import { toast } from "../../store";
import { useEternal } from "../settings";
import { OptionsSheet, SHEET_ICONS, type SheetRow } from "../ui/OptionsSheet";
import { useControl, watchControl } from "./api";
import { openControlPage } from "./open";
import { padLabel, setPin, usePinSheet, type Pin } from "./pin";

export function PinSheet() {
  const game = usePinSheet((state) => state.game);
  const pins = useEternal("controlPins");
  const pads = useControl((state) => state.state?.pads) ?? [];
  useEffect(() => (game ? watchControl() : undefined), [game]);
  const close = () => usePinSheet.setState({ game: null });
  const pin = game ? pins?.[game.id] : undefined;
  const choose = (next: Pin | null) => {
    if (!game) return;
    void setPin(game.id, next).then(() => toast(next ? t("{pad} is always player 1 in {game}", { pad: next.name, game: game.name })
      : t("Whichever controller you pick up plays {game}", { game: game.name }), "info"));
    close();
  };
  const here = pads.filter((pad) => pad.kind !== "wiimote");
  const isPinned = (pad: { key: string; kind: string }) => !!pin && (pad.key === pin.key || (!here.some((other) => other.key === pin.key) && pad.kind === pin.kind));
  const rows: SheetRow[] = [
    { id: "pin:any", label: t("Whichever you pick up"), sub: t("The first controller pressed is player 1"), chosen: !pin, run: () => choose(null) },
    ...here.map((pad): SheetRow => ({ id: `pin:${pad.key}`, label: padLabel(pad), sub: t("Always player 1 in this game"), chosen: isPinned(pad),
      run: () => choose({ key: pad.key, name: padLabel(pad), kind: pad.kind }) })),
    ...(pin && !here.some(isPinned) ? [{ id: "pin:off", label: pin.name, sub: t("Off now. Core asks before the game starts."), chosen: true, run: () => close() } satisfies SheetRow] : []),
  ];
  return <OptionsSheet open={!!game} title={t("Controller")} context={game?.name} onClose={close} sections={[{ rows }, { rows: [
      // Core 4.1.0 (board M41Sees): what this game gets, and the one choice for it.
      { id: "sees", label: t("What the game sees"), sub: t("Your controller, and what reaches the game"), icon: SHEET_ICONS.list, chevron: true, run: () => { const to = game; close(); if (to) openControlPage({ view: "sees", game: { id: to.id, name: to.name }, from: "game page" }); } }] }]}
    note={t("Off when you start? Core asks, then starts with the one you have.")} />;
}
