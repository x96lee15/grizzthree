import { useMemo, useState } from 'react';
import { formatElapsed, formatPeriodShort } from '../analytics';
import type { GameRecord, ThreePtShotEvent } from '../types';

interface GameShotTimelineProps {
  game: GameRecord;
  onSelectPlayer?: (player: string) => void;
}

interface PlottedShot {
  idx: number;
  ev: ThreePtShotEvent;
  elapsedSec: number;
  isFirstOakMake: boolean;
}

function parseClockRemSec(clock: string): number | null {
  const m = clock.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

function toElapsedSec(period: number | null, clock: string): number | null {
  if (period === null || period < 1) return null;
  const rem = parseClockRemSec(clock);
  if (rem === null) return null;
  if (period === 1) return Math.max(0, Math.min(1200, 1200 - rem));
  if (period === 2) return 1200 + Math.max(0, Math.min(1200, 1200 - rem));
  return 2400 + (period - 3) * 300 + Math.max(0, Math.min(300, 300 - rem));
}

export function GameShotTimeline({ game, onSelectPlayer }: GameShotTimelineProps) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const { plotted, totalSec, maxPeriod, makeRunSpan, droughtSpan } = useMemo(() => {
    let maxP = 2;
    const list: PlottedShot[] = [];
    let foundFirstOak = false;

    game.threePtEvents.forEach((ev, idx) => {
      const p = ev.period ?? 1;
      if (p > maxP) maxP = p;
      const el = toElapsedSec(ev.period, ev.clock);
      if (el === null) return;
      const isFirstOakMake = !foundFirstOak && ev.side === 'oakland' && ev.made;
      if (isFirstOakMake) foundFirstOak = true;
      list.push({ idx, ev, elapsedSec: el, isFirstOakMake });
    });

    const tot = 2400 + Math.max(0, maxP - 2) * 300;

    // Longest consecutive Oakland make run (>= 2 makes)
    const oakShots = list.filter((s) => s.ev.side === 'oakland');
    let bestMakeStart: PlottedShot | null = null;
    let bestMakeEnd: PlottedShot | null = null;
    let bestMakeLen = 0;
    let curStart: PlottedShot | null = null;
    let curLen = 0;
    for (const s of oakShots) {
      if (s.ev.made) {
        if (curLen === 0) curStart = s;
        curLen += 1;
        if (curLen > bestMakeLen) {
          bestMakeLen = curLen;
          bestMakeStart = curStart;
          bestMakeEnd = s;
        }
      } else {
        curLen = 0;
        curStart = null;
      }
    }
    const runSpan =
      bestMakeLen >= 2 && bestMakeStart && bestMakeEnd
        ? {
            startSec: Math.min(bestMakeStart.elapsedSec, bestMakeEnd.elapsedSec),
            endSec: Math.max(bestMakeStart.elapsedSec, bestMakeEnd.elapsedSec),
            count: bestMakeLen,
          }
        : null;

    // Longest Oakland clock-time drought between made 3s (or tip-off -> 1st, or last -> end)
    const madeTimes = oakShots
      .filter((s) => s.ev.made)
      .map((s) => s.elapsedSec)
      .sort((a, b) => a - b);

    let dSpan: { startSec: number; endSec: number; durationSec: number } | null = null;
    if (madeTimes.length > 0) {
      const candidates: Array<{ startSec: number; endSec: number }> = [
        { startSec: 0, endSec: madeTimes[0] },
        { startSec: madeTimes[madeTimes.length - 1], endSec: tot },
      ];
      for (let i = 1; i < madeTimes.length; i++) {
        candidates.push({ startSec: madeTimes[i - 1], endSec: madeTimes[i] });
      }
      for (const c of candidates) {
        const dur = c.endSec - c.startSec;
        if (dur >= 300 && (!dSpan || dur > dSpan.durationSec)) {
          dSpan = { startSec: c.startSec, endSec: c.endSec, durationSec: dur };
        }
      }
    }

    return {
      plotted: list,
      totalSec: tot,
      maxPeriod: maxP,
      makeRunSpan: runSpan,
      droughtSpan: dSpan,
    };
  }, [game.threePtEvents]);

  if (!game.pbpAvailable || plotted.length === 0) return null;

  const W = 640;
  const H = 152;
  const padL = 62;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = W - padL - padR;

  const oakTrackY = 48;
  const oppTrackY = 100;
  const axisY = H - padB;

  const xOf = (sec: number) => padL + (Math.max(0, Math.min(totalSec, sec)) / totalSec) * plotW;

  // Build axis ticks (every 4 min in reg, plus OT boundaries)
  const ticks: Array<{ sec: number; label: string; major?: boolean }> = [
    { sec: 0, label: '0\'', major: true },
    { sec: 240, label: '4\'' },
    { sec: 480, label: '8\'' },
    { sec: 720, label: '12\'' },
    { sec: 960, label: '16\'' },
    { sec: 1200, label: 'HT', major: true },
    { sec: 1440, label: '24\'' },
    { sec: 1680, label: '28\'' },
    { sec: 1920, label: '32\'' },
    { sec: 2160, label: '36\'' },
    { sec: 2400, label: '40\'', major: true },
  ];
  for (let p = 3; p <= maxPeriod; p++) {
    ticks.push({
      sec: 2400 + (p - 2) * 300,
      label: p === 3 ? 'OT' : `${p - 2}OT`,
      major: true,
    });
  }

  const activeShot = activeIdx !== null ? plotted.find((s) => s.idx === activeIdx) ?? null : null;
  const oppShort = game.opponent.length > 9 ? `${game.opponent.slice(0, 8)}…` : game.opponent;

  return (
    <section className="panel" aria-label="Game 3-point shot timeline">
      <div className="panel-header">
        <div>
          <h3 className="panel-title">Game 3-Point Flow Timeline</h3>
          <p className="panel-desc">
            Chronological shot map ({maxPeriod > 2 ? `${40 + (maxPeriod - 2) * 5} min` : '40 min'}) · Hover or tap any
            shot marker to inspect
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--ink-secondary)' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: 'var(--accent-green)',
                display: 'inline-block',
              }}
            />
            Made
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                border: '1.5px solid #c63f38',
                background: '#ffffff',
                display: 'inline-block',
              }}
            />
            Miss
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: '50%',
                border: '2px solid var(--accent-gold)',
                background: 'var(--accent-green)',
                display: 'inline-block',
              }}
            />
            1st 3PT
          </span>
        </div>
      </div>

      <div className="panel-body" style={{ paddingTop: 10, paddingBottom: 12 }}>
        <div style={{ width: '100%', overflowX: 'auto' }}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            style={{ width: '100%', minWidth: 420, height: 'auto', display: 'block', userSelect: 'none' }}
            role="img"
            aria-label={`3-point shot timeline for Oakland vs ${game.opponent}`}
            onMouseLeave={() => setActiveIdx(null)}
          >
            {/* Period vertical grid lines */}
            {ticks.map((t) => {
              const x = xOf(t.sec);
              return (
                <g key={t.sec}>
                  <line
                    x1={x}
                    x2={x}
                    y1={padT}
                    y2={axisY}
                    stroke={t.major ? 'var(--border)' : 'var(--border-hairline)'}
                    strokeWidth={t.major ? 1.25 : 1}
                    strokeDasharray={t.sec === 1200 || t.sec === 2400 ? '4,3' : undefined}
                  />
                  <text
                    x={x}
                    y={H - 8}
                    textAnchor="middle"
                    fill={t.major ? 'var(--ink-secondary)' : 'var(--ink-muted)'}
                    fontSize={t.major ? 10.5 : 9.5}
                    fontWeight={t.major ? 700 : 500}
                    fontFamily="var(--font-mono)"
                  >
                    {t.label}
                  </text>
                </g>
              );
            })}

            {/* Longest Oakland Drought highlight band */}
            {droughtSpan && (
              <g>
                <rect
                  x={xOf(droughtSpan.startSec)}
                  y={oakTrackY - 19}
                  width={Math.max(4, xOf(droughtSpan.endSec) - xOf(droughtSpan.startSec))}
                  height={38}
                  rx={5}
                  fill="rgba(181, 101, 29, 0.11)"
                  stroke="rgba(181, 101, 29, 0.28)"
                  strokeWidth={1}
                />
                {xOf(droughtSpan.endSec) - xOf(droughtSpan.startSec) >= 58 && (
                  <text
                    x={(xOf(droughtSpan.startSec) + xOf(droughtSpan.endSec)) / 2}
                    y={oakTrackY - 22}
                    textAnchor="middle"
                    fill="var(--accent-amber)"
                    fontSize={9}
                    fontWeight={700}
                    fontFamily="var(--font-mono)"
                  >
                    {formatElapsed(droughtSpan.durationSec)} drought
                  </text>
                )}
              </g>
            )}

            {/* Best Oakland Make Run highlight band */}
            {makeRunSpan && (
              <g>
                <rect
                  x={xOf(makeRunSpan.startSec) - 4}
                  y={oakTrackY - 19}
                  width={Math.max(12, xOf(makeRunSpan.endSec) - xOf(makeRunSpan.startSec) + 8)}
                  height={38}
                  rx={5}
                  fill="rgba(31, 122, 76, 0.12)"
                  stroke="rgba(31, 122, 76, 0.35)"
                  strokeWidth={1}
                />
                <text
                  x={(xOf(makeRunSpan.startSec) + xOf(makeRunSpan.endSec)) / 2}
                  y={oakTrackY - 22}
                  textAnchor="middle"
                  fill="var(--accent-green)"
                  fontSize={9}
                  fontWeight={700}
                  fontFamily="var(--font-mono)"
                >
                  +{makeRunSpan.count} run
                </text>
              </g>
            )}

            {/* Track baselines & team labels */}
            <line x1={padL} x2={W - padR} y1={oakTrackY} y2={oakTrackY} stroke="var(--border)" strokeWidth={1.25} />
            <line x1={padL} x2={W - padR} y1={oppTrackY} y2={oppTrackY} stroke="var(--border)" strokeWidth={1.25} />

            <text
              x={padL - 8}
              y={oakTrackY + 3.5}
              textAnchor="end"
              fill="var(--accent-gold)"
              fontSize={10.5}
              fontWeight={800}
            >
              OAK
            </text>
            <text
              x={padL - 8}
              y={oppTrackY + 3.5}
              textAnchor="end"
              fill="var(--ink-secondary)"
              fontSize={10}
              fontWeight={700}
            >
              {oppShort}
            </text>

            {/* Plot missed shots first so made shots always render cleanly on top */}
            {plotted
              .filter((s) => !s.ev.made)
              .map((s) => {
                const isOak = s.ev.side === 'oakland';
                const cx = xOf(s.elapsedSec);
                const cy = (isOak ? oakTrackY : oppTrackY) + 8;
                const isActive = activeIdx === s.idx;
                return (
                  <g
                    key={`m-${s.idx}`}
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={() => setActiveIdx(s.idx)}
                    onClick={() => setActiveIdx(s.idx)}
                  >
                    <circle cx={cx} cy={cy} r={8} fill="transparent" />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isActive ? 5 : 3.5}
                      fill="#ffffff"
                      stroke={isOak ? '#c63f38' : '#7b8799'}
                      strokeWidth={isActive ? 2.2 : 1.5}
                      opacity={isActive ? 1 : 0.78}
                    />
                  </g>
                );
              })}

            {/* Plot made shots on top */}
            {plotted
              .filter((s) => s.ev.made)
              .map((s) => {
                const isOak = s.ev.side === 'oakland';
                const cx = xOf(s.elapsedSec);
                const cy = (isOak ? oakTrackY : oppTrackY) - 8;
                const isActive = activeIdx === s.idx;
                const fill = isOak ? '#1f7a4c' : '#3b6ea8';
                return (
                  <g
                    key={`k-${s.idx}`}
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={() => setActiveIdx(s.idx)}
                    onClick={() => setActiveIdx(s.idx)}
                  >
                    <circle cx={cx} cy={cy} r={9} fill="transparent" />
                    {s.isFirstOakMake && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isActive ? 9 : 7.5}
                        fill="none"
                        stroke="var(--accent-gold)"
                        strokeWidth={2}
                      />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isActive ? 6 : s.isFirstOakMake ? 5 : 4.5}
                      fill={fill}
                      stroke={s.ev.clutch ? '#d4af37' : '#ffffff'}
                      strokeWidth={s.ev.clutch ? 2 : 1.25}
                    />
                  </g>
                );
              })}
          </svg>
        </div>

        {/* Interactive detail strip */}
        <div
          style={{
            marginTop: 8,
            padding: '8px 11px',
            borderRadius: 8,
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border-hairline)',
            fontSize: 12,
            color: 'var(--ink-secondary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            minHeight: 36,
          }}
        >
          {activeShot ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
              <span className="mono" style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
                {formatPeriodShort(activeShot.ev.period)} {activeShot.ev.clock}
              </span>
              <span className={`badge ${activeShot.ev.side === 'oakland' ? 'gold' : 'neutral'}`}>
                {activeShot.ev.side === 'oakland' ? 'Oakland' : game.opponent}
              </span>
              {activeShot.ev.side === 'oakland' && onSelectPlayer ? (
                <button
                  type="button"
                  onClick={() => onSelectPlayer(activeShot.ev.player)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    padding: 0,
                    fontWeight: 700,
                    color: 'var(--accent-gold)',
                    cursor: 'pointer',
                    textDecoration: 'underline',
                  }}
                >
                  {activeShot.ev.player}
                </button>
              ) : (
                <strong style={{ color: 'var(--ink-primary)' }}>{activeShot.ev.player}</strong>
              )}
              <span className={`badge ${activeShot.ev.made ? 'win' : 'loss'}`}>
                {activeShot.ev.made ? 'Made 3PT' : 'Missed 3PT'}
              </span>
              {activeShot.isFirstOakMake && <span className="badge gold">1st OU 3PT</span>}
              {activeShot.ev.fourPointPlay && <span className="badge win">4PT Play</span>}
              {activeShot.ev.assistedBy && <span>Ast: {activeShot.ev.assistedBy}</span>}
              {activeShot.ev.secondChance && <span className="badge neutral">2nd Chance</span>}
              {activeShot.ev.clutch && <span className="badge warn">Clutch</span>}
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              {makeRunSpan && (
                <span>
                  Best Oakland run:{' '}
                  <strong className="mono" style={{ color: 'var(--accent-green)' }}>
                    +{makeRunSpan.count} straight 3s
                  </strong>
                </span>
              )}
              {droughtSpan && (
                <span>
                  Longest Oakland drought:{' '}
                  <strong className="mono" style={{ color: 'var(--accent-amber)' }}>
                    {formatElapsed(droughtSpan.durationSec)}
                  </strong>
                </span>
              )}
              {!makeRunSpan && !droughtSpan && <span>Hover or tap any shot dot above to inspect the play.</span>}
            </div>
          )}
          <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
            {plotted.length} plotted 3PA
          </span>
        </div>
      </div>
    </section>
  );
}
