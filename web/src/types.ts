export interface ThreePtShotEvent {
  period: number;
  clock: string;
  side: 'oakland' | 'opponent';
  player: string;
  made: boolean;
  assistedBy?: string;
  secondChance?: boolean;
  clutch?: boolean;
  fourPointPlay?: boolean;
  oakScoreBefore?: number;
  oppScoreBefore?: number;
}

export type ShotZoneKey = 'left_corner' | 'left_wing' | 'top' | 'right_wing' | 'right_corner';

export interface ShotChartEvent {
  period: number;
  clock: string;
  player: string;
  made: boolean;
  x: number;
  y: number;
  distFt: number;
  zone: ShotZoneKey;
}

export interface ShotChartZoneStat {
  zone: ShotZoneKey;
  label: string;
  made: number;
  attempts: number;
  pct3p: number;
  sharePct: number;
}

export interface DeepestMakeItem {
  player: string;
  distFt: number;
  zone: ShotZoneKey;
  zoneLabel: string;
  x: number;
  y: number;
  period: string;
  clock: string;
  gameDate: string;
  gameId: string;
  season: string;
  opponent: string;
  result: 'W' | 'L' | null;
  score: string;
}

export interface ShotChartAnalytics {
  gamesCovered: number;
  seasonsCovered: string[];
  totalShots: number;
  totalMakes: number;
  overallPct: number;
  zones: ShotChartZoneStat[];
  deepestMakes: DeepestMakeItem[];
}

export interface VerifiedIconicShot {
  player: string;
  period: number | null;
  periodLabel: string;
  clock: string;
  exactClock?: string | null;
  assistedBy?: string | null;
  goAhead?: boolean;
  gameTying?: boolean;
  isFirst3pt?: boolean;
  isSecondHalfOrOt?: boolean;
  isBuzzerBeater?: boolean;
  isClutch?: boolean;
  scoreBefore?: string | null;
  scoreAfter?: string | null;
  source?: string | null;
}

export interface GameHighlight {
  gameDate: string;
  badge?: string | null;
  title: string;
  summary: string;
  youtubeId?: string | null;
  videoUrl?: string | null;
  videoTitle?: string | null;
  verifiedShots?: VerifiedIconicShot[];
}

export interface ArchivalArticleLink {
  label: string;
  url: string;
}

export interface ArchivalPlayerBoxLine {
  player: string;
  fgm?: number;
  fga?: number;
  ftm?: number;
  fta?: number;
  pts?: number;
}

export interface GameRecord {
  season: string;
  gameDate: string;
  gameId: string;
  location: 'Home' | 'Away' | 'Neutral' | 'Unknown';
  opponent: string;
  opponentRank: number | null;
  result: 'W' | 'L' | null;
  oaklandScore: number | null;
  opponentScore: number | null;
  oakland3pm: number | null;
  oakland3pa: number | null;
  oakland3pPct: number | null;
  opponent3pm: number | null;
  opponent3pa: number | null;
  first3ptPlayer: string | null;
  first3ptPeriod: string | null;
  first3ptClock: string | null;
  first3ptElapsedSec: number | null;
  opponentFirst3ptPlayer: string | null;
  opponentFirst3ptPeriod: string | null;
  opponentFirst3ptClock: string | null;
  maxConsecutive3pm: number | null;
  maxConsecutive3pmWindow: string | null;
  maxConsecutive3pMiss: number | null;
  maxConsecutive3pMissWindow: string | null;
  pbpAvailable: boolean;
  pbpScoringOnly?: boolean;
  boxscoreUrl: string | null;
  boxscoreImage?: string | null;
  sourceLabel?: string | null;
  notes?: string | null;
  articles?: ArchivalArticleLink[];
  highlight?: GameHighlight | null;
  threePtEvents: ThreePtShotEvent[];
  shotChartEvents?: ShotChartEvent[];
  boxscorePlayer3pt?: { player: string; made: number; attempts: number }[];
  boxscorePlayers?: ArchivalPlayerBoxLine[];
}

