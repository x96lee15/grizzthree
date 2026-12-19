import { AlertTriangle, Check, Crosshair, Info, Link2, Play, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  buildRosterLookup,
  canonicalPlayerKey,
  computePlayerSummaries,
  formatElapsed,
  formatPeriodShort,
  formatRosterMeta,
  formatScore,
} from '../analytics';
import type { CurrentRosterPayload, DeepAnalyticsPayload, GameRecord, HistoricalRecordBookPayload } from '../types';
import { CourtShotChart, type PlottedShot } from './CourtShotChart';
import { mergeHighlightedRecordBookGames } from './MediaView';

interface PlayerGameLine {
  game: GameRecord;
  made: number;
  attempts: number;
  pct: number;
  assisted: number;
  clutch: number;
  isFirst3: boolean;
}

interface PlayerSeasonLine {
  season: string;
  games: number;
  made: number;
  attempts: number;
  pct: number;
  first3Count: number;
  bestMade: number;
  bestAttempts: number;
}

interface PlayerDossierDrawerProps {
  playerName: string | null;
  games: GameRecord[];
  currentRoster?: CurrentRosterPayload;
  deepAnalytics?: DeepAnalyticsPayload;
  historicalRecordBook?: HistoricalRecordBookPayload;
  onClose: () => void;
  onSelectGame: (game: GameRecord) => void;
}

