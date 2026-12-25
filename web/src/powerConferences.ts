import type { GameRecord } from './types';

export type PowerConferenceLabel =
  | 'ACC'
  | 'Big Ten'
  | 'Big 12'
  | 'SEC'
  | 'Pac-10'
  | 'Pac-12'
  | 'Big East';

export type PowerConferenceBucket =
  | 'SEC'
  | 'Pac-10 / Pac-12'
  | 'Big Ten'
  | 'Big 12'
  | 'ACC'
  | 'Big East';

export interface PowerConferenceGame {
  game: GameRecord;
  conference: PowerConferenceLabel;
  bucket: PowerConferenceBucket;
  topShooters: { player: string; made: number; attempts: number }[];
  contextTag: string | null;
}

export interface PowerConferenceSplit {
  bucket: PowerConferenceBucket;
  games: number;
  wins: number;
  losses: number;
  winPct: number;
  oak3pm: number;
  oak3pa: number;
  oak3pPct: number;
  winOak3pm: number;
  winOak3pa: number;
  winOak3pmPerGame: number;
  winOak3pPct: number;
  teamsBeaten: string[];
}

export interface PowerConferenceSummary {
  allGames: PowerConferenceGame[];
  wins: PowerConferenceGame[];
  lossesCount: number;
  winPct: number;
  conferencesBeaten: number;
  homeWins: number;
  awayWins: number;
  neutralWins: number;
  winOak3pm: number;
  winOak3pa: number;
  winOak3pmPerGame: number;
  winOak3pPct: number;
  lossOak3pmPerGame: number;
  lossOak3pPct: number;
  byConference: PowerConferenceSplit[];
}

function seasonStartYear(season: string): number {
  const yr = Number.parseInt(season.slice(0, 4), 10);
  return Number.isFinite(yr) ? yr : 2000;
}

/**
 * Returns the Power Conference an opponent belonged to during `season`
 * (ACC, Big Ten, Big 12, SEC, Pac-10/Pac-12, or Big East), or null if the
 * school was not a Power Conference member at the time the game was played.
 */