export interface TeamGameMakeStreak {
  game: GameRecord;
  streak: number;
  window: string | null;
  scoreBefore: string | null;
  scoreAfter: string | null;
  marginSwing: number | null;
}

export interface PlayerGameStreak {
  player: string;
  streak: number;
  made: number;
  attempts: number;
  game: GameRecord;
  window?: string | null;
  scoreBefore?: string | null;
  scoreAfter?: string | null;
  marginSwing?: number | null;
}

export interface ThreePointStreak {
  active: boolean;
  count: number;
  asOfDate: string;
  latestGameId: string | null;
  latestGameSeason: string | null;
  latestGameOpponent: string | null;
  latestGameLocation: string | null;
  latestGame3pm: number | null;
  latestGame3pa: number | null;
  latestGameFirst3Player: string | null;
  latestGameFirst3Period: string | null;
  latestGameFirst3Clock: string | null;
  lastZeroDate: string;
  lastZeroOpponent: string;
  yearsActive: number | null;
  anchorDate: string;
  anchorCount: number;
  gamesSinceAnchor: number;
  ncaaRankNote: string;
  nextGame?: NcaaNextGame | null;
}

export interface NcaaStreakGame {
  eventId?: string;
  date: string;
  opponent: string;
  location: string;
  result: 'W' | 'L' | null;
  score: string | null;
  threePm: number | null;
  threePa: number | null;
  first3ptPeriod?: string | null;
  first3ptClock?: string | null;
  first3ptElapsedSec?: number | null;
  first3ptPlayer?: string | null;
}

export interface NcaaNextGame {
  eventId?: string;
  date: string;
  tipoffEt?: string | null;
  opponent: string;
  location: string;
}

export interface NcaaCloseCall {
  date: string;
  opponent: string;
  threePm: number;
  threePa: number | null;
  result: 'W' | 'L' | null;
  score: string | null;
  first3ptPeriod?: string | null;
  first3ptClock?: string | null;
  first3ptElapsedSec?: number | null;
  first3ptPlayer?: string | null;
}

export interface NcaaTrackedTeam {
  rank?: number;
  school: string;
  espnId: string;
  abbr: string;
  conference: string;
  isOakland: boolean;
  active: boolean;
  count: number;
  anchorDate: string;
  anchorCount: number;
  gamesSinceAnchor: number;
  asOfDate: string;
  lastZeroDate: string | null;
  lastZeroNote: string;
  snappedAt: number | null;
  snappedDate: string | null;
  snappedOpponent: string | null;
  snappedLine: string | null;
  gapToLeader?: number;
  deltaVsOakland?: number;
  latestGame: NcaaStreakGame | null;
  nextGame: NcaaNextGame | null;
  closeCalls: NcaaCloseCall[];
  recentGames: NcaaStreakGame[];
}

export interface NcaaRecentFeedItem {
  school: string;
  abbr: string;
  isOakland: boolean;
  date: string;
  opponent: string;
  location: string;
  result: 'W' | 'L' | null;
  score: string | null;
  threePm: number | null;
  threePa: number | null;
  first3ptPeriod?: string | null;
  first3ptClock?: string | null;
  first3ptElapsedSec?: number | null;
  first3ptPlayer?: string | null;
  snapped: boolean;
  closeCall: boolean;
}

export interface NcaaStreaksPayload {
  syncedAt: string | null;
  sourceNote: string;
  oaklandRank: number | null;
  ncaaRankNote: string;
  trackedCount: number;
  top10: NcaaTrackedTeam[];
  activeTeams: NcaaTrackedTeam[];
  snappedTeams: NcaaTrackedTeam[];
  recentGames: NcaaRecentFeedItem[];
  closeCalls?: NcaaRecentFeedItem[];
}

export interface RosterPlayer {
  name: string;
  jersey: string | null;
  position: string | null;
  classYear: string | null;
}

