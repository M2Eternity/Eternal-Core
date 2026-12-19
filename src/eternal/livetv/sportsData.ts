// Live TV › Sports (Core 1.2.0, Vonn 19 Dec 2026: "Stremio IPTV needs it to be easy to find sports"). The words
// sports.ts looks for in a guide: what a sports category says, what a sports channel's group or name says, and the
// leagues and teams of the major North American and European competitions by their common names. Matching is on
// whole words, folded (lower case, no accents), so "Celtics" matches "Boston Celtics at New York Knicks" but "Heat"
// never matches "Theatre". A team name alone only counts with another sign (a second team, a league, a sports
// category or a sports channel), because many are ordinary words ("Magic", "Wild", "Pirates").

/** A team: its name as shown and pinned first, then the other names guides use for it. */
export type TeamName = readonly [shown: string, ...aliases: string[]];

export type LeagueData = {
  id: string;
  /** As the row and the pin show it. */
  name: string;
  /** The sport's id in SPORTS. */
  sport: string;
  /** What a guide calls the competition. The longest match wins ("T20 World Cup" over "World Cup"). */
  aliases: readonly string[];
  teams?: readonly TeamName[];
  /** A cup whose teams come from other leagues of the same sport (Champions League: any club in SPORTS soccer). */
  clubCup?: boolean;
};

export type SportData = { id: string; name: string; words: readonly string[]; separator?: "v" | "vs" };

/** Sports by what a guide's category (or a title) calls them; their rows hold what no league claims. */
export const SPORTS: readonly SportData[] = [
  { id: "american-football", name: "American football", words: ["american football", "football americain", "football americano"] },
  { id: "basketball", name: "Basketball", words: ["basketball", "baloncesto", "basket", "pallacanestro", "basquete"] },
  { id: "hockey", name: "Hockey", words: ["ice hockey", "hockey", "eishockey", "hockey sur glace"] },
  { id: "baseball", name: "Baseball", words: ["baseball", "beisbol"] },
  { id: "soccer", name: "Football", words: ["soccer", "futbol", "fussball", "calcio", "futebol", "association football"], separator: "v" },
  // A guide's plain "Football" is soccer in Europe and American football in the US: it stays its own row
  // unless a league or team says which.
  { id: "football", name: "Football", words: ["football"], separator: "v" },
  { id: "mma", name: "MMA", words: ["mma", "mixed martial arts", "martial arts"] },
  { id: "boxing", name: "Boxing", words: ["boxing", "boxen", "boxe", "boxeo"] },
  { id: "wrestling", name: "Wrestling", words: ["wrestling", "pro wrestling", "lucha libre"] },
  { id: "motorsport", name: "Motorsport", words: ["motorsport", "motorsports", "motor sport", "motor racing", "auto racing", "motorcycle racing"] },
  { id: "tennis", name: "Tennis", words: ["tennis", "tenis"] },
  { id: "golf", name: "Golf", words: ["golf"] },
  { id: "cricket", name: "Cricket", words: ["cricket"], separator: "v" },
  { id: "rugby", name: "Rugby", words: ["rugby", "rugby union", "rugby league"], separator: "v" },
  { id: "cycling", name: "Cycling", words: ["cycling", "ciclismo", "radsport"] },
  { id: "athletics", name: "Athletics", words: ["athletics", "track and field"] },
  { id: "darts", name: "Darts", words: ["darts"] },
  { id: "snooker", name: "Snooker", words: ["snooker", "billiards", "pool"] },
  { id: "horse-racing", name: "Horse racing", words: ["horse racing", "horseracing"] },
  { id: "volleyball", name: "Volleyball", words: ["volleyball", "volley"] },
  { id: "winter", name: "Winter sports", words: ["skiing", "alpine skiing", "biathlon", "figure skating", "winter sports"] },
  { id: "olympics", name: "Olympics", words: ["olympics", "olympic games", "paralympics"] },
];

