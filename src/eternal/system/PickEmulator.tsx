// Core 4.1.0 (his 4.0.1 tour, item 12): "Pick where it is" for a saved emulator whose program moved. Aster's own file browser,
// over whatever asked for it (Health, Jarvis's What your PC needs); the saved entry keeps its games and only gets the new place.
import { create } from "zustand";
import { createPortal } from "react-dom";
import { FolderPicker } from "../../components/FolderPicker";
import { persistEmulatorProfiles } from "../../emulator";
import { errorText, t } from "../../i18n";
import { Layer } from "../../input";
import { api } from "../../api";
import { toast } from "../../store";

type Asked = { id: string; name: string; done: (picked: boolean) => void };
const usePick = create<{ asked: Asked | null }>(() => ({ asked: null }));

/** Opens the browser; answers whether he picked a program (and it was saved). */
export function pickEmulator(id: string, name: string): Promise<boolean> {
  usePick.getState().asked?.done(false);
  return new Promise((done) => usePick.setState({ asked: { id, name, done } }));
}

export function PickEmulatorLayer() {
  const asked = usePick((state) => state.asked);
  if (!asked) return null;
  const finish = async (path: string | null) => {
    usePick.setState({ asked: null });
    if (!path) return asked.done(false);
    try {
      await persistEmulatorProfiles((list) => list.map((profile) => profile.id === asked.id ? { ...profile, executable: path } : profile));
      api.log("info", `[core:health] ${asked.name}: its program picked by hand`);
      asked.done(true);
    } catch (error) { toast(errorText(error), "warn"); asked.done(false); }
  };
  return createPortal(<FolderPicker mode="executable" cancelDirect priority={Layer.modal + 20} title={t("Where is {name}?", { name: asked.name })}
    onDone={(path: string | null) => void finish(path)} />, document.body);
}