export interface CurrentRosterPayload {
  season: string;
  syncedAt: string | null;
  source: string;
  players: RosterPlayer[];
}

export interface WinRateBucket {
  label: string;
  games: number;
  wins: number;
  losses: number;
  winPct: number;
}

export interface LocationSplit {
  location: string;
  games: number;
  wins: number;
  losses: number;
  winPct: number;
  oak3pmPerGame: number;
  oak3paPerGame: number;
  oak3pPct: number;
  opp3pPct: number | null;
}

export interface HalfSplit {
  label: string;
  threePm: number;
  threePa: number;
  pct3p: number;
  sharePct: number;
}

export interface SegmentSplit {
  label: string;
  threePm: number;
  threePa: number;
  pct3p: number;
}

export interface ClutchShooter {
  player: string;
  threePm: number;
  threePa: number;
  pct3p: number;
  goAhead: number;
  tying: number;
  final2Min: number;
}

export interface NotableClutchShot {
  gameDate: string;
  gameId: string;
  season: string;
  opponent: string;
  result: 'W' | 'L' | null;
  score: string;
  player: string;
  assistedBy: string | null;
  period: string;
  clock: string;
  exactClock?: string | null;
  clockRem: number;
  scoreBefore: string;
  scoreAfter: string;
  tag: string;
  verifiedViaVideo?: boolean;
  verifiedManual?: boolean;
  source?: string | null;
}

export interface ClockDrought {
  durationSec: number;
  durationFmt: string;
  window: string;
  gameDate: string;
  gameId: string;
  season: string;
  opponent: string;
  result: 'W' | 'L' | null;
  score: string;
  oak3pm: number | null;
  oak3pa: number | null;
}

export interface PlayerMissingBoxSeason {
  season: string;
  missingGames: number;
}

export interface PlayerDataCompleteness {
  status: 'complete' | 'missing_box' | 'missing_pbp' | 'missing_box_and_pbp';
  missingBoxScore: boolean;
  missingPbp: boolean;
  recordBookYears: string | null;
  missingPre2004Seasons: string[];
  missingBoxScoreGames: number;
  missingBoxScoreSeasons: PlayerMissingBoxSeason[];
  missingPbpGames: number;
  missingPbpSeasons: string[];
  note: string;
}

export interface Career3ptPlayer {
  player: string;
  games: number;
  threePm: number;
  threePa: number;
  pct3p: number;
  fga?: number | null;
  pbp3pa?: number | null;
  threePtAttemptRate?: number | null;
  assistedPct: number;
  clutch3pm: number;
  games5Plus: number;
  games7Plus: number;
  bestGame: string;
  bestGameDate: string;
  bestGameOpponent: string;
  seasons: string[];
  dataCompleteness?: PlayerDataCompleteness;
}

export interface SingleGameExplosion {
  player: string;
  made: number;
  attempts: number;
  pct3p: number;
  gameDate: string;
  gameId: string;
  season: string;
  opponent: string;
  result: 'W' | 'L' | null;
  score: string;
}

export interface OpponentSplit {
  opponent: string;
  formerNames?: string[];
  games: number;
  wins: number;
  losses: number;
  winPct: number;
  oak3pmPerGame: number;
  oak3pPct: number;
  opp3pmPerGame: number | null;
  opp3pPct: number | null;
  marginPerGame: number | null;
}

export interface OppTorchedGame {
  gameDate: string;
  gameId: string;
  season: string;
  opponent: string;
  location: string;
  result: 'W' | 'L' | null;
  score: string;
  opp3pm: number;
  opp3pa: number;
  opp3pPct: number;
  oak3pm: number | null;
  oak3pa: number | null;
}

export interface FourPointPlayItem {
  player: string;
  gameDate: string;
  gameId: string;
  season: string;
  opponent: string;
  result: 'W' | 'L' | null;
  score: string;
  period: number | null;
  periodLabel: string;
  clock: string;
  assistedBy: string | null;
}