export function getPowerConferenceAtGameTime(
  opponent: string,
  season: string,
): PowerConferenceLabel | null {
  const yr = seasonStartYear(season);
  const o = opponent.trim();

  // Big Ten
  if (
    o === 'Michigan' ||
    o === 'Michigan State' ||
    o === 'Northwestern' ||
    o === 'Indiana' ||
    o === 'Purdue' ||
    o === 'Illinois' ||
    o === 'Iowa' ||
    o === 'Minnesota' ||
    o === 'Ohio State' ||
    o === 'Wisconsin'
  ) {
    return 'Big Ten';
  }
  if (o === 'Penn State') return yr >= 1992 ? 'Big Ten' : null;
  if (o === 'Nebraska') return yr >= 2011 ? 'Big Ten' : yr >= 1996 ? 'Big 12' : null;
  if (o === 'Maryland') return yr >= 2014 ? 'Big Ten' : 'ACC';
  if (o === 'Rutgers') return yr >= 2014 ? 'Big Ten' : yr >= 1995 && yr <= 2012 ? 'Big East' : null;
  if (o === 'UCLA' || o === 'USC' || o === 'Oregon' || o === 'Washington') {
    return yr >= 2024 ? 'Big Ten' : yr >= 2011 ? 'Pac-12' : 'Pac-10';
  }

  // SEC
  if (
    o === 'Kentucky' ||
    o === 'Tennessee' ||
    o === 'Alabama' ||
    o === 'Auburn' ||
    o === 'Florida' ||
    o === 'Georgia' ||
    o === 'LSU' ||
    o === 'Louisiana State' ||
    o === 'Mississippi' ||
    o === 'Ole Miss' ||
    o === 'Mississippi State' ||
    o === 'Vanderbilt'
  ) {
    return 'SEC';
  }
  if (o === 'Arkansas' || o === 'South Carolina') return yr >= 1991 ? 'SEC' : null;
  if (o === 'Missouri' || o === 'Texas A&M') {
    return yr >= 2012 ? 'SEC' : yr >= 1996 ? 'Big 12' : null;
  }
  if (o === 'Texas' || o === 'Oklahoma') {
    return yr >= 2024 ? 'SEC' : yr >= 1996 ? 'Big 12' : null;
  }

  // ACC
  if (
    o === 'Duke' ||
    o === 'North Carolina' ||
    o === 'NC State' ||
    o === 'North Carolina State' ||
    o === 'Virginia' ||
    o === 'Wake Forest' ||
    o === 'Clemson' ||
    o === 'Georgia Tech'
  ) {
    return 'ACC';
  }
  if (o === 'Florida State') return yr >= 1991 ? 'ACC' : null;
  if (o === 'Miami' || o === 'Miami (FL)' || o === 'Miami (Fla.)') {
    return yr >= 2004 ? 'ACC' : yr >= 1991 ? 'Big East' : null;
  }
  if (o === 'Virginia Tech') return yr >= 2004 ? 'ACC' : yr >= 2000 ? 'Big East' : null;
  if (o === 'Boston College') return yr >= 2005 ? 'ACC' : 'Big East';
  if (o === 'Syracuse' || o === 'Pittsburgh') return yr >= 2013 ? 'ACC' : 'Big East';
  if (o === 'Notre Dame') return yr >= 2013 ? 'ACC' : yr >= 1995 ? 'Big East' : null;
  if (o === 'Louisville') return yr >= 2014 ? 'ACC' : yr >= 2005 && yr <= 2012 ? 'Big East' : null;
  if (o === 'California' || o === 'Stanford') {
    return yr >= 2024 ? 'ACC' : yr >= 2011 ? 'Pac-12' : 'Pac-10';
  }
  if (o === 'SMU') return yr >= 2024 ? 'ACC' : null;

  // Big 12
  if (
    o === 'Kansas' ||
    o === 'Kansas State' ||
    o === 'Baylor' ||
    o === 'Iowa State' ||
    o === 'Oklahoma State' ||
    o === 'Texas Tech'
  ) {
    return yr >= 1996 ? 'Big 12' : null;
  }
  if (o === 'West Virginia') return yr >= 2012 ? 'Big 12' : yr >= 1995 ? 'Big East' : null;
  if (o === 'TCU') return yr >= 2012 ? 'Big 12' : null;
  if (o === 'Cincinnati') return yr >= 2023 ? 'Big 12' : yr >= 2005 && yr <= 2012 ? 'Big East' : null;
  if (o === 'Houston' || o === 'UCF' || o === 'BYU') return yr >= 2023 ? 'Big 12' : null;
  if (o === 'Arizona' || o === 'Arizona State') {
    return yr >= 2024 ? 'Big 12' : yr >= 2011 ? 'Pac-12' : 'Pac-10';
  }
  if (o === 'Colorado') {
    return yr >= 2024 || (yr >= 1996 && yr <= 2010)
      ? 'Big 12'
      : yr >= 2011 && yr <= 2023
      ? 'Pac-12'
      : null;
  }
  if (o === 'Utah') return yr >= 2024 ? 'Big 12' : yr >= 2011 && yr <= 2023 ? 'Pac-12' : null;

  // Pac-10 / Pac-12
  if (o === 'Oregon State' || o === 'Washington State') {
    return yr >= 2024 ? null : yr >= 2011 ? 'Pac-12' : 'Pac-10';
  }

  // Big East
  if (
    o === 'Villanova' ||
    o === 'Georgetown' ||
    o === 'Providence' ||
    o === 'Seton Hall' ||
    o === "St. John's"
  ) {
    return 'Big East';
  }
  if (o === 'Connecticut' || o === 'UConn') {
    return yr <= 2012 || yr >= 2020 ? 'Big East' : null;
  }
  if (o === 'Marquette' || o === 'DePaul') return yr >= 2005 ? 'Big East' : null;
  if (o === 'Xavier' || o === 'Creighton' || o === 'Butler') return yr >= 2013 ? 'Big East' : null;
  if (o === 'South Florida') return yr >= 2005 && yr <= 2012 ? 'Big East' : null;

  return null;
}

export function conferenceToBucket(conf: PowerConferenceLabel): PowerConferenceBucket {
  return conf === 'Pac-10' || conf === 'Pac-12' ? 'Pac-10 / Pac-12' : conf;
}

const NOTABLE_WIN_TAGS: Record<string, string> = {
  '2024-03-21': 'NCAA R64',
  '2017-03-14': 'NIT 1st Rd',
  '2010-12-14': 'AP #7 Upset',
  '2007-12-22': 'Palace · AP #23',
  '2000-11-17': '1st Win vs. UM',
  '2000-01-02': '1st Big Ten Win',
};

function extractTopOakland3ptShooters(
  game: GameRecord,
): { player: string; made: number; attempts: number }[] {
  const byPlayer = new Map<string, { made: number; attempts: number }>();

  if (game.threePtEvents && game.threePtEvents.length > 0) {
    for (const ev of game.threePtEvents) {
      if (ev.side !== 'oakland' || !ev.player) continue;
      const cur = byPlayer.get(ev.player) ?? { made: 0, attempts: 0 };
      cur.attempts += 1;
      if (ev.made) cur.made += 1;
      byPlayer.set(ev.player, cur);
    }
  } else if (game.boxscorePlayer3pt && game.boxscorePlayer3pt.length > 0) {
    for (const p of game.boxscorePlayer3pt) {
      if (!p.player) continue;
      byPlayer.set(p.player, { made: p.made, attempts: p.attempts });
    }
  }

  const list = [...byPlayer.entries()]
    .filter(([, s]) => s.made > 0)
    .map(([player, s]) => ({ player, made: s.made, attempts: s.attempts }))
    .sort((a, b) => b.made - a.made || a.attempts - b.attempts || a.player.localeCompare(b.player));

  if (list.length === 0) return [];
  const topMade = list[0].made;
  return list.filter((p) => p.made === topMade).slice(0, 2);
}

