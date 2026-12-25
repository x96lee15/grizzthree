/**
 * Post-build SEO generator for GrizzThree (GitHub Pages static SPA).
 *
 * 1. Generates static index.html files for every canonical subpage in dist/
 *    so GitHub Pages returns HTTP 200 OK (instead of 404.html) for Googlebot
 *    and social link scrapers, with route-specific <title>, <meta description>,
 *    canonical URL, Open Graph / Twitter tags, and lightweight semantic HTML.
 * 2. Generates dist/sitemap.xml with live lastmod dates from ou_3pt_data.json.
 * 3. Copies root dist/index.html to dist/404.html as SPA fallback.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(WEB_DIR, 'dist');
const DATA_PATH = path.join(WEB_DIR, 'public', 'data', 'ou_3pt_data.json');
const SITE_ORIGIN = 'https://grizzthree.com';

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function loadDatasetSummary() {
  if (!fs.existsSync(DATA_PATH)) {
    return {
      asOfDate: new Date().toISOString().slice(0, 10),
      totalGames: 714,
      pbpGames: 606,
      streakCount: 1210,
      ncaaRankNote: '4th among NCAA D-I (behind UNLV, Duke, and East Tennessee State)',
      diSeasons: 28,
      totalSeasons: 60,
      top10: [],
      topCareers: [],
    };
  }
  const raw = JSON.parse(fs.readFileSync(DATA_PATH, 'utf-8'));
  const streak = raw.streak || {};
  const ncaa = raw.ncaaStreaks || {};
  const ts = raw.teamSeasons || {};
  const rb = raw.historicalRecordBook || {};
  const preDiCount = (rb.seasons || []).filter((s) => Number(String(s.season).slice(0, 4)) <= 1998).length;
  const diCount = ts.seasonCount || 28;
  return {
    asOfDate: raw.asOfDate || new Date().toISOString().slice(0, 10),
    totalGames: raw.totalGames || (raw.games || []).length,
    pbpGames: raw.pbpGames || 0,
    streakCount: streak.count || 1210,
    ncaaRankNote: streak.ncaaRankNote || ncaa.ncaaRankNote || '',
    diSeasons: diCount,
    totalSeasons: diCount + preDiCount,
    top10: (ncaa.top10 || []).slice(0, 10),
    topCareers: ((raw.deepAnalytics && raw.deepAnalytics.playerCareer3pt) || []).slice(0, 10),
  };
}

function buildRoutes(meta) {
  const streakFmt = Number(meta.streakCount).toLocaleString('en-US');
  const navLinksHtml = [
    ['/', 'Game Log'],
    ['/timing/', 'Timing & Histogram'],
    ['/analytics/clutch/', 'Clutch, Duos & Droughts'],
    ['/analytics/vault/', '4-Point Plays & Bursts'],
    ['/analytics/shotchart/', '3PT Shot Chart'],
    ['/analytics/winning-formula/', 'Winning Formula'],
    ['/analytics/opponents/', 'Opponents & Rivals'],
    ['/analytics/power-wins/', 'Power Conference Wins'],
    ['/streaks/', 'In-Game Streaks'],
    ['/ncaa-top-10/', 'NCAA Top 10 Streaks'],
    ['/players/first-3/', 'First-3 Leaders'],
    ['/players/career/', 'Career 3PT Leaders'],
    ['/players/explosions/', '7+ 3PM Explosions'],
    ['/seasons/', 'Seasons & Trends'],
    ['/media/', 'Media & Archival Scans'],
  ]
    .map(([href, label]) => `<a href="${href}">${escapeHtml(label)}</a>`)
    .join(' · ');

  const top10ListHtml = meta.top10.length
    ? `<ol>${meta.top10
        .map(
          (t) =>
            `<li>${escapeHtml(t.school)} (${escapeHtml(t.conference)}) — ${Number(t.count).toLocaleString('en-US')} consecutive games</li>`,
        )
        .join('')}</ol>`
    : '';

  const careerListHtml = meta.topCareers.length
    ? `<ol>${meta.topCareers
        .map(
          (p) =>
            `<li>${escapeHtml(p.player)} — ${p.threePm}-${p.threePa} (${(p.pct3p * 100).toFixed(1)}%)</li>`,
        )
        .join('')}</ol>`
    : '';

  return [
    {
      routePath: '/',
      priority: '1.0',
      changefreq: 'daily',
      title: "GrizzThree — Oakland University Men's Basketball 3-Point Stats & NCAA Streak Tracker",
      description: `Oakland Golden Grizzlies Men's Basketball 3-point archive through ${meta.asOfDate}: live ${streakFmt}-game active 3-pointer streak (${meta.ncaaRankNote}), ${meta.totalGames} box-score/play-by-play games, NCAA Top 10 active streaks, and ${meta.totalSeasons}-season program history (1967–2027).`,
      heading: "Oakland University Men's Basketball 3-Point Statistics & Game Log",
      bodyHtml: `<p>Live active 3-point streak: <strong>${streakFmt} consecutive games</strong> with a made 3-pointer since Jan. 30, 1988 (${escapeHtml(meta.ncaaRankNote)}). Searchable archive of ${meta.totalGames} games (${meta.pbpGames} play-by-play verified) plus complete ${meta.totalSeasons}-season Oakland program schedules (1967–2027).</p><nav>${navLinksHtml}</nav>`,
    },
    {
      routePath: '/ncaa-top-10/',
      priority: '0.95',
      changefreq: 'daily',
      title: 'NCAA Division I Top 10 Longest Active 3-Point Streaks — GrizzThree',
      description: `Live NCAA Division I Men's Basketball Top 10 active consecutive-games-with-a-3-pointer leaderboard featuring UNLV, Duke, East Tennessee State, and Oakland (${streakFmt} games), updated through ${meta.asOfDate}.`,
      heading: 'NCAA Division I Top 10 Active 3-Point Streaks',
      bodyHtml: `<p>Live tracker of the longest active Division I consecutive-game 3-point streaks (updated through ${meta.asOfDate}), including Oakland Golden Grizzlies at ${streakFmt} consecutive games.</p>${top10ListHtml}<nav>${navLinksHtml}</nav>`,
    },
    {
      routePath: '/ncaa-top-10/all/',
      priority: '0.75',
      changefreq: 'daily',
      title: 'NCAA Division I Active 3-Point Streaks (Top 10 + Bubble Teams) — GrizzThree',
      description: `Extended NCAA Division I active 3-point streak standings including Top 10 programs and on-the-bubble teams, updated through ${meta.asOfDate}.`,
      heading: 'NCAA Division I Active 3-Point Streaks (All Tracked Teams)',
      bodyHtml: `<p>Full tracked NCAA Division I active 3-point streak race including bubble programs and recent close calls.</p>${top10ListHtml}<nav>${navLinksHtml}</nav>`,
    },
    {
      routePath: '/seasons/',
      priority: '0.9',
      changefreq: 'weekly',
      title: "Oakland Basketball Season-by-Season 3-Point Trends (1967–2027) — GrizzThree",
      description: `Complete ${meta.diSeasons}-season Division I team 3-point trends (1999–2027), 3-point attempt rate, pre-D-I Record Book milestones (1967–1999), and Oakland Athletics logo evolution.`,
      heading: `Oakland Basketball Season-by-Season 3-Point Trends (${meta.totalSeasons} Seasons)`,
      bodyHtml: `<p>Complete Division I team 3-point statistics from 1999–00 through 2026–27 plus pre-Division I Pioneer and Transition program history back to 1967–68 from the official Oakland Men's Basketball Record Book.</p><nav>${navLinksHtml}</nav>`,
    },
    {
      routePath: '/players/career/',
      priority: '0.85',
      changefreq: 'weekly',
      title: "Oakland Basketball Career 3-Point Leaders (Travis Bader, Jack Gohlke & More) — GrizzThree",
      description: `Oakland Golden Grizzlies Men's Basketball career 3-point shooting leaders from the 2004–2027 archive, including assisted 3P%, clutch 3s, and 5+/7+ 3PM games.`,
      heading: 'Oakland Golden Grizzlies Career 3-Point Leaders',
      bodyHtml: `<p>Career 3-point makes, attempts, percentages, assisted rates, and clutch triples across the Oakland digital archive.</p>${careerListHtml}<nav>${navLinksHtml}</nav>`,
    },
    {
      routePath: '/players/first-3/',
      priority: '0.8',
      changefreq: 'weekly',
      title: "First 3-Pointer Leaders — Oakland Basketball — GrizzThree",
      description: `Which Oakland Golden Grizzlies players most frequently hit the team's first 3-pointer of the game to extend Oakland's ${streakFmt}-game NCAA streak.`,
      heading: 'Oakland First 3-Pointer of the Game Leaders',
      bodyHtml: `<p>Play-by-play breakdown of every player who kept Oakland's ${streakFmt}-game 3-point streak alive by sinking the first triple of the game.</p><nav>${navLinksHtml}</nav>`,
    },
    {
      routePath: '/players/explosions/',
      priority: '0.8',
      changefreq: 'weekly',
      title: '7+ 3-Pointer Single-Game Explosions — Oakland Basketball — GrizzThree',
      description: `Every 7+ made 3-pointer individual game performance in Oakland Men's Basketball modern history, including Jack Gohlke vs. Kentucky, Travis Bader, Brody Robinson, and Max Hooper.`,
      heading: 'Oakland Single-Game 7+ 3PM Explosions',
      bodyHtml: `<p>Top individual single-game 3-point performances in Oakland Golden Grizzlies history.</p><nav>${navLinksHtml}</nav>`,
    },
    {
      routePath: '/analytics/clutch/',
      priority: '0.85',
      changefreq: 'weekly',
      title: 'Clutch 3s, Passer-Shooter Duos & Droughts — Oakland Basketball — GrizzThree',
      description: `Play-by-play Oakland 3-point analytics: clutch final-5-minute and go-ahead 3s, top passer-to-shooter combinations (Kay Felder to Max Hooper), and longest clock-time 3PT droughts.`,
      heading: 'Oakland Clutch 3-Pointers, Passer-Shooter Duos & Droughts',
      bodyHtml: `<p>Deep play-by-play analysis of Oakland's clutch 3-point shooting, top assist duos, and longest 3-point droughts across ${meta.pbpGames} PBP-verified games.</p><nav>${navLinksHtml}</nav>`,
    },
    {
      routePath: '/analytics/vault/',
      priority: '0.8',
      changefreq: 'weekly',
      title: 'All-Time 4-Point Plays, Buzzer Beaters & 5-Min Bursts — Oakland Basketball — GrizzThree',
      description: `Every Oakland Golden Grizzlies 4-point play, period-ending buzzer beater (≤ 0:03), and hottest 5-minute team and individual 3-point flurry across ${meta.pbpGames} play-by-play games.`,
      heading: 'Oakland Basketball 4-Point Plays, Buzzer Beaters & 5-Minute Bursts',
      bodyHtml: `<p>Complete play-by-play vault of Oakland Golden Grizzlies 4-point plays (made 3PT + bonus free throw), half- and game-ending buzzer beaters, and hottest 5-minute 3-point shooting bursts.</p><nav>${navLinksHtml}</nav>`,
    },
    {
      routePath: '/analytics/shotchart/',
      priority: '0.85',
      changefreq: 'weekly',
      title: '3-Point Shot Chart, 5-Zone Court Map & Deepest Makes — Oakland Basketball — GrizzThree',
      description: `Interactive NCAA half-court 3-point shot chart for Oakland Men's Basketball with 5-zone shooting splits (corners, wings, top of the key), player filters, and deepest 3-pointers made (25+ ft).`,
      heading: 'Oakland Basketball 3-Point Shot Chart & 5-Zone Court Map',
      bodyHtml: `<p>Interactive half-court 3-point shot chart with court-zone efficiency breakdowns (Left Corner, Left Wing, Top of the Key, Right Wing, Right Corner) and deepest made 3-pointers.</p><nav>${navLinksHtml}</nav>`,
    },
    {
      routePath: '/analytics/winning-formula/',
      priority: '0.8',
      changefreq: 'weekly',
      title: '3-Point Winning Formula & Splits — Oakland Basketball — GrizzThree',
      description: `How Oakland's 3-point volume, accuracy, 3PM margin, home/away/neutral splits, and half-by-half shooting impact Golden Grizzlies win percentage.`,
      heading: 'Oakland 3-Point Winning Formula & Splits',
      bodyHtml: `<p>Win-loss splits by 3PM tier, 3P% tier, 3PM margin vs. opponents, Home (O'rena) vs. Away vs. Neutral, and 4-minute game segments.</p><nav>${navLinksHtml}</nav>`,
    },
    {
      routePath: '/analytics/opponents/',
      priority: '0.8',
      changefreq: 'weekly',
      title: 'Opponent 3-Point Matchups & Rivals — Oakland Basketball — GrizzThree',
      description: `Searchable opponent-by-opponent 3-point shooting breakdown for Oakland Men's Basketball against Horizon League, Summit League, and non-conference rivals.`,
      heading: 'Oakland Opponent 3-Point Matchups & Rivals',
      bodyHtml: `<p>Head-to-head 3-point shooting splits and most opponent 3-pointers allowed across ${meta.totalGames} tracked Oakland games.</p><nav>${navLinksHtml}</nav>`,
    },
    {
      routePath: '/analytics/power-wins/',
      priority: '0.85',
      changefreq: 'weekly',
      title: 'Power Conference Wins — Oakland Basketball — GrizzThree',
      description: `Every Oakland Men's Basketball victory over Power Conference programs (SEC, Pac-10/12, Big Ten, Big 12, ACC, Big East), including Kentucky (2024 NCAA), Xavier, Oklahoma State, Clemson, Georgia, Tennessee, Oregon, Texas A&M, Michigan, and Northwestern.`,
      heading: 'Oakland Men\'s Basketball All-Time Power Conference Wins',
      bodyHtml: `<p>Complete log and conference-by-conference breakdown of Oakland Golden Grizzlies wins and games against Power Conference opponents (classified by each opponent's conference at the time of the game).</p><nav>${navLinksHtml}</nav>`,
    },
    {
      routePath: '/timing/',
      priority: '0.8',
      changefreq: 'weekly',
      title: 'First 3-Pointer Timing & Minute-by-Minute Histogram — GrizzThree',
      description: `Minute-by-minute histogram of when Oakland Men's Basketball hits its first 3-pointer of each game, fastest makes, latest 2nd-half scares, and win rate by timing bucket.`,
      heading: 'Minute-by-Minute First 3-Pointer Timing Histogram',
      bodyHtml: `<p>Distribution of elapsed game time to Oakland's first made 3-pointer across ${meta.pbpGames} play-by-play games.</p><nav>${navLinksHtml}</nav>`,
    },
    {
      routePath: '/streaks/',
      priority: '0.8',
      changefreq: 'weekly',
      title: 'In-Game Consecutive 3-Point Make & Miss Streaks — GrizzThree',
      description: `Longest in-game consecutive made 3-pointer runs and missed 3-pointer droughts by Oakland teams and individual players.`,
      heading: 'In-Game Consecutive 3-Point Make & Miss Streaks',
      bodyHtml: `<p>Team and individual single-game consecutive 3-point make streaks and miss droughts extracted from Oakland play-by-play logs.</p><nav>${navLinksHtml}</nav>`,
    },
    {
      routePath: '/media/',
      priority: '0.8',
      changefreq: 'weekly',
      title: 'Media, YouTube Highlights & Archival Newspaper Box Score Scans — GrizzThree',
      description: `Browse every Oakland Men's Basketball game with linked YouTube highlight clips or archival newspaper box score scans from 1986–87 through the modern era.`,
      heading: 'Oakland Basketball Media & Archival Box Score Library',
      bodyHtml: `<p>Curated YouTube highlights and digitized archival newspaper box score clippings spanning Oakland Men's Basketball 3-point history back to 1986–87.</p><nav>${navLinksHtml}</nav>`,
    },
  ];
}

function patchHtml(baseHtml, route) {
  const canonicalUrl = `${SITE_ORIGIN}${route.routePath}`;
  const titleEsc = escapeHtml(route.title);
  const descEsc = escapeHtml(route.description);

  let html = baseHtml;
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${titleEsc}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
    `<meta name="description" content="${descEsc}" />`,
  );
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/,
    `<link rel="canonical" href="${canonicalUrl}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:title" content="${titleEsc}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:description" content="${descEsc}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:url" content="${canonicalUrl}" />`,
  );
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/,
    `<meta name="twitter:title" content="${titleEsc}" />`,
  );
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/,
    `<meta name="twitter:description" content="${descEsc}" />`,
  );

  // Inject clean semantic fallback inside #root (replaced instantly when React mounts)
  const fallback = `<div id="root"><main style="max-width:920px;margin:28px auto;padding:0 18px;font-family:system-ui,-apple-system,sans-serif;color:#171a21;line-height:1.55"><h1>${escapeHtml(route.heading)}</h1>${route.bodyHtml}</main></div>`;
  html = html.replace('<div id="root"></div>', fallback);

  return html;
}

function buildSitemapXml(routes, lastmod) {
  const urls = routes
    .map(
      (r) =>
        `  <url>\n    <loc>${SITE_ORIGIN}${r.routePath}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${r.changefreq}</changefreq>\n    <priority>${r.priority}</priority>\n  </url>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function main() {
  const indexPath = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error(`Expected built HTML at ${indexPath}`);
  }

  const baseHtml = fs.readFileSync(indexPath, 'utf-8');
  const meta = loadDatasetSummary();
  const routes = buildRoutes(meta);

  for (const route of routes) {
    const html = patchHtml(baseHtml, route);
    if (route.routePath === '/') {
      fs.writeFileSync(indexPath, html, 'utf-8');
      fs.writeFileSync(path.join(DIST_DIR, '404.html'), html, 'utf-8');
    } else {
      const subDir = path.join(DIST_DIR, ...route.routePath.replace(/^\/|\/$/g, '').split('/'));
      fs.mkdirSync(subDir, { recursive: true });
      fs.writeFileSync(path.join(subDir, 'index.html'), html, 'utf-8');
    }
  }

  const sitemapXml = buildSitemapXml(routes, meta.asOfDate);
  fs.writeFileSync(path.join(DIST_DIR, 'sitemap.xml'), sitemapXml, 'utf-8');

  console.log(
    `[postbuild-seo] Generated ${routes.length} static route HTML files + sitemap.xml (lastmod=${meta.asOfDate}, streak=${meta.streakCount})`,
  );
}

main();