export interface BuzzerBeaterItem {
  player: string;
  gameDate: string;
  gameId: string;
  season: string;
  opponent: string;
  result: 'W' | 'L' | null;
  score: string;
  period: number | null;
  periodLabel: string;
  clock: string;
  exactClock?: string | null;
  clockRemSec: number;
  isSecondHalfOrOt: boolean;
  goAhead: boolean;
  tying: boolean;
  verifiedViaVideo?: boolean;
  verifiedManual?: boolean;
  source?: string | null;
}

export interface TeamBurstItem {
  count: number;
  durationSec: number;
  durationFmt: string;
  window: string;
  scoreBefore?: string | null;
  scoreAfter?: string | null;
  marginSwing?: number | null;
  shooters: Array<{ player: string; count: number }>;
  gameDate: string;
  gameId: string;
  season: string;
  opponent: string;
  result: 'W' | 'L' | null;
  score: string;
}

export interface PlayerBurstItem {
  player: string;
  count: number;
  durationSec: number;
  durationFmt: string;
  window: string;
  scoreBefore?: string | null;
  scoreAfter?: string | null;
  marginSwing?: number | null;
  gameDate: string;
  gameId: string;
  season: string;
  opponent: string;
  result: 'W' | 'L' | null;
  score: string;
}

export interface SpecialtyVaultPayload {
  counts: {
    fourPointPlays: number;
    buzzerBeaters: number;
    secondHalfBuzzers: number;
    teamBursts6Plus: number;
    playerBursts4Plus: number;
  };
  fourPointPlayLeaders: Array<{ player: string; count: number }>;
  fourPointPlays: FourPointPlayItem[];
  buzzerBeaters: BuzzerBeaterItem[];
  teamBursts: TeamBurstItem[];
  playerBursts: PlayerBurstItem[];
}

export interface DeepAnalyticsPayload {
  winningFormula: {
    by3pmTier: WinRateBucket[];
    by3pPctTier: WinRateBucket[];
    by3pmDiff: WinRateBucket[];
    byLocation: LocationSplit[];
  };
  shotContext: {
    total3pm: number;
    total3pa: number;
    pct3p: number;
    assisted3pm: number;
    unassisted3pm: number;
    assistedPct: number;
    secondChance3pm: number;
    secondChance3pa: number;
    secondChancePct: number;
    regular3pm: number;
    regular3pa: number;
    regularPct: number;
    halfSplits: HalfSplit[];
    segmentSplits: SegmentSplit[];
  };
  clutch: {
    clutch3pm: number;
    clutch3pa: number;
    clutch3pPct: number;
    final2Min3pm: number;
    final2Min3pa: number;
    final2Min3pPct: number;
    goAhead3pm: number;
    gameTying3pm: number;
    final10Sec3pm: number;
    topClutchShooters: ClutchShooter[];
    notableClutchShots: NotableClutchShot[];
  };
  droughts: {
    longestClockDroughts: ClockDrought[];
  };
  passerCombos: {
    topAssisters: { player: string; assistsOn3s: number }[];
    topDuos: { passer: string; shooter: string; count: number }[];
  };
  playerCareer3pt: Career3ptPlayer[];
  topSingleGames: SingleGameExplosion[];
  opponentBreakdown: {
    opponents: OpponentSplit[];
    mostOpp3pmGames: OppTorchedGame[];
  };
  specialtyVault?: SpecialtyVaultPayload;
  shotChart?: ShotChartAnalytics;
}