/** A guide category that says sports without saying which. */
export const SPORT_CATEGORIES: readonly string[] = [
  "sport", "sports", "sports event", "sporting event", "sport event", "sports non event", "sports talk", "sports magazine",
  "deportes", "deporte", "esportes", "esporte", "desporto", "sportif", "sportivo",
];
/** Categories that mark talk, news or magazines rather than a match. */
export const TALK_CATEGORIES: readonly string[] = [
  "talk", "sports talk", "news", "sports news", "magazine", "sports magazine", "non event", "sports non event", "documentary", "interview", "analysis",
];
/** Words in a title that mark a replay rather than the live thing. */
export const REPLAY_WORDS: readonly string[] = [
  "replay", "classic", "classics", "encore", "rerun", "re air", "highlights", "best of", "rewind", "repeat", "throwback",
];
export const LIVE_WORDS: readonly string[] = ["live", "en vivo", "en direct", "en directo", "ao vivo", "in diretta", "live coverage"];

/** A channel group or channel name that reads as a sports channel (group-title first, the name too). */
export const SPORTS_CHANNEL_WORDS: readonly string[] = [
  "sport", "sports", "ppv", "pay per view", "events", "live events", "espn", "espn2", "espnu", "espn news", "dazn", "bein", "bein sports",
  "sky sports", "tnt sports", "bt sport", "fox sports", "fs1", "fs2", "cbs sports", "nbc sports", "eurosport", "supersport",
  "sportsnet", "tsn", "arena sport", "sport tv", "sportv", "movistar deportes", "premier sports", "viaplay sports",
  "nba tv", "nba league pass", "nfl network", "nfl redzone", "redzone", "nfl sunday ticket", "nhl network", "nhl center ice",
  "mlb network", "mlb tv", "mls season pass", "golf channel", "tennis channel", "acc network", "sec network", "big ten network",
  "btn", "longhorn network", "fight", "fights", "ufc", "wwe", "f1", "f1 tv", "motorsport", "racing", "golf", "tennis",
  "soccer", "football", "premier league", "deportes", "esportes",
];

const NFL: TeamName[] = [["Cardinals"], ["Falcons"], ["Ravens"], ["Bills"], ["Panthers"], ["Bears"], ["Bengals"], ["Browns"], ["Cowboys"],
  ["Broncos"], ["Lions"], ["Packers"], ["Texans"], ["Colts"], ["Jaguars", "Jags"], ["Chiefs"], ["Raiders"], ["Chargers"], ["Rams"],
  ["Dolphins"], ["Vikings"], ["Patriots", "Pats"], ["Saints"], ["Giants"], ["Jets"], ["Eagles"], ["Steelers"], ["49ers", "Niners"],
  ["Seahawks"], ["Buccaneers", "Bucs"], ["Titans"], ["Commanders"]];
const NBA: TeamName[] = [["Hawks"], ["Celtics"], ["Nets"], ["Hornets"], ["Bulls"], ["Cavaliers", "Cavs"], ["Mavericks", "Mavs"], ["Nuggets"],
  ["Pistons"], ["Warriors"], ["Rockets"], ["Pacers"], ["Clippers"], ["Lakers"], ["Grizzlies"], ["Heat"], ["Bucks"], ["Timberwolves"],
  ["Pelicans"], ["Knicks"], ["Thunder"], ["Magic"], ["76ers", "Sixers"], ["Suns"], ["Trail Blazers", "Blazers"], ["Kings"], ["Spurs"],
  ["Raptors"], ["Jazz"], ["Wizards"]];
const NHL: TeamName[] = [["Ducks"], ["Bruins"], ["Sabres"], ["Flames"], ["Hurricanes", "Canes"], ["Blackhawks"], ["Avalanche"],
  ["Blue Jackets"], ["Stars"], ["Red Wings"], ["Oilers"], ["Panthers"], ["Wild"], ["Canadiens", "Habs"], ["Predators", "Preds"], ["Devils"],
  ["Islanders"], ["Rangers"], ["Senators", "Sens"], ["Flyers"], ["Penguins", "Pens"], ["Sharks"], ["Kraken"], ["Blues"], ["Lightning"],
  ["Maple Leafs", "Leafs"], ["Mammoth"], ["Canucks"], ["Golden Knights"], ["Capitals", "Caps"], ["Jets"], ["Kings"]];
