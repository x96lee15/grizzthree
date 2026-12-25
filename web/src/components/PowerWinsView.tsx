import { ArrowDown, ArrowUp, Search, Trophy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatScore } from '../analytics';
import {
  computePowerConferenceSummary,
  type PowerConferenceBucket,
  type PowerConferenceGame,
} from '../powerConferences';
import type { GameRecord } from '../types';

interface PowerWinsViewProps {
  games: GameRecord[];
  onSelectGame: (game: GameRecord) => void;
  onSelectPlayer: (player: string) => void;
}

type SortKey = 'date' | 'opponent' | 'conference' | 'oak3pm' | 'oak3pPct' | 'margin';

export function PowerWinsView({ games, onSelectGame, onSelectPlayer }: PowerWinsViewProps) {
  const summary = useMemo(() => computePowerConferenceSummary(games), [games]);

  const [mode, setMode] = useState<'wins' | 'all'>('wins');
  const [confFilter, setConfFilter] = useState<'All' | PowerConferenceBucket>('All');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'opponent' || key === 'conference' ? 'asc' : 'desc');
    }
  };

  const renderSortHeader = (label: string, key: SortKey, numeric = false) => {
    const active = sortKey === key;
    return (
      <th
        className={`${numeric ? 'num ' : ''}sortable ${active ? 'active-sort' : ''}`}
        onClick={() => toggleSort(key)}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {label}
          {active && (sortDir === 'desc' ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
        </span>
      </th>
    );
  };

  const rows = useMemo(() => {
    const base = mode === 'wins' ? summary.wins : summary.allGames;
    const q = search.trim().toLowerCase();
    const filtered = base.filter((item) => {
      if (confFilter !== 'All' && item.bucket !== confFilter) return false;
      if (!q) return true;
      return (
        item.game.opponent.toLowerCase().includes(q) ||
        item.conference.toLowerCase().includes(q) ||
        item.game.season.toLowerCase().includes(q) ||
        item.game.gameDate.includes(q) ||
        (item.contextTag?.toLowerCase().includes(q) ?? false) ||
        item.topShooters.some((s) => s.player.toLowerCase().includes(q))
      );
    });

    const dir = sortDir === 'desc' ? -1 : 1;
    const marginOf = (x: PowerConferenceGame) =>
      x.game.oaklandScore !== null && x.game.opponentScore !== null
        ? x.game.oaklandScore - x.game.opponentScore
        : -999;

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'date') cmp = a.game.gameDate.localeCompare(b.game.gameDate);
      else if (sortKey === 'opponent') cmp = a.game.opponent.localeCompare(b.game.opponent);
      else if (sortKey === 'conference') cmp = a.conference.localeCompare(b.conference);
      else if (sortKey === 'oak3pm') cmp = (a.game.oakland3pm ?? -1) - (b.game.oakland3pm ?? -1);
      else if (sortKey === 'oak3pPct') cmp = (a.game.oakland3pPct ?? -1) - (b.game.oakland3pPct ?? -1);
      else if (sortKey === 'margin') cmp = marginOf(a) - marginOf(b);
      if (cmp !== 0) return cmp * dir;
      return b.game.gameDate.localeCompare(a.game.gameDate);
    });
  }, [summary, mode, confFilter, search, sortKey, sortDir]);

  const maxWin3pm = useMemo(
    () => Math.max(0, ...summary.wins.map((w) => w.game.oakland3pm ?? 0)),
    [summary.wins],
  );
  const maxWin3pmGames = useMemo(
    () => summary.wins.filter((w) => (w.game.oakland3pm ?? 0) === maxWin3pm),
    [summary.wins, maxWin3pm],
  );
  const largestMarginWin = useMemo(() => {
    let best: PowerConferenceGame | null = null;
    let bestMargin = -999;
    for (const w of summary.wins) {
      if (w.game.oaklandScore !== null && w.game.opponentScore !== null) {
        const m = w.game.oaklandScore - w.game.opponentScore;
        if (m > bestMargin) {
          bestMargin = m;
          best = w;
        }
      }
    }
    return best ? { item: best, margin: bestMargin } : null;
  }, [summary.wins]);

  const pctDelta = summary.winOak3pPct - summary.lossOak3pPct;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <section className="summary-strip" style={{ marginBottom: 0 }} aria-label="Power conference wins summary">
        <div className="summary-cell">
          <div className="summary-label">Power Conference Wins</div>
          <div className="summary-value">
            <span className="mono" style={{ color: 'var(--accent-gold)' }}>
              {summary.wins.length}
            </span>
            <span className="badge win">{summary.conferencesBeaten}/6 Leagues</span>
          </div>
          <div className="summary-sub">
            <span className="mono">
              {summary.wins.length}–{summary.lossesCount}
            </span>{' '}
            all-time vs. Power Conferences ({summary.winPct.toFixed(1)}%)
          </div>
        </div>

        <div className="summary-cell">
          <div className="summary-label">Win Location Split</div>
          <div className="summary-value">
            <span className="mono" style={{ color: 'var(--accent-green)' }}>
              {summary.awayWins + summary.neutralWins}
            </span>
            <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
              Away / Neutral
            </span>
          </div>
          <div className="summary-sub">
            <span className="mono">{summary.awayWins}</span> Away ·{' '}
            <span className="mono">{summary.neutralWins}</span> Neutral ·{' '}
            <span className="mono">{summary.homeWins}</span> Home (O&apos;rena)
          </div>
        </div>

        <div className="summary-cell">
          <div className="summary-label">Oakland 3PT in Power Wins</div>
          <div className="summary-value">
            <span className="mono" style={{ color: 'var(--accent-gold)' }}>
              {summary.winOak3pPct.toFixed(1)}%
            </span>
            {pctDelta > 0 && <span className="badge win">+{pctDelta.toFixed(1)}%</span>}
          </div>
          <div className="summary-sub">
            <span className="mono">
              {summary.winOak3pm}–{summary.winOak3pa}
            </span>{' '}
            (<span className="mono">{summary.winOak3pmPerGame.toFixed(1)}</span>/g) vs.{' '}
            <span className="mono">{summary.lossOak3pPct.toFixed(1)}%</span> in losses
          </div>
        </div>

        <div
          className="summary-cell"
          style={{ cursor: maxWin3pmGames[0] ? 'pointer' : undefined }}
          onClick={() => maxWin3pmGames[0] && onSelectGame(maxWin3pmGames[0].game)}
        >
          <div className="summary-label">Signature Power Win Highs</div>
          <div className="summary-value">
            <span className="mono" style={{ color: 'var(--accent-gold)' }}>
              {maxWin3pm} 3PM
            </span>
            {largestMarginWin && (
              <span className="badge gold">+{largestMarginWin.margin} margin</span>
            )}
          </div>
          <div className="summary-sub">
            {maxWin3pmGames.map((x) => `${x.game.opponent} (${x.game.gameDate.slice(0, 4)})`).join(' & ')}
            {largestMarginWin
              ? ` · Largest win: ${largestMarginWin.item.game.opponent} (${largestMarginWin.item.game.oaklandScore}–${largestMarginWin.item.game.opponentScore})`
              : ''}
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Trophy size={15} style={{ color: 'var(--accent-gold)' }} />
              Record by Power Conference
            </h3>
            <p className="panel-desc">
              Classified by each opponent&apos;s conference at the time the game was played · Click any league to filter the log below
            </p>
          </div>
          {confFilter !== 'All' && (
            <button
              type="button"
              className="btn"
              style={{ fontSize: 12, padding: '5px 10px' }}
              onClick={() => setConfFilter('All')}
            >
              Show All Leagues
            </button>
          )}
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Conference</th>
                <th className="num">Wins</th>
                <th className="num">All-Time W–L</th>
                <th className="num">OU 3PT (Wins)</th>
                <th className="num">OU 3P% (All)</th>
                <th>Programs Beaten</th>
              </tr>
            </thead>
            <tbody>
              {summary.byConference.map((c) => {
                const isSelected = confFilter === c.bucket;
                return (
                  <tr
                    key={c.bucket}
                    className="clickable"
                    onClick={() => setConfFilter(isSelected ? 'All' : c.bucket)}
                    style={
                      isSelected
                        ? { background: 'rgba(181, 152, 90, 0.14)' }
                        : undefined
                    }
                  >
                    <td style={{ fontWeight: 800 }}>
                      {c.bucket}
                      {isSelected && (
                        <span className="badge gold" style={{ marginLeft: 8, fontSize: 10 }}>
                          Filtered
                        </span>
                      )}
                    </td>
                    <td className="num mono" style={{ fontWeight: 800, color: 'var(--accent-green)' }}>
                      {c.wins}
                    </td>
                    <td className="num mono">
                      {c.wins}–{c.losses}{' '}
                      <span style={{ color: 'var(--ink-muted)', fontSize: 11.5 }}>
                        ({c.winPct.toFixed(1)}%)
                      </span>
                    </td>
                    <td className="num mono">
                      {c.wins > 0 ? (
                        <>
                          <strong>{c.winOak3pmPerGame.toFixed(1)}</strong>/g{' '}
                          <span style={{ color: 'var(--ink-muted)', fontSize: 11.5 }}>
                            ({c.winOak3pPct.toFixed(1)}%)
                          </span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="num mono">{c.oak3pPct.toFixed(1)}%</td>
                    <td style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                      {c.teamsBeaten.length > 0 ? c.teamsBeaten.join(', ') : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 className="panel-title">
              {mode === 'wins'
                ? `All-Time Power Conference Wins (${rows.length})`
                : `All Power Conference Games (${rows.length})`}
            </h3>
            <p className="panel-desc">
              Click any game row to open its full box score, shot timeline, and archival clippings
            </p>
          </div>

          <div className="segmented" role="tablist" aria-label="Power conference game scope">
            <button
              type="button"
              className={`segmented-btn ${mode === 'wins' ? 'active' : ''}`}
              onClick={() => setMode('wins')}
            >
              Wins Only ({summary.wins.length})
            </button>
            <button
              type="button"
              className={`segmented-btn ${mode === 'all' ? 'active' : ''}`}
              onClick={() => setMode('all')}
            >
              All Games ({summary.allGames.length})
            </button>
          </div>
        </div>

        <div className="toolbar" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div className="toolbar-group" style={{ flexWrap: 'wrap', gap: 8 }}>
            <div className="search-wrap">
              <Search size={14} className="search-icon" />
              <input
                type="search"
                className="search-input"
                placeholder="Search school, player, season..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="filter-pills">
              <button
                type="button"
                className={`pill-btn ${confFilter === 'All' ? 'active' : ''}`}
                onClick={() => setConfFilter('All')}
              >
                All
              </button>
              {summary.byConference.map((c) => (
                <button
                  key={c.bucket}
                  type="button"
                  className={`pill-btn ${confFilter === c.bucket ? 'active' : ''}`}
                  onClick={() => setConfFilter(c.bucket)}
                >
                  {c.bucket} ({mode === 'wins' ? c.wins : c.games})
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                {renderSortHeader('Date', 'date')}
                {renderSortHeader('Opponent', 'opponent')}
                {renderSortHeader('Conf.', 'conference')}
                <th>Site</th>
                {renderSortHeader('Score', 'margin')}
                {renderSortHeader('OU 3PT', 'oak3pm', true)}
                {renderSortHeader('3P%', 'oak3pPct', true)}
                <th className="num">Opp 3PT</th>
                <th>Top OU 3PT Shooter</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: 24, color: 'var(--ink-muted)' }}>
                    No Power Conference games match the current filter.
                  </td>
                </tr>
              ) : (
                rows.map((item) => {
                  const g = item.game;
                  const oakPct =
                    g.oakland3pPct !== null
                      ? g.oakland3pPct * 100
                      : g.oakland3pm !== null && g.oakland3pa
                      ? (g.oakland3pm / g.oakland3pa) * 100
                      : null;
                  const margin =
                    g.oaklandScore !== null && g.opponentScore !== null
                      ? g.oaklandScore - g.opponentScore
                      : null;

                  return (
                    <tr
                      key={`${g.gameDate}-${g.gameId}`}
                      className="clickable"
                      onClick={() => onSelectGame(g)}
                    >
                      <td>
                        <div className="mono" style={{ fontWeight: 600 }}>
                          {g.gameDate}
                        </div>
                        <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                          {g.season}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          {g.opponentRank !== null && (
                            <span className="rank-pill">#{g.opponentRank}</span>
                          )}
                          <span>{g.opponent}</span>
                          {item.contextTag && (
                            <span className="badge gold" style={{ fontSize: 10.5 }}>
                              {item.contextTag}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className="badge neutral" style={{ fontSize: 11, fontWeight: 700 }}>
                          {item.conference}
                        </span>
                      </td>
                      <td style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                        {g.location}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {g.result && (
                          <span
                            className={`badge ${g.result === 'W' ? 'win' : 'loss'}`}
                            style={{ marginRight: 6 }}
                          >
                            {g.result}
                          </span>
                        )}
                        <span className="mono" style={{ fontWeight: 700 }}>
                          {formatScore(g.oaklandScore, g.opponentScore)}
                        </span>
                        {mode === 'wins' && margin !== null && margin > 0 && (
                          <span
                            className="mono"
                            style={{ fontSize: 11, color: 'var(--ink-muted)', marginLeft: 5 }}
                          >
                            (+{margin})
                          </span>
                        )}
                      </td>
                      <td className="num mono" style={{ fontWeight: 800, color: 'var(--accent-gold)' }}>
                        {g.oakland3pm !== null && g.oakland3pa !== null
                          ? `${g.oakland3pm}–${g.oakland3pa}`
                          : '—'}
                      </td>
                      <td className="num mono">
                        {oakPct !== null ? `${oakPct.toFixed(1)}%` : '—'}
                      </td>
                      <td className="num mono" style={{ color: 'var(--ink-secondary)' }}>
                        {g.opponent3pm !== null && g.opponent3pa !== null
                          ? `${g.opponent3pm}–${g.opponent3pa}`
                          : '—'}
                      </td>
                      <td style={{ fontSize: 12.5 }}>
                        {item.topShooters.length > 0 ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 8px' }}>
                            {item.topShooters.map((s) => (
                              <button
                                key={s.player}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectPlayer(s.player);
                                }}
                                style={{
                                  border: 'none',
                                  background: 'transparent',
                                  padding: 0,
                                  color: 'var(--ink-primary)',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  textAlign: 'left',
                                  fontSize: 12.5,
                                }}
                              >
                                <span style={{ textDecoration: 'underline', textDecorationColor: 'var(--border)' }}>
                                  {s.player}
                                </span>{' '}
                                <span className="mono" style={{ color: 'var(--accent-gold)', fontWeight: 700 }}>
                                  ({s.made}–{s.attempts})
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span style={{ color: 'var(--ink-muted)' }}>—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div
          style={{
            padding: '10px 16px',
            borderTop: '1px solid var(--border-subtle)',
            fontSize: 11.5,
            color: 'var(--ink-muted)',
          }}
        >
          Conference membership reflects the league each opponent competed in during that season (ACC, Big Ten, Big 12,
          SEC, Pac-10/Pac-12, and Big East). For example, Oakland&apos;s 2011–12 road win at Houston (76–74) came when
          Houston was in Conference USA and is not counted as a Big 12 win.
        </div>
      </section>
    </div>
  );
}
