// Core: Steam is the main store, so its collection leads the library and is the one it opens on.
// The other collections keep Aster's order after it (Installed, Favorites, Downloadable, other stores).
export function coreLibraryOrder<T extends { id: string }>(list: T[]): T[] {
  const steam = list.findIndex((entry) => entry.id === "steam");
  if (steam <= 0) return list;
  return [list[steam], ...list.slice(0, steam), ...list.slice(steam + 1)];
}
