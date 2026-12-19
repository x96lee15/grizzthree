import { AlertTriangle, ArrowDown, ArrowUp, Ban, Flame, Info, Search, Target, UserCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  buildRosterLookup,
  canonicalPlayerKey,
  computePlayerSummaries,
  formatElapsed,
  formatRosterMeta,
} from '../analytics';
import type {
  Career3ptPlayer,
  CurrentRosterPayload,
  DeepAnalyticsPayload,
  GameRecord,
  HistoricalRecordBookPayload,
  PlayerDataCompleteness,
  PlayerSummary,
} from '../types';
import { mergeHighlightedRecordBookGames } from './MediaView';

type SortKey = 'first3Count' | 'player' | 'winPct' | 'avgElapsedSec' | 'fastestSec';
type CareerSortKey =
  | 'threePm'
  | 'threePa'
  | 'pct3p'
  | 'fga'
  | 'threePtAttemptRate'
  | 'games'
  | 'assistedPct'
  | 'clutch3pm'
  | 'games5Plus';
type PlayerTabMode = 'first3' | 'career' | 'explosions';

interface PlayersViewProps {
  games: GameRecord[];
  currentRoster?: CurrentRosterPayload;
  deepAnalytics?: DeepAnalyticsPayload;
  historicalRecordBook?: HistoricalRecordBookPayload;
  mode?: PlayerTabMode;
  onModeChange?: (mode: PlayerTabMode) => void;
  onSelectPlayer: (player: string) => void;
  onSelectGame?: (game: GameRecord) => void;
}

