import { useMemo, useState } from 'react';
import { formatPeriodShort } from '../analytics';
import type { GameRecord, ShotChartEvent, ShotChartZoneStat, ShotZoneKey } from '../types';

export interface PlottedShot extends ShotChartEvent {
  gameDate?: string;
  opponent?: string;
  season?: string;
  result?: 'W' | 'L' | null;
  game?: GameRecord;
}

export const ZONE_ORDER: ShotZoneKey[] = ['left_corner', 'left_wing', 'top', 'right_wing', 'right_corner'];

export const ZONE_LABELS: Record<ShotZoneKey, string> = {
  left_corner: 'Left Corner',
  left_wing: 'Left Wing',
  top: 'Top of the Key',
  right_wing: 'Right Wing',
  right_corner: 'Right Corner',
};

export const ZONE_SHORT_LABELS: Record<ShotZoneKey, string> = {
  left_corner: 'L Corner',
  left_wing: 'L Wing',
  top: 'Top of Key',
  right_wing: 'R Wing',
  right_corner: 'R Corner',
};

export function computeZoneStats(shots: PlottedShot[]): ShotChartZoneStat[] {
  const counts: Record<ShotZoneKey, { m: number; a: number }> = {
    left_corner: { m: 0, a: 0 },
    left_wing: { m: 0, a: 0 },
    top: { m: 0, a: 0 },
    right_wing: { m: 0, a: 0 },
    right_corner: { m: 0, a: 0 },
  };
  const total = shots.length;
  for (const s of shots) {
    const z = s.zone;
    if (counts[z]) {
      counts[z].a += 1;
      if (s.made) counts[z].m += 1;
    }
  }
  return ZONE_ORDER.map((z) => {
    const { m, a } = counts[z];
    return {
      zone: z,
      label: ZONE_LABELS[z],
      made: m,
      attempts: a,
      pct3p: a > 0 ? Number(((m / a) * 100).toFixed(1)) : 0,
      sharePct: total > 0 ? Number(((a / total) * 100).toFixed(1)) : 0,
    };
  });
}

function zoneFillColor(pct: number, attempts: number, isActive: boolean): string {
  if (attempts === 0) return isActive ? 'rgba(181, 154, 87, 0.16)' : 'transparent';
  const alpha = isActive ? 0.34 : 0.14;
  if (pct >= 38) return `rgba(22, 163, 74, ${alpha})`;
  if (pct >= 33) return `rgba(181, 154, 87, ${alpha})`;
  return `rgba(220, 38, 38, ${alpha})`;
}

// Half-court 5-zone SVG polygons outside the NCAA Men's 3PT line (r = 22.146, rim at (25, 0))
const ZONE_PATHS: Record<ShotZoneKey, string> = {
  left_corner: 'M 0 -5.25 L 3.33 -5.25 L 3.33 4.57 L 0 5.0 Z',
  left_wing: 'M 0 5.0 L 3.33 4.57 A 22.146 22.146 0 0 0 15.29 19.90 L 7.93 35.0 L 0 35.0 Z',
  top: 'M 15.29 19.90 A 22.146 22.146 0 0 0 34.71 19.90 L 42.07 35.0 L 7.93 35.0 Z',
  right_wing: 'M 34.71 19.90 A 22.146 22.146 0 0 0 46.67 4.57 L 50 5.0 L 50 35.0 L 42.07 35.0 Z',
  right_corner: 'M 46.67 -5.25 L 50 -5.25 L 50 5.0 L 46.67 4.57 Z',
};

// Label anchor coordinates inside each zone
const ZONE_LABEL_POS: Record<ShotZoneKey, { x: number; y: number }> = {
  left_corner: { x: 1.65, y: -0.6 },
  left_wing: { x: 7.4, y: 20.6 },
  top: { x: 25, y: 27.6 },
  right_wing: { x: 42.6, y: 20.6 },
  right_corner: { x: 48.35, y: -0.6 },
};

interface CourtShotChartProps {
  shots: PlottedShot[];
  zoneBaselineShots?: PlottedShot[];
  compact?: boolean;
  showZoneTable?: boolean;
  showZoneHeat?: boolean;
  onSelectGame?: (game: GameRecord) => void;
  onSelectPlayer?: (player: string) => void;
}

