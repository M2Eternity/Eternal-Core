// Core 4.1.0: the backlog's board as the pages draw it: the rules (rules.ts) over what Core sees (seen.ts) and what he said.
import { useEffect, useMemo } from "react";
import type { Game } from "../../types";
import { board as boardOf, type Board, type Finish, type Seen } from "./rules";
import { useSeen } from "./seen";
import { loadBacklog, useBacklog } from "./store";

export function useBoard(active: boolean): { board: Board; seen: Seen; games: Game[]; finishes: Finish[]; metas: ReturnType<typeof useSeen>["metas"] } {
  useEffect(() => { if (active) void loadBacklog(); }, [active]);
  const entries = useBacklog((state) => state.data.entries);
  const { seen, games, finishes, metas } = useSeen(active);
  const board = useMemo(() => boardOf({ entries }, seen, Date.now()), [entries, seen]);
  return { board, seen, games, finishes, metas };
}
