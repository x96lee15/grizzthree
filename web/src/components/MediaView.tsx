import { ExternalLink, Film, Newspaper, Play, Search, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatScore } from '../analytics';
import type { GameRecord, HistoricalRecordBookPayload, RecordBookGame } from '../types';

export function recordBookGameHasMedia(g: RecordBookGame): boolean {
  return Boolean(
    g.highlight ||
      g.boxscoreUrl ||
      g.boxscoreImage ||
      g.sourceLabel ||
      g.sourceUrl ||
      (g.articles && g.articles.length > 0) ||
      (g.boxscorePlayers && g.boxscorePlayers.length > 0),
  );
}

export function recordBookGameToSyntheticRecord(season: string, g: RecordBookGame): GameRecord {
  const first3Shot = g.highlight?.verifiedShots?.find((s) => s.isFirst3pt) ?? null;
  let first3ElapsedSec: number | null = null;
  if (first3Shot?.period === 1 && first3Shot.clock) {
    const m = first3Shot.clock.match(/(\d+):(\d{2})/);
    if (m) {
      first3ElapsedSec = Math.max(0, 1200 - (Number(m[1]) * 60 + Number(m[2])));
    }
  }
  const boxUrl = g.boxscoreUrl ?? g.sourceUrl ?? null;
  const derivedSourceLabel =
    g.sourceLabel ??
    (g.sourceUrl && /newspapers\.com/i.test(g.sourceUrl) ? 'Newspaper Clipping (Newspapers.com)' : null);
  return {
    season,
    gameDate: g.gameDate,
    gameId: `rb_${g.gameDate}`,
    location: g.location,
    opponent: g.opponent,
    opponentRank: g.opponentRank ?? null,
    result: g.result,
    oaklandScore: g.oaklandScore,
    opponentScore: g.opponentScore,
    oakland3pm: null,
    oakland3pa: null,
    oakland3pPct: null,
    opponent3pm: null,
    opponent3pa: null,
    first3ptPlayer: first3Shot?.player ?? null,
    first3ptPeriod: first3Shot?.period != null ? String(first3Shot.period) : null,
    first3ptClock: first3Shot ? first3Shot.exactClock || first3Shot.clock : null,
    first3ptElapsedSec: first3ElapsedSec,
    opponentFirst3ptPlayer: null,
    opponentFirst3ptPeriod: null,
    opponentFirst3ptClock: null,
    maxConsecutive3pm: null,
    maxConsecutive3pmWindow: null,
    maxConsecutive3pMiss: null,
    maxConsecutive3pMissWindow: null,
    pbpAvailable: false,
    boxscoreUrl: boxUrl,
    boxscoreImage: g.boxscoreImage ?? null,
    sourceLabel: derivedSourceLabel,
    notes: g.notes ?? g.note ?? null,
    articles: g.articles,
    boxscorePlayers: g.boxscorePlayers,
    highlight: g.highlight ?? null,
    threePtEvents: [],
  };
}

export function mergeHighlightedRecordBookGames(
  games: GameRecord[],
  historicalRecordBook?: HistoricalRecordBookPayload,
): GameRecord[] {
  if (!historicalRecordBook?.seasons?.length) return games;
  const seenDates = new Set(games.map((g) => g.gameDate));
  const extras: GameRecord[] = [];
  for (const s of historicalRecordBook.seasons) {
    for (const rbg of s.games) {
      if (!recordBookGameHasMedia(rbg) || !rbg.gameDate || seenDates.has(rbg.gameDate)) continue;
      extras.push(recordBookGameToSyntheticRecord(s.season, rbg));
      seenDates.add(rbg.gameDate);
    }
  }
  return extras.length > 0 ? [...games, ...extras] : games;
}

export function hasVideoMedia(g: GameRecord): boolean {
  return Boolean(g.highlight?.youtubeId || g.highlight?.videoUrl);
}

export function hasBoxscoreScan(g: GameRecord): boolean {
  return Boolean(
    g.boxscoreImage ||
      g.sourceLabel ||
      (g.boxscoreUrl && /newspapers\.com/i.test(g.boxscoreUrl)) ||
      (g.articles && g.articles.length > 0),
  );
}

export function hasAnyMedia(g: GameRecord): boolean {
  return hasVideoMedia(g) || hasBoxscoreScan(g);
}

type MediaFilter = 'all' | 'video' | 'scans';

interface MediaViewProps {
  games: GameRecord[];
  historicalRecordBook?: HistoricalRecordBookPayload;
  onSelectGame: (game: GameRecord) => void;
}