export function CourtShotChart({
  shots,
  zoneBaselineShots,
  compact = false,
  showZoneTable = true,
  showZoneHeat = true,
  onSelectGame,
  onSelectPlayer,
}: CourtShotChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [selectedZone, setSelectedZone] = useState<ShotZoneKey | null>(null);

  const zones = useMemo(() => computeZoneStats(zoneBaselineShots ?? shots), [zoneBaselineShots, shots]);
  const zoneByKey = useMemo(() => {
    const m = new Map<ShotZoneKey, ShotChartZoneStat>();
    for (const z of zones) m.set(z.zone, z);
    return m;
  }, [zones]);

  // Draw misses first so makes sit crisply on top
  const orderedShots = useMemo(() => {
    const list = shots.map((shot, idx) => ({ shot, idx }));
    list.sort((a, b) => Number(a.shot.made) - Number(b.shot.made));
    return list;
  }, [shots]);

  const hoveredShot = hoveredIdx !== null ? shots[hoveredIdx] ?? null : null;
  const totalMakes = useMemo(() => shots.filter((s) => s.made).length, [shots]);
  const overallPct = shots.length > 0 ? ((totalMakes / shots.length) * 100).toFixed(1) : '–';
  const dense = shots.length > 260;
  const baseOpacity = dense ? 0.64 : 0.88;
  const dotRadius = compact ? 0.66 : dense ? 0.5 : 0.62;

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: showZoneTable && !compact ? 'minmax(0, 1.35fr) minmax(260px, 1fr)' : 'minmax(0, 1fr)',
        gap: compact ? 12 : 18,
        alignItems: 'start',
      }}
      className={showZoneTable && !compact ? 'shotchart-grid' : undefined}
    >
      {/* Interactive SVG Half-Court */}
      <div style={{ position: 'relative' }}>
        <div
          style={{
            background: 'linear-gradient(180deg, hsl(38 34% 95%) 0%, hsl(38 24% 91%) 100%)',
            border: '1px solid var(--border-hairline)',
            borderRadius: 12,
            padding: compact ? '10px 10px 8px' : '14px 14px 10px',
            position: 'relative',
          }}
        >
          <svg
            viewBox="-1.5 -6.25 53 42.25"
            role="img"
            aria-label={`Half-court 3-point shot chart showing ${totalMakes} makes on ${shots.length} attempts`}
            style={{ width: '100%', height: 'auto', display: 'block', userSelect: 'none' }}
          >
            {/* Court floor */}
            <rect x="0" y="-5.25" width="50" height="40.25" fill="hsl(38 42% 94%)" stroke="hsl(220 12% 72%)" strokeWidth="0.22" />

            {/* Optional 5-zone efficiency shading */}
            {showZoneHeat &&
              ZONE_ORDER.map((zk) => {
                const st = zoneByKey.get(zk);
                const isActive = selectedZone === zk;
                return (
                  <path
                    key={zk}
                    d={ZONE_PATHS[zk]}
                    fill={zoneFillColor(st?.pct3p ?? 0, st?.attempts ?? 0, isActive)}
                    stroke={isActive ? 'var(--accent-gold)' : 'none'}
                    strokeWidth={isActive ? 0.25 : 0}
                    style={{ cursor: 'pointer', transition: 'fill 150ms ease' }}
                    onClick={() => setSelectedZone((prev) => (prev === zk ? null : zk))}
                  />
                );
              })}

            {/* Paint (12 ft wide x 19 ft from baseline) */}
            <rect
              x="19"
              y="-5.25"
              width="12"
              height="19"
              fill="hsl(43 32% 84% / 0.45)"
              stroke="hsl(220 14% 58%)"
              strokeWidth="0.2"
            />
            {/* Free throw circle (r=6 centered at (25, 13.75)) */}
            <path
              d="M 19 13.75 A 6 6 0 0 0 31 13.75"
              fill="none"
              stroke="hsl(220 14% 58%)"
              strokeWidth="0.2"
            />
            <path
              d="M 19 13.75 A 6 6 0 0 1 31 13.75"
              fill="none"
              stroke="hsl(220 14% 58%)"
              strokeWidth="0.18"
              strokeDasharray="0.8 0.7"
            />

            {/* Restricted area arc (r=4) */}
            <path
              d="M 21 0 A 4 4 0 0 0 29 0"
              fill="none"
              stroke="hsl(220 14% 62%)"
              strokeWidth="0.18"
            />

            {/* NCAA Men's 3-point line (r = 22.146 ft, corners at x = 3.33 and 46.67) */}
            <path
              d="M 3.33 -5.25 L 3.33 4.57 A 22.146 22.146 0 0 0 46.67 4.57 L 46.67 -5.25"
              fill="none"
              stroke="hsl(220 18% 28%)"
              strokeWidth="0.3"
            />

            {/* 5-Zone subtle divider rays */}
            <g stroke="hsl(220 14% 65%)" strokeWidth="0.16" strokeDasharray="0.7 0.7" opacity="0.75">
              <line x1="0" y1="5.0" x2="3.33" y2="5.0" />
              <line x1="46.67" y1="5.0" x2="50" y2="5.0" />
              <line x1="15.29" y1="19.90" x2="7.93" y2="35.0" />
              <line x1="34.71" y1="19.90" x2="42.07" y2="35.0" />
            </g>

            {/* Backboard & Rim */}
            <line x1="22" y1="-1.25" x2="28" y2="-1.25" stroke="hsl(220 18% 24%)" strokeWidth="0.32" />
            <line x1="25" y1="-1.25" x2="25" y2="-0.75" stroke="hsl(220 18% 24%)" strokeWidth="0.22" />
            <circle cx="25" cy="0" r="0.75" fill="none" stroke="hsl(18 82% 48%)" strokeWidth="0.28" />

            {/* Subtle zone percentage badges on the court (non-compact or when heat enabled) */}
            {showZoneHeat &&
              !compact &&
              ZONE_ORDER.map((zk) => {
                const st = zoneByKey.get(zk);
                if (!st || st.attempts === 0) return null;
                const pos = ZONE_LABEL_POS[zk];
                const isCorner = zk === 'left_corner' || zk === 'right_corner';
                return (
                  <g key={`lbl-${zk}`} style={{ pointerEvents: 'none' }}>
                    {!isCorner ? (
                      <>
                        <rect
                          x={pos.x - 4.4}
                          y={pos.y - 1.5}
                          width="8.8"
                          height="3.2"
                          rx="0.9"
                          fill="rgba(255, 255, 255, 0.84)"
                          stroke="hsl(220 14% 78%)"
                          strokeWidth="0.14"
                        />
                        <text
                          x={pos.x}
                          y={pos.y + 0.1}
                          textAnchor="middle"
                          fontSize="1.55"
                          fontWeight="800"
                          fill={st.pct3p >= 36 ? '#15803d' : st.pct3p < 31 ? '#b91c1c' : '#1f2937'}
                          style={{ fontFamily: 'var(--font-mono, monospace)' }}
                        >
                          {st.pct3p.toFixed(1)}%
                        </text>
                        <text
                          x={pos.x}
                          y={pos.y + 1.3}
                          textAnchor="middle"
                          fontSize="1.0"
                          fontWeight="600"
                          fill="#6b7280"
                        >
                          {st.made}–{st.attempts}
                        </text>
                      </>
                    ) : (
                      <text
                        x={zk === 'left_corner' ? 1.65 : 48.35}
                        y={-2.4}
                        textAnchor="middle"
                        fontSize="1.25"
                        fontWeight="800"
                        fill={st.pct3p >= 36 ? '#15803d' : st.pct3p < 31 ? '#b91c1c' : '#374151'}
                        style={{ fontFamily: 'var(--font-mono, monospace)' }}
                      >
                        {st.pct3p.toFixed(0)}%
                      </text>
                    )}
                  </g>
                );
              })}

            {/* Plotted 3PT shot markers */}
            {orderedShots.map(({ shot, idx }) => {
              const cx = Math.max(0.4, Math.min(49.6, shot.x));
              const cy = Math.max(-4.8, Math.min(34.3, shot.y));
              const isHovered = hoveredIdx === idx;
              const dimmed = selectedZone !== null && shot.zone !== selectedZone;
              const r = isHovered ? dotRadius * 1.65 : dotRadius;

              return (
                <g
                  key={idx}
                  style={{ cursor: shot.game && onSelectGame ? 'pointer' : 'default' }}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => {
                    if (shot.game && onSelectGame) {
                      onSelectGame(shot.game);
                    } else if (onSelectPlayer) {
                      onSelectPlayer(shot.player);
                    }
                  }}
                >
                  {shot.made ? (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r}
                      fill="#16a34a"
                      stroke="#ffffff"
                      strokeWidth={isHovered ? 0.28 : 0.16}
                      opacity={isHovered ? 1 : dimmed ? 0.12 : baseOpacity}
                    />
                  ) : (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r * 0.92}
                      fill="rgba(220, 38, 38, 0.18)"
                      stroke="#dc2626"
                      strokeWidth={isHovered ? 0.3 : 0.2}
                      opacity={isHovered ? 1 : dimmed ? 0.1 : Math.max(0.45, baseOpacity - 0.12)}
                    />
                  )}
                </g>
              );
            })}
          </svg>

          {/* Compact footer legend + live hover readout */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              marginTop: 8,
              paddingTop: 7,
              borderTop: '1px solid hsl(38 18% 84%)',
              fontSize: 11.5,
              color: 'var(--ink-secondary)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: '50%',
                    background: '#16a34a',
                    display: 'inline-block',
                  }}
                />
                Made ({totalMakes})
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: '50%',
                    background: 'rgba(220, 38, 38, 0.18)',
                    border: '1.5px solid #dc2626',
                    display: 'inline-block',
                  }}
                />
                Missed ({shots.length - totalMakes})
              </span>
              <span className="mono" style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
                {overallPct === '–' ? '–' : `${overallPct}%`}
              </span>
              {selectedZone && (
                <button
                  type="button"
                  onClick={() => setSelectedZone(null)}
                  style={{
                    border: '1px solid var(--accent-gold)',
                    background: 'var(--accent-gold-soft)',
                    color: 'var(--accent-gold)',
                    borderRadius: 999,
                    padding: '1px 8px',
                    fontSize: 10.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {ZONE_SHORT_LABELS[selectedZone]} ×
                </button>
              )}
            </div>

            {hoveredShot ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  flexWrap: 'wrap',
                  fontSize: 11.5,
                  color: 'var(--ink-primary)',
                }}
              >
                <span className={`badge ${hoveredShot.made ? 'win' : 'loss'}`}>
                  {hoveredShot.made ? 'MADE' : 'MISS'}
                </span>
                <strong>{hoveredShot.player}</strong>
                <span className="mono">{hoveredShot.distFt} ft</span>
                <span style={{ color: 'var(--ink-muted)' }}>· {ZONE_LABELS[hoveredShot.zone]}</span>
                <span className="mono" style={{ color: 'var(--ink-secondary)' }}>
                  ({formatPeriodShort(hoveredShot.period)} {hoveredShot.clock})
                </span>
                {hoveredShot.opponent && (
                  <span style={{ color: 'var(--ink-muted)' }}>
                    · {hoveredShot.gameDate} vs {hoveredShot.opponent}
                  </span>
                )}
              </div>
            ) : (
              <span style={{ color: 'var(--ink-muted)', fontSize: 11 }}>
                Hover any dot for distance &amp; clock · Click a zone to isolate
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 5-Zone Breakdown Table */}
      {showZoneTable && (
        <div
          style={{
            border: '1px solid var(--border-hairline)',
            borderRadius: 12,
            overflow: 'hidden',
            background: 'var(--bg-surface)',
          }}
        >
          <div
            style={{
              padding: compact ? '9px 12px' : '11px 14px',
              borderBottom: '1px solid var(--border-hairline)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <span style={{ fontSize: 12.5, fontWeight: 800, letterSpacing: '-0.01em' }}>5-Zone Breakdown</span>
            <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>Click row to filter court</span>
          </div>
          <table className="data-table" style={{ fontSize: compact ? 12 : 12.5 }}>
            <thead>
              <tr>
                <th>Zone</th>
                <th className="num">3PM–3PA</th>
                <th className="num">3P%</th>
                <th className="num">Share</th>
              </tr>
            </thead>
            <tbody>
              {zones.map((z) => {
                const isSelected = selectedZone === z.zone;
                return (
                  <tr
                    key={z.zone}
                    className="clickable"
                    onClick={() => setSelectedZone((prev) => (prev === z.zone ? null : z.zone))}
                    style={
                      isSelected
                        ? { background: 'var(--accent-gold-soft)', fontWeight: 700 }
                        : undefined
                    }
                  >
                    <td style={{ fontWeight: 700 }}>
                      {compact ? ZONE_SHORT_LABELS[z.zone] : z.label}
                    </td>
                    <td className="num mono">
                      {z.made}–{z.attempts}
                    </td>
                    <td
                      className="num mono"
                      style={{
                        fontWeight: 700,
                        color:
                          z.attempts === 0
                            ? 'var(--ink-muted)'
                            : z.pct3p >= 36
                            ? 'var(--accent-green)'
                            : z.pct3p < 30
                            ? 'var(--accent-red)'
                            : 'var(--ink-primary)',
                      }}
                    >
                      {z.attempts > 0 ? `${z.pct3p.toFixed(1)}%` : '–'}
                    </td>
                    <td className="num mono" style={{ color: 'var(--ink-secondary)' }}>
                      {z.attempts > 0 ? `${z.sharePct.toFixed(1)}%` : '–'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
