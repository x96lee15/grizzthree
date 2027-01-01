import {
  Activity,
  BarChart3,
  CheckCircle2,
  Film,
  Flame,
  RefreshCw,
  Table2,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { canonicalPlayerKey, computeHeadlineStats, formatElapsed, formatPeriodShort } from './analytics';
import { loadDataset, syncCurrentSeason } from './api';
import { DeepAnalyticsView } from './components/DeepAnalyticsView';
import { GameDossierDrawer } from './components/GameDossierDrawer';
import { GameLogTable } from './components/GameLogTable';
import { MediaView, recordBookGameHasMedia, recordBookGameToSyntheticRecord } from './components/MediaView';
import { NcaaStreaksView } from './components/NcaaStreaksView';
import { PlayerDossierDrawer } from './components/PlayerDossierDrawer';
import { PlayersView } from './components/PlayersView';
import { SeasonsView } from './components/SeasonsView';
import { StreaksView } from './components/StreaksView';
import { TimingHistogramView } from './components/TimingHistogramView';
import type { DatasetPayload, GameRecord } from './types';

type TabKey = 'games' | 'timing' | 'analytics' | 'streaks' | 'ncaa' | 'players' | 'seasons' | 'media';
type AnalyticsSubTab = 'clutch' | 'vault' | 'shotchart' | 'formula' | 'opponents' | 'power';
type PlayersSubTab = 'first3' | 'career' | 'explosions';
type NcaaSubTab = 'top10' | 'all';

interface RouteState {
  tab: TabKey;
  analyticsSub: AnalyticsSubTab;
  playersSub: PlayersSubTab;
  ncaaSub: NcaaSubTab;
}

function routeToPath(r: RouteState): string {
  switch (r.tab) {
    case 'games':
      return '/';
    case 'timing':
      return '/timing';
    case 'analytics':
      if (r.analyticsSub === 'vault') return '/analytics/vault';
      if (r.analyticsSub === 'shotchart') return '/analytics/shotchart';
      if (r.analyticsSub === 'formula') return '/analytics/winning-formula';
      if (r.analyticsSub === 'opponents') return '/analytics/opponents';
      if (r.analyticsSub === 'power') return '/analytics/power-wins';
      return '/analytics/clutch';
    case 'streaks':
      return '/streaks';
    case 'ncaa':
      return r.ncaaSub === 'all' ? '/ncaa-top-10/all' : '/ncaa-top-10';
    case 'players':
      if (r.playersSub === 'career') return '/players/career';
      if (r.playersSub === 'explosions') return '/players/explosions';
      return '/players/first-3';
    case 'seasons':
      return '/seasons';
    case 'media':
      return '/media';
  }
}

function routeToTitle(r: RouteState): string {
  switch (r.tab) {
    case 'games':
      return "GrizzThree — Oakland University Men's Basketball 3-Point Tracker";
    case 'timing':
      return 'Timing & Histogram — GrizzThree';
    case 'analytics':
      if (r.analyticsSub === 'vault') return '4-Point Plays, Buzzer Beaters & 5-Min Bursts — Analytics — GrizzThree';
      if (r.analyticsSub === 'shotchart') return '3-Point Shot Chart & 5-Zone Map — Analytics — GrizzThree';
      if (r.analyticsSub === 'formula') return 'Winning Formula & Splits — Analytics — GrizzThree';
      if (r.analyticsSub === 'opponents') return 'Opponents & Rivals — Analytics — GrizzThree';
      if (r.analyticsSub === 'power') return 'Power Conference Wins — Analytics — GrizzThree';
      return 'Clutch, Duos & Droughts — Analytics — GrizzThree';
    case 'streaks':
      return 'In-Game Streaks — GrizzThree';
    case 'ncaa':
      return 'NCAA Top 10 — GrizzThree';
    case 'players':
      if (r.playersSub === 'career') return 'Career 3PT Leaders — Players — GrizzThree';
      if (r.playersSub === 'explosions') return '7+ 3PM Single-Game Explosions — Players — GrizzThree';
      return 'First 3-Pointer Leaders — Players — GrizzThree';
    case 'seasons':
      return 'Seasons & Trends — GrizzThree';
    case 'media':
      return 'Media & Archival Box Score Clippings — GrizzThree';
  }
}

function parseRouteFromPath(pathname: string): RouteState {
  const cleaned = pathname
    .replace(/^\/grizzthree(?=\/|$)/i, '')
    .replace(/\/+$/, '')
    .toLowerCase();

  const base: RouteState = {
    tab: 'games',
    analyticsSub: 'clutch',
    playersSub: 'first3',
    ncaaSub: 'top10',
  };

  if (cleaned === '/timing') return { ...base, tab: 'timing' };
  if (cleaned === '/streaks') return { ...base, tab: 'streaks' };
  if (cleaned === '/seasons') return { ...base, tab: 'seasons' };
  if (cleaned === '/media') return { ...base, tab: 'media' };

  if (cleaned === '/analytics' || cleaned === '/analytics/clutch') {
    return { ...base, tab: 'analytics', analyticsSub: 'clutch' };
  }
  if (cleaned === '/analytics/vault' || cleaned === '/analytics/4pt-plays') {
    return { ...base, tab: 'analytics', analyticsSub: 'vault' };
  }
  if (cleaned === '/analytics/shotchart' || cleaned === '/analytics/shot-chart') {
    return { ...base, tab: 'analytics', analyticsSub: 'shotchart' };
  }
  if (cleaned === '/analytics/winning-formula' || cleaned === '/analytics/formula') {
    return { ...base, tab: 'analytics', analyticsSub: 'formula' };
  }
  if (cleaned === '/analytics/opponents') {
    return { ...base, tab: 'analytics', analyticsSub: 'opponents' };
  }
  if (cleaned === '/analytics/power-wins' || cleaned === '/analytics/power' || cleaned === '/power-wins') {
    return { ...base, tab: 'analytics', analyticsSub: 'power' };
  }

  if (cleaned === '/ncaa-top-10' || cleaned === '/ncaa') {
    return { ...base, tab: 'ncaa', ncaaSub: 'top10' };
  }
  if (cleaned === '/ncaa-top-10/all' || cleaned === '/ncaa/all') {
    return { ...base, tab: 'ncaa', ncaaSub: 'all' };
  }

  if (cleaned === '/players' || cleaned === '/players/first-3') {
    return { ...base, tab: 'players', playersSub: 'first3' };
  }
  if (cleaned === '/players/career') {
    return { ...base, tab: 'players', playersSub: 'career' };
  }
  if (cleaned === '/players/explosions') {
    return { ...base, tab: 'players', playersSub: 'explosions' };
  }

  return base;
}

function resolveGameFromParam(payload: DatasetPayload, rawParam: string | null): GameRecord | null {
  if (!rawParam) return null;
  const param = rawParam.trim();
  if (!param) return null;
  const fromGames =
    payload.games.find((g) => `${g.gameDate}_${g.gameId}` === param) ??
    payload.games.find((g) => g.gameDate === param) ??
    payload.games.find((g) => g.gameId === param) ??
    null;
  if (fromGames) return fromGames;
  for (const s of payload.historicalRecordBook?.seasons ?? []) {
    const rb = s.games.find((g) => g.gameDate === param || `rb_${g.gameDate}` === param);
    if (rb && recordBookGameHasMedia(rb)) return recordBookGameToSyntheticRecord(s.season, rb);
  }
  return null;
}

function resolvePlayerFromParam(payload: DatasetPayload, rawParam: string | null): string | null {
  if (!rawParam) return null;
  const key = canonicalPlayerKey(rawParam);
  if (!key) return null;
  const careerMatch = payload.deepAnalytics?.playerCareer3pt.find((p) => canonicalPlayerKey(p.player) === key);
  if (careerMatch) return careerMatch.player;
  const rosterMatch = payload.currentRoster?.players.find((p) => canonicalPlayerKey(p.name) === key);
  if (rosterMatch) return rosterMatch.name;
  const first3Match = payload.games.find((g) => canonicalPlayerKey(g.first3ptPlayer) === key);
  if (first3Match?.first3ptPlayer) return first3Match.first3ptPlayer;
  return rawParam.trim() || null;
}

function buildDossierSearch(params: { game?: string | null; player?: string | null }): string {
  const sp = new URLSearchParams();
  if (params.game) sp.set('game', params.game);
  else if (params.player) sp.set('player', params.player);
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export default function App() {
  const [route, setRoute] = useState<RouteState>(() =>
    typeof window !== 'undefined'
      ? parseRouteFromPath(window.location.pathname)
      : { tab: 'games', analyticsSub: 'clutch', playersSub: 'first3', ncaaSub: 'top10' },
  );
  const tab = route.tab;
  const [payload, setPayload] = useState<DatasetPayload | null>(null);
  const [dataMode, setDataMode] = useState<'api' | 'static'>('static');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [seasonFilter, setSeasonFilter] = useState<string>('All');
  const [selectedGame, setSelectedGame] = useState<GameRecord | null>(null);
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null);

  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone?: 'info' | 'warning' } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadDataset()
      .then(({ data, mode }) => {
        if (!cancelled) {
          setPayload(data);
          setDataMode(mode);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load data');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const stats = useMemo(() => (payload ? computeHeadlineStats(payload.games) : null), [payload]);

  useEffect(() => {
    if (!selectedGame && !selectedPlayer) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [selectedGame, selectedPlayer]);

  const handleSync = async () => {
    setSyncing(true);
    setNotice(null);
    try {
      const latestSeason = payload?.seasons[0] ?? '2026-27';
      const res = await syncCurrentSeason(latestSeason);
      if (res.data) {
        setPayload(res.data);
        setDataMode('api');
      }
      setNotice({ text: res.message, tone: res.synced ? 'info' : 'warning' });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : 'Sync failed', tone: 'warning' });
    } finally {
      setSyncing(false);
    }
  };

  const navigateRoute = (patch: Partial<RouteState>) => {
    setSelectedGame(null);
    setSelectedPlayer(null);
    setRoute((prev) => {
      const next = { ...prev, ...patch };
      if (typeof window !== 'undefined') {
        const targetPath = routeToPath(next);
        if (window.location.pathname !== targetPath || window.location.search !== '') {
          window.history.pushState(next, '', targetPath);
        }
      }
      return next;
    });
  };

  const navigateTab = (nextTab: TabKey) => {
    navigateRoute({ tab: nextTab });
  };

  const openGameDossier = (g: GameRecord) => {
    setSelectedPlayer(null);
    setSelectedGame(g);
    if (typeof window !== 'undefined') {
      const targetUrl = `${window.location.pathname}${buildDossierSearch({ game: g.gameDate })}`;
      if (`${window.location.pathname}${window.location.search}` !== targetUrl) {
        window.history.pushState(route, '', targetUrl);
      }
    }
  };

  const openPlayerDossier = (playerName: string) => {
    setSelectedGame(null);
    setSelectedPlayer(playerName);
    if (typeof window !== 'undefined') {
      const targetUrl = `${window.location.pathname}${buildDossierSearch({ player: playerName })}`;
      if (`${window.location.pathname}${window.location.search}` !== targetUrl) {
        window.history.pushState(route, '', targetUrl);
      }
    }
  };

  const closeDossiers = () => {
    setSelectedGame(null);
    setSelectedPlayer(null);
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (sp.has('game') || sp.has('player')) {
        sp.delete('game');
        sp.delete('player');
        const nextSearch = sp.toString() ? `?${sp.toString()}` : '';
        window.history.pushState(route, '', `${window.location.pathname}${nextSearch}`);
      }
    }
  };

  // Sync deep-linked ?game=... or ?player=... query params on initial load and browser back/forward
  useEffect(() => {
    if (!payload) return;
    const syncFromLocation = () => {
      const sp = new URLSearchParams(window.location.search);
      const gameParam = sp.get('game');
      const playerParam = sp.get('player');
      if (gameParam) {
        const foundGame = resolveGameFromParam(payload, gameParam);
        setSelectedPlayer(null);
        setSelectedGame(foundGame);
      } else if (playerParam) {
        const foundPlayer = resolvePlayerFromParam(payload, playerParam);
        setSelectedGame(null);
        setSelectedPlayer(foundPlayer);
      } else {
        setSelectedGame(null);
        setSelectedPlayer(null);
      }
    };
    syncFromLocation();
    const onPopState = () => {
      setRoute(parseRouteFromPath(window.location.pathname));
      syncFromLocation();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [payload]);

  useEffect(() => {
    if (payload) return;
    const onPopState = () => {
      setRoute(parseRouteFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [payload]);

  const navTabsRef = useRef<HTMLElement | null>(null);
  const prevTabRef = useRef<TabKey>(tab);

  useEffect(() => {
    if (prevTabRef.current !== tab) {
      prevTabRef.current = tab;
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
  }, [tab]);

  useEffect(() => {
    if (selectedGame) {
      const prep = selectedGame.location === 'Away' ? 'at' : 'vs.';
      document.title = `Oakland ${prep} ${selectedGame.opponent} (${selectedGame.gameDate}) | GrizzThree`;
    } else if (selectedPlayer) {
      document.title = `${selectedPlayer} — 3PT Career Dossier | GrizzThree`;
    } else {
      document.title = routeToTitle(route);
    }
    const canonicalPath = routeToPath(route);
    const canonicalHref = `https://grizzthree.com${canonicalPath === '/' ? '/' : `${canonicalPath}/`}`;
    const canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonicalEl) canonicalEl.href = canonicalHref;
    const ogUrlEl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (ogUrlEl) ogUrlEl.content = canonicalHref;
    const navEl = navTabsRef.current;
    const activeBtn = navEl?.querySelector<HTMLElement>('.nav-tab.active');
    if (navEl && activeBtn) {
      const targetLeft = activeBtn.offsetLeft - (navEl.clientWidth - activeBtn.clientWidth) / 2;
      navEl.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
    }
  }, [route, selectedGame, selectedPlayer]);

  const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement>, nextTab: TabKey) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    navigateTab(nextTab);
  };

  const handleJumpToSeason = (season: string) => {
    setSeasonFilter(season);
    navigateTab('games');
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <a
            href="/"
            className="brand"
            onClick={(e) => {
              e.preventDefault();
              navigateTab('games');
            }}
          >
            <div className="brand-mark" aria-hidden="true">
              <img
                src={`${import.meta.env.BASE_URL}logos/oakland-2021-present.png`}
                alt=""
                className="brand-mark-img"
              />
            </div>
            <div className="brand-title">
              <span className="brand-name">GrizzThree</span>
              <span className="brand-sub">Oakland University Men&apos;s Basketball · 3PT Archive</span>
            </div>
          </a>

          <nav ref={navTabsRef} className="nav-tabs" aria-label="Primary navigation">
            <a
              href="/"
              className={`nav-tab ${tab === 'games' ? 'active' : ''}`}
              aria-current={tab === 'games' ? 'page' : undefined}
              onClick={(e) => handleNavClick(e, 'games')}
            >
              <Table2 size={14} /> Game Log
            </a>
            <a
              href="/timing/"
              className={`nav-tab ${tab === 'timing' ? 'active' : ''}`}
              aria-current={tab === 'timing' ? 'page' : undefined}
              onClick={(e) => handleNavClick(e, 'timing')}
            >
              <BarChart3 size={14} /> Timing
            </a>
            <a
              href="/analytics/clutch/"
              className={`nav-tab ${tab === 'analytics' ? 'active' : ''}`}
              aria-current={tab === 'analytics' ? 'page' : undefined}
              onClick={(e) => handleNavClick(e, 'analytics')}
            >
              <Activity size={14} /> Analytics
            </a>
            <a
              href="/streaks/"
              className={`nav-tab ${tab === 'streaks' ? 'active' : ''}`}
              aria-current={tab === 'streaks' ? 'page' : undefined}
              onClick={(e) => handleNavClick(e, 'streaks')}
            >
              <Flame size={14} /> In-Game Streaks
            </a>
            <a
              href="/ncaa-top-10/"
              className={`nav-tab ${tab === 'ncaa' ? 'active' : ''}`}
              aria-current={tab === 'ncaa' ? 'page' : undefined}
              onClick={(e) => handleNavClick(e, 'ncaa')}
            >
              <Trophy size={14} /> NCAA Top 10
            </a>
            <a
              href="/players/first-3/"
              className={`nav-tab ${tab === 'players' ? 'active' : ''}`}
              aria-current={tab === 'players' ? 'page' : undefined}
              onClick={(e) => handleNavClick(e, 'players')}
            >
              <Users size={14} /> Players
            </a>
            <a
              href="/seasons/"
              className={`nav-tab ${tab === 'seasons' ? 'active' : ''}`}
              aria-current={tab === 'seasons' ? 'page' : undefined}
              onClick={(e) => handleNavClick(e, 'seasons')}
            >
              <TrendingUp size={14} /> Seasons &amp; Trends
            </a>
            <a
              href="/media/"
              className={`nav-tab ${tab === 'media' ? 'active' : ''}`}
              aria-current={tab === 'media' ? 'page' : undefined}
              onClick={(e) => handleNavClick(e, 'media')}
            >
              <Film size={14} /> Media
            </a>
          </nav>

          {dataMode === 'api' && (
            <div className="topbar-actions">
              <button
                type="button"
                className="sync-btn"
                onClick={handleSync}
                disabled={syncing}
                title="Scrape latest games from goldengrizzlies.com via local API server"
              >
                <RefreshCw size={13} className={syncing ? 'spin' : ''} />
                {syncing ? 'Syncing...' : `Sync ${payload?.seasons[0] ?? '2026-27'}`}
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="main-container">
        <div className="page-header">
          <div>
            <h1>Oakland University Men&apos;s Basketball 3-Point Statistics</h1>
            <p className="page-subtitle">
              Play-by-play and box score 3-point archive across{' '}
              <span className="mono">{payload?.seasons.length ?? 23}</span> seasons (
              {payload?.seasons.length
                ? `${payload.seasons[payload.seasons.length - 1]} through ${payload.seasons[0]}`
                : '2004-05 through 2026-27'}
              ) · Exhibition games excluded · Normalized player &amp; opponent names.
            </p>
          </div>

          {payload && (
            <div className="meta-inline">
              <span className="meta-chip">
                Through <strong className="mono">{payload.asOfDate}</strong> ·{' '}
                <span className="mono">{payload.totalGames}</span> Games
              </span>
              <span className="meta-chip verified">
                <CheckCircle2 size={13} />{' '}
                <span className="mono">
                  {payload.pbpGames}/{payload.totalGames}
                </span>{' '}
                Play-by-Play Verified
              </span>
              {dataMode === 'api' && <span className="meta-chip gold">Live API Connected</span>}
            </div>
          )}
        </div>

        {notice && (
          <div className={`notice-banner ${notice.tone === 'warning' ? 'warning' : ''}`}>
            <span>{notice.text}</span>
            <button type="button" className="notice-close" onClick={() => setNotice(null)}>
              ✕
            </button>
          </div>
        )}

        {error && (
          <div className="notice-banner warning">
            <span>{error}</span>
          </div>
        )}

        {payload?.streak && (
          <section className="streak-banner" aria-label="Oakland consecutive games with a made 3-pointer streak">
            <div className="streak-left">
              <div className="streak-eyebrow">
                <span className="streak-dot" aria-hidden="true" />
                <Flame size={13} />
                {payload.streak.active ? 'Active 3-Pointer Streak' : '3-Pointer Streak Ended'}
                {payload.streak.yearsActive !== null && ` · ${payload.streak.yearsActive} Years`}
              </div>
              <div className="streak-figure">
                <span className="streak-number">{payload.streak.count.toLocaleString()}</span>
                <span className="streak-caption">Consecutive Games With a Made 3-Pointer</span>
              </div>
              <div className="streak-context">
                Last 0-3PT game: <strong>Jan. 30, 1988 vs. {payload.streak.lastZeroOpponent}</strong> ·{' '}
                {payload.streak.ncaaRankNote}
                {payload.ncaaStreaks && tab !== 'ncaa' && (
                  <>
                    {' · '}
                    <button
                      type="button"
                      onClick={() => navigateTab('ncaa')}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: 0,
                        color: '#f2d57e',
                        fontWeight: 700,
                        cursor: 'pointer',
                        textDecoration: 'underline',
                      }}
                    >
                      NCAA Top 10 →
                    </button>
                  </>
                )}
              </div>
              {(payload.teamSeasons?.totals || stats) && (() => {
                const di = payload.teamSeasons?.totals;
                const made = di ? di.total3pm : stats!.total3pm;
                const att = di ? di.total3pa : stats!.total3pa;
                const pct = di
                  ? (di.pct3p * 100).toFixed(1)
                  : (stats!.total3pa > 0 ? (stats!.total3pm / stats!.total3pa) * 100 : 0).toFixed(1);
                const archivePct =
                  stats && stats.total3pa > 0 ? ((stats.total3pm / stats.total3pa) * 100).toFixed(1) : '0.0';
                const subTip =
                  di && stats
                    ? `Complete published team totals (1999–2027, ${di.games.toLocaleString()} games): ${di.total3pm.toLocaleString()}–${di.total3pa.toLocaleString()} (${pct}%) · Tracked 2004–27 game logs (${stats.totalGames} games): ${stats.total3pm.toLocaleString()}–${stats.total3pa.toLocaleString()} (${archivePct}%)`
                    : undefined;
                return (
                  <button
                    type="button"
                    className="streak-totals-pill"
                    onClick={() => navigateTab('seasons')}
                    title={subTip}
                  >
                    <span className="streak-totals-num">
                      {made.toLocaleString()}–{att.toLocaleString()}
                    </span>
                    <span style={{ fontWeight: 700, color: '#e2e8f0' }}>
                      3PT <span className="mono">({pct}%)</span>
                    </span>
                    <span style={{ fontSize: 11.5, color: '#cbd5e1' }}>
                      · Total 3s made in tracked program history (1999–27)
                    </span>
                  </button>
                );
              })()}
            </div>

            {(payload.streak.latestGameOpponent || payload.streak.nextGame) && (
              <div className="streak-right">
                {payload.streak.latestGameOpponent && (
                  <button
                    type="button"
                    className="streak-latest-btn"
                    onClick={() => {
                      const latest = payload.games.find(
                        (g) => g.gameDate === payload.streak!.asOfDate && g.gameId === payload.streak!.latestGameId,
                      );
                      if (latest) openGameDossier(latest);
                    }}
                  >
                    <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#f2d57e', fontWeight: 700 }}>
                      Latest Extension · Game #{payload.streak.count.toLocaleString()}
                    </div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 2 }}>
                      <span className="mono">{payload.streak.asOfDate}</span>{' '}
                      {payload.streak.latestGameLocation === 'Away' ? 'at' : 'vs.'}{' '}
                      {payload.streak.latestGameOpponent} ({payload.streak.latestGame3pm}–{payload.streak.latestGame3pa} 3PT)
                    </div>
                    {payload.streak.latestGameFirst3Player && (
                      <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 2 }}>
                        1st 3PT: <strong>{payload.streak.latestGameFirst3Player}</strong> ·{' '}
                        <span className="mono">
                          {formatPeriodShort(payload.streak.latestGameFirst3Period)}{' '}
                          {payload.streak.latestGameFirst3Clock}
                        </span>
                      </div>
                    )}
                  </button>
                )}

                {payload.streak.nextGame && (() => {
                  const now = new Date();
                  const localToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                  const isToday = payload.streak.nextGame!.date === localToday;
                  return (
                    <div
                      className="streak-next-card"
                      style={
                        isToday
                          ? {
                              borderColor: 'rgba(126, 231, 179, 0.72)',
                              background: 'rgba(22, 101, 52, 0.34)',
                            }
                          : undefined
                      }
                    >
                      <div
                        style={{
                          fontSize: 11,
                          textTransform: 'uppercase',
                          letterSpacing: '0.06em',
                          color: '#7ee7b3',
                          fontWeight: 700,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          flexWrap: 'wrap',
                        }}
                      >
                        {isToday && (
                          <span
                            style={{
                              background: '#7ee7b3',
                              color: '#0b1f14',
                              padding: '1px 6px',
                              borderRadius: 999,
                              fontSize: 10,
                              fontWeight: 800,
                              letterSpacing: '0.05em',
                            }}
                          >
                            TODAY
                          </span>
                        )}
                        <span>
                          {isToday ? 'Gameday' : 'Next Game'} · Going for #
                          {(payload.streak.active ? payload.streak.count + 1 : 1).toLocaleString()}
                        </span>
                      </div>
                      <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 2 }}>
                        {payload.streak.nextGame!.location === 'Away' ? 'at' : 'vs.'}{' '}
                        {payload.streak.nextGame!.opponent}
                      </div>
                      <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 2 }}>
                        <span className="mono">{isToday ? 'Today' : payload.streak.nextGame!.date}</span>
                        {payload.streak.nextGame!.tipoffEt ? ` · ${payload.streak.nextGame!.tipoffEt}` : ''} ·{' '}
                        {payload.streak.nextGame!.location}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </section>
        )}

        {stats && payload && (
          <section className="summary-strip" aria-label="Archive headline records">
            <div
              className="summary-cell"
              style={{ cursor: 'pointer' }}
              onClick={() => stats.fastestGames[0] && openGameDossier(stats.fastestGames[0])}
            >
              <div className="summary-label">Fastest 1st 3-Pointer</div>
              <div className="summary-value">
                <span className="mono" style={{ color: 'var(--accent-gold)' }}>
                  {stats.fastestSec}s
                </span>
                <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                  1H 19:54 (Tie ×{stats.fastestGames.length})
                </span>
              </div>
              <div className="summary-sub">
                {stats.fastestGames.map((g) => `${g.first3ptPlayer} (${g.gameDate.slice(0, 4)})`).join(' · ')}
              </div>
            </div>

            <div
              className="summary-cell"
              style={{ cursor: 'pointer' }}
              onClick={() => stats.longestGames[0] && openGameDossier(stats.longestGames[0])}
            >
              <div className="summary-label">Longest Wait for 1st 3PT</div>
              <div className="summary-value">
                <span className="mono" style={{ color: 'var(--accent-amber)' }}>
                  {formatElapsed(stats.longestSec)}
                </span>
                <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                  2H {stats.longestGames[0]?.first3ptClock}
                </span>
              </div>
              <div className="summary-sub">
                {stats.longestGames[0]?.first3ptPlayer} · {stats.longestGames[0]?.gameDate} vs{' '}
                {stats.longestGames[0]?.opponent}
              </div>
            </div>

            <div
              className="summary-cell"
              style={{ cursor: 'pointer' }}
              onClick={() => stats.most3Games[0] && openGameDossier(stats.most3Games[0])}
            >
              <div className="summary-label">Most 3s in a Game</div>
              <div className="summary-value">
                <span className="mono" style={{ color: 'var(--accent-gold)' }}>
                  {stats.max3pm}
                </span>
                <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                  (Tie ×{stats.most3Games.length})
                </span>
              </div>
              <div className="summary-sub">
                {stats.most3Games.map((g) => `${g.opponent} (${g.gameDate.slice(0, 4)})`).join(' · ')}
              </div>
            </div>

            <div className="summary-cell" style={{ cursor: 'pointer' }} onClick={() => navigateTab('timing')}>
              <div className="summary-label">Median Time to 1st 3PT</div>
              <div className="summary-value">
                <span className="mono">{formatElapsed(stats.medianSec)}</span>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                  (Mean {formatElapsed(stats.meanSec)})
                </span>
              </div>
              <div className="summary-sub">
                <span className="mono">{stats.firstFivePct.toFixed(1)}%</span> within 5 min ·{' '}
                <span className="mono">{stats.total3pm.toLocaleString()}</span> total 3PM (
                {(stats.career3pPct * 100).toFixed(1)}%)
              </div>
            </div>
          </section>
        )}

        {loading && !payload && (
          <div className="panel">
            <div className="panel-body" style={{ color: 'var(--ink-muted)' }}>
              Loading Oakland University 3-point archive...
            </div>
          </div>
        )}

        {payload && (
          <>
            {tab === 'games' && (
              <GameLogTable
                games={payload.games}
                seasons={payload.seasons}
                seasonFilter={seasonFilter}
                currentRoster={payload.currentRoster}
                historicalRecordBook={payload.historicalRecordBook}
                onSeasonFilterChange={setSeasonFilter}
                onSelectGame={openGameDossier}
                onSelectPlayer={openPlayerDossier}
              />
            )}

            {tab === 'timing' && (
              <TimingHistogramView
                games={payload.games}
                onSelectGame={openGameDossier}
                onSelectPlayer={openPlayerDossier}
              />
            )}

            {tab === 'analytics' && (
              <DeepAnalyticsView
                analytics={payload.deepAnalytics}
                games={payload.games}
                subView={route.analyticsSub}
                onSubViewChange={(analyticsSub) => navigateRoute({ tab: 'analytics', analyticsSub })}
                onSelectGame={openGameDossier}
                onSelectPlayer={openPlayerDossier}
              />
            )}

            {tab === 'streaks' && (
              <StreaksView
                games={payload.games}
                onSelectGame={openGameDossier}
                onSelectPlayer={openPlayerDossier}
              />
            )}

            {tab === 'ncaa' && (
              <NcaaStreaksView
                data={payload.ncaaStreaks}
                showBubble={route.ncaaSub === 'all'}
                onShowBubbleChange={(showAll) => navigateRoute({ tab: 'ncaa', ncaaSub: showAll ? 'all' : 'top10' })}
                onSelectOaklandLatest={() => {
                  if (!payload.streak) return;
                  const latest = payload.games.find(
                    (g) => g.gameDate === payload.streak!.asOfDate && g.gameId === payload.streak!.latestGameId,
                  );
                  if (latest) openGameDossier(latest);
                }}
              />
            )}

            {tab === 'players' && (
              <PlayersView
                games={payload.games}
                currentRoster={payload.currentRoster}
                deepAnalytics={payload.deepAnalytics}
                historicalRecordBook={payload.historicalRecordBook}
                mode={route.playersSub}
                onModeChange={(playersSub) => navigateRoute({ tab: 'players', playersSub })}
                onSelectPlayer={openPlayerDossier}
                onSelectGame={openGameDossier}
              />
            )}

            {tab === 'seasons' && (
              <SeasonsView
                games={payload.games}
                teamSeasons={payload.teamSeasons}
                historicalRecordBook={payload.historicalRecordBook}
                onSelectSeason={handleJumpToSeason}
                onSelectGame={openGameDossier}
              />
            )}

            {tab === 'media' && (
              <MediaView
                games={payload.games}
                historicalRecordBook={payload.historicalRecordBook}
                onSelectGame={openGameDossier}
              />
            )}
          </>
        )}
      </main>

      <footer className="app-footer">
        <div className="app-footer-inner">
          <span>GrizzThree · Oakland University Men&apos;s Basketball 3-Point Analytics</span>
          <span>
            Sources: goldengrizzlies.com official box scores, play-by-play &amp; OU Record Book · ESPN · Sports-Reference
          </span>
        </div>
      </footer>

      <GameDossierDrawer
        game={selectedGame}
        currentRoster={payload?.currentRoster}
        onClose={closeDossiers}
        onSelectPlayer={openPlayerDossier}
      />

      <PlayerDossierDrawer
        playerName={selectedPlayer}
        games={payload?.games ?? []}
        currentRoster={payload?.currentRoster}
        deepAnalytics={payload?.deepAnalytics}
        historicalRecordBook={payload?.historicalRecordBook}
        onClose={closeDossiers}
        onSelectGame={openGameDossier}
      />
    </div>
  );
}