const BUCKET_ORDER: PowerConferenceBucket[] = [
  'SEC',
  'Pac-10 / Pac-12',
  'Big Ten',
  'Big 12',
  'ACC',
  'Big East',
];

export function computePowerConferenceSummary(games: GameRecord[]): PowerConferenceSummary {
  const allGames: PowerConferenceGame[] = [];

  for (const game of games) {
    const conf = getPowerConferenceAtGameTime(game.opponent, game.season);
    if (!conf) continue;
    allGames.push({
      game,
      conference: conf,
      bucket: conferenceToBucket(conf),
      topShooters: extractTopOakland3ptShooters(game),
      contextTag: game.result === 'W' ? NOTABLE_WIN_TAGS[game.gameDate] ?? null : null,
    });
  }

  allGames.sort((a, b) => b.game.gameDate.localeCompare(a.game.gameDate));

  const wins = allGames.filter((g) => g.game.result === 'W');
  const losses = allGames.filter((g) => g.game.result === 'L');

  let winOak3pm = 0;
  let winOak3pa = 0;
  let homeWins = 0;
  let awayWins = 0;
  let neutralWins = 0;

  for (const w of wins) {
    winOak3pm += w.game.oakland3pm ?? 0;
    winOak3pa += w.game.oakland3pa ?? 0;
    if (w.game.location === 'Home') homeWins += 1;
    else if (w.game.location === 'Away') awayWins += 1;
    else if (w.game.location === 'Neutral') neutralWins += 1;
  }

  let lossOak3pm = 0;
  let lossOak3pa = 0;
  for (const l of losses) {
    lossOak3pm += l.game.oakland3pm ?? 0;
    lossOak3pa += l.game.oakland3pa ?? 0;
  }

  const byConference: PowerConferenceSplit[] = BUCKET_ORDER.map((bucket) => {
    const subset = allGames.filter((g) => g.bucket === bucket);
    const subWins = subset.filter((g) => g.game.result === 'W');
    const subLosses = subset.filter((g) => g.game.result === 'L');
    const oak3pm = subset.reduce((s, x) => s + (x.game.oakland3pm ?? 0), 0);
    const oak3pa = subset.reduce((s, x) => s + (x.game.oakland3pa ?? 0), 0);
    const w3pm = subWins.reduce((s, x) => s + (x.game.oakland3pm ?? 0), 0);
    const w3pa = subWins.reduce((s, x) => s + (x.game.oakland3pa ?? 0), 0);
    const teamsBeaten = [...new Set(subWins.map((w) => w.game.opponent))];
    const decided = subWins.length + subLosses.length;

    return {
      bucket,
      games: subset.length,
      wins: subWins.length,
      losses: subLosses.length,
      winPct: decided > 0 ? (subWins.length / decided) * 100 : 0,
      oak3pm,
      oak3pa,
      oak3pPct: oak3pa > 0 ? (oak3pm / oak3pa) * 100 : 0,
      winOak3pm: w3pm,
      winOak3pa: w3pa,
      winOak3pmPerGame: subWins.length > 0 ? w3pm / subWins.length : 0,
      winOak3pPct: w3pa > 0 ? (w3pm / w3pa) * 100 : 0,
      teamsBeaten,
    };
  }).filter((row) => row.games > 0);

  const decidedTotal = wins.length + losses.length;

  return {
    allGames,
    wins,
    lossesCount: losses.length,
    winPct: decidedTotal > 0 ? (wins.length / decidedTotal) * 100 : 0,
    conferencesBeaten: byConference.filter((c) => c.wins > 0).length,
    homeWins,
    awayWins,
    neutralWins,
    winOak3pm,
    winOak3pa,
    winOak3pmPerGame: wins.length > 0 ? winOak3pm / wins.length : 0,
    winOak3pPct: winOak3pa > 0 ? (winOak3pm / winOak3pa) * 100 : 0,
    lossOak3pmPerGame: losses.length > 0 ? lossOak3pm / losses.length : 0,
    lossOak3pPct: lossOak3pa > 0 ? (lossOak3pm / lossOak3pa) * 100 : 0,
    byConference,
  };
}