export interface TeamSeasonRecord {
  season: string;
  division: string;
  conference: string;
  postseason: string;
  games: number;
  wins: number;
  losses: number;
  confWins: number | null;
  confLosses: number | null;
  total3pm: number;
  total3pa: number;
  pct3p: number;
  avg3pm: number;
  avg3pa: number;
  fgm: number | null;
  fga: number | null;
  threePtAttemptRate: number | null;
  ppg: number | null;
  opp3pm: number | null;
  opp3pa: number | null;
  oppPct3p: number | null;
  ncaaRank3pmPerGame: number | null;
  ncaaRank3paPerGame: number | null;
  ncaaRank3pPct: number | null;
  hasGameLog: boolean;
  gameLogGames: number;
  pbpGames: number;
  max3pm: number | null;
  min3pm: number | null;
  medianFirst3Sec: number | null;
  topFirst3Player: string;
  topFirst3Count: number;
  isLiveSeason: boolean;
  source: string;
}

export interface D2MilestoneRecord {
  season: string;
  era: string;
  record: string;
  games: number;
  total3pm: number;
  total3pa: number | null;
  pct3p: number | null;
  avg3pm: number;
  note: string;
}

export interface TeamSeasonsPayload {
  eraLabel: string;
  seasonCount: number;
  totals: {
    games: number;
    wins: number;
    losses: number;
    total3pm: number;
    total3pa: number;
    pct3p: number;
    avg3pm: number;
    avg3pa: number;
  };
  seasons: TeamSeasonRecord[];
  d2Milestones: D2MilestoneRecord[];
  sourceNote: string;
}

export interface RecordBookGame {
  gameDate: string;
  dateDisplay: string;
  location: 'Home' | 'Away' | 'Neutral' | 'Unknown';
  opponent: string;
  opponentRank?: number;
  result: 'W' | 'L';
  oaklandScore: number;
  opponentScore: number;
  isConf?: boolean;
  note?: string;
  sourceUrl?: string | null;
  boxscoreUrl?: string | null;
  boxscoreImage?: string | null;
  sourceLabel?: string | null;
  notes?: string | null;
  articles?: ArchivalArticleLink[];
  boxscorePlayers?: ArchivalPlayerBoxLine[];
  highlight?: GameHighlight | null;
}

export interface RecordBookSeason {
  season: string;
  coach: string;
  division: string;
  conference: string;
  wins: number;
  losses: number;
  confWins: number | null;
  confLosses: number | null;
  confFinish: string;
  postseason: string;
  gamesPlayed: number;
  total3pm: number | null;
  total3pa: number | null;
  pct3p: number | null;
  avg3pm: number | null;
  milestoneNote: string;
  games: RecordBookGame[];
}

export interface HistoricalRecordBookPayload {
  sourceNote: string;
  seasonCount: number;
  totalGames: number;
  seasons: RecordBookSeason[];
}

export interface DatasetPayload {
  generatedAt: string;
  asOfDate: string;
  totalGames: number;
  pbpGames: number;
  seasons: string[];
  streak?: ThreePointStreak;
  ncaaStreaks?: NcaaStreaksPayload;
  currentRoster?: CurrentRosterPayload;
  deepAnalytics?: DeepAnalyticsPayload;
  teamSeasons?: TeamSeasonsPayload;
  historicalRecordBook?: HistoricalRecordBookPayload;
  games: GameRecord[];
}

export interface MinuteBin {
  min: number;
  count: number;
  wins: number;
  losses: number;
  pct: number;
  cumPct: number;
  games: GameRecord[];
}

export interface TimingBucket {
  label: string;
  sub: string;
  games: number;
  wins: number;
  losses: number;
  winPct: number;
  sharePct: number;
}

export interface PlayerSummary {
  player: string;
  first3Count: number;
  wins: number;
  losses: number;
  winPct: number;
  avgElapsedSec: number | null;
  fastestSec: number | null;
  latestSec: number | null;
  seasons: string[];
  games: GameRecord[];
}

export interface SeasonSummary {
  season: string;
  games: number;
  wins: number;
  losses: number;
  total3pm: number;
  total3pa: number;
  pct3p: number;
  avg3pm: number;
  avg3pa: number;
  max3pm: number;
  min3pm: number;
  medianFirst3Sec: number | null;
  topFirst3Player: string;
  topFirst3Count: number;
}