export function PlayerDossierDrawer({
  playerName,
  games,
  currentRoster,
  deepAnalytics,
  historicalRecordBook,
  onClose,
  onSelectGame,
}: PlayerDossierDrawerProps) {
  const [logMode, setLogMode] = useState<'all' | 'first3'>('all');
  const [copied, setCopied] = useState(false);

  const allGames = useMemo(
    () => mergeHighlightedRecordBookGames(games, historicalRecordBook),
    [games, historicalRecordBook],
  );

  useEffect(() => {
    setLogMode('all');
    setCopied(false);
  }, [playerName]);

  const targetKey = useMemo(() => canonicalPlayerKey(playerName), [playerName]);

  const rosterEntry = useMemo(() => {
    if (!targetKey || !currentRoster) return null;
    return buildRosterLookup(currentRoster).get(targetKey) ?? null;
  }, [targetKey, currentRoster]);

  const first3Summary = useMemo(() => {
    if (!targetKey) return null;
    return computePlayerSummaries(allGames).find((p) => canonicalPlayerKey(p.player) === targetKey) ?? null;
  }, [targetKey, allGames]);

  const careerStats = useMemo(() => {
    if (!targetKey || !deepAnalytics) return null;
    return deepAnalytics.playerCareer3pt.find((p) => canonicalPlayerKey(p.player) === targetKey) ?? null;
  }, [targetKey, deepAnalytics]);

  const playerGameLines = useMemo<PlayerGameLine[]>(() => {
    if (!targetKey) return [];
    const lines: PlayerGameLine[] = [];
    for (const g of allGames) {
      let made = 0;
      let attempts = 0;
      let assisted = 0;
      let clutch = 0;
      const isFirst3 = canonicalPlayerKey(g.first3ptPlayer) === targetKey;

      if (g.threePtEvents.length > 0 && !g.pbpScoringOnly) {
        for (const ev of g.threePtEvents) {
          if (ev.side === 'oakland' && canonicalPlayerKey(ev.player) === targetKey) {
            attempts += 1;
            if (ev.made) {
              made += 1;
              if (ev.assistedBy) assisted += 1;
              if (ev.clutch) clutch += 1;
            }
          }
        }
      } else if (g.boxscorePlayer3pt && g.boxscorePlayer3pt.length > 0) {
        for (const bp of g.boxscorePlayer3pt) {
          if (canonicalPlayerKey(bp.player) === targetKey) {
            made += bp.made;
            attempts += bp.attempts;
          }
        }
        if (g.pbpScoringOnly && g.threePtEvents.length > 0) {
          for (const ev of g.threePtEvents) {
            if (ev.side === 'oakland' && canonicalPlayerKey(ev.player) === targetKey && ev.made && ev.clutch) {
              clutch += 1;
            }
          }
        }
      }

      if (attempts > 0 || isFirst3) {
        lines.push({
          game: g,
          made,
          attempts,
          pct: attempts > 0 ? (made / attempts) * 100 : 0,
          assisted,
          clutch,
          isFirst3,
        });
      }
    }
    return lines.sort((a, b) => b.game.gameDate.localeCompare(a.game.gameDate));
  }, [targetKey, allGames]);

  const seasonBreakdown = useMemo<PlayerSeasonLine[]>(() => {
    const map = new Map<string, PlayerSeasonLine>();
    for (const line of playerGameLines) {
      const s = line.game.season;
      const cur = map.get(s) ?? {
        season: s,
        games: 0,
        made: 0,
        attempts: 0,
        pct: 0,
        first3Count: 0,
        bestMade: 0,
        bestAttempts: 0,
      };
      cur.games += 1;
      cur.made += line.made;
      cur.attempts += line.attempts;
      if (line.isFirst3) cur.first3Count += 1;
      if (line.made > cur.bestMade || (line.made === cur.bestMade && line.attempts < cur.bestAttempts)) {
        cur.bestMade = line.made;
        cur.bestAttempts = line.attempts;
      }
      map.set(s, cur);
    }
    const list = [...map.values()].sort((a, b) => b.season.localeCompare(a.season));
    for (const item of list) {
      item.pct = item.attempts > 0 ? (item.made / item.attempts) * 100 : 0;
    }
    return list;
  }, [playerGameLines]);

  useEffect(() => {
    if (!playerName) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playerName, onClose]);

  const featuredMoments = useMemo(() => {
    if (!targetKey) return [];
    const items: Array<{ game: GameRecord; title: string; badge: string; shotLabel: string; hasVideo: boolean }> = [];
    for (const line of playerGameLines) {
      const hl = line.game.highlight;
      if (!hl?.verifiedShots?.length) continue;
      const match = hl.verifiedShots.find((s) => canonicalPlayerKey(s.player) === targetKey);
      if (match) {
        items.push({
          game: line.game,
          title: hl.title,
          badge: hl.badge || 'Iconic Moment',
          shotLabel: `${match.periodLabel} ${match.exactClock || match.clock}${
            match.scoreBefore && match.scoreAfter ? ` · ${match.scoreBefore} → ${match.scoreAfter}` : ''
          }`,
          hasVideo: Boolean(hl.youtubeId || hl.videoUrl),
        });
      }
    }
    return items;
  }, [targetKey, playerGameLines]);

  const playerShotCoords = useMemo<PlottedShot[]>(() => {
    if (!targetKey) return [];
    const out: PlottedShot[] = [];
    for (const g of games) {
      if (!g.shotChartEvents?.length) continue;
      for (const s of g.shotChartEvents) {
        if (canonicalPlayerKey(s.player) === targetKey) {
          out.push({
            ...s,
            gameDate: g.gameDate,
            opponent: g.opponent,
            season: g.season,
            result: g.result,
            game: g,
          });
        }
      }
    }
    return out;
  }, [targetKey, games]);

  if (!playerName) return null;

  const displayName = careerStats?.player ?? first3Summary?.player ?? playerName;

  const handleCopyLink = async () => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams({ player: displayName });
    const shareUrl = `${window.location.origin}/players/?${sp.toString()}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = shareUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };
  const totalMade = careerStats?.threePm ?? playerGameLines.reduce((s, l) => s + l.made, 0);
  const totalAtt = careerStats?.threePa ?? playerGameLines.reduce((s, l) => s + l.attempts, 0);
  const careerPct = careerStats?.pct3p ?? (totalAtt > 0 ? (totalMade / totalAtt) * 100 : 0);
  const seasonsSpan =
    seasonBreakdown.length > 0
      ? seasonBreakdown.length === 1
        ? seasonBreakdown[0].season
        : `${seasonBreakdown[seasonBreakdown.length - 1].season}–${seasonBreakdown[0].season}`
      : careerStats?.seasons?.length
        ? careerStats.seasons.length === 1
          ? careerStats.seasons[0]
          : `${careerStats.seasons[0]}–${careerStats.seasons[careerStats.seasons.length - 1]}`
        : null;

  const completeness = careerStats?.dataCompleteness;
  const first3Games = playerGameLines.filter((l) => l.isFirst3);
  const displayedLines = logMode === 'first3' && first3Games.length > 0 ? first3Games : playerGameLines;

  return (
    <div className="drawer-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <aside className="drawer-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 21, fontWeight: 800, letterSpacing: '-0.025em' }}>
                {displayName}
              </h2>
              {rosterEntry && (
                <span className="badge gold">
                  Current {currentRoster?.season ?? '2026-27'} Roster
                  {formatRosterMeta(rosterEntry) ? ` · ${formatRosterMeta(rosterEntry)}` : ''}
                </span>
              )}
            </div>
            <div style={{ marginTop: 5, fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              {totalAtt === 0 && careerStats ? (
                careerStats.fga ? (
                  <>
                    <strong className="mono">0–0</strong> 3PT ·{' '}
                    <strong className="mono">{careerStats.fga.toLocaleString()}</strong> FGA (
                    <span className="mono">0.0%</span> 3PAr) across{' '}
                    <strong className="mono">{careerStats.games}</strong>{' '}
                    {careerStats.games === 1 ? 'game' : 'games'} w/ FGA
                  </>
                ) : (
                  <>
                    <strong className="mono">0–0</strong> 3PT · <strong className="mono">0</strong> FGA tracked
                  </>
                )
              ) : (
                <>
                  <strong className="mono">
                    {totalMade}–{totalAtt}
                  </strong>{' '}
                  3PT (<span className="mono">{careerPct.toFixed(1)}%</span>) across{' '}
                  <strong className="mono">{playerGameLines.length}</strong>{' '}
                  {playerGameLines.length === 1 ? 'game' : 'games'} w/ 3PA
                </>
              )}
              {seasonsSpan && (
                <>
                  {' '}
                  · Tracked <span className="mono">{seasonsSpan}</span>
                </>
              )}
              {completeness?.recordBookYears && completeness.missingPre2004Seasons.length > 0 && (
                <>
                  {' '}
                  · OU Career <span className="mono">{completeness.recordBookYears}</span>
                </>
              )}
              {first3Summary && (
                <>
                  {' '}
                  · <strong className="mono">{first3Summary.first3Count}</strong> first 3s
                </>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn"
              onClick={handleCopyLink}
              title="Copy direct shareable link to this player dossier"
              style={
                copied
                  ? { borderColor: 'var(--accent-green)', color: 'var(--accent-green)', background: 'var(--accent-green-soft)' }
                  : undefined
              }
            >
              {copied ? <Check size={13} /> : <Link2 size={13} />}
              {copied ? 'Copied!' : 'Copy Link'}
            </button>
            <button type="button" className="btn" onClick={onClose} aria-label="Close drawer">
              <X size={15} /> Close
            </button>
          </div>
        </div>

        <div className="drawer-body">
          {completeness && completeness.status !== 'complete' && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 10,
                border: `1px solid ${completeness.missingBoxScore ? 'hsl(35 70% 78%)' : 'var(--border)'}`,
                background: completeness.missingBoxScore ? 'var(--accent-amber-soft)' : 'var(--bg-subtle)',
                marginBottom: 14,
                fontSize: 12.5,
                lineHeight: 1.55,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  fontWeight: 800,
                  color: completeness.missingBoxScore ? 'var(--accent-amber)' : 'var(--ink-primary)',
                  marginBottom: 5,
                }}
              >
                {completeness.missingBoxScore ? <AlertTriangle size={14} /> : <Info size={14} />}
                <span>
                  {completeness.missingBoxScore && completeness.missingPbp
                    ? 'Incomplete Archive Data — Missing Box Scores & Play-by-Play'
                    : completeness.missingBoxScore
                      ? 'Incomplete Archive Data — Missing Box Scores'
                      : 'Partial Play-by-Play Coverage (Box Scores Complete)'}
                </span>
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--ink-secondary)' }}>
                {completeness.missingPre2004Seasons.length > 0 && (
                  <li>
                    <strong>Pre-2004–05 seasons missing:</strong> OU Record Book lists{' '}
                    <span className="mono">{completeness.recordBookYears}</span>; box scores &amp; play-by-play are
                    unavailable for{' '}
                    <span className="mono">{completeness.missingPre2004Seasons.join(', ')}</span>.
                  </li>
                )}
                {completeness.missingBoxScoreGames > 0 && (
                  <li>
                    <strong>Unarchived box scores:</strong> {completeness.missingBoxScoreGames}{' '}
                    {completeness.missingBoxScoreGames === 1 ? 'game' : 'games'} without archived box scores during
                    active seasons (
                    <span className="mono">
                      {completeness.missingBoxScoreSeasons
                        .map((s) => `${s.season}: ${s.missingGames}`)
                        .join(', ')}
                    </span>
                    ).
                  </li>
                )}
                {!completeness.missingBoxScore && (
                  <li>
                    <strong>Box scores:</strong> 100% complete — career 3PM, 3PA, 3P%, FGA, and 3PAr include all games.
                  </li>
                )}
                {completeness.missingPbp && (
                  <li>
                    <strong>Play-by-play missing:</strong> {completeness.missingPbpGames} tracked{' '}
                    {completeness.missingPbpGames === 1 ? 'game' : 'games'}
                    {completeness.missingPbpSeasons.length > 0 ? (
                      <>
                        {' '}
                        in <span className="mono">{completeness.missingPbpSeasons.join(', ')}</span>
                      </>
                    ) : null}{' '}
                    are box-score only (First 3s, Ast%, and Clutch 3s unavailable for those games).
                  </li>
                )}
              </ul>
            </div>
          )}

          {featuredMoments.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
              {featuredMoments.map((fm) => (
                <button
                  key={fm.game.gameDate}
                  type="button"
                  onClick={() => onSelectGame(fm.game)}
                  style={{
                    textAlign: 'left',
                    width: '100%',
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: 'linear-gradient(135deg, hsl(220 18% 11%) 0%, hsl(220 15% 16%) 100%)',
                    border: '1px solid hsl(43 50% 45% / 0.55)',
                    color: '#fff',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        fontSize: 10.5,
                        fontWeight: 800,
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        color: 'hsl(43 75% 74%)',
                        marginBottom: 4,
                      }}
                    >
                      <Sparkles size={11} /> {fm.badge}
                    </div>
                    <div style={{ fontWeight: 800, fontSize: 14 }}>{fm.title}</div>
                    <div className="mono" style={{ fontSize: 12, color: 'hsl(220 12% 76%)', marginTop: 3 }}>
                      {fm.game.gameDate} vs. {fm.game.opponent} · {fm.shotLabel}
                    </div>
                  </div>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '6px 11px',
                      borderRadius: 999,
                      background: 'hsl(43 60% 52%)',
                      color: '#101214',
                      fontSize: 12,
                      fontWeight: 800,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {fm.hasVideo ? (
                      <>
                        <Play size={12} fill="currentColor" /> Watch Clip
                      </>
                    ) : (
                      <>
                        <Sparkles size={12} /> View Game
                      </>
                    )}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="dossier-cards">
            <div className="formula-box">
              <div className="formula-box-head">
                <span className="formula-box-title">Career 3-Point Profile</span>
                <span className="badge gold">{totalAtt > 0 ? `${careerPct.toFixed(1)}%` : '–'}</span>
              </div>
              <div className="formula-big">
                {totalMade}–{totalAtt}
              </div>
              <div style={{ marginTop: 6, fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
                {careerStats?.fga ? (
                  <>
                    FGA: <strong className="mono">{careerStats.fga.toLocaleString()}</strong> · 3PAr:{' '}
                    <strong className="mono" style={{ color: 'var(--accent-gold)' }}>
                      {careerStats.threePtAttemptRate?.toFixed(1)}%
                    </strong>
                    <br />
                  </>
                ) : null}
                {careerStats ? (
                  <>
                    Ast%: <strong className="mono">{careerStats.assistedPct.toFixed(0)}%</strong> · Clutch 3s:{' '}
                    <strong className="mono">{careerStats.clutch3pm}</strong> · 5+ 3PM:{' '}
                    <strong className="mono">{careerStats.games5Plus}</strong>
                    {careerStats.bestGame && careerStats.bestGame !== '0–0' && (
                      <>
                        <br />
                        Best: <strong className="mono">{careerStats.bestGame}</strong>
                        {careerStats.bestGameOpponent ? ` vs ${careerStats.bestGameOpponent}` : ''}
                        {careerStats.bestGameDate ? ` (${careerStats.bestGameDate})` : ''}
                      </>
                    )}
                  </>
                ) : (
                  <span>Archive 3-point shooting totals</span>
                )}
              </div>
            </div>

            <div className="formula-box">
              <div className="formula-box-head">
                <span className="formula-box-title">First 3-Pointer &amp; Timing</span>
                <span className="badge neutral">{first3Summary?.first3Count ?? 0}</span>
              </div>
              {first3Summary ? (
                <>
                  <div className="formula-big">
                    {first3Summary.avgElapsedSec !== null
                      ? `${formatElapsed(first3Summary.avgElapsedSec)} avg`
                      : 'Time N/A'}
                  </div>
                  <div style={{ marginTop: 6, fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
                    {first3Summary.avgElapsedSec !== null ? (
                      <>
                        Fastest: <strong className="mono">{formatElapsed(first3Summary.fastestSec)}</strong> · Latest:{' '}
                        <strong className="mono">{formatElapsed(first3Summary.latestSec)}</strong>
                      </>
                    ) : (
                      'Inferred from box score (sole Oakland 3PT scorer · no play-by-play clock)'
                    )}
                    <br />
                    Team record when hitting 1st 3:{' '}
                    <strong className="mono">
                      {first3Summary.wins}–{first3Summary.losses} ({first3Summary.winPct.toFixed(0)}%)
                    </strong>
                  </div>
                </>
              ) : (
                <>
                  <div className="formula-big" style={{ color: 'var(--ink-muted)' }}>
                    0 first 3s
                  </div>
                  <div style={{ marginTop: 6, fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                    Never hit Oakland&apos;s opening 3-pointer of a game in the tracked archive.
                  </div>
                </>
              )}
            </div>
          </div>

          {playerShotCoords.length > 0 && (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h3 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <Crosshair size={15} style={{ color: 'var(--accent-gold)' }} />
                    3-Point Shot Chart &amp; 5-Zone Profile
                  </h3>
                  <p className="panel-desc">
                    {playerShotCoords.filter((s) => s.made).length}–{playerShotCoords.length} mapped 3PT attempts
                    (2024–25 to 2026–27 ESPN coordinates) · Click any dot to open the game
                  </p>
                </div>
              </div>
              <div className="panel-body">
                <CourtShotChart
                  shots={playerShotCoords}
                  compact
                  showZoneTable
                  showZoneHeat
                  onSelectGame={onSelectGame}
                />
              </div>
            </section>
          )}

          {seasonBreakdown.length > 0 && (
            <section className="panel">
              <div className="panel-header">
                <h3 className="panel-title">Season-by-Season 3-Point Breakdown ({seasonBreakdown.length})</h3>
              </div>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Season</th>
                      <th className="num">Games w/ 3PA</th>
                      <th className="num">3PM–3PA</th>
                      <th className="num">3P%</th>
                      <th className="num">1st 3s</th>
                      <th className="num">Best</th>
                    </tr>
                  </thead>
                  <tbody>
                    {seasonBreakdown.map((s) => (
                      <tr key={s.season}>
                        <td className="mono" style={{ fontWeight: 700 }}>
                          {s.season}
                        </td>
                        <td className="num mono">{s.games}</td>
                        <td className="num mono">
                          {s.made}–{s.attempts}
                        </td>
                        <td className="num mono" style={{ fontWeight: 700 }}>
                          {s.pct.toFixed(1)}%
                        </td>
                        <td className="num mono" style={{ color: s.first3Count > 0 ? 'var(--accent-gold)' : 'var(--ink-muted)', fontWeight: s.first3Count > 0 ? 700 : 400 }}>
                          {s.first3Count}
                        </td>
                        <td className="num mono" style={{ color: 'var(--ink-secondary)' }}>
                          {s.bestMade}–{s.bestAttempts}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="panel">
            <div className="panel-header">
              <h3 className="panel-title">
                {logMode === 'first3'
                  ? `Games With Oakland's First 3-Pointer (${first3Games.length})`
                  : `All Games With 3-Point Attempts (${playerGameLines.length})`}
              </h3>
              {first3Games.length > 0 && (
                <div className="segmented" role="group" aria-label="Player game log filter">
                  <button
                    type="button"
                    className={`segmented-btn ${logMode === 'all' ? 'active' : ''}`}
                    onClick={() => setLogMode('all')}
                  >
                    All 3PT ({playerGameLines.length})
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${logMode === 'first3' ? 'active' : ''}`}
                    onClick={() => setLogMode('first3')}
                  >
                    First 3s ({first3Games.length})
                  </button>
                </div>
              )}
            </div>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Opponent</th>
                    <th>Score</th>
                    <th className="num">Player 3PT</th>
                    <th className="num">3P%</th>
                    <th className="num">{logMode === 'first3' ? '1st 3 Time' : 'Notes'}</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedLines.map(({ game: g, made, attempts, pct, isFirst3 }) => (
                    <tr
                      key={`${g.gameDate}-${g.gameId}`}
                      className="clickable"
                      onClick={() => onSelectGame(g)}
                    >
                      <td className="mono">{g.gameDate}</td>
                      <td style={{ fontWeight: 600 }}>{g.opponent}</td>
                      <td>
                        <span className={`badge ${g.result === 'W' ? 'win' : 'loss'}`} style={{ marginRight: 6 }}>
                          {g.result}
                        </span>
                        <span className="mono">{formatScore(g.oaklandScore, g.opponentScore)}</span>
                      </td>
                      <td className="num mono" style={{ fontWeight: 700, color: made >= 5 ? 'var(--accent-gold)' : 'var(--ink-primary)' }}>
                        {attempts > 0 ? `${made}–${attempts}` : isFirst3 ? '1+ (Video)' : '0–0'}
                      </td>
                      <td className="num mono" style={{ color: 'var(--ink-secondary)' }}>
                        {attempts > 0 ? `${pct.toFixed(1)}%` : '—'}
                      </td>
                      <td className="num mono">
                        {isFirst3 ? (
                          g.first3ptElapsedSec !== null ? (
                            <span title={`Hit Oakland's first 3PT (${formatElapsed(g.first3ptElapsedSec)} elapsed)`}>
                              <span className="badge gold" style={{ marginRight: 5 }}>
                                1st 3
                              </span>
                              <span style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                                {formatPeriodShort(g.first3ptPeriod)} {g.first3ptClock}
                              </span>
                            </span>
                          ) : (
                            <span className="badge gold" title="Inferred from box score (sole Oakland 3PT scorer)">
                              1st 3 (Box)
                            </span>
                          )
                        ) : (
                          <span style={{ color: 'var(--ink-muted)' }}>—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {displayedLines.length === 0 && (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: 'var(--ink-muted)' }}>
                        {totalAtt === 0 && careerStats
                          ? careerStats.fga
                            ? `No 3-point attempts in the tracked archive (${careerStats.fga.toLocaleString()} career 2-point field goal attempts tracked).`
                            : 'No field goal attempts (2PA or 3PA) recorded in the tracked archive.'
                          : 'No tracked 3-point attempts in the archive yet.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
}