export function PlayersView({
  games,
  currentRoster,
  deepAnalytics,
  historicalRecordBook,
  mode: controlledMode,
  onModeChange,
  onSelectPlayer,
  onSelectGame,
}: PlayersViewProps) {
  const allGames = useMemo(
    () => mergeHighlightedRecordBookGames(games, historicalRecordBook),
    [games, historicalRecordBook],
  );
  const players = useMemo(() => computePlayerSummaries(allGames), [allGames]);
  const rosterLookup = useMemo(() => buildRosterLookup(currentRoster), [currentRoster]);
  const rosterSeason = currentRoster?.season ?? '2026-27';

  const [internalMode, setInternalMode] = useState<PlayerTabMode>('first3');
  const mode = controlledMode ?? internalMode;
  const setMode = (m: PlayerTabMode) => {
    setInternalMode(m);
    onModeChange?.(m);
  };
  const [search, setSearch] = useState('');
  const [minCount, setMinCount] = useState(1);
  const [onlyCurrentRoster, setOnlyCurrentRoster] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('first3Count');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [careerSortKey, setCareerSortKey] = useState<CareerSortKey>('threePm');
  const [careerSortDir, setCareerSortDir] = useState<'asc' | 'desc'>('desc');
  const [careerMin3pm, setCareerMin3pm] = useState(10);
  const [onlyZero3pa, setOnlyZero3pa] = useState(false);

  const gameLookup = useMemo(() => {
    const map = new Map<string, GameRecord>();
    for (const g of games) {
      map.set(`${g.gameDate}:${g.gameId}`, g);
    }
    return map;
  }, [games]);

  const maxCount = players[0]?.first3Count || 1;
  const careerPlayers = deepAnalytics?.playerCareer3pt ?? [];
  const explosions = deepAnalytics?.topSingleGames ?? [];

  const careerLookup = useMemo(() => {
    const map = new Map<string, Career3ptPlayer>();
    for (const cp of careerPlayers) {
      map.set(canonicalPlayerKey(cp.player), cp);
    }
    return map;
  }, [careerPlayers]);

  const renderCompletenessBadge = (dc?: PlayerDataCompleteness) => {
    if (!dc || dc.status === 'complete') return null;
    if (dc.missingBoxScore) {
      return (
        <span
          className="badge warn"
          title={dc.note}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10.5 }}
        >
          <AlertTriangle size={10} />
          {dc.missingPbp ? 'Partial Box & PBP' : 'Partial Box'}
        </span>
      );
    }
    return (
      <span
        className="badge neutral"
        title={dc.note}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10.5 }}
      >
        <Info size={10} />
        Partial PBP
      </span>
    );
  };

  const currentWithFirst3Count = useMemo(
    () => players.filter((p) => rosterLookup.has(canonicalPlayerKey(p.player))).length,
    [players, rosterLookup],
  );

  const currentCareerCount = useMemo(
    () => careerPlayers.filter((p) => rosterLookup.has(canonicalPlayerKey(p.player))).length,
    [careerPlayers, rosterLookup],
  );

  const zero3paCount = useMemo(
    () => careerPlayers.filter((p) => p.threePa === 0).length,
    [careerPlayers],
  );

  const awaitingFirst3Roster = useMemo(() => {
    const seen = new Set(players.map((p) => canonicalPlayerKey(p.player)));
    const q = search.trim().toLowerCase();
    return (currentRoster?.players ?? []).filter((rp) => {
      if (seen.has(canonicalPlayerKey(rp.name))) return false;
      if (!q) return true;
      return (
        rp.name.toLowerCase().includes(q) ||
        (rp.position ?? '').toLowerCase().includes(q) ||
        (rp.jersey ?? '').includes(q)
      );
    });
  }, [currentRoster, players, search]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((p) => (p === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      const ascDefault = key === 'player' || key === 'avgElapsedSec' || key === 'fastestSec';
      setSortDir(ascDefault ? 'asc' : 'desc');
    }
  };

  const handleCareerSort = (key: CareerSortKey) => {
    if (careerSortKey === key) {
      setCareerSortDir((p) => (p === 'asc' ? 'desc' : 'asc'));
    } else {
      setCareerSortKey(key);
      setCareerSortDir('desc');
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = players.filter((p) => {
      if (onlyCurrentRoster && !rosterLookup.has(canonicalPlayerKey(p.player))) return false;
      if (!onlyCurrentRoster && p.first3Count < minCount) return false;
      if (!q) return true;
      const rp = rosterLookup.get(canonicalPlayerKey(p.player));
      return (
        p.player.toLowerCase().includes(q) ||
        p.seasons.some((s) => s.includes(q)) ||
        (rp ? formatRosterMeta(rp).toLowerCase().includes(q) : false)
      );
    });
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a: PlayerSummary, b: PlayerSummary) => {
      if (sortKey === 'player') return a.player.localeCompare(b.player) * dir;
      const av = a[sortKey];
      const bv = b[sortKey];
      if (av === null && bv === null) return b.first3Count - a.first3Count || a.player.localeCompare(b.player);
      if (av === null) return 1;
      if (bv === null) return -1;
      return (av - bv) * dir;
    });
  }, [players, search, minCount, onlyCurrentRoster, rosterLookup, sortKey, sortDir]);

  const filteredCareer = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = careerPlayers.filter((p) => {
      if (onlyZero3pa) {
        if (p.threePa !== 0) return false;
      } else if (onlyCurrentRoster) {
        if (!rosterLookup.has(canonicalPlayerKey(p.player))) return false;
      } else {
        if (p.threePa < 1 || p.threePm < careerMin3pm) return false;
      }
      if (!q) return true;
      const rp = rosterLookup.get(canonicalPlayerKey(p.player));
      return (
        p.player.toLowerCase().includes(q) ||
        p.seasons.some((s) => s.includes(q)) ||
        (rp ? formatRosterMeta(rp).toLowerCase().includes(q) : false)
      );
    });
    const dir = careerSortDir === 'asc' ? 1 : -1;
    return [...list].sort((a: Career3ptPlayer, b: Career3ptPlayer) => {
      const av = careerSortKey === 'pct3p' && a.threePa === 0 ? null : (a[careerSortKey] ?? null);
      const bv = careerSortKey === 'pct3p' && b.threePa === 0 ? null : (b[careerSortKey] ?? null);
      if (av === null && bv === null) return b.threePm - a.threePm || (b.fga ?? 0) - (a.fga ?? 0);
      if (av === null) return 1;
      if (bv === null) return -1;
      return ((av as number) - (bv as number)) * dir || b.threePm - a.threePm || (b.fga ?? 0) - (a.fga ?? 0);
    });
  }, [careerPlayers, search, onlyCurrentRoster, onlyZero3pa, careerMin3pm, rosterLookup, careerSortKey, careerSortDir]);

  const filteredExplosions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return explosions.filter((e) => {
      if (onlyCurrentRoster && !rosterLookup.has(canonicalPlayerKey(e.player))) return false;
      if (!q) return true;
      return e.player.toLowerCase().includes(q) || e.opponent.toLowerCase().includes(q) || e.season.includes(q);
    });
  }, [explosions, search, onlyCurrentRoster, rosterLookup]);

  const renderSortHeader = (label: string, key: SortKey, isNum = true) => {
    const active = sortKey === key;
    return (
      <th className={`sortable ${isNum ? 'num' : ''} ${active ? 'sorted' : ''}`} onClick={() => handleSort(key)}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {label}
          {active && (sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
        </span>
      </th>
    );
  };

  const renderCareerSortHeader = (label: string, key: CareerSortKey, title?: string) => {
    const active = careerSortKey === key;
    return (
      <th
        className={`sortable num ${active ? 'sorted' : ''}`}
        onClick={() => handleCareerSort(key)}
        title={title}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {label}
          {active && (careerSortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
        </span>
      </th>
    );
  };

  return (
    <div className="panel-stack">
      <section className="panel" aria-label="Player 3-Point Leaderboards">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              {mode === 'first3'
                ? 'First 3-Pointer Player Leaderboard'
                : mode === 'career'
                ? 'Career 3-Point Shooting Leaders (Full Archive)'
                : 'Single-Game 3-Point Explosions (7+ Made 3s)'}
            </h2>
            <p className="panel-desc">
              {mode === 'first3'
                ? 'Players who drained Oakland’s first 3-pointer of a game (includes box-score-only games with a sole 3PT scorer)'
                : mode === 'career'
                ? 'Total 3PM, 3PA, 3P%, 3-point attempt rate (3PA / FGA), assist rate, and clutch 3s across the archive'
                : 'Top individual single-game 3-point performances in the archive (click any row for game log)'}
            </p>
          </div>
          {deepAnalytics && (
            <div className="segmented" role="tablist" aria-label="Player leaderboard mode">
              <button
                type="button"
                className={`segmented-btn ${mode === 'first3' ? 'active' : ''}`}
                onClick={() => setMode('first3')}
              >
                First 3-Pointers
              </button>
              <button
                type="button"
                className={`segmented-btn ${mode === 'career' ? 'active' : ''}`}
                onClick={() => setMode('career')}
              >
                Career 3PT Leaders
              </button>
              <button
                type="button"
                className={`segmented-btn ${mode === 'explosions' ? 'active' : ''}`}
                onClick={() => setMode('explosions')}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Flame size={12} /> 7+ 3PM Games
                </span>
              </button>
            </div>
          )}
        </div>

        <div className="toolbar">
          <div className="toolbar-group">
            <div className="search-wrap">
              <Search size={14} className="search-icon" />
              <input
                type="search"
                className="search-input"
                placeholder={mode === 'explosions' ? 'Filter player or opponent...' : 'Filter player or season...'}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="filter-pills" role="group" aria-label="Player filters">
              <button
                type="button"
                className={`pill-btn ${onlyCurrentRoster ? 'active' : ''}`}
                onClick={() => {
                  setOnlyZero3pa(false);
                  setOnlyCurrentRoster((v) => !v);
                }}
                style={
                  onlyCurrentRoster
                    ? { background: 'var(--accent-gold)', borderColor: 'var(--accent-gold)', color: '#ffffff' }
                    : undefined
                }
                title={`Filter to active ${rosterSeason} Oakland University roster players`}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <UserCheck size={12} /> Current {rosterSeason} Roster (
                  {mode === 'career' ? currentCareerCount : currentWithFirst3Count})
                </span>
              </button>

              {mode === 'first3' &&
                [1, 5, 10, 15].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`pill-btn ${!onlyCurrentRoster && minCount === n ? 'active' : ''}`}
                    onClick={() => {
                      setOnlyCurrentRoster(false);
                      setMinCount(n);
                    }}
                  >
                    {n === 1 ? 'All Players' : `${n}+ First 3s`}
                  </button>
                ))}

              {mode === 'career' && (
                <>
                  {[0, 10, 50, 100].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={`pill-btn ${!onlyCurrentRoster && !onlyZero3pa && careerMin3pm === n ? 'active' : ''}`}
                      onClick={() => {
                        setOnlyCurrentRoster(false);
                        setOnlyZero3pa(false);
                        setCareerMin3pm(n);
                        if (careerSortKey === 'fga') {
                          setCareerSortKey('threePm');
                          setCareerSortDir('desc');
                        }
                      }}
                    >
                      {n === 0 ? 'All Shooters' : `${n}+ 3PM`}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`pill-btn ${!onlyZero3pa && careerSortKey === 'threePtAttemptRate' ? 'active' : ''}`}
                    style={
                      !onlyZero3pa && careerSortKey === 'threePtAttemptRate'
                        ? { background: 'var(--accent-gold)', borderColor: 'var(--accent-gold)', color: '#ffffff' }
                        : undefined
                    }
                    title="Sort by 3-Point Attempt Rate (3PA / FGA) to highlight pure 3-point specialists (min 10+ 3PM)"
                    onClick={() => {
                      setOnlyZero3pa(false);
                      if (careerSortKey === 'threePtAttemptRate') {
                        setCareerSortKey('threePm');
                        setCareerSortDir('desc');
                      } else {
                        if (!onlyCurrentRoster && careerMin3pm < 10) setCareerMin3pm(10);
                        setCareerSortKey('threePtAttemptRate');
                        setCareerSortDir('desc');
                      }
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Target size={12} /> 3PT Specialists (3PAr)
                    </span>
                  </button>
                  {zero3paCount > 0 && (
                    <button
                      type="button"
                      className={`pill-btn ${onlyZero3pa ? 'active' : ''}`}
                      style={
                        onlyZero3pa
                          ? { background: 'var(--accent-red)', borderColor: 'var(--accent-red)', color: '#ffffff' }
                          : undefined
                      }
                      title="Red-Light Club: players with zero 3-point attempts in the tracked archive (inside-only and 0-FGA letterwinners/roster)"
                      onClick={() => {
                        if (onlyZero3pa) {
                          setOnlyZero3pa(false);
                          setCareerSortKey('threePm');
                          setCareerSortDir('desc');
                        } else {
                          setOnlyCurrentRoster(false);
                          setOnlyZero3pa(true);
                          setCareerSortKey('fga');
                          setCareerSortDir('desc');
                        }
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <Ban size={12} /> Red-Light Club (0 3PA)
                      </span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
            Showing{' '}
            <strong className="mono">
              {mode === 'first3'
                ? filtered.length
                : mode === 'career'
                ? filteredCareer.length
                : filteredExplosions.length}
            </strong>{' '}
            {mode === 'explosions' ? 'games' : 'players'}
          </span>
        </div>

        {mode === 'first3' && (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="num">#</th>
                  {renderSortHeader('Player', 'player', false)}
                  <th>Seasons</th>
                  {renderSortHeader('First 3s', 'first3Count')}
                  <th>Share</th>
                  {renderSortHeader('Team Record', 'winPct')}
                  {renderSortHeader('Avg Time', 'avgElapsedSec')}
                  {renderSortHeader('Fastest', 'fastestSec')}
                </tr>
              </thead>
              <tbody>
                {filtered.map((p, idx) => {
                  const rosterEntry = rosterLookup.get(canonicalPlayerKey(p.player));
                  const rosterMeta = rosterEntry ? formatRosterMeta(rosterEntry) : '';
                  const dc = careerLookup.get(canonicalPlayerKey(p.player))?.dataCompleteness;
                  return (
                    <tr
                      key={p.player}
                      className="clickable"
                      onClick={() => onSelectPlayer(p.player)}
                      style={rosterEntry ? { background: 'hsl(43 70% 97.5%)' } : undefined}
                    >
                      <td className="num mono" style={{ color: 'var(--ink-muted)' }}>
                        {idx + 1}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 700 }}>{p.player}</span>
                          {rosterEntry && (
                            <span
                              className="badge gold"
                              title={`Active ${rosterSeason} OU Roster${rosterMeta ? ` (${rosterMeta})` : ''}`}
                            >
                              Current Roster{rosterMeta ? ` · ${rosterMeta}` : ''}
                            </span>
                          )}
                          {renderCompletenessBadge(dc)}
                        </div>
                      </td>
                      <td className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                        {p.seasons.length === 1
                          ? p.seasons[0]
                          : `${p.seasons[0]} – ${p.seasons[p.seasons.length - 1]}`}
                        {dc?.missingPre2004Seasons?.length && dc.recordBookYears ? (
                          <span
                            style={{ display: 'block', fontSize: 10.5, color: 'var(--accent-amber)' }}
                            title={dc.note}
                          >
                            OU: {dc.recordBookYears}
                          </span>
                        ) : null}
                      </td>
                      <td className="num mono" style={{ fontWeight: 800, color: 'var(--accent-gold)' }}>
                        {p.first3Count}
                      </td>
                      <td>
                        <div className="bar-meter">
                          <div
                            className="bar-meter-fill"
                            style={{ width: `${Math.max(4, (p.first3Count / maxCount) * 100)}%` }}
                          />
                        </div>
                      </td>
                      <td className="num mono">
                        {p.wins}-{p.losses}{' '}
                        <span style={{ color: 'var(--ink-muted)', fontSize: 11.5 }}>({p.winPct.toFixed(0)}%)</span>
                      </td>
                      <td className="num mono">{formatElapsed(p.avgElapsedSec)}</td>
                      <td className="num mono">
                        <span className="badge neutral">{formatElapsed(p.fastestSec)}</span>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-muted)' }}>
                      No players match your current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {mode === 'career' && (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="num">#</th>
                  <th>Player</th>
                  <th>Seasons</th>
                  {renderCareerSortHeader('3PM', 'threePm')}
                  {renderCareerSortHeader('3PA', 'threePa')}
                  {renderCareerSortHeader('3P%', 'pct3p')}
                  {renderCareerSortHeader('FGA', 'fga', 'Total Field Goals Attempted (2PA + 3PA across play-by-play and box-score games)')}
                  {renderCareerSortHeader('3PAr', 'threePtAttemptRate', '3-Point Attempt Rate: percentage of total FGA taken from 3-point range (3PA / FGA)')}
                  {renderCareerSortHeader('Ast%', 'assistedPct')}
                  {renderCareerSortHeader('Clutch 3s', 'clutch3pm')}
                  {renderCareerSortHeader('5+ 3PM', 'games5Plus')}
                  <th>Best Game</th>
                </tr>
              </thead>
              <tbody>
                {filteredCareer.map((p, idx) => {
                  const rosterEntry = rosterLookup.get(canonicalPlayerKey(p.player));
                  const rosterMeta = rosterEntry ? formatRosterMeta(rosterEntry) : '';
                  return (
                    <tr
                      key={p.player}
                      className="clickable"
                      onClick={() => onSelectPlayer(p.player)}
                      style={rosterEntry ? { background: 'hsl(43 70% 97.5%)' } : undefined}
                    >
                      <td className="num mono" style={{ color: 'var(--ink-muted)' }}>
                        {idx + 1}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 700 }}>{p.player}</span>
                          {rosterEntry && (
                            <span className="badge gold">
                              Current{rosterMeta ? ` · ${rosterMeta}` : ''}
                            </span>
                          )}
                          {renderCompletenessBadge(p.dataCompleteness)}
                        </div>
                      </td>
                      <td className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                        {p.seasons.length === 1
                          ? p.seasons[0]
                          : `${p.seasons[0]} – ${p.seasons[p.seasons.length - 1]}`}
                        {p.dataCompleteness?.missingPre2004Seasons?.length && p.dataCompleteness.recordBookYears ? (
                          <span
                            style={{ display: 'block', fontSize: 10.5, color: 'var(--accent-amber)' }}
                            title={p.dataCompleteness.note}
                          >
                            OU: {p.dataCompleteness.recordBookYears}
                          </span>
                        ) : null}
                      </td>
                      <td className="num mono" style={{ fontWeight: 800, color: 'var(--accent-gold)' }}>
                        {p.threePm}
                      </td>
                      <td className="num mono" style={{ color: 'var(--ink-secondary)' }}>
                        {p.threePa}
                      </td>
                      <td
                        className="num mono"
                        style={{
                          fontWeight: p.threePa > 0 ? 700 : 400,
                          color: p.threePa > 0 ? undefined : 'var(--ink-muted)',
                        }}
                      >
                        {p.threePa > 0 ? `${p.pct3p.toFixed(1)}%` : '–'}
                      </td>
                      <td
                        className="num mono"
                        style={{ color: p.fga !== null && p.fga !== undefined ? 'var(--ink-secondary)' : 'var(--ink-muted)' }}
                        title={
                          p.fga !== null && p.fga !== undefined && p.pbp3pa !== null && p.pbp3pa !== undefined
                            ? `${p.pbp3pa.toLocaleString()} 3PA + ${(p.fga - p.pbp3pa).toLocaleString()} 2PA (PBP + box-score games)`
                            : 'FGA unavailable'
                        }
                      >
                        {p.fga !== null && p.fga !== undefined ? p.fga.toLocaleString() : '—'}
                      </td>
                      <td
                        className="num mono"
                        title={
                          p.fga && p.pbp3pa !== null && p.pbp3pa !== undefined
                            ? `${p.pbp3pa.toLocaleString()} 3PA out of ${p.fga.toLocaleString()} total FGA`
                            : 'FGA unavailable'
                        }
                        style={{
                          fontWeight: (p.threePtAttemptRate ?? 0) >= 80 ? 800 : 600,
                          color:
                            (p.threePtAttemptRate ?? 0) >= 80
                              ? 'var(--accent-gold)'
                              : p.threePtAttemptRate !== null && p.threePtAttemptRate !== undefined
                                ? 'var(--ink-primary)'
                                : 'var(--ink-muted)',
                        }}
                      >
                        {p.threePtAttemptRate !== null && p.threePtAttemptRate !== undefined
                          ? `${p.threePtAttemptRate.toFixed(1)}%`
                          : '—'}
                      </td>
                      <td className="num mono" style={{ color: 'var(--ink-secondary)' }}>
                        {p.assistedPct.toFixed(0)}%
                      </td>
                      <td className="num mono">{p.clutch3pm}</td>
                      <td className="num mono">{p.games5Plus}</td>
                      <td className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                        <strong>{p.bestGame}</strong>{' '}
                        {p.bestGameOpponent ? `vs ${p.bestGameOpponent}` : ''}
                      </td>
                    </tr>
                  );
                })}
                {filteredCareer.length === 0 && (
                  <tr>
                    <td colSpan={12} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-muted)' }}>
                      No shooters match your current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {mode === 'explosions' && (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="num">#</th>
                  <th>Player</th>
                  <th className="num">3PT</th>
                  <th className="num">3P%</th>
                  <th>Date</th>
                  <th>Season</th>
                  <th>Opponent</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {filteredExplosions.map((e, idx) => {
                  const g = gameLookup.get(`${e.gameDate}:${e.gameId}`);
                  return (
                    <tr
                      key={`${e.player}-${e.gameDate}-${idx}`}
                      className={g && onSelectGame ? 'clickable' : undefined}
                      onClick={() => g && onSelectGame?.(g)}
                    >
                      <td className="num mono" style={{ color: 'var(--ink-muted)' }}>
                        {idx + 1}
                      </td>
                      <td style={{ fontWeight: 700, color: 'var(--accent-gold)' }}>{e.player}</td>
                      <td className="num mono" style={{ fontWeight: 800 }}>
                        {e.made}–{e.attempts}
                      </td>
                      <td className="num mono">
                        <span className={`badge ${e.pct3p >= 65 ? 'win' : 'gold'}`}>{e.pct3p.toFixed(1)}%</span>
                      </td>
                      <td className="mono">{e.gameDate}</td>
                      <td className="mono" style={{ color: 'var(--ink-secondary)' }}>
                        {e.season}
                      </td>
                      <td style={{ fontWeight: 700 }}>{e.opponent}</td>
                      <td>
                        {e.result && (
                          <span className={`badge ${e.result === 'W' ? 'win' : 'loss'}`} style={{ marginRight: 6 }}>
                            {e.result}
                          </span>
                        )}
                        <span className="mono">{e.score}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="table-footer">
          <span>
            Click any player row for full dossier. <span className="badge warn">Partial Box &amp; PBP</span> = missing
            pre-2004–05 seasons or unarchived 2004–07 box scores;{' '}
            <span className="badge neutral">Partial PBP</span> = box scores complete, play-by-play missing for some
            games (hover badge for details).
          </span>
          <span>Career years cross-checked against OU Record Book All-Time Letterwinners</span>
        </div>
      </section>

      {mode === 'first3' && onlyCurrentRoster && awaitingFirst3Roster.length > 0 && (
        <section className="panel" aria-label="Current roster players awaiting first game-opening 3-pointer">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">
                Other Active {rosterSeason} OU Roster Players ({awaitingFirst3Roster.length})
              </h2>
              <p className="panel-desc">
                On the current Oakland roster ({currentRoster?.players.length ?? 0} total) — have not yet hit Oakland&apos;s
                first 3-pointer of a game
              </p>
            </div>
          </div>
          <div className="panel-body">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {awaitingFirst3Roster.map((rp) => {
                const meta = formatRosterMeta(rp);
                return (
                  <span key={rp.name} className="meta-chip" style={{ padding: '6px 12px', fontSize: 12.5, gap: 7 }}>
                    <strong style={{ color: 'var(--ink-primary)' }}>{rp.name}</strong>
                    {meta && (
                      <span className="mono" style={{ color: 'var(--ink-muted)', fontSize: 11.5 }}>
                        {meta}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