export function MediaView({ games, historicalRecordBook, onSelectGame }: MediaViewProps) {
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>('all');
  const [seasonFilter, setSeasonFilter] = useState<string>('All');
  const [search, setSearch] = useState('');

  const mediaGames = useMemo(() => {
    const out: GameRecord[] = games.filter(hasAnyMedia);
    const seenDates = new Set(out.map((g) => g.gameDate));
    for (const s of historicalRecordBook?.seasons ?? []) {
      for (const rbg of s.games) {
        if (!recordBookGameHasMedia(rbg) || !rbg.gameDate || seenDates.has(rbg.gameDate)) continue;
        const synth = recordBookGameToSyntheticRecord(s.season, rbg);
        if (hasAnyMedia(synth)) {
          out.push(synth);
          seenDates.add(rbg.gameDate);
        }
      }
    }
    return out.sort((a, b) => b.gameDate.localeCompare(a.gameDate));
  }, [games, historicalRecordBook]);

  const videoGames = useMemo(() => mediaGames.filter(hasVideoMedia), [mediaGames]);
  const scanGames = useMemo(() => mediaGames.filter(hasBoxscoreScan), [mediaGames]);
  const oldestFullBoxscore = useMemo(() => {
    const fullBoxes = scanGames.filter(
      (g) => g.oakland3pm !== null || (g.boxscorePlayers && g.boxscorePlayers.length > 0),
    );
    return fullBoxes[fullBoxes.length - 1] ?? scanGames[scanGames.length - 1] ?? null;
  }, [scanGames]);

  const mediaSeasons = useMemo(
    () => [...new Set(mediaGames.map((g) => g.season))].sort((a, b) => b.localeCompare(a)),
    [mediaGames],
  );

  const uniqueSourcesCount = useMemo(() => {
    const s = new Set<string>();
    for (const g of scanGames) {
      const label = (g.sourceLabel ?? '').replace(/\s*\(Newspapers\.com\)\s*/i, '').trim();
      if (label) s.add(label);
    }
    return s.size;
  }, [scanGames]);

  const filteredGames = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mediaGames.filter((g) => {
      if (mediaFilter === 'video' && !hasVideoMedia(g)) return false;
      if (mediaFilter === 'scans' && !hasBoxscoreScan(g)) return false;
      if (seasonFilter !== 'All' && g.season !== seasonFilter) return false;
      if (!q) return true;
      return (
        g.opponent.toLowerCase().includes(q) ||
        g.gameDate.includes(q) ||
        g.season.includes(q) ||
        (g.sourceLabel?.toLowerCase().includes(q) ?? false) ||
        (g.notes?.toLowerCase().includes(q) ?? false) ||
        (g.highlight?.title?.toLowerCase().includes(q) ?? false) ||
        (g.boxscorePlayer3pt?.some((p) => p.player.toLowerCase().includes(q)) ?? false) ||
        (g.boxscorePlayers?.some((p) => p.player.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [mediaGames, mediaFilter, seasonFilter, search]);

  return (
    <div className="panel-stack">
      <section className="summary-strip" style={{ marginBottom: 0 }}>
        <div className="summary-cell">
          <div className="summary-label">Games with Media</div>
          <div className="summary-value">
            <span className="mono">{mediaGames.length}</span>
            <span className="badge gold">Verified Archive</span>
          </div>
          <div className="summary-sub">
            Spanning <span className="mono">{mediaSeasons.length}</span> seasons (
            {mediaSeasons[mediaSeasons.length - 1] ?? '—'}–{mediaSeasons[0] ?? '—'})
          </div>
        </div>

        <div className="summary-cell">
          <div className="summary-label">YouTube Video Highlights</div>
          <div className="summary-value">
            <span className="mono" style={{ color: 'var(--accent-gold)' }}>
              {videoGames.length}
            </span>
          </div>
          <div className="summary-sub">Curated classic clips &amp; iconic 3-point moments</div>
        </div>

        <div className="summary-cell">
          <div className="summary-label">Archival Box Score Scans</div>
          <div className="summary-value">
            <span className="mono">{scanGames.length}</span>
          </div>
          <div className="summary-sub">
            Transcribed from <span className="mono">{uniqueSourcesCount}</span> newspapers &amp; archives
          </div>
        </div>

        <div className="summary-cell">
          <div className="summary-label">Oldest Box Score Scan</div>
          <div className="summary-value">
            <span className="mono">{oldestFullBoxscore?.gameDate ?? '—'}</span>
          </div>
          <div className="summary-sub">
            {oldestFullBoxscore
              ? `vs. ${oldestFullBoxscore.opponent} (${oldestFullBoxscore.season})`
              : 'No scans yet'}
          </div>
        </div>
      </section>

      {videoGames.length > 0 && mediaFilter !== 'scans' && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <Film size={15} style={{ color: 'var(--accent-gold)' }} />
                Featured YouTube Highlights ({videoGames.length})
              </h2>
              <p className="panel-desc">
                Click any card to open the game dossier with an embedded video player and box score
              </p>
            </div>
          </div>
          <div
            className="panel-body"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
              gap: 14,
            }}
          >
            {videoGames.map((g) => {
              const hl = g.highlight!;
              return (
                <div
                  key={`${g.gameDate}-${g.gameId}`}
                  style={{
                    background: 'linear-gradient(135deg, hsl(220 18% 10%) 0%, hsl(220 15% 16%) 100%)',
                    color: '#fff',
                    border: '1px solid hsl(43 45% 42% / 0.5)',
                    borderRadius: 12,
                    overflow: 'hidden',
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  {hl.youtubeId && (
                    <button
                      type="button"
                      onClick={() => onSelectGame(g)}
                      aria-label={`Open highlight dossier for ${hl.title}`}
                      style={{
                        position: 'relative',
                        width: '100%',
                        paddingTop: '52%',
                        border: 0,
                        background: '#000',
                        cursor: 'pointer',
                        overflow: 'hidden',
                      }}
                    >
                      <img
                        src={`https://i.ytimg.com/vi/${hl.youtubeId}/hqdefault.jpg`}
                        alt={hl.videoTitle || hl.title}
                        style={{
                          position: 'absolute',
                          inset: 0,
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          opacity: 0.84,
                        }}
                      />
                      <span
                        style={{
                          position: 'absolute',
                          inset: 0,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <span
                          style={{
                            width: 48,
                            height: 48,
                            borderRadius: '50%',
                            background: 'hsl(43 65% 54%)',
                            color: '#101214',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 6px 20px rgba(0,0,0,0.45)',
                          }}
                        >
                          <Play size={20} fill="currentColor" style={{ marginLeft: 2 }} />
                        </span>
                      </span>
                    </button>
                  )}

                  <div style={{ padding: '13px 15px', display: 'flex', flexDirection: 'column', gap: 7, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 10.5,
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          letterSpacing: '0.06em',
                          color: 'hsl(43 75% 74%)',
                        }}
                      >
                        <Sparkles size={11} /> {hl.badge || 'Classic Highlight'}
                      </span>
                      <span className="mono" style={{ fontSize: 11.5, color: 'hsl(220 12% 72%)' }}>
                        {g.gameDate} · {g.season}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectGame(g)}
                      style={{
                        border: 0,
                        background: 'transparent',
                        padding: 0,
                        textAlign: 'left',
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: 15,
                        cursor: 'pointer',
                        lineHeight: 1.3,
                      }}
                    >
                      {hl.title}
                    </button>

                    <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: 'hsl(220 12% 78%)', flex: 1 }}>
                      {hl.summary}
                    </p>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        marginTop: 4,
                        paddingTop: 9,
                        borderTop: '1px solid rgba(255,255,255,0.1)',
                        fontSize: 12,
                      }}
                    >
                      <span className="mono" style={{ color: 'hsl(220 12% 84%)' }}>
                        {g.result} {formatScore(g.oaklandScore, g.opponentScore)} vs. {g.opponent}
                        {g.oakland3pm !== null ? ` · ${g.oakland3pm}–${g.oakland3pa ?? '?'} 3PT` : ''}
                      </span>
                      {hl.videoUrl && (
                        <a
                          href={hl.videoUrl}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            color: 'hsl(43 75% 74%)',
                            fontWeight: 700,
                            textDecoration: 'none',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <ExternalLink size={12} /> YouTube
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Newspaper size={15} style={{ color: 'var(--accent-gold)' }} />
              Media &amp; Archival Box Score Library
            </h2>
            <p className="panel-desc">
              Every game with a linked newspaper box score scan or YouTube highlight · Click any row for full game box
              score
            </p>
          </div>

          <div className="segmented" role="tablist" aria-label="Filter by media type">
            <button
              type="button"
              className={`segmented-btn ${mediaFilter === 'all' ? 'active' : ''}`}
              onClick={() => setMediaFilter('all')}
            >
              All ({mediaGames.length})
            </button>
            <button
              type="button"
              className={`segmented-btn ${mediaFilter === 'video' ? 'active' : ''}`}
              onClick={() => setMediaFilter('video')}
            >
              YouTube ({videoGames.length})
            </button>
            <button
              type="button"
              className={`segmented-btn ${mediaFilter === 'scans' ? 'active' : ''}`}
              onClick={() => setMediaFilter('scans')}
            >
              Box Score Scans ({scanGames.length})
            </button>
          </div>
        </div>

        <div className="toolbar">
          <div className="toolbar-group">
            <div className="search-wrap">
              <Search size={14} className="search-icon" />
              <input
                type="search"
                className="search-input"
                placeholder="Search opponent, paper, player, date..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <select
              className="select-input"
              aria-label="Filter media games by season"
              value={seasonFilter}
              onChange={(e) => setSeasonFilter(e.target.value)}
            >
              <option value="All">All Seasons ({mediaSeasons.length})</option>
              {mediaSeasons.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
            Showing <strong className="mono">{filteredGames.length}</strong>{' '}
            {filteredGames.length === 1 ? 'game' : 'games'}
          </span>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Season</th>
                <th>Opponent</th>
                <th>Result</th>
                <th className="num">OU 3PT</th>
                <th>Media / Source</th>
                <th className="num">Link</th>
              </tr>
            </thead>
            <tbody>
              {filteredGames.map((g) => {
                const isVideo = hasVideoMedia(g);
                const isScan = hasBoxscoreScan(g);
                const scanHref = g.boxscoreImage
                  ? `${import.meta.env.BASE_URL}${g.boxscoreImage}`
                  : g.boxscoreUrl && /newspapers\.com/i.test(g.boxscoreUrl)
                    ? g.boxscoreUrl
                    : null;
                const cleanSource = (g.sourceLabel ?? '')
                  .replace(/\s*\(Newspapers\.com\)\s*/i, '')
                  .trim();

                return (
                  <tr
                    key={`${g.gameDate}-${g.gameId}`}
                    className="clickable"
                    onClick={() => onSelectGame(g)}
                  >
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {g.gameDate}
                    </td>
                    <td className="mono" style={{ color: 'var(--ink-secondary)' }}>
                      {g.season}
                    </td>
                    <td>
                      <span className="loc-tag" style={{ marginRight: 6 }}>
                        {g.location}
                      </span>
                      {g.opponentRank !== null && <span className="rank-pill">#{g.opponentRank}</span>}
                      <strong>{g.opponent}</strong>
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
                      {g.oakland3pm !== null ? (
                        `${g.oakland3pm}${g.oakland3pa !== null ? `–${g.oakland3pa}` : ' made'}`
                      ) : Number(g.season.slice(0, 4)) < 1986 ? (
                        <span className="badge neutral" style={{ fontSize: 10.5 }}>
                          Pre-3PT
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {isVideo && (
                          <span
                            className="badge gold"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 }}
                          >
                            <Play size={10} fill="currentColor" /> YouTube
                          </span>
                        )}
                        {isScan && (
                          <span
                            className="badge neutral"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 }}
                          >
                            <Newspaper size={10} /> {cleanSource || 'Box Score Scan'}
                          </span>
                        )}
                        {g.articles && g.articles.length > 0 && (
                          <span
                            className="badge gold"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10.5 }}
                          >
                            +{g.articles.length} {g.articles.length === 1 ? 'article' : 'articles'}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="num">
                      <div
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {g.highlight?.videoUrl && (
                          <a
                            href={g.highlight.videoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="btn"
                            style={{ fontSize: 11.5, padding: '3px 8px' }}
                            title="Watch highlight video on YouTube"
                          >
                            <Play size={11} /> Video
                          </a>
                        )}
                        {scanHref && (
                          <a
                            href={scanHref}
                            target="_blank"
                            rel="noreferrer"
                            className="btn"
                            style={{ fontSize: 11.5, padding: '3px 8px' }}
                            title={g.sourceLabel ? `Open archival clipping (${g.sourceLabel})` : 'Open box score scan'}
                          >
                            <ExternalLink size={11} /> Clipping
                          </a>
                        )}
                        {g.articles &&
                          g.articles.map((art, aIdx) => (
                            <a
                              key={`${art.url}-${aIdx}`}
                              href={art.url}
                              target="_blank"
                              rel="noreferrer"
                              className="btn"
                              style={{ fontSize: 11.5, padding: '3px 8px' }}
                              title={art.label}
                            >
                              <Newspaper size={11} />{' '}
                              {g.articles!.length > 1 ? `Article ${aIdx + 1}` : 'Article'}
                            </a>
                          ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredGames.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-muted)' }}>
                    No media games match the current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