const MLB: TeamName[] = [["Diamondbacks", "D backs"], ["Braves"], ["Orioles"], ["Red Sox"], ["Cubs"], ["White Sox"], ["Reds"], ["Guardians"],
  ["Rockies"], ["Tigers"], ["Astros"], ["Royals"], ["Angels"], ["Dodgers"], ["Marlins"], ["Brewers"], ["Twins"], ["Mets"], ["Yankees"],
  ["Athletics"], ["Phillies"], ["Pirates"], ["Padres"], ["Giants"], ["Mariners"], ["Cardinals"], ["Rays"], ["Rangers"], ["Blue Jays", "Jays"],
  ["Nationals", "Nats"]];
const MLS: TeamName[] = [["Inter Miami"], ["LA Galaxy", "Galaxy"], ["LAFC"], ["Sounders", "Seattle Sounders"], ["Atlanta United"],
  ["NYCFC", "New York City FC"], ["Red Bulls", "New York Red Bulls"], ["Toronto FC"], ["Columbus Crew"], ["FC Cincinnati"],
  ["Orlando City"], ["Nashville SC"], ["Austin FC"], ["Timbers", "Portland Timbers"], ["Whitecaps"], ["CF Montreal"], ["Union", "Philadelphia Union"]];
const EPL: TeamName[] = [["Arsenal"], ["Chelsea"], ["Liverpool"], ["Man United", "Manchester United", "Man Utd"], ["Man City", "Manchester City"],
  ["Tottenham", "Tottenham Hotspur", "Spurs"], ["Newcastle", "Newcastle United"], ["Aston Villa"], ["West Ham"], ["Brighton"], ["Everton"],
  ["Wolves", "Wolverhampton"], ["Crystal Palace"], ["Fulham"], ["Brentford"], ["Nottingham Forest", "Nottm Forest"], ["Bournemouth"],
  ["Leeds", "Leeds United"], ["Burnley"], ["Sunderland"]];
const LALIGA: TeamName[] = [["Real Madrid"], ["Barcelona", "Barca"], ["Atletico Madrid", "Atletico", "Atletico de Madrid"], ["Sevilla"],
  ["Real Sociedad"], ["Villarreal"], ["Real Betis", "Betis"], ["Athletic Club", "Athletic Bilbao"], ["Valencia"], ["Girona"]];
const SERIEA: TeamName[] = [["Inter", "Inter Milan", "Internazionale"], ["AC Milan"], ["Juventus", "Juve"], ["Napoli"], ["Roma"], ["Lazio"],
  ["Atalanta"], ["Fiorentina"], ["Bologna"]];
const BUNDESLIGA: TeamName[] = [["Bayern", "Bayern Munich", "Bayern Munchen"], ["Dortmund", "Borussia Dortmund"], ["RB Leipzig", "Leipzig"],
  ["Leverkusen", "Bayer Leverkusen"], ["Eintracht Frankfurt", "Frankfurt"], ["Stuttgart"], ["Wolfsburg"], ["Gladbach", "Monchengladbach"]];
const LIGUE1: TeamName[] = [["PSG", "Paris Saint Germain", "Paris SG"], ["Marseille"], ["Lyon"], ["Monaco"], ["Lille"]];
const SCOTLAND: TeamName[] = [["Celtic"], ["Rangers"]];

