// Core 4.1.0 (item 40): the pure part of trailerVisit.ts, which node tests read.
export type TrailerVisit = { failed: boolean };
export const STREMIO_VIEW = "streaming";

export const afterFailure = (visit: TrailerVisit): TrailerVisit => visit.failed ? visit : { failed: true };
/** Leaving Stremio ends the visit; anything opened over it (a title's page, the Control Center) doesn't. */
export const afterView = (visit: TrailerVisit, view: string): TrailerVisit => view === STREMIO_VIEW || !visit.failed ? visit : { failed: false };
