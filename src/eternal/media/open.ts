// The Media page opens over whatever tab is showing: from the Control Center's Media widget (the window event
// "core:open-route" with { route: "media" }, see the widget's src/eternal/routes.ts), from a capture's toast
// (Y), or from Search.
import { create } from "zustand";
import { useStore } from "../../store";

export const useMediaPage = create<{ open: boolean; focusPath: string | null }>(() => ({ open: false, focusPath: null }));

/** Opens Media, on the given capture when there is one. */
export function openMediaPage(focusPath?: string | null) {
  useStore.setState({ overlay: null, detailsId: null });
  useMediaPage.setState({ open: true, focusPath: focusPath ?? null });
}

export function closeMediaPage() {
  useMediaPage.setState({ open: false, focusPath: null });
}

/** Main window only: the route "media" asked for by name. */
export function watchMediaRoute() {
  window.addEventListener("core:open-route", (event) => {
    const route = (event as CustomEvent<{ route?: string }>).detail?.route;
    if (route !== "media") return;
    event.preventDefault();
    openMediaPage();
  });
}
