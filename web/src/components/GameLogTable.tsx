import { ArrowDown, ArrowUp, Calendar, ChevronRight, Newspaper, Play, Search, Shuffle, Sparkles } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import {
  buildRosterLookup,
  canonicalPlayerKey,
  formatElapsed,
  formatPeriodShort,
  formatRosterMeta,
  formatScore,
} from '../analytics';
import { getLogoEraForSeason } from '../logos';
import type { CurrentRosterPayload, GameRecord, HistoricalRecordBookPayload } from '../types';
import {
  hasAnyMedia,
  hasBoxscoreScan,
  mergeHighlightedRecordBookGames,
  recordBookGameHasMedia,
  recordBookGameToSyntheticRecord,
} from './MediaView';
import { SeasonLogoMark } from './SeasonLogoMark';

type SortKey =
  | 'gameDate'
  | 'opponent'
  | 'oakland3pm'
  | 'oakland3pa'
  | 'oakland3pPct'
  | 'opponent3pm'
  | 'maxConsecutive3pm'
  | 'maxConsecutive3pMiss'
  | 'first3ptElapsedSec'
  | 'first3ptPlayer';

type SpecialFilter = 'all' | 'closeCall' | 'one3' | 'hot15' | 'secondHalf' | 'ranked' | 'media';

interface GameLogTableProps {
  games: GameRecord[];
  seasons: string[];
  seasonFilter: string;
  currentRoster?: CurrentRosterPayload;
  historicalRecordBook?: HistoricalRecordBookPayload;
  onSeasonFilterChange: (season: string) => void;
  onSelectGame: (game: GameRecord) => void;
  onSelectPlayer: (player: string) => void;
}

