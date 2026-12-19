export type ClubTabId = "now" | "leaderboard" | "hall" | "past" | "vote" | "reviews";

export const CLUB_TABS: { id: ClubTabId; label: string }[] = [
  { id: "now", label: "Playing now" },
  { id: "leaderboard", label: "Leaderboard" },
  { id: "hall", label: "Hall of Fame" },
  { id: "past", label: "Past picks" },
  { id: "vote", label: "Vote" },
  { id: "reviews", label: "Reviews" },
];