/** Leagues in the order their rows come when nothing else decides it. */
export const LEAGUES: readonly LeagueData[] = [
  { id: "nfl", name: "NFL", sport: "american-football", aliases: ["nfl", "nfl football", "national football league", "super bowl", "sunday night football", "monday night football", "thursday night football"], teams: NFL },
  { id: "nba", name: "NBA", sport: "basketball", aliases: ["nba", "nba basketball", "nba on tnt", "nba cup"], teams: NBA },
  { id: "nhl", name: "NHL", sport: "hockey", aliases: ["nhl", "nhl hockey", "stanley cup"], teams: NHL },
  { id: "mlb", name: "MLB", sport: "baseball", aliases: ["mlb", "mlb baseball", "major league baseball", "world series"], teams: MLB },
  { id: "ncaaf", name: "College football", sport: "american-football", aliases: ["college football", "ncaa football", "ncaaf", "cfb", "college football playoff"] },
  { id: "ncaab", name: "College basketball", sport: "basketball", aliases: ["college basketball", "ncaa basketball", "ncaab", "march madness"] },
  { id: "wnba", name: "WNBA", sport: "basketball", aliases: ["wnba"] },
  { id: "mls", name: "MLS", sport: "soccer", aliases: ["mls", "major league soccer"], teams: MLS },
  { id: "epl", name: "Premier League", sport: "soccer", aliases: ["premier league", "epl", "english premier league"], teams: EPL },
  { id: "ucl", name: "Champions League", sport: "soccer", aliases: ["champions league", "uefa champions league", "ucl"], clubCup: true },
  { id: "uel", name: "Europa League", sport: "soccer", aliases: ["europa league", "uefa europa league", "uel"], clubCup: true },
  { id: "uecl", name: "Conference League", sport: "soccer", aliases: ["conference league", "europa conference league"], clubCup: true },
  { id: "facup", name: "FA Cup", sport: "soccer", aliases: ["fa cup", "carabao cup", "efl cup", "league cup"], clubCup: true },
  { id: "laliga", name: "La Liga", sport: "soccer", aliases: ["la liga", "laliga"], teams: LALIGA },
  { id: "seriea", name: "Serie A", sport: "soccer", aliases: ["serie a"], teams: SERIEA },
  { id: "bundesliga", name: "Bundesliga", sport: "soccer", aliases: ["bundesliga"], teams: BUNDESLIGA },
  { id: "ligue1", name: "Ligue 1", sport: "soccer", aliases: ["ligue 1"], teams: LIGUE1 },
  { id: "spfl", name: "Scottish Premiership", sport: "soccer", aliases: ["scottish premiership", "spfl"], teams: SCOTLAND },
  { id: "worldcup", name: "World Cup", sport: "soccer", aliases: ["world cup", "fifa world cup", "nations league", "world cup qualifier", "world cup qualifiers"] },
  { id: "ufc", name: "UFC", sport: "mma", aliases: ["ufc", "ufc fight night", "pfl", "bellator"] },
  { id: "boxing", name: "Boxing", sport: "boxing", aliases: ["boxing", "title fight"] },
  { id: "f1", name: "Formula 1", sport: "motorsport", aliases: ["formula 1", "formula one", "f1", "f1 grand prix"] },
  { id: "motogp", name: "MotoGP", sport: "motorsport", aliases: ["motogp"] },
  { id: "nascar", name: "NASCAR", sport: "motorsport", aliases: ["nascar", "nascar cup series"] },
  { id: "indycar", name: "IndyCar", sport: "motorsport", aliases: ["indycar", "indy 500", "indianapolis 500"] },
  { id: "wwe", name: "WWE", sport: "wrestling", aliases: ["wwe", "wwe raw", "smackdown", "aew", "aew dynamite", "wrestlemania"] },
  { id: "tennis", name: "Tennis", sport: "tennis", aliases: ["atp", "wta", "wimbledon", "australian open", "roland garros", "french open", "davis cup", "atp finals"] },
  { id: "golf", name: "Golf", sport: "golf", aliases: ["pga tour", "pga championship", "lpga", "dp world tour", "ryder cup", "liv golf", "the masters"] },
  { id: "euroleague", name: "EuroLeague", sport: "basketball", aliases: ["euroleague", "euroleague basketball"] },
  { id: "rugby", name: "Rugby", sport: "rugby", aliases: ["six nations", "premiership rugby", "super rugby", "nrl", "rugby world cup", "top 14"] },
  { id: "cricket", name: "Cricket", sport: "cricket", aliases: ["ipl", "big bash", "the ashes", "t20 world cup", "test match", "county championship"] },
  { id: "darts", name: "Darts", sport: "darts", aliases: ["pdc", "world darts championship", "premier league darts"] },
];