export function GameLogTable({
  games,
  seasons,
  seasonFilter,
  currentRoster,
  historicalRecordBook,
  onSeasonFilterChange,
  onSelectGame,
  onSelectPlayer,
}: GameLogTableProps) {
  const rosterLookup = useMemo(() => buildRosterLookup(currentRoster), [currentRoster]);
  const recordBookSeasons = historicalRecordBook?.seasons ?? [];
  const recordBookSeasonSet = useMemo(() => new Set(recordBookSeasons.map((s) => s.season)), [recordBookSeasons]);
  const modernDropdownSeasons = useMemo(
    () => seasons.filter((s) => !recordBookSeasonSet.has(s)),
    [seasons, recordBookSeasonSet],
  );
  const gamesByDate = useMemo(() => {
    const map = new Map<string, GameRecord>();
    for (const g of games) {
      map.set(g.gameDate, g);
    }
    return map;
  }, [games]);
  const manualBoxCountBySeason = useMemo(() => {
    const map = new Map<string, number>();
    for (const g of games) {
      if (recordBookSeasonSet.has(g.season)) {
        map.set(g.season, (map.get(g.season) ?? 0) + 1);
      }
    }
    return map;
  }, [games, recordBookSeasonSet]);
  const activeRecordBookSeason = useMemo(
    () => (seasonFilter !== 'All' ? recordBookSeasons.find((s) => s.season === seasonFilter) ?? null : null),
    [recordBookSeasons, seasonFilter],
  );
  const [search, setSearch] = useState('');
  const [location, setLocation] = useState<'All' | 'Home' | 'Away' | 'Neutral'>('All');
  const [result, setResult] = useState<'All' | 'W' | 'L'>('All');
  const [special, setSpecial] = useState<SpecialFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('gameDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [pageSize, setPageSize] = useState(50);
  const [otdIndex, setOtdIndex] = useState(0);
  const lastRandomKeyRef = useRef<string | null>(null);

  const { todayLabel, onThisDayGames, classicGames } = useMemo(() => {
    const now = new Date();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const mmdd = `${mm}-${dd}`;
    const label = now.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

    const scoreGame = (g: GameRecord) => {
      let sc = 0;
      if (g.opponentRank !== null && g.result === 'W') sc += 50;
      if (g.opponentRank !== null) sc += 20;
      if ((g.oakland3pm ?? 0) >= 14) sc += 30;
      else if ((g.oakland3pm ?? 0) >= 10) sc += 10;
      if (g.result === 'W') sc += 12;
      if (g.pbpAvailable) sc += 8;
      if (g.threePtEvents.some((e) => e.side === 'oakland' && e.fourPointPlay)) sc += 15;
      return sc;
    };

    const otd = games
      .filter((g) => g.gameDate.slice(5) === mmdd)
      .sort((a, b) => scoreGame(b) - scoreGame(a) || b.gameDate.localeCompare(a.gameDate));

    const classics = games.filter((g) => {
      if (!g.pbpAvailable) return false;
      const rankedWin = g.opponentRank !== null && g.result === 'W';
      const barrage = (g.oakland3pm ?? 0) >= 15;
      const fourPt = g.threePtEvents.some((e) => e.side === 'oakland' && e.fourPointPlay);
      const streakScare = g.oakland3pm === 1 || (g.first3ptElapsedSec !== null && g.first3ptElapsedSec >= 1200);
      const bigRun = (g.maxConsecutive3pm ?? 0) >= 6;
      return rankedWin || barrage || fourPt || streakScare || bigRun;
    });

    return { todayLabel: label, onThisDayGames: otd, classicGames: classics.length > 0 ? classics : games };
  }, [games]);

  const featuredOtd =
    onThisDayGames.length > 0 ? onThisDayGames[otdIndex % onThisDayGames.length] : classicGames[0] ?? null;

  const handleRandomClassic = () => {
    if (classicGames.length === 0) return;
    const pool =
      classicGames.length > 1
        ? classicGames.filter((g) => `${g.gameDate}:${g.gameId}` !== lastRandomKeyRef.current)
        : classicGames;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) {
      lastRandomKeyRef.current = `${pick.gameDate}:${pick.gameId}`;
      onSelectGame(pick);
    }
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      const ascDefault = key === 'opponent' || key === 'first3ptPlayer' || key === 'first3ptElapsedSec';
      setSortDir(ascDefault ? 'asc' : 'desc');
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sourceGames =
      special === 'media' ? mergeHighlightedRecordBookGames(games, historicalRecordBook) : games;
    const list = sourceGames.filter((g) => {
      if (seasonFilter !== 'All' && g.season !== seasonFilter) return false;
      if (location !== 'All' && g.location !== location) return false;
      if (result !== 'All' && g.result !== result) return false;
      if (special === 'closeCall') {
        const low3pm = g.oakland3pm !== null && g.oakland3pm >= 1 && g.oakland3pm <= 2;
        const secondHalfFirst3 =
          g.pbpAvailable &&
          ((g.first3ptPeriod !== null && g.first3ptPeriod !== '1') ||
            (g.first3ptElapsedSec !== null && g.first3ptElapsedSec >= 1200));
        if (!low3pm && !secondHalfFirst3) return false;
      }
      if (special === 'one3' && g.oakland3pm !== 1) return false;
      if (special === 'hot15' && (g.oakland3pm ?? 0) < 15) return false;
      if (special === 'secondHalf' && (!g.pbpAvailable || g.first3ptPeriod === '1')) return false;
      if (special === 'ranked' && g.opponentRank === null) return false;
      if (special === 'media' && !hasAnyMedia(g)) return false;
      if (!q) return true;
      return (
        g.opponent.toLowerCase().includes(q) ||
        (g.first3ptPlayer?.toLowerCase().includes(q) ?? false) ||
        g.gameDate.includes(q) ||
        g.season.includes(q) ||
        (g.sourceLabel?.toLowerCase().includes(q) ?? false) ||
        (g.highlight?.title.toLowerCase().includes(q) ?? false)
      );
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortKey === 'gameDate') return a.gameDate.localeCompare(b.gameDate) * dir;
      if (sortKey === 'opponent') return a.opponent.localeCompare(b.opponent) * dir;
      if (sortKey === 'first3ptPlayer') {
        return (a.first3ptPlayer ?? 'zzz').localeCompare(b.first3ptPlayer ?? 'zzz') * dir;
      }
      const numVal = (g: GameRecord): number => {
        switch (sortKey) {
          case 'oakland3pm':
            return g.oakland3pm ?? -1;
          case 'oakland3pa':
            return g.oakland3pa ?? -1;
          case 'oakland3pPct':
            return g.oakland3pPct ?? -1;
          case 'opponent3pm':
            return g.opponent3pm ?? -1;
          case 'maxConsecutive3pm':
            return g.maxConsecutive3pm ?? -1;
          case 'maxConsecutive3pMiss':
            return g.maxConsecutive3pMiss ?? -1;
          case 'first3ptElapsedSec':
            return g.first3ptElapsedSec ?? (dir === 1 ? 99999 : -1);
        }
      };
      return (numVal(a) - numVal(b)) * dir;
    });
  }, [games, historicalRecordBook, seasonFilter, location, result, special, search, sortKey, sortDir]);

  const visible = filtered.slice(0, pageSize);

  const filteredRecordBookGames = useMemo(() => {
    if (!activeRecordBookSeason) return [];
    const q = search.trim().toLowerCase();
    return activeRecordBookSeason.games.filter((g) => {
      if (location !== 'All' && g.location !== location) return false;
      if (result !== 'All' && g.result !== result) return false;
      if (special === 'ranked' && !g.opponentRank) return false;
      if (!q) return true;
      return (
        g.opponent.toLowerCase().includes(q) ||
        g.gameDate.includes(q) ||
        g.dateDisplay.toLowerCase().includes(q) ||
        (g.note?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [activeRecordBookSeason, location, result, special, search]);

  const filteredSummary = useMemo(() => {
    if (activeRecordBookSeason) {
      const w = filteredRecordBookGames.filter((g) => g.result === 'W').length;
      const l = filteredRecordBookGames.filter((g) => g.result === 'L').length;
      return { w, l, m: 0, a: 0, pct: 0 };
    }
    const w = filtered.filter((g) => g.result === 'W').length;
    const l = filtered.filter((g) => g.result === 'L').length;
    const m = filtered.reduce((acc, g) => acc + (g.oakland3pm ?? 0), 0);
    const a = filtered.reduce((acc, g) => acc + (g.oakland3pa ?? 0), 0);
    return { w, l, m, a, pct: a > 0 ? (m / a) * 100 : 0 };
  }, [filtered, activeRecordBookSeason, filteredRecordBookGames]);

  const renderSortHeader = (label: string, key: SortKey, isNum = true, title?: string) => {
    const active = sortKey === key;
    return (
      <th
        className={`sortable ${isNum ? 'num' : ''} ${active ? 'sorted' : ''}`}
        onClick={() => handleSort(key)}
        title={title}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {label}
          {active && (sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
        </span>
      </th>
    );
  };

  return (
    <div className="panel-stack">
      {seasonFilter === 'All' && featuredOtd && (
        <section
          className="panel"
          aria-label="On This Day in GrizzThree History"
          style={{ borderLeft: '4px solid var(--accent-gold)' }}
        >
          <div
            style={{
              padding: '12px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', minWidth: 0, flex: '1 1 320px' }}>
              <span
                className="badge gold"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, padding: '4px 9px' }}
              >
                <Calendar size={12} />
                {onThisDayGames.length > 0 ? `On This Day · ${todayLabel}` : 'Featured Classic'}
              </span>

              <button
                type="button"
                onClick={() => onSelectGame(featuredOtd)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  padding: 0,
                  cursor: 'pointer',
                  textAlign: 'left',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                  color: 'var(--ink-primary)',
                  fontSize: 13.5,
                }}
              >
                <span className="mono" style={{ fontWeight: 700, color: 'var(--ink-secondary)' }}>
                  {featuredOtd.gameDate}
                </span>
                {featuredOtd.result && (
                  <span className={`badge ${featuredOtd.result === 'W' ? 'win' : 'loss'}`}>{featuredOtd.result}</span>
                )}
                <strong style={{ textDecoration: 'underline', textDecorationColor: 'var(--border)' }}>
                  {featuredOtd.location === 'Away' ? 'at' : 'vs.'}{' '}
                  {featuredOtd.opponentRank !== null ? `#${featuredOtd.opponentRank} ` : ''}
                  {featuredOtd.opponent}
                </strong>
                <span className="mono" style={{ color: 'var(--ink-secondary)' }}>
                  {formatScore(featuredOtd.oaklandScore, featuredOtd.opponentScore)}
                </span>
                <span className="badge neutral">
                  {featuredOtd.oakland3pm ?? '—'}–{featuredOtd.oakland3pa ?? '—'} 3PT
                </span>
                {featuredOtd.first3ptPlayer && (
                  <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                    1st 3PT: <strong style={{ color: 'var(--ink-secondary)' }}>{featuredOtd.first3ptPlayer}</strong>
                    {featuredOtd.first3ptClock ? ` (${formatPeriodShort(featuredOtd.first3ptPeriod)} ${featuredOtd.first3ptClock})` : ''}
                  </span>
                )}
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              {onThisDayGames.length > 1 && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => setOtdIndex((i) => (i + 1) % onThisDayGames.length)}
                  title="Cycle through other Oakland games played on this date"
                  style={{ fontSize: 12, padding: '5px 9px' }}
                >
                  <span className="mono">
                    {(otdIndex % onThisDayGames.length) + 1}/{onThisDayGames.length}
                  </span>
                  <ChevronRight size={13} />
                </button>
              )}
              <button
                type="button"
                className="btn"
                onClick={handleRandomClassic}
                title="Open a random memorable Oakland 3-point game dossier"
                style={{ fontSize: 12, padding: '5px 10px' }}
              >
                <Shuffle size={13} /> Random Classic Game
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="panel" aria-label="Oakland University Men's Basketball 3-Point Game Log">
      <div className="toolbar">
        <div className="toolbar-group">
          <div className="search-wrap">
            <Search size={14} className="search-icon" />
            <input
              type="search"
              className="search-input"
              placeholder="Search opponent, player, date..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPageSize(50);
              }}
            />
          </div>

          <select
            className="select-input"
            aria-label="Filter by season"
            value={seasonFilter}
            onChange={(e) => {
              onSeasonFilterChange(e.target.value);
              setPageSize(50);
            }}
          >
            <option value="All">All 3PT Games ({games.length})</option>
            <optgroup label="3PT Box Score &amp; PBP Era (2004–27)">
              {modernDropdownSeasons.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </optgroup>
            {recordBookSeasons.length > 0 && (
              <optgroup label="OU Record Book Schedules (1967–2004)">
                {recordBookSeasons.map((s) => {
                  const boxCnt = manualBoxCountBySeason.get(s.season) ?? 0;
                  return (
                    <option key={s.season} value={s.season}>
                      {s.season} ({s.wins}–{s.losses}
                      {boxCnt > 0 ? ` · ${boxCnt} box ${boxCnt === 1 ? 'score' : 'scores'}` : ''})
                    </option>
                  );
                })}
              </optgroup>
            )}
          </select>

          {seasonFilter !== 'All' && (() => {
            const era = getLogoEraForSeason(seasonFilter);
            return (
              <span className="season-era-chip" title={`${era.name} (${era.yearsLabel})`}>
                <SeasonLogoMark era={era} size={20} />
                <span>{era.name}</span>
                <span className="mono" style={{ opacity: 0.78, fontSize: 11 }}>
                  ({era.yearsLabel})
                </span>
              </span>
            );
          })()}

          <div className="filter-pills" role="group" aria-label="Filter by location">
            {(['All', 'Home', 'Away', 'Neutral'] as const).map((loc) => (
              <button
                key={loc}
                type="button"
                className={`pill-btn ${location === loc ? 'active' : ''}`}
                onClick={() => setLocation(loc)}
              >
                {loc}
              </button>
            ))}
          </div>

          <div className="segmented" role="group" aria-label="Filter by result">
            {(['All', 'W', 'L'] as const).map((res) => (
              <button
                key={res}
                type="button"
                className={`segmented-btn ${result === res ? 'active' : ''}`}
                onClick={() => setResult(res)}
              >
                {res === 'All' ? 'W/L' : res}
              </button>
            ))}
          </div>
        </div>
      </div>

      {activeRecordBookSeason ? (
        <>
          <div
            className="toolbar"
            style={{
              paddingTop: 10,
              paddingBottom: 10,
              background: 'hsl(42 36% 96.5%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
              <strong style={{ color: 'var(--ink-primary)' }}>{activeRecordBookSeason.season}</strong> ·{' '}
              <span>Coach: {activeRecordBookSeason.coach}</span> ·{' '}
              <span className="loc-tag">
                {activeRecordBookSeason.division} · {activeRecordBookSeason.conference}
              </span>{' '}
              · Overall{' '}
              <strong className="mono">
                {activeRecordBookSeason.wins}–{activeRecordBookSeason.losses}
              </strong>
              {activeRecordBookSeason.confWins !== null && activeRecordBookSeason.confLosses !== null && (
                <>
                  {' '}
                  · Conf{' '}
                  <span className="mono">
                    {activeRecordBookSeason.confWins}–{activeRecordBookSeason.confLosses}
                  </span>
                  {activeRecordBookSeason.confFinish ? ` (${activeRecordBookSeason.confFinish})` : ''}
                </>
              )}
              {activeRecordBookSeason.postseason && (
                <span
                  style={{
                    marginLeft: 6,
                    fontSize: 10.5,
                    fontWeight: 700,
                    padding: '2px 6px',
                    borderRadius: 4,
                    background: 'var(--accent-gold-soft)',
                    color: 'var(--accent-gold)',
                  }}
                >
                  {activeRecordBookSeason.postseason}
                </span>
              )}
              {activeRecordBookSeason.total3pm !== null && (
                <span style={{ marginLeft: 8 }}>
                  · Season 3PT:{' '}
                  <strong className="mono" style={{ color: 'var(--accent-gold)' }}>
                    {activeRecordBookSeason.total3pa !== null
                      ? `${activeRecordBookSeason.total3pm}–${activeRecordBookSeason.total3pa}`
                      : `${activeRecordBookSeason.total3pm} made`}
                    {activeRecordBookSeason.pct3p !== null
                      ? ` (${(activeRecordBookSeason.pct3p * 100).toFixed(1)}%)`
                      : ''}
                  </strong>
                </span>
              )}
            </div>
            <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
              Showing <strong className="mono">{filteredRecordBookGames.length}</strong> games (
              <span className="mono">
                {filteredSummary.w}–{filteredSummary.l}
              </span>
              ) · Official OU Record Book schedule (no per-game 3PT box scores)
            </div>
          </div>

          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Season</th>
                  <th>Loc</th>
                  <th>Opponent</th>
                  <th>Result / Score</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {filteredRecordBookGames.map((g, idx) => {
                  const matchedBox = g.gameDate ? gamesByDate.get(g.gameDate) : undefined;
                  const hasRbBox = Boolean(g.boxscorePlayers && g.boxscorePlayers.length > 0);
                  const hasRbClipping = !hasRbBox && Boolean(g.sourceUrl || g.boxscoreUrl);
                  const openRecord =
                    matchedBox ??
                    (recordBookGameHasMedia(g) ? recordBookGameToSyntheticRecord(activeRecordBookSeason.season, g) : undefined);
                  return (
                  <tr
                    key={`${activeRecordBookSeason.season}-${idx}-${g.gameDate}-${g.opponent}`}
                    className={openRecord ? 'clickable' : undefined}
                    onClick={openRecord ? () => onSelectGame(openRecord) : undefined}
                    style={
                      g.gameDate === '1988-01-30'
                        ? { background: 'var(--accent-gold-soft)' }
                        : openRecord
                          ? { background: 'hsl(43 70% 97.5%)' }
                          : undefined
                    }
                  >
                    <td className="mono">{g.gameDate || g.dateDisplay}</td>
                    <td className="mono" style={{ color: 'var(--ink-secondary)', whiteSpace: 'nowrap' }}>
                      <span className="season-with-logo">
                        <SeasonLogoMark season={activeRecordBookSeason.season} size={18} />
                        <span>{activeRecordBookSeason.season}</span>
                      </span>
                    </td>
                    <td>
                      <span className="loc-tag">{g.location}</span>
                    </td>
                    <td style={{ fontWeight: 700 }}>
                      {g.opponentRank !== undefined && <span className="rank-pill">#{g.opponentRank}</span>}
                      {g.opponent}
                      {g.isConf && (
                        <span
                          title={`${activeRecordBookSeason.conference} conference game`}
                          style={{
                            marginLeft: 6,
                            fontSize: 10,
                            fontWeight: 600,
                            padding: '1px 5px',
                            borderRadius: 4,
                            background: 'var(--bg-subtle)',
                            color: 'var(--ink-muted)',
                          }}
                        >
                          Conf
                        </span>
                      )}
                    </td>
                    <td>
                      <span className={`badge ${g.result === 'W' ? 'win' : 'loss'}`} style={{ marginRight: 6 }}>
                        {g.result}
                      </span>
                      <span className="mono">{formatScore(g.oaklandScore, g.opponentScore)}</span>
                    </td>
                    <td style={{ fontSize: 12.5, color: g.gameDate === '1988-01-30' ? 'var(--accent-gold)' : 'var(--ink-secondary)', fontWeight: g.gameDate === '1988-01-30' ? 700 : 400 }}>
                      {matchedBox || g.highlight || hasRbBox || hasRbClipping ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          {matchedBox && (
                            <span className="badge gold">
                              {matchedBox.oakland3pm}
                              {matchedBox.oakland3pa !== null ? `–${matchedBox.oakland3pa}` : ''} 3PT · Box Score
                            </span>
                          )}
                          {!matchedBox && hasRbBox && (
                            <span className="badge gold" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <Newspaper size={9} /> Box Score
                            </span>
                          )}
                          {!matchedBox && hasRbClipping && (
                            <span className="badge neutral" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <Newspaper size={9} /> Clipping
                            </span>
                          )}
                          {g.highlight && (
                            <span
                              className="badge gold"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            >
                              {g.highlight.youtubeId || g.highlight.videoUrl ? (
                                <Play size={9} fill="currentColor" />
                              ) : (
                                <Sparkles size={9} />
                              )}{' '}
                              {g.highlight.youtubeId || g.highlight.videoUrl ? 'Video' : 'Classic'}
                            </span>
                          )}
                          {g.note && <span>{g.note}</span>}
                        </span>
                      ) : (
                        g.note || '—'
                      )}
                    </td>
                  </tr>
                  );
                })}
                {filteredRecordBookGames.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-muted)' }}>
                      No games match the current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="table-footer">
            <span>
              Source: Official Oakland University Men&apos;s Basketball Record Book (pp. 2–3 &amp; 5–10). Switch to{' '}
              <strong>All 3PT Seasons</strong> or any 2004–05+ season for full 3-point box scores and shot logs.
            </span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                onSeasonFilterChange('All');
                setPageSize(50);
              }}
            >
              Back to 3PT Game Log
            </button>
          </div>
        </>
      ) : (
        <>
          <div
            className="toolbar"
            style={{ paddingTop: 9, paddingBottom: 9, background: 'hsl(42 22% 98.5%)' }}
          >
            <div className="filter-pills" role="group" aria-label="Preset filters">
              {(
                [
                  ['all', 'All Games', undefined],
                  [
                    'closeCall',
                    'Close Calls',
                    "Games where Oakland made only 1–2 three-pointers or didn't hit its first 3 until the 2nd half",
                  ],
                  ['one3', 'Only 1 Three', undefined],
                  ['hot15', '15+ Threes', undefined],
                  ['secondHalf', '2nd-Half 1st 3', undefined],
                  ['ranked', 'Ranked Opponents', undefined],
                  ['media', 'Media & Scans', 'Games with linked newspaper box score scans or YouTube highlights'],
                ] as const
              ).map(([k, lbl, tip]) => (
                <button
                  key={k}
                  type="button"
                  title={tip}
                  className={`pill-btn ${special === k ? 'active' : ''}`}
                  onClick={() => {
                    setSpecial(k);
                    setPageSize(100);
                  }}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              Showing <strong className="mono">{filtered.length}</strong> games ·{' '}
              <span className="mono">
                {filteredSummary.w}-{filteredSummary.l}
              </span>{' '}
              ·{' '}
              <span className="mono">
                {filteredSummary.m}-{filteredSummary.a} ({filteredSummary.pct.toFixed(1)}%)
              </span>
            </div>
          </div>

          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  {renderSortHeader('Date', 'gameDate', false)}
                  <th>Season</th>
                  <th>Loc</th>
                  {renderSortHeader('Opponent', 'opponent', false)}
                  <th>Score</th>
                  {renderSortHeader('OU 3PM', 'oakland3pm')}
                  {renderSortHeader('OU 3PA', 'oakland3pa')}
                  {renderSortHeader('3P%', 'oakland3pPct')}
                  {renderSortHeader('Opp 3PT', 'opponent3pm')}
                  {renderSortHeader('Max +', 'maxConsecutive3pm', true, 'Longest consecutive made 3PT run')}
                  {renderSortHeader('Max -', 'maxConsecutive3pMiss', true, 'Longest consecutive missed 3PT drought')}
                  {renderSortHeader('1st 3 Player', 'first3ptPlayer', false)}
                  {renderSortHeader('1st 3 Time', 'first3ptElapsedSec', true, 'Elapsed time from tip-off')}
                </tr>
              </thead>
              <tbody>
                {visible.map((g) => (
                  <tr
                    key={`${g.season}-${g.gameDate}-${g.gameId}`}
                    className="clickable"
                    onClick={() => onSelectGame(g)}
                  >
                    <td className="mono">{g.gameDate}</td>
                    <td className="mono" style={{ color: 'var(--ink-secondary)', whiteSpace: 'nowrap' }}>
                      <span className="season-with-logo">
                        <SeasonLogoMark season={g.season} size={18} />
                        <span>{g.season}</span>
                      </span>
                    </td>
                    <td>
                      <span className="loc-tag">{g.location}</span>
                    </td>
                    <td style={{ fontWeight: 700 }}>
                      {g.opponentRank !== null && <span className="rank-pill">#{g.opponentRank}</span>}
                      {g.opponent}
                      {g.highlight && (
                        <span
                          className="badge gold"
                          title={g.highlight.title}
                          style={{
                            marginLeft: 6,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                            fontSize: 10.5,
                            verticalAlign: 'middle',
                          }}
                        >
                          {g.highlight.youtubeId || g.highlight.videoUrl ? (
                            <Play size={9} fill="currentColor" />
                          ) : (
                            <Sparkles size={9} />
                          )}{' '}
                          Classic
                        </span>
                      )}
                      {hasBoxscoreScan(g) && (
                        <span
                          className="badge neutral"
                          title={g.sourceLabel ? `Archival box score scan (${g.sourceLabel})` : 'Archival newspaper box score scan'}
                          style={{
                            marginLeft: 6,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                            fontSize: 10.5,
                            verticalAlign: 'middle',
                          }}
                        >
                          <Newspaper size={9} /> Scan
                        </span>
                      )}
                    </td>
                    <td>
                      {g.result && (
                        <span className={`badge ${g.result === 'W' ? 'win' : 'loss'}`} style={{ marginRight: 6 }}>
                          {g.result}
                        </span>
                      )}
                      <span className="mono">{formatScore(g.oaklandScore, g.opponentScore)}</span>
                    </td>
                    <td className="num mono" style={{ fontWeight: 700 }}>
                      {g.oakland3pm ?? '—'}
                    </td>
                    <td className="num mono" style={{ color: 'var(--ink-secondary)' }}>
                      {g.oakland3pa ?? '—'}
                    </td>
                    <td className="num mono">
                      {g.oakland3pPct !== null ? `${(g.oakland3pPct * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="num mono" style={{ color: 'var(--ink-secondary)' }}>
                      {g.opponent3pm !== null ? `${g.opponent3pm}-${g.opponent3pa ?? '?'}` : '—'}
                    </td>
                    <td className="num mono" title={g.maxConsecutive3pmWindow ?? undefined}>
                      {g.maxConsecutive3pm !== null ? (
                        <span className={`badge ${g.maxConsecutive3pm >= 5 ? 'win' : 'neutral'}`}>
                          +{g.maxConsecutive3pm}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="num mono" title={g.maxConsecutive3pMissWindow ?? undefined}>
                      {g.maxConsecutive3pMiss !== null ? (
                        <span className={`badge ${g.maxConsecutive3pMiss >= 10 ? 'loss' : 'neutral'}`}>
                          -{g.maxConsecutive3pMiss}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      {g.first3ptPlayer ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectPlayer(g.first3ptPlayer!);
                            }}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              padding: 0,
                              color: 'var(--accent-gold)',
                              fontWeight: 600,
                              cursor: 'pointer',
                              textDecoration: 'underline',
                              textUnderlineOffset: 2,
                            }}
                          >
                            {g.first3ptPlayer}
                          </button>
                          {!g.pbpAvailable &&
                            (g.first3ptElapsedSec !== null && (g.highlight?.youtubeId || g.highlight?.videoUrl) ? (
                              <span
                                className="badge gold"
                                style={{ fontSize: 10 }}
                                title="First 3-pointer verified from archival broadcast video"
                              >
                                Video
                              </span>
                            ) : (
                              <span
                                className="badge neutral"
                                style={{ fontSize: 10 }}
                                title="Inferred from box score (sole Oakland 3PT scorer — clock time unavailable)"
                              >
                                Box
                              </span>
                            ))}
                          {rosterLookup.has(canonicalPlayerKey(g.first3ptPlayer)) && (
                            <span
                              className="badge gold"
                              style={{ fontSize: 10 }}
                              title={`Current ${currentRoster?.season ?? '2026-27'} OU Roster (${formatRosterMeta(rosterLookup.get(canonicalPlayerKey(g.first3ptPlayer))!)})`}
                            >
                              Current
                            </span>
                          )}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--ink-muted)' }}>
                          {g.oakland3pm !== null ? 'Box score only' : 'Record book'}
                        </span>
                      )}
                    </td>
                    <td className="num mono">
                      {g.first3ptElapsedSec !== null && g.first3ptClock ? (
                        <span
                          title={
                            g.pbpAvailable
                              ? `${formatElapsed(g.first3ptElapsedSec)} elapsed`
                              : `${formatElapsed(g.first3ptElapsedSec)} elapsed (verified from archival broadcast video)`
                          }
                        >
                          <span
                            className={`badge ${g.first3ptPeriod === '1' ? 'neutral' : 'warn'}`}
                            style={{ marginRight: 6 }}
                          >
                            {formatPeriodShort(g.first3ptPeriod)} {g.first3ptClock}
                          </span>
                          <span style={{ color: 'var(--ink-muted)', fontSize: 11.5 }}>
                            {formatElapsed(g.first3ptElapsedSec)}
                          </span>
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={13} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-muted)' }}>
                      No games match the current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="table-footer">
            <span>Click any row to open the Game Dossier &amp; chronological 3-point shot log. Click a player name for their Player Dossier.</span>
            {filtered.length > visible.length && (
              <div className="toolbar-group">
                <button type="button" className="btn" onClick={() => setPageSize((p) => p + 100)}>
                  Load 100 More ({filtered.length - visible.length} remaining)
                </button>
                <button type="button" className="btn" onClick={() => setPageSize(filtered.length)}>
                  Show All {filtered.length}
                </button>
              </div>
            )}
          </div>
        </>
      )}
      </section>
    </div>
  );
}
