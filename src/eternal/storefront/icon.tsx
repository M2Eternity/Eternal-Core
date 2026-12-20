// The Store tab's icon (Core 1.4.0, Vonn's pick on the Buy board, T13Buy): a shopping bag with Steam's mark inside,
// replacing Aster's round Steam logo in Orbit and the top bar. Drawn in Aster's icon style (stroked 24px paths), so
// Orbit measures it like the others. Aster mode keeps Aster's own icon.
import { BUILTIN_TABS } from "../../aster";
import { useStore } from "../../store";
import { coreMarksOn } from "../shell/marks";

/** The icon kind HomeMediaIcon draws as the bag (one line there, marked `Core:`). */
export const STORE_ICON = "core-store";

export function StoreBagIcon() {
  return <svg className="aster-icon core-store-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4.5 8.5h15l-1.3 12.2H5.8z" />
    <path d="M9 8.5V6.6a3 3 0 0 1 6 0v1.9" />
    <g strokeWidth="1.36">
      <circle cx="14.3" cy="13.3" r="2.1" />
      <circle cx="9.7" cy="16.7" r="1.2" />
      <path d="m10.7 16 1.9-1.4" />
    </g>
    <circle cx="14.3" cy="13.3" r=".7" fill="currentColor" stroke="none" />
  </svg>;
}

function apply() {
  const store = BUILTIN_TABS.find((tab) => tab.id === "steam");
  if (store) store.icon = coreMarksOn() ? STORE_ICON : "steam";
}

export function watchStoreIcon() {
  apply();
  useStore.subscribe(apply);
}
