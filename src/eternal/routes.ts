// Opening a Core page by name from anywhere (1.4.0), without importing the page: the page's own code listens
// for the window event "core:open-route" ({ route }) and calls preventDefault() when it takes it. The Media
// widget opens "media" this way (the Media page is build/1.4-media's). Returns whether something took it.

export const OPEN_ROUTE_EVENT = "core:open-route";

export function openCoreRoute(route: string): boolean {
  const event = new CustomEvent(OPEN_ROUTE_EVENT, { detail: { route }, cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
