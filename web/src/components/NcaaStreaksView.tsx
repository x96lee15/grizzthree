import { AlertTriangle, Calendar, CheckCircle2, Flame, ShieldAlert, Swords, Trophy } from 'lucide-react';
import { useState } from 'react';
import { formatElapsed, formatPeriodShort } from '../analytics';
import type { NcaaRecentFeedItem, NcaaStreaksPayload, NcaaTrackedTeam } from '../types';

interface NcaaStreaksViewProps {
  data: NcaaStreaksPayload | undefined;
  showBubble?: boolean;
  onShowBubbleChange?: (show: boolean) => void;
  onSelectOaklandLatest?: () => void;
}

function formatLocationPrefix(location: string): string {
  if (location === 'Away') return '@';
  if (location === 'Neutral') return 'vs.';
  return 'vs.';
}

function formatLocalTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'offline';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.replace('T', ' ').replace('+00:00', ' UTC');
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

function formatLocalDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const TRACKED_SCHOOL_ALIASES: Record<string, string[]> = {
  'east tennessee state': ['etsu', 'east tennessee st', 'east tennessee state'],
  'long island': ['liu', 'long island', 'long island university', 'liu sharks', 'liu brooklyn'],
  "mount st. mary's": ["mount st marys", "mount st mary's", "mt st marys", "mt st mary's"],
};

function normSchoolName(raw: string | null | undefined): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/^#\d+\s+/, '')
    .replace(/^\[rv\]\s+/i, '')
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function buildTrackedOpponentLookup(teams: NcaaTrackedTeam[]): Map<string, NcaaTrackedTeam> {
  const map = new Map<string, NcaaTrackedTeam>();
  for (const t of teams) {
    const base = normSchoolName(t.school);
    if (base) map.set(base, t);
    const aliases = TRACKED_SCHOOL_ALIASES[t.school.toLowerCase()] ?? [];
    for (const a of aliases) {
      map.set(normSchoolName(a), t);
    }
  }
  return map;
}

function findTrackedOpponent(
  opponentRaw: string | null | undefined,
  selfSchool: string,
  lookup: Map<string, NcaaTrackedTeam>,
): NcaaTrackedTeam | null {
  const key = normSchoolName(opponentRaw);
  if (!key) return null;
  const hit = lookup.get(key);
  if (!hit) return null;
  if (normSchoolName(hit.school) === normSchoolName(selfSchool)) return null;
  return hit;
}

interface OrderedWatchRow {
  item: NcaaRecentFeedItem;
  clashRole: 'top' | 'bottom' | 'single' | null;
}

function orderStreakWatchFeed(
  items: NcaaRecentFeedItem[],
  lookup: Map<string, NcaaTrackedTeam>,
): OrderedWatchRow[] {
  const byDate = new Map<string, NcaaRecentFeedItem[]>();
  for (const item of items) {
    const list = byDate.get(item.date);
    if (list) list.push(item);
    else byDate.set(item.date, [item]);
  }

  const streakCount = (school: string): number => lookup.get(normSchoolName(school))?.count ?? 0;
  const sortedDates = [...byDate.keys()].sort((a, b) => b.localeCompare(a));
  const ordered: OrderedWatchRow[] = [];

  for (const date of sortedDates) {
    const dayItems = byDate.get(date)!;
    const used = new Set<number>();
    const units: Array<{ rows: OrderedWatchRow[]; maxCount: number }> = [];

    for (let i = 0; i < dayItems.length; i++) {
      if (used.has(i)) continue;
      const a = dayItems[i];
      used.add(i);
      const aKey = normSchoolName(a.school);
      const clashOpp = findTrackedOpponent(a.opponent, a.school, lookup);

      let partnerIdx = -1;
      if (clashOpp) {
        const oppKey = normSchoolName(clashOpp.school);
        for (let j = i + 1; j < dayItems.length; j++) {
          if (used.has(j)) continue;
          const b = dayItems[j];
          if (normSchoolName(b.school) !== oppKey) continue;
          const bClash = findTrackedOpponent(b.opponent, b.school, lookup);
          if (bClash && normSchoolName(bClash.school) === aKey) {
            partnerIdx = j;
            break;
          }
        }
      }

      if (partnerIdx !== -1) {
        used.add(partnerIdx);
        const b = dayItems[partnerIdx];
        const aCnt = streakCount(a.school);
        const bCnt = streakCount(b.school);
        const [first, second] =
          bCnt > aCnt || (bCnt === aCnt && b.school.localeCompare(a.school) < 0) ? [b, a] : [a, b];
        units.push({
          rows: [
            { item: first, clashRole: 'top' },
            { item: second, clashRole: 'bottom' },
          ],
          maxCount: Math.max(aCnt, bCnt),
        });
      } else {
        units.push({
          rows: [{ item: a, clashRole: clashOpp ? 'single' : null }],
          maxCount: streakCount(a.school),
        });
      }
    }

    // Keep same-day rows cleanly ordered by longest streak first (with paired matchups glued together)
    units.sort(
      (u1, u2) =>
        u2.maxCount - u1.maxCount || u1.rows[0].item.school.localeCompare(u2.rows[0].item.school),
    );
    for (const u of units) {
      ordered.push(...u.rows);
    }
  }

  return ordered;
}

