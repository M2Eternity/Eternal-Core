// Small line icons for the Music tab (24 px grid, drawn like Aster's).
const svg = (d: string, size = 24) => <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.9"
  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

export const SearchIcon = ({ size }: { size?: number }) => svg("M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM20 20l-4-4", size);
export const MicIcon = ({ size }: { size?: number }) => svg("M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5 11a7 7 0 0 0 14 0M12 18v3", size);
export const ClockIcon = ({ size }: { size?: number }) => svg("M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM12 7.5V12l3 2", size);
export const CastIcon = ({ size }: { size?: number }) => svg("M3 8V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6M3 12a8 8 0 0 1 8 8M3 16a4 4 0 0 1 4 4M3 20h.01", size);
export const GaugeIcon = ({ size }: { size?: number }) => svg("M4 17a8 8 0 1 1 16 0M12 17l4-5", size);
export const CheckIcon = ({ size }: { size?: number }) => svg("m5 12 5 5 9-10", size);
export const SignInIcon = ({ size }: { size?: number }) => svg("M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3", size);

export const CATEGORY_ICONS: Record<string, string> = {
  chill: "M5 19c0-8 5-13 15-14-1 10-6 15-14 15M5 19 13 11",
  workout: "M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11",
  focus: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
  releases: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z",
  games: "M7 8h10a5 5 0 0 1 4.6 6.8l-1 2.6a2.5 2.5 0 0 1-4.3.6L14.5 16h-5l-1.8 2a2.5 2.5 0 0 1-4.3-.6l-1-2.6A5 5 0 0 1 7 8zM8 11v3M6.5 12.5h3",
  night: "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z",
  retro: "M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM7 6h10v6H7zM8 16h3M9.5 14.5v3",
  party: "M4 20 9 7l8 8zM14 4l1 2M19 6l-2 1M20 11h-2M12 3v2",
};
export const CategoryIcon = ({ id }: { id: string }) => svg(CATEGORY_ICONS[id] ?? CATEGORY_ICONS.chill, 32);
