import { Check, Crosshair, ExternalLink, Link2, Newspaper, Play, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  buildRosterLookup,
  canonicalPlayerKey,
  formatElapsed,
  formatPeriodLabel,
  formatPeriodShort,
  formatRosterMeta,
  formatScore,
} from '../analytics';
import type { CurrentRosterPayload, GameRecord } from '../types';
import { CourtShotChart } from './CourtShotChart';
import { GameShotTimeline } from './GameShotTimeline';

interface GameDossierDrawerProps {
  game: GameRecord | null;
  currentRoster?: CurrentRosterPayload;
  onClose: () => void;
  onSelectPlayer: (player: string) => void;
}

export function GameDossierDrawer({ game, currentRoster, onClose, onSelectPlayer }: GameDossierDrawerProps) {
  const [shotFilter, setShotFilter] = useState<'oakland' | 'all' | 'made'>('oakland');
  const [copied, setCopied] = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const rosterLookup = useMemo(() => buildRosterLookup(currentRoster), [currentRoster]);

  useEffect(() => {
    setCopied(false);
    setVideoPlaying(false);
  }, [game?.gameDate, game?.gameId]);

  const handleCopyLink = async () => {
    if (!game || typeof window === 'undefined') return;
    const sp = new URLSearchParams({ game: game.gameDate });
    const shareUrl = `${window.location.origin}/?${sp.toString()}`;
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

  useEffect(() => {
    if (!game) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, onClose]);

  if (!game) return null;

  const isPre3pt = Number(game.season.slice(0, 4)) < 1986;

  const opp3Pct =
    game.opponent3pm !== null && game.opponent3pa
      ? `${((game.opponent3pm / game.opponent3pa) * 100).toFixed(1)}%`
      : '—';

  const events = game.threePtEvents.filter((ev) => {
    if (shotFilter === 'oakland') return ev.side === 'oakland';
    if (shotFilter === 'made') return ev.made;
    return true;
  });

  // Track Oakland's first made 3PT index to highlight it
  const firstOakMadeIdx = events.findIndex((e) => e.side === 'oakland' && e.made);

  return (
    <div className="drawer-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <aside className="drawer-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {game.result && (
                <span className={`badge ${game.result === 'W' ? 'win' : 'loss'}`}>{game.result}</span>
              )}
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, letterSpacing: '-0.025em' }}>
                Oakland {game.location === 'Away' ? 'at' : 'vs.'}{' '}
                {game.opponentRank !== null ? `#${game.opponentRank} ` : ''}
                {game.opponent}
              </h2>
            </div>
            <div style={{ marginTop: 6, fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              <span className="mono">{game.gameDate}</span> · Season{' '}
              <span className="mono">{game.season}</span> · {game.location} · Final{' '}
              <strong className="mono">{formatScore(game.oaklandScore, game.opponentScore)}</strong>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn"
              onClick={handleCopyLink}
              title="Copy direct shareable link to this game dossier"
              style={
                copied
                  ? { borderColor: 'var(--accent-green)', color: 'var(--accent-green)', background: 'var(--accent-green-soft)' }
                  : undefined
              }
            >
              {copied ? <Check size={13} /> : <Link2 size={13} />}
              {copied ? 'Copied!' : 'Copy Link'}
            </button>
            {game.boxscoreImage && (
              <a
                href={`${import.meta.env.BASE_URL}${game.boxscoreImage}`}
                target="_blank"
                rel="noreferrer"
                className="btn"
                title={game.sourceLabel ? `Open archival box score (${game.sourceLabel})` : 'Open archival box score clipping'}
              >
                <ExternalLink size={13} /> Box Score Clipping
              </a>
            )}
            {game.boxscoreUrl && (
              <a
                href={game.boxscoreUrl}
                target="_blank"
                rel="noreferrer"
                className="btn"
                title="Open official box score"
              >
                <ExternalLink size={13} /> Box Score
              </a>
            )}
            <button type="button" className="btn" onClick={onClose} aria-label="Close drawer">
              <X size={15} /> Close
            </button>
          </div>
        </div>

        <div className="drawer-body">
          {game.highlight && (
            <section
              aria-label="Iconic Moment Highlight"
              style={{
                background: 'linear-gradient(135deg, hsl(220 18% 10%) 0%, hsl(220 15% 15%) 100%)',
                color: '#fff',
                border: '1px solid hsl(43 45% 42% / 0.55)',
                borderRadius: 12,
                padding: '15px 16px',
                marginBottom: 14,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: 10.5,
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    letterSpacing: '0.07em',
                    padding: '3px 8px',
                    borderRadius: 999,
                    background: 'hsl(43 58% 52% / 0.2)',
                    border: '1px solid hsl(43 58% 55% / 0.45)',
                    color: 'hsl(43 75% 74%)',
                  }}
                >
                  <Sparkles size={11} />
                  {game.highlight.badge || 'Iconic Moment'}
                </span>
                {game.highlight.videoUrl && (
                  <a
                    href={game.highlight.videoUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: 12,
                      fontWeight: 700,
                      color: 'hsl(43 75% 74%)',
                      textDecoration: 'none',
                    }}
                  >
                    <ExternalLink size={12} /> Watch on YouTube
                  </a>
                )}
              </div>

              <h3 style={{ margin: '9px 0 6px', fontSize: 16, fontWeight: 800, letterSpacing: '-0.015em', color: '#fff' }}>
                {game.highlight.title}
              </h3>
              <p style={{ margin: '0 0 12px', fontSize: 12.5, lineHeight: 1.55, color: 'hsl(220 12% 82%)' }}>
                {game.highlight.summary}
              </p>

              {game.highlight.youtubeId && (
                <div
                  style={{
                    position: 'relative',
                    width: '100%',
                    paddingTop: '56.25%',
                    borderRadius: 10,
                    overflow: 'hidden',
                    background: '#000',
                    border: '1px solid rgba(255,255,255,0.14)',
                  }}
                >
                  {videoPlaying ? (
                    <iframe
                      src={`https://www.youtube-nocookie.com/embed/${game.highlight.youtubeId}?autoplay=1&rel=0`}
                      title={game.highlight.videoTitle || game.highlight.title}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                      style={{
                        position: 'absolute',
                        inset: 0,
                        width: '100%',
                        height: '100%',
                        border: 0,
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setVideoPlaying(true)}
                      aria-label={`Play highlight video: ${game.highlight.videoTitle || game.highlight.title}`}
                      style={{
                        position: 'absolute',
                        inset: 0,
                        width: '100%',
                        height: '100%',
                        padding: 0,
                        border: 0,
                        background: '#000',
                        cursor: 'pointer',
                      }}
                    >
                      <img
                        src={`https://i.ytimg.com/vi/${game.highlight.youtubeId}/hqdefault.jpg`}
                        alt={game.highlight.videoTitle || game.highlight.title}
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          opacity: 0.86,
                          display: 'block',
                        }}
                      />
                      <span
                        style={{
                          position: 'absolute',
                          inset: 0,
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 8,
                          background: 'radial-gradient(circle, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.52) 100%)',
                        }}
                      >
                        <span
                          style={{
                            width: 58,
                            height: 58,
                            borderRadius: '50%',
                            background: 'linear-gradient(135deg, #c7a958 0%, #9b7e34 100%)',
                            color: '#101214',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
                          }}
                        >
                          <Play size={26} fill="currentColor" style={{ marginLeft: 3 }} />
                        </span>
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 700,
                            color: '#fff',
                            background: 'rgba(16, 18, 20, 0.78)',
                            padding: '4px 10px',
                            borderRadius: 999,
                          }}
                        >
                          Play Highlight Clip{game.highlight.videoTitle ? ` · ${game.highlight.videoTitle}` : ''}
                        </span>
                      </span>
                    </button>
                  )}
                </div>
              )}

              {game.highlight.verifiedShots && game.highlight.verifiedShots.length > 0 && (
                <div style={{ marginTop: 11, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {game.highlight.verifiedShots.map((vs, idx) => (
                    <div
                      key={`${vs.player}-${vs.clock}-${idx}`}
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 12,
                        padding: '7px 10px',
                        borderRadius: 8,
                        background: 'rgba(255,255,255,0.06)',
                        border: '1px solid rgba(255,255,255,0.1)',
                      }}
                    >
                      <span
                        style={{
                          fontSize: 10.5,
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          letterSpacing: '0.05em',
                          color: 'hsl(145 65% 68%)',
                        }}
                      >
                        {vs.isFirst3pt
                          ? '1st 3PT of Game'
                          : vs.goAhead
                            ? 'Go-Ahead 3PT'
                            : vs.gameTying
                              ? 'Game-Tying 3PT'
                              : 'Verified 3PT'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectPlayer(vs.player)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          padding: 0,
                          color: 'hsl(43 78% 74%)',
                          fontWeight: 800,
                          cursor: 'pointer',
                          textDecoration: 'underline',
                          fontSize: 12.5,
                        }}
                      >
                        {vs.player}
                      </button>
                      <span className="mono" style={{ color: '#fff', fontWeight: 700 }}>
                        {vs.periodLabel} {vs.exactClock || vs.clock}
                      </span>
                      {vs.scoreBefore && vs.scoreAfter && (
                        <span className="mono" style={{ color: 'hsl(220 12% 78%)' }}>
                          ({vs.scoreBefore} → <strong style={{ color: '#fff' }}>{vs.scoreAfter}</strong>)
                        </span>
                      )}
                      {vs.source && (
                        <span style={{ fontSize: 11, color: 'hsl(220 10% 66%)', marginLeft: 'auto' }}>
                          {vs.source}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {isPre3pt ? (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h3 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <Newspaper size={15} style={{ color: 'var(--accent-gold)' }} />
                    Pre-3PT Era Archival Game ({game.season})
                  </h3>
                  <p className="panel-desc">
                    {game.sourceLabel ?? 'Official OU Record Book & Newspaper Archive'} · Played prior to the NCAA 3-point line (1986–87)
                  </p>
                </div>
                <span className="badge neutral">Pre-3PT</span>
              </div>
              {game.notes && (
                <div className="panel-body" style={{ fontSize: 13, lineHeight: 1.55, color: 'var(--ink-secondary)' }}>
                  {game.notes}
                </div>
              )}
            </section>
          ) : (
            <div className="dossier-cards">
              <div className="formula-box">
                <div className="formula-box-head">
                  <span className="formula-box-title">Oakland 3-Point Shooting</span>
                  <span className="badge gold">
                    {game.oakland3pPct !== null ? `${(game.oakland3pPct * 100).toFixed(1)}%` : '—'}
                  </span>
                </div>
                <div className="formula-big">
                  {game.oakland3pm ?? '—'}–{game.oakland3pa ?? '—'}
                </div>
                {game.pbpAvailable && (game.maxConsecutive3pm !== null || game.maxConsecutive3pMiss !== null) && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                    {game.maxConsecutive3pm !== null && (
                      <span className="badge win" title={game.maxConsecutive3pmWindow ?? undefined}>
                        Best Make Run: +{game.maxConsecutive3pm}
                      </span>
                    )}
                    {game.maxConsecutive3pMiss !== null && (
                      <span className="badge loss" title={game.maxConsecutive3pMissWindow ?? undefined}>
                        Worst Miss Run: -{game.maxConsecutive3pMiss}
                      </span>
                    )}
                  </div>
                )}
                <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                  {game.first3ptPlayer ? (
                    <>
                      1st 3PT:{' '}
                      <button
                        type="button"
                        onClick={() => onSelectPlayer(game.first3ptPlayer!)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          padding: 0,
                          color: 'var(--accent-gold)',
                          fontWeight: 700,
                          cursor: 'pointer',
                          textDecoration: 'underline',
                        }}
                      >
                        {game.first3ptPlayer}
                      </button>{' '}
                      {game.first3ptElapsedSec !== null && game.first3ptClock ? (
                        <>
                          ({formatPeriodLabel(game.first3ptPeriod)}, <span className="mono">{game.first3ptClock}</span> ·{' '}
                          <span className="mono">{formatElapsed(game.first3ptElapsedSec)}</span> elapsed
                          {!game.pbpAvailable ? ' · video verified' : ''})
                        </>
                      ) : (
                        '(sole Oakland 3PT scorer in box score · clock time unavailable)'
                      )}
                    </>
                  ) : (
                    'Play-by-play unavailable on source site (box score totals only).'
                  )}
                </div>
              </div>

              <div className="formula-box">
                <div className="formula-box-head">
                  <span className="formula-box-title">{game.opponent} 3-Point Shooting</span>
                  <span className="badge neutral">{opp3Pct}</span>
                </div>
                <div className="formula-big">
                  {game.opponent3pm ?? '—'}–{game.opponent3pa ?? '—'}
                </div>
                <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                  {game.opponentFirst3ptPlayer ? (
                    <>
                      1st 3PT: <strong>{game.opponentFirst3ptPlayer}</strong> (
                      {formatPeriodLabel(game.opponentFirst3ptPeriod)},{' '}
                      <span className="mono">{game.opponentFirst3ptClock}</span>)
                    </>
                  ) : (
                    'No opponent first 3-pointer play-by-play recorded.'
                  )}
                </div>
              </div>
            </div>
          )}

          {!game.pbpAvailable && game.boxscorePlayers && game.boxscorePlayers.length > 0 && !(game.boxscorePlayer3pt && game.boxscorePlayer3pt.length > 0) ? (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h3 className="panel-title">Oakland Archival Box Score</h3>
                  <p className="panel-desc">
                    Individual scoring totals transcribed from {game.sourceLabel ?? 'archival newspaper box score'}
                  </p>
                </div>
              </div>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Player</th>
                      <th className="num">FG</th>
                      <th className="num">FT</th>
                      <th className="num">PTS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...game.boxscorePlayers]
                      .sort((a, b) => (b.pts ?? -1) - (a.pts ?? -1) || (b.fgm ?? -1) - (a.fgm ?? -1) || a.player.localeCompare(b.player))
                      .map((pl) => (
                        <tr key={pl.player}>
                          <td style={{ fontWeight: 700 }}>{pl.player}</td>
                          <td className="num mono">
                            {pl.fgm !== undefined ? (pl.fga !== undefined ? `${pl.fgm}–${pl.fga}` : pl.fgm) : '—'}
                          </td>
                          <td className="num mono">
                            {pl.ftm !== undefined ? (pl.fta !== undefined ? `${pl.ftm}–${pl.fta}` : pl.ftm) : '—'}
                          </td>
                          <td className="num mono" style={{ fontWeight: 700 }}>
                            {pl.pts ?? '—'}
                          </td>
                        </tr>
                      ))}
                    <tr style={{ fontWeight: 800, background: 'var(--bg-subtle)' }}>
                      <td>Totals</td>
                      <td className="num mono">
                        {game.boxscorePlayers.every((p) => p.fgm !== undefined)
                          ? game.boxscorePlayers.every((p) => p.fga !== undefined)
                            ? `${game.boxscorePlayers.reduce((s, p) => s + (p.fgm ?? 0), 0)}–${game.boxscorePlayers.reduce((s, p) => s + (p.fga ?? 0), 0)}`
                            : game.boxscorePlayers.reduce((s, p) => s + (p.fgm ?? 0), 0)
                          : '—'}
                      </td>
                      <td className="num mono">
                        {game.boxscorePlayers.every((p) => p.ftm !== undefined)
                          ? game.boxscorePlayers.every((p) => p.fta !== undefined)
                            ? `${game.boxscorePlayers.reduce((s, p) => s + (p.ftm ?? 0), 0)}–${game.boxscorePlayers.reduce((s, p) => s + (p.fta ?? 0), 0)}`
                            : game.boxscorePlayers.reduce((s, p) => s + (p.ftm ?? 0), 0)
                          : '—'}
                      </td>
                      <td className="num mono">
                        {game.boxscorePlayers.every((p) => p.pts !== undefined)
                          ? game.boxscorePlayers.reduce((s, p) => s + (p.pts ?? 0), 0)
                          : game.oaklandScore ?? '—'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          ) : isPre3pt ? null : !game.pbpAvailable && game.boxscorePlayer3pt && game.boxscorePlayer3pt.length > 0 ? (
            <>
              <section className="panel">
                <div className="panel-header">
                  <div>
                    <h3 className="panel-title">Oakland Player 3-Point Box Score</h3>
                    <p className="panel-desc">
                      Play-by-play timing unavailable for this historical game · Individual 3PT totals from{' '}
                      {game.sourceLabel ?? 'ESPN box score'}
                    </p>
                  </div>
                </div>
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Player</th>
                        <th className="num">3PM–3PA</th>
                        <th className="num">3P%</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...game.boxscorePlayer3pt]
                        .sort((a, b) => b.made - a.made || b.attempts - a.attempts || a.player.localeCompare(b.player))
                        .map((bp) => (
                          <tr key={bp.player}>
                            <td>
                              <button
                                type="button"
                                onClick={() => onSelectPlayer(bp.player)}
                                style={{
                                  border: 'none',
                                  background: 'transparent',
                                  padding: 0,
                                  color: 'var(--accent-gold)',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                }}
                              >
                                {bp.player}
                              </button>
                            </td>
                            <td className="num mono" style={{ fontWeight: 700 }}>
                              {bp.made}–{bp.attempts}
                            </td>
                            <td className="num mono">
                              {bp.attempts > 0 ? `${((bp.made / bp.attempts) * 100).toFixed(1)}%` : '—'}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {game.boxscoreImage && (
                <section className="panel">
                  <div className="panel-header">
                    <div>
                      <h3 className="panel-title">Archival Box Score Clipping</h3>
                      <p className="panel-desc">
                        {game.sourceLabel ?? 'Newspaper archive'}
                        {game.notes ? ` · ${game.notes}` : ''}
                      </p>
                    </div>
                    <a
                      href={`${import.meta.env.BASE_URL}${game.boxscoreImage}`}
                      target="_blank"
                      rel="noreferrer"
                      className="btn"
                    >
                      <ExternalLink size={13} /> Open Full Image
                    </a>
                  </div>
                  <div className="panel-body" style={{ textAlign: 'center', background: 'var(--bg-subtle)' }}>
                    <a
                      href={`${import.meta.env.BASE_URL}${game.boxscoreImage}`}
                      target="_blank"
                      rel="noreferrer"
                      title="Click to open full-size box score clipping"
                    >
                      <img
                        src={`${import.meta.env.BASE_URL}${game.boxscoreImage}`}
                        alt={`Archival newspaper box score for Oakland vs ${game.opponent} on ${game.gameDate}`}
                        style={{
                          maxWidth: '100%',
                          maxHeight: 460,
                          borderRadius: 8,
                          border: '1px solid var(--border)',
                          boxShadow: 'var(--shadow-card)',
                        }}
                      />
                    </a>
                  </div>
                </section>
              )}
            </>
          ) : (
            <>
              {game.pbpScoringOnly && (
                <div
                  style={{
                    padding: '10px 13px',
                    borderRadius: 10,
                    border: '1px solid hsl(38 70% 78%)',
                    background: 'var(--accent-amber-soft)',
                    color: 'var(--ink-secondary)',
                    fontSize: 12.5,
                    lineHeight: 1.5,
                  }}
                >
                  <strong style={{ color: 'var(--accent-amber)' }}>Scoring-Only Play-by-Play:</strong>{' '}
                  The original StatCrew export for this game logged made shots and clock times, but omitted missed
                  attempts and assists. Consecutive make/miss runs are excluded; full per-player 3PT attempts from the
                  official box score are shown below.
                </div>
              )}

              {game.pbpScoringOnly && game.boxscorePlayer3pt && game.boxscorePlayer3pt.length > 0 && (
                <section className="panel">
                  <div className="panel-header">
                    <div>
                      <h3 className="panel-title">Oakland Player 3-Point Box Score</h3>
                      <p className="panel-desc">Full official individual 3PM–3PA totals (including missed attempts)</p>
                    </div>
                  </div>
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Player</th>
                          <th className="num">3PM–3PA</th>
                          <th className="num">3P%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...game.boxscorePlayer3pt]
                          .sort((a, b) => b.made - a.made || b.attempts - a.attempts || a.player.localeCompare(b.player))
                          .map((bp) => (
                            <tr key={bp.player}>
                              <td>
                                <button
                                  type="button"
                                  onClick={() => onSelectPlayer(bp.player)}
                                  style={{
                                    border: 'none',
                                    background: 'transparent',
                                    padding: 0,
                                    color: 'var(--ink-primary)',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    textDecoration: 'underline',
                                  }}
                                >
                                  {bp.player}
                                </button>
                              </td>
                              <td className="num mono" style={{ fontWeight: 700 }}>
                                {bp.made}–{bp.attempts}
                              </td>
                              <td className="num mono">
                                {bp.attempts > 0 ? `${((bp.made / bp.attempts) * 100).toFixed(1)}%` : '–'}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {game.shotChartEvents && game.shotChartEvents.length > 0 && (
                <section className="panel">
                  <div className="panel-header">
                    <div>
                      <h3 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                        <Crosshair size={15} style={{ color: 'var(--accent-gold)' }} />
                        Oakland Half-Court 3-Point Shot Chart
                      </h3>
                      <p className="panel-desc">
                        {game.shotChartEvents.filter((s) => s.made).length}–{game.shotChartEvents.length} mapped 3PT
                        attempts (ESPN court coordinates)
                      </p>
                    </div>
                  </div>
                  <div className="panel-body">
                    <CourtShotChart
                      shots={game.shotChartEvents}
                      compact
                      showZoneTable
                      showZoneHeat
                      onSelectPlayer={onSelectPlayer}
                    />
                  </div>
                </section>
              )}

              <GameShotTimeline game={game} onSelectPlayer={onSelectPlayer} />
              <section className="panel">
              <div className="panel-header">
                <div>
                  <h3 className="panel-title">
                    {game.pbpScoringOnly ? 'Chronological Made 3-Point Log (Scoring-Only PBP)' : 'Chronological 3-Point Shot Log'}
                  </h3>
                <p className="panel-desc">
                  <span className="mono">{game.threePtEvents.length}</span>{' '}
                  {game.pbpScoringOnly
                    ? 'made 3-pointers logged with timestamps (misses omitted in original StatCrew export)'
                    : 'total 3-point attempts parsed from play-by-play'}
                </p>
              </div>
              <div className="segmented">
                {(
                  [
                    ['oakland', 'Oakland'],
                    ['made', 'Made Only'],
                    ['all', 'Both Teams'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    className={`segmented-btn ${shotFilter === k ? 'active' : ''}`}
                    onClick={() => setShotFilter(k)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Half</th>
                    <th>Clock</th>
                    <th>Team</th>
                    <th>Player</th>
                    <th>Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((ev, idx) => {
                    const isFirst = idx === firstOakMadeIdx;
                    return (
                      <tr
                        key={`${ev.period}-${ev.clock}-${idx}`}
                        style={isFirst ? { background: 'var(--accent-gold-soft)' } : undefined}
                      >
                        <td className="mono">{formatPeriodShort(ev.period)}</td>
                        <td className="mono">{ev.clock}</td>
                        <td>
                          <span className={`badge ${ev.side === 'oakland' ? 'gold' : 'neutral'}`}>
                            {ev.side === 'oakland' ? 'Oakland' : game.opponent}
                          </span>
                        </td>
                        <td style={{ fontWeight: ev.made ? 700 : 500 }}>
                          {ev.player}
                          {ev.side === 'oakland' && rosterLookup.has(canonicalPlayerKey(ev.player)) && (
                            <span
                              className="badge gold"
                              style={{ marginLeft: 6, fontSize: 10 }}
                              title={`Current ${currentRoster?.season ?? '2026-27'} OU Roster (${formatRosterMeta(rosterLookup.get(canonicalPlayerKey(ev.player))!)})`}
                            >
                              Current
                            </span>
                          )}
                        </td>
                        <td>
                          <span className={`shot-dot ${ev.made ? 'made' : 'missed'}`} />
                          {ev.made ? 'Made 3PT' : 'Missed 3PT'}
                          {ev.fourPointPlay && (
                            <span className="badge win" style={{ marginLeft: 6, fontSize: 10 }}>
                              4PT Play
                            </span>
                          )}
                          {ev.assistedBy && (
                            <span style={{ marginLeft: 6, fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                              (ast. {ev.assistedBy})
                            </span>
                          )}
                          {isFirst && (
                            <span className="badge gold" style={{ marginLeft: 8 }}>
                              1st OU 3PT
                            </span>
                          )}
                          {ev.clutch && (
                            <span className="badge warn" style={{ marginLeft: 6, fontSize: 10 }}>
                              Clutch
                            </span>
                          )}
                          {ev.secondChance && (
                            <span className="badge neutral" style={{ marginLeft: 6, fontSize: 10 }}>
                              2nd Ch
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {events.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: 20, color: 'var(--ink-muted)' }}>
                        No 3-point play-by-play events for this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
            </>
          )}

          {game.articles && game.articles.length > 0 && (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h3 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <Newspaper size={15} style={{ color: 'var(--accent-gold)' }} />
                    Archival Newspaper Coverage
                  </h3>
                  <p className="panel-desc">
                    Original newspaper game recap clippings linked from {game.sourceLabel ?? 'Newspapers.com'}
                  </p>
                </div>
              </div>
              <div className="panel-body" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {game.articles.map((art, idx) => (
                  <a
                    key={`${art.url}-${idx}`}
                    href={art.url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn"
                    style={{ fontSize: 12.5 }}
                  >
                    <Newspaper size={13} />
                    {art.label}
                    <ExternalLink size={11} />
                  </a>
                ))}
              </div>
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}