export function NcaaStreaksView({
  data,
  showBubble: controlledShowBubble,
  onShowBubbleChange,
  onSelectOaklandLatest,
}: NcaaStreaksViewProps) {
  const [internalShowBubble, setInternalShowBubble] = useState(false);
  const [onlyCloseCalls, setOnlyCloseCalls] = useState(false);
  const showBubble = controlledShowBubble ?? internalShowBubble;
  const setShowBubble = (v: boolean) => {
    setInternalShowBubble(v);
    onShowBubbleChange?.(v);
  };

  if (!data || data.top10.length === 0) {
    return (
      <section className="panel">
        <div className="panel-body" style={{ textAlign: 'center', padding: 48, color: 'var(--ink-secondary)' }}>
          NCAA active 3-point streak data has not been synced yet. Run{' '}
          <code className="mono">python main.py streaks</code> to populate the live leaderboard.
        </div>
      </section>
    );
  }

  const leader = data.top10[0];
  const oakland = data.activeTeams.find((t) => t.isOakland) ?? data.snappedTeams.find((t) => t.isOakland);
  const aheadOfOakland =
    oakland && oakland.rank && oakland.rank > 1 ? data.activeTeams[oakland.rank - 2] : null;
  const behindOakland =
    oakland && oakland.rank && oakland.rank < data.activeTeams.length ? data.activeTeams[oakland.rank] : null;

  const displayedTeams: NcaaTrackedTeam[] = showBubble ? data.activeTeams : data.top10;
  const bubbleCount = Math.max(0, data.activeTeams.length - data.top10.length);
  const todayIso = getLocalTodayIso();
  const playingTodayCount = displayedTeams.filter((t) => t.nextGame?.date === todayIso).length;
  const allTrackedTeams: NcaaTrackedTeam[] = [...data.activeTeams, ...data.snappedTeams];
  const trackedOpponentLookup = buildTrackedOpponentLookup(allTrackedTeams);

  const allCloseCalls = data.closeCalls ?? data.recentGames.filter((g) => g.closeCall);
  const displayedWatchFeed = orderStreakWatchFeed(
    onlyCloseCalls ? allCloseCalls : data.recentGames,
    trackedOpponentLookup,
  );
  const maxStreak = leader?.count || 1;
  const minDisplayed = displayedTeams[displayedTeams.length - 1]?.count ?? 0;

  return (
    <div className="panel-stack">
      {data.snappedTeams.length > 0 && (
        <div
          className="notice-banner"
          style={{
            background: 'var(--accent-red-soft)',
            borderColor: 'hsl(354 64% 78%)',
            color: 'var(--accent-red)',
            marginBottom: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <ShieldAlert size={16} />
            <strong>Streak Snapped Alert:</strong>
            {data.snappedTeams.map((st) => (
              <span key={st.school}>
                <strong>{st.school}</strong> ended at{' '}
                <span className="mono">{st.snappedAt?.toLocaleString() ?? '—'}</span> games on{' '}
                <span className="mono">{st.snappedDate}</span> vs. {st.snappedOpponent} ({st.snappedLine})
              </span>
            ))}
          </div>
        </div>
      )}

      <section className="summary-strip" style={{ marginBottom: 0 }} aria-label="NCAA active streak highlights">
        <div className="summary-cell">
          <div className="summary-label">#1 National Leader</div>
          <div className="summary-value">
            <span>{leader.school}</span>
            <span className="mono" style={{ color: 'var(--accent-gold)' }}>
              {leader.count.toLocaleString()}
            </span>
          </div>
          <div className="summary-sub">
            {leader.conference} · As of <span className="mono">{leader.asOfDate}</span>
          </div>
        </div>

        <div
          className="summary-cell"
          style={onSelectOaklandLatest ? { cursor: 'pointer' } : undefined}
          onClick={onSelectOaklandLatest}
        >
          <div className="summary-label">Oakland National Rank</div>
          <div className="summary-value">
            <span className="mono" style={{ color: 'var(--accent-gold)' }}>
              {data.oaklandRank ? `#${data.oaklandRank}` : '—'}
            </span>
            <span className="mono">{oakland ? oakland.count.toLocaleString() : '—'}</span>
          </div>
          <div className="summary-sub">
            {aheadOfOakland && oakland
              ? `${aheadOfOakland.count - oakland.count} behind ${aheadOfOakland.school}`
              : 'Leading NCAA Division I'}
            {behindOakland && oakland ? ` · +${oakland.count - behindOakland.count} ahead of ${behindOakland.school}` : ''}
          </div>
        </div>

        <div
          className="summary-cell"
          style={allCloseCalls.length > 0 ? { cursor: 'pointer' } : undefined}
          onClick={() => {
            if (allCloseCalls.length > 0) setOnlyCloseCalls((v) => !v);
          }}
          title={allCloseCalls.length > 0 ? 'Click to filter the Streak Watch Log to all season close calls' : undefined}
        >
          <div className="summary-label">Season Close Calls (1–2 3PM or 2H 1st 3)</div>
          <div className="summary-value">
            <span className="mono" style={{ color: allCloseCalls.length > 0 ? 'var(--accent-amber)' : 'var(--accent-green)' }}>
              {allCloseCalls.length}
            </span>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
              {allCloseCalls.length === 1 ? 'scare' : 'scares'}
            </span>
          </div>
          <div className="summary-sub">
            {allCloseCalls.length > 0
              ? allCloseCalls
                  .slice(0, 2)
                  .map((c) => `${c.school} (${c.threePm}–${c.threePa ?? '?'})`)
                  .join(' · ')
              : 'No season 1–2 3PM or 2nd-half scares'}
          </div>
        </div>

        <div className="summary-cell">
          <div className="summary-label">Tracked Status</div>
          <div className="summary-value">
            <span className="mono" style={{ color: data.snappedTeams.length > 0 ? 'var(--accent-red)' : 'var(--accent-green)' }}>
              {data.activeTeams.length}/{data.trackedCount}
            </span>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>intact</span>
          </div>
          <div className="summary-sub">
            {data.syncedAt ? `Synced ${formatLocalDate(data.syncedAt)} via ESPN` : 'Baseline SID snapshot'}
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Trophy size={16} style={{ color: 'var(--accent-gold)' }} />
              NCAA Division I Longest Active 3-Point Streaks (Top 10)
              {playingTodayCount > 0 && (
                <span className="badge win" style={{ fontSize: 11, fontWeight: 800 }}>
                  {playingTodayCount} Playing Today
                </span>
              )}
            </h2>
            <p className="panel-desc">
              Live-checked against ESPN box scores after each game. Any program that goes 0-for-X drops off automatically.
            </p>
          </div>
          {bubbleCount > 0 && (
            <div className="segmented">
              <button
                type="button"
                className={`segmented-btn ${!showBubble ? 'active' : ''}`}
                onClick={() => setShowBubble(false)}
              >
                Top 10
              </button>
              <button
                type="button"
                className={`segmented-btn ${showBubble ? 'active' : ''}`}
                onClick={() => setShowBubble(true)}
              >
                All Tracked ({data.activeTeams.length})
              </button>
            </div>
          )}
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th className="num">Rk</th>
                <th>School</th>
                <th>Conference</th>
                <th className="num">Active Streak</th>
                <th className="num">vs. OU</th>
                <th>Latest Game</th>
                <th>Next Game</th>
                <th>Streak Origin</th>
              </tr>
            </thead>
            <tbody>
              {displayedTeams.map((t) => {
                const pctBar =
                  maxStreak > minDisplayed
                    ? 24 + ((t.count - minDisplayed) / (maxStreak - minDisplayed)) * 76
                    : 100;
                const lg = t.latestGame;
                const isSecondHalfFirst3 =
                  lg?.first3ptPeriod !== null &&
                  lg?.first3ptPeriod !== undefined &&
                  Number(lg.first3ptPeriod) >= 2;
                const isClose =
                  lg?.threePm !== null &&
                  lg?.threePm !== undefined &&
                  lg.threePm >= 1 &&
                  (lg.threePm <= 2 || isSecondHalfFirst3);
                const delta = t.deltaVsOakland ?? 0;
                const latestClashOpp = lg ? findTrackedOpponent(lg.opponent, t.school, trackedOpponentLookup) : null;
                const nextClashOpp = t.nextGame
                  ? findTrackedOpponent(t.nextGame.opponent, t.school, trackedOpponentLookup)
                  : null;

                return (
                  <tr
                    key={t.school}
                    className={t.isOakland && onSelectOaklandLatest ? 'clickable' : undefined}
                    onClick={t.isOakland ? onSelectOaklandLatest : undefined}
                    style={
                      t.isOakland
                        ? {
                            background: 'var(--accent-gold-soft)',
                            boxShadow: 'inset 4px 0 0 var(--accent-gold)',
                          }
                        : undefined
                    }
                  >
                    <td className="num mono" style={{ fontWeight: 800 }}>
                      {t.rank}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontWeight: t.isOakland ? 800 : 700 }}>{t.school}</span>
                        {t.isOakland && <span className="badge gold">OU</span>}
                        {t.rank && t.rank > 10 && <span className="badge neutral">Bubble</span>}
                      </div>
                    </td>
                    <td style={{ color: 'var(--ink-secondary)', fontSize: 12.5 }}>{t.conference}</td>
                    <td className="num">
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                        <div className="bar-meter" style={{ width: 92 }}>
                          <div
                            className="bar-meter-fill"
                            style={{
                              width: `${pctBar.toFixed(1)}%`,
                              background: t.isOakland
                                ? 'linear-gradient(90deg, #8c6d1f, #d8b75c)'
                                : t.rank === 1
                                ? 'linear-gradient(90deg, #1d4ed8, #3b82f6)'
                                : undefined,
                            }}
                          />
                        </div>
                        <strong className="mono" style={{ fontSize: 14, minWidth: 48, textAlign: 'right' }}>
                          {t.count.toLocaleString()}
                        </strong>
                      </div>
                    </td>
                    <td className="num mono" style={{ fontSize: 12.5 }}>
                      {t.isOakland ? (
                        <span style={{ color: 'var(--accent-gold)', fontWeight: 700 }}>—</span>
                      ) : delta > 0 ? (
                        <span style={{ color: 'var(--ink-secondary)' }}>+{delta}</span>
                      ) : (
                        <span style={{ color: 'var(--accent-green)', fontWeight: 600 }}>{delta}</span>
                      )}
                    </td>
                    <td style={{ fontSize: 12.5 }}>
                      {lg && lg.threePm !== null ? (
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span className="mono" style={{ color: 'var(--ink-muted)' }}>
                              {lg.date.slice(5)}
                            </span>
                            <span>
                              {formatLocationPrefix(lg.location)} {lg.opponent}
                            </span>
                            <span className={`badge ${isClose ? 'warn' : 'win'}`}>
                              {lg.threePm}–{lg.threePa ?? '?'}
                            </span>
                            {isClose && (
                              <span
                                title={
                                  isSecondHalfFirst3 && (lg?.threePm ?? 0) > 2
                                    ? `Close call: first 3-pointer came in ${formatPeriodShort(lg?.first3ptPeriod ?? null)} (${lg?.first3ptClock ?? ''})`
                                    : 'Close call: made only 1 or 2 three-pointers'
                                }
                                style={{ color: 'var(--accent-amber)', display: 'inline-flex' }}
                              >
                                <AlertTriangle size={13} />
                              </span>
                            )}
                          </div>
                          {latestClashOpp && (
                            <span
                              title={`Streak vs. Streak clash: #${t.rank ?? '?'} ${t.school} (${t.count.toLocaleString()}) vs. #${latestClashOpp.rank ?? '?'} ${latestClashOpp.school} (${latestClashOpp.count.toLocaleString()})`}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                                padding: '2px 6px',
                                borderRadius: 999,
                                fontSize: 10.5,
                                fontWeight: 800,
                                background: 'hsl(265 72% 95%)',
                                color: 'hsl(265 62% 38%)',
                                border: '1px solid hsl(265 55% 82%)',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              <Swords size={10} /> Streak vs. Streak (#{t.rank ?? '?'} vs. #{latestClashOpp.rank ?? '?'})
                            </span>
                          )}
                        </div>
                      ) : (
                        <span style={{ color: 'var(--ink-muted)' }}>
                          Through <span className="mono">{t.asOfDate}</span>
                        </span>
                      )}
                    </td>
                    <td
                      style={{
                        fontSize: 12.5,
                        color:
                          t.nextGame?.date === todayIso || nextClashOpp ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                        background:
                          t.nextGame?.date === todayIso && !t.isOakland
                            ? 'hsl(145 55% 96%)'
                            : nextClashOpp && !t.isOakland
                              ? 'hsl(265 65% 97.5%)'
                              : undefined,
                      }}
                    >
                      {t.nextGame ? (
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            {t.nextGame.date === todayIso ? (
                              <>
                                <span
                                  className="badge win"
                                  style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '0.04em' }}
                                >
                                  TODAY
                                </span>
                                <strong style={{ color: 'var(--ink-primary)' }}>
                                  {formatLocationPrefix(t.nextGame.location)} {t.nextGame.opponent}
                                </strong>
                                {t.nextGame.tipoffEt && (
                                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--accent-green)', fontWeight: 700 }}>
                                    {t.nextGame.tipoffEt}
                                  </span>
                                )}
                              </>
                            ) : (
                              <>
                                <Calendar size={12} style={{ color: 'var(--ink-muted)' }} />
                                <span className="mono">{t.nextGame.date.slice(5)}</span>{' '}
                                <span style={{ fontWeight: nextClashOpp ? 700 : 400 }}>
                                  {formatLocationPrefix(t.nextGame.location)} {t.nextGame.opponent}
                                </span>
                              </>
                            )}
                          </span>
                          {nextClashOpp && (
                            <span
                              title={`Upcoming Streak vs. Streak: #${t.rank ?? '?'} ${t.school} (${t.count.toLocaleString()}) vs. #${nextClashOpp.rank ?? '?'} ${nextClashOpp.school} (${nextClashOpp.count.toLocaleString()})`}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                                padding: '2px 7px',
                                borderRadius: 999,
                                fontSize: 10.5,
                                fontWeight: 800,
                                background: 'hsl(265 72% 95%)',
                                color: 'hsl(265 62% 38%)',
                                border: '1px solid hsl(265 55% 82%)',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              <Swords size={10} /> Streak vs. Streak (#{t.rank ?? '?'} vs. #{nextClashOpp.rank ?? '?'})
                            </span>
                          )}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                      {t.lastZeroDate ? (
                        <>
                          Last 0-for: <span className="mono">{t.lastZeroDate}</span> {t.lastZeroNote}
                        </>
                      ) : (
                        t.lastZeroNote
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="table-footer">
          <span>{data.sourceNote}</span>
          <span className="mono">Updated {formatLocalTimestamp(data.syncedAt)}</span>
        </div>
      </section>

      {data.recentGames.length > 0 && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <Flame size={15} style={{ color: 'var(--accent-gold)' }} />
                {onlyCloseCalls
                  ? `All Season Close Calls (${allCloseCalls.length} scares since baseline)`
                  : `Recent Streak Watch Log (${data.recentGames.length} most recent games)`}
              </h2>
              <p className="panel-desc">
                {onlyCloseCalls
                  ? 'Every 1–2 3PM or 2nd-half first-3PT scare across all tracked NCAA programs this season'
                  : 'Most recent completed games across the tracked NCAA Top 12 — switch to Season Close Calls to view all scares from the full season'}
              </p>
            </div>
            {allCloseCalls.length > 0 && (
              <div className="segmented" role="group" aria-label="Filter recent streak watch log">
                <button
                  type="button"
                  className={`segmented-btn ${!onlyCloseCalls ? 'active' : ''}`}
                  onClick={() => setOnlyCloseCalls(false)}
                >
                  Recent ({data.recentGames.length})
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${onlyCloseCalls ? 'active' : ''}`}
                  onClick={() => setOnlyCloseCalls(true)}
                >
                  Season Close Calls ({allCloseCalls.length})
                </button>
              </div>
            )}
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Program</th>
                  <th>Opponent</th>
                  <th>Result</th>
                  <th className="num">3PT Made–Att</th>
                  <th className="num">1st 3PT Time</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {displayedWatchFeed.map(({ item, clashRole }, idx) => {
                  const clashOpp = findTrackedOpponent(item.opponent, item.school, trackedOpponentLookup);
                  const selfTeam = trackedOpponentLookup.get(normSchoolName(item.school));
                  const rowClass =
                    clashRole === 'top'
                      ? 'clash-pair-top'
                      : clashRole === 'bottom'
                        ? 'clash-pair-bottom'
                        : clashRole === 'single'
                          ? 'clash-single'
                          : undefined;
                  return (
                  <tr
                    key={`${item.school}-${item.date}-${idx}`}
                    className={rowClass}
                    style={
                      item.isOakland
                        ? { background: 'var(--accent-gold-soft)' }
                        : clashOpp
                          ? { background: 'hsl(265 65% 98%)' }
                          : undefined
                    }
                  >
                    <td className="mono">{item.date}</td>
                    <td style={{ fontWeight: 700 }}>
                      {item.school}
                      {item.isOakland && (
                        <span className="badge gold" style={{ marginLeft: 6 }}>
                          OU
                        </span>
                      )}
                    </td>
                    <td>
                      <span className="loc-tag" style={{ marginRight: 6 }}>
                        {item.location}
                      </span>
                      <span style={{ fontWeight: clashOpp ? 700 : 400 }}>{item.opponent}</span>
                      {clashOpp && (
                        <span
                          title={`Streak vs. Streak: #${selfTeam?.rank ?? '?'} ${item.school} vs. #${clashOpp.rank ?? '?'} ${clashOpp.school} (${clashOpp.count.toLocaleString()}-game streak)`}
                          style={{
                            marginLeft: 7,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                            padding: '2px 7px',
                            borderRadius: 999,
                            fontSize: 10.5,
                            fontWeight: 800,
                            background: 'hsl(265 72% 95%)',
                            color: 'hsl(265 62% 38%)',
                            border: '1px solid hsl(265 55% 82%)',
                            whiteSpace: 'nowrap',
                            verticalAlign: 'middle',
                          }}
                        >
                          <Swords size={10} /> Streak vs. Streak (#{selfTeam?.rank ?? '?'} vs. #{clashOpp.rank ?? '?'})
                        </span>
                      )}
                    </td>
                    <td>
                      {item.result && (
                        <span className={`badge ${item.result === 'W' ? 'win' : 'loss'}`} style={{ marginRight: 6 }}>
                          {item.result}
                        </span>
                      )}
                      <span className="mono">{item.score ?? '—'}</span>
                    </td>
                    <td className="num mono" style={{ fontWeight: 700 }}>
                      {item.threePm ?? '—'}–{item.threePa ?? '—'}
                    </td>
                    <td className="num mono">
                      {item.first3ptClock && item.first3ptPeriod ? (
                        <span
                          title={
                            item.first3ptPlayer
                              ? `${item.first3ptPlayer} · ${formatPeriodShort(item.first3ptPeriod)} ${item.first3ptClock}${item.first3ptElapsedSec !== null && item.first3ptElapsedSec !== undefined ? ` (${formatElapsed(item.first3ptElapsedSec)} elapsed)` : ''}`
                              : `${formatPeriodShort(item.first3ptPeriod)} ${item.first3ptClock}`
                          }
                        >
                          <span
                            className={`badge ${item.first3ptPeriod === '1' ? 'neutral' : 'warn'}`}
                            style={{ marginRight: 6 }}
                          >
                            {formatPeriodShort(item.first3ptPeriod)} {item.first3ptClock}
                          </span>
                          {item.first3ptElapsedSec !== null && item.first3ptElapsedSec !== undefined && (
                            <span style={{ color: 'var(--ink-muted)', fontSize: 11.5 }}>
                              {formatElapsed(item.first3ptElapsedSec)}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--ink-muted)' }}>—</span>
                      )}
                    </td>
                    <td>
                      {item.snapped ? (
                        <span className="badge loss">SNAPPED</span>
                      ) : item.closeCall ? (
                        <span
                          className="badge warn"
                          title={
                            item.first3ptPeriod && Number(item.first3ptPeriod) >= 2
                              ? `First 3-pointer didn't fall until ${formatPeriodShort(item.first3ptPeriod)} ${item.first3ptClock ?? ''}`
                              : `Only ${item.threePm} made 3-pointer${item.threePm === 1 ? '' : 's'}`
                          }
                        >
                          Close Call
                        </span>
                      ) : (
                        <span className="badge win" style={{ gap: 4 }}>
                          <CheckCircle2 size={11} /> Extended
                        </span>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
