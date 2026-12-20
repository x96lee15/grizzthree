"""Generate an interactive HTML helper listing games missing box score stats
with direct Newspapers.com search URLs (school names, boxscore, and day after the game).
"""

from __future__ import annotations

import csv
import datetime
import json
import os
import re
from typing import Any, Optional
from urllib.parse import urlencode

from ou_bball.config import (
    DEFAULT_MANUAL_BOXSCORES_JSON,
    DEFAULT_OUTPUT_CSV,
    DEFAULT_RECORDBOOK_SEASONS_JSON,
)
from ou_bball.manual_boxscores import load_manual_boxscore_games
from ou_bball.team_seasons import load_recordbook_seasons

# The 7 verified missing regular-season games from 2004-05 through 2006-07 where
# neither goldengrizzlies.com nor ESPN hosts a box score. Once any of these dates
# is added to data/manual_boxscores.json (and therefore oakland_complete_3pt_stats.csv),
# it is automatically removed from the missing list.
MISSING_MODERN_GAMES: list[dict[str, Any]] = [
    {
        "gameDate": "2006-12-19",
        "season": "2006-07",
        "location": "Away",
        "opponent": "Marquette",
        "result": "L",
        "oaklandScore": 62,
        "opponentScore": 80,
        "note": "Modern-era gap (ESPN box score unavailable)",
    },
    {
        "gameDate": "2006-11-22",
        "season": "2006-07",
        "location": "Away",
        "opponent": "Duquesne",
        "result": "W",
        "oaklandScore": 67,
        "opponentScore": 53,
        "note": "Modern-era gap (ESPN box score unavailable)",
    },
    {
        "gameDate": "2005-11-09",
        "season": "2005-06",
        "location": "Away",
        "opponent": "Albany",
        "result": "L",
        "oaklandScore": 73,
        "opponentScore": 90,
        "note": "2K Sports College Hoops Classic (modern-era gap; ESPN box score unavailable)",
    },
    {
        "gameDate": "2005-02-12",
        "season": "2004-05",
        "location": "Away",
        "opponent": "UMKC",
        "result": "W",
        "oaklandScore": 60,
        "opponentScore": 50,
        "note": "Modern-era gap (ESPN box score unavailable)",
    },
    {
        "gameDate": "2004-12-20",
        "season": "2004-05",
        "location": "Home",
        "opponent": "North Dakota State",
        "result": "W",
        "oaklandScore": 82,
        "opponentScore": 56,
        "note": "Modern-era gap (ESPN box score unavailable)",
    },
    {
        "gameDate": "2004-12-15",
        "season": "2004-05",
        "location": "Away",
        "opponent": "Saint Louis",
        "result": "L",
        "oaklandScore": 59,
        "opponentScore": 69,
        "note": "Modern-era gap (ESPN box score unavailable)",
    },
    {
        "gameDate": "2004-11-27",
        "season": "2004-05",
        "location": "Home",
        "opponent": "Marquette",
        "result": "L",
        "oaklandScore": 87,
        "opponentScore": 95,
        "note": "Modern-era gap (ESPN box score unavailable)",
    },
]

_RANK_PREFIX_RE = re.compile(r"^(?:#\d+\s+|\[RV\]\s+|RV\s+)", re.IGNORECASE)
_PAREN_NOTE_RE = re.compile(r"\s*\([^)]*\)\s*")


def clean_opponent_for_search(opponent: str) -> str:
    """Return a clean school name for newspaper OCR searching."""
    s = (opponent or "").strip()
    s = _RANK_PREFIX_RE.sub("", s)
    s = _PAREN_NOTE_RE.sub(" ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def add_days_iso(game_date: str, days: int) -> Optional[str]:
    """Add `days` to a YYYY-MM-DD string, returning None if not a valid ISO date."""
    try:
        dt = datetime.date.fromisoformat(str(game_date).strip())
        return (dt + datetime.timedelta(days=days)).isoformat()
    except (TypeError, ValueError):
        return None


def build_newspapers_search_url(
    opponent: str,
    game_date: Optional[str],
    *,
    keyword_suffix: str = "boxscore",
    day_offset_start: int = 1,
    day_offset_end: int = 1,
) -> str:
    """Build a Newspapers.com search URL for Oakland vs. `opponent` after `game_date`.

    Defaults to searching for:
      - school names (`Oakland` + cleaned opponent name)
      - `boxscore`
      - exact date after the game (`game_date + 1 day`)
    """
    opp_clean = clean_opponent_for_search(opponent)
    parts = ["Oakland"]
    if opp_clean:
        parts.append(opp_clean)
    if keyword_suffix and keyword_suffix.strip():
        parts.append(keyword_suffix.strip())
    keyword = " ".join(parts)

    params: dict[str, str] = {"keyword": keyword}
    if game_date:
        d_start = add_days_iso(game_date, day_offset_start)
        d_end = add_days_iso(game_date, day_offset_end)
        if d_start and d_end:
            if d_start == d_end:
                params["date"] = d_start
            else:
                params["date-start"] = d_start
                params["date-end"] = d_end

    return f"https://www.newspapers.com/search/results/?{urlencode(params)}"


def _season_start_year(season: str) -> int:
    try:
        return int(str(season).split("-")[0])
    except (ValueError, IndexError):
        return 0


def _classify_era(season: str) -> str:
    yr = _season_start_year(season)
    if yr >= 2004:
        return "modern_gap"
    if yr >= 1999:
        return "di_pre2004"
    if yr >= 1986:
        return "d2_3pt"
    return "pre_3pt"


def _fmt_score_higher_first(oak_score: Any, opp_score: Any) -> str:
    try:
        a = int(oak_score)
        b = int(opp_score)
        return f"{max(a, b)}–{min(a, b)}"
    except (TypeError, ValueError):
        if oak_score is not None and opp_score is not None:
            return f"{oak_score}–{opp_score}"
        return ""


def collect_missing_boxscore_games(
    csv_path: str = DEFAULT_OUTPUT_CSV,
    recordbook_path: str = DEFAULT_RECORDBOOK_SEASONS_JSON,
    manual_boxscores_path: str = DEFAULT_MANUAL_BOXSCORES_JSON,
) -> dict[str, Any]:
    """Collect all scheduled/Record Book games that do not yet have box score stats."""
    covered_dates: set[str] = set()
    if csv_path and os.path.exists(csv_path):
        with open(csv_path, "r", encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                gdate = (row.get("Game_Date") or "").strip()
                has_3pt = bool((row.get("Oakland_3PM") or "").strip() or (row.get("Oakland_3PA") or "").strip())
                if gdate and has_3pt:
                    covered_dates.add(gdate)

    manual_games = load_manual_boxscore_games(manual_boxscores_path)
    manual_covered: list[dict[str, str]] = []
    for mg in manual_games:
        gdate = str(mg.get("game_date") or "").strip()
        if gdate:
            covered_dates.add(gdate)
            manual_covered.append(
                {
                    "gameDate": gdate,
                    "season": str(mg.get("season") or ""),
                    "opponent": str(mg.get("opponent") or ""),
                    "sourceUrl": str(mg.get("boxscore_url") or ""),
                }
            )

    missing_games: list[dict[str, Any]] = []
    seen_keys: set[tuple[str, str]] = set()

    def _add_entry(
        *,
        game_date: Optional[str],
        date_display: str,
        season: str,
        location: str,
        opponent: str,
        result: str,
        oak_score: Any,
        opp_score: Any,
        note: str = "",
        division: str = "",
        conference: str = "",
    ) -> None:
        gdate = (game_date or "").strip()
        if gdate and gdate in covered_dates:
            return
        dedup_key = (gdate or f"{season}:{date_display}", opponent.lower().strip())
        if dedup_key in seen_keys:
            return
        seen_keys.add(dedup_key)

        era = _classify_era(season)
        next_date = add_days_iso(gdate, 1) if gdate else None
        next_date_2 = add_days_iso(gdate, 2) if gdate else None
        search_opp = clean_opponent_for_search(opponent)

        missing_games.append(
            {
                "gameDate": gdate or None,
                "dateDisplay": date_display or gdate or "Unknown",
                "nextDate": next_date,
                "nextDate2": next_date_2,
                "season": season,
                "era": era,
                "division": division or ("D-I" if _season_start_year(season) >= 1999 else "D-II"),
                "conference": conference,
                "location": location or "Neutral",
                "opponent": opponent,
                "searchOpponent": search_opp,
                "result": result or "",
                "oaklandScore": oak_score,
                "opponentScore": opp_score,
                "scoreDisplay": _fmt_score_higher_first(oak_score, opp_score),
                "note": note or "",
                "defaultSearchUrl": build_newspapers_search_url(opponent, gdate),
            }
        )

    # 1. Priority modern-era gaps (2004-05 through 2006-07)
    for g in MISSING_MODERN_GAMES:
        _add_entry(
            game_date=g["gameDate"],
            date_display=g["gameDate"],
            season=g["season"],
            location=g["location"],
            opponent=g["opponent"],
            result=g["result"],
            oak_score=g["oaklandScore"],
            opp_score=g["opponentScore"],
            note=g.get("note", ""),
            division="D-I",
            conference="Mid-Cont",
        )

    # 2. Record Book historical seasons (2003-04 back to 1967-68)
    rb = load_recordbook_seasons(path=recordbook_path)
    for season_obj in rb.get("seasons") or []:
        season_lbl = str(season_obj.get("season") or "")
        division = str(season_obj.get("division") or "")
        conference = str(season_obj.get("conference") or "")
        for g in season_obj.get("games") or []:
            _add_entry(
                game_date=g.get("gameDate"),
                date_display=str(g.get("dateDisplay") or g.get("gameDate") or ""),
                season=season_lbl,
                location=str(g.get("location") or ""),
                opponent=str(g.get("opponent") or ""),
                result=str(g.get("result") or ""),
                oak_score=g.get("oaklandScore"),
                opp_score=g.get("opponentScore"),
                note=str(g.get("note") or ""),
                division=division,
                conference=conference,
            )

    # Sort newest-first (games with no ISO date sort by season start year)
    missing_games.sort(
        key=lambda x: (
            _season_start_year(x["season"]),
            x["gameDate"] or "0000-00-00",
            x["opponent"],
        ),
        reverse=True,
    )

    counts = {
        "modern_gap": sum(1 for g in missing_games if g["era"] == "modern_gap"),
        "di_pre2004": sum(1 for g in missing_games if g["era"] == "di_pre2004"),
        "d2_3pt": sum(1 for g in missing_games if g["era"] == "d2_3pt"),
        "pre_3pt": sum(1 for g in missing_games if g["era"] == "pre_3pt"),
    }
    counts["all_3pt_era"] = counts["modern_gap"] + counts["di_pre2004"] + counts["d2_3pt"]
    counts["all"] = len(missing_games)

    return {
        "generatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "counts": counts,
        "manualAdded": manual_covered,
        "games": missing_games,
    }


def render_missing_boxscores_helper_html(payload: dict[str, Any]) -> str:
    """Render a self-contained interactive HTML workbench for searching missing box scores."""
    data_json = json.dumps(payload, separators=(",", ":")).replace("</", "<\\/")
    generated_at = payload.get("generatedAt", "")

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex, nofollow" />
<title>GrizzThree — Missing Box Scores Newspapers.com Helper</title>
<style>
  :root {{
    --bg: #f6f4ef;
    --card: #ffffff;
    --ink: #14171a;
    --muted: #5d646b;
    --border: #e3dfd4;
    --gold: #b59a57;
    --gold-dark: #8c7233;
    --gold-soft: #f5eedb;
    --dark: #101214;
    --win: #166534;
    --win-bg: #e7f6ec;
    --loss: #991b1b;
    --loss-bg: #fdecec;
    --priority: #9a3412;
    --priority-bg: #ffedd5;
  }}
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    background: var(--bg);
    color: var(--ink);
    line-height: 1.45;
  }}
  header {{
    background: linear-gradient(135deg, #101214 0%, #1d2024 100%);
    color: #fff;
    padding: 22px 24px;
    border-bottom: 3px solid var(--gold);
  }}
  .wrap {{
    max-width: 1280px;
    margin: 0 auto;
  }}
  .header-row {{
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }}
  h1 {{
    margin: 0;
    font-size: 1.45rem;
    letter-spacing: -0.01em;
  }}
  h1 span {{ color: var(--gold); }}
  .subtitle {{
    margin: 6px 0 0;
    color: #c9cdd2;
    font-size: 0.9rem;
    max-width: 780px;
  }}
  .meta-pill {{
    background: rgba(255,255,255,0.08);
    border: 1px solid rgba(181,154,87,0.45);
    color: #efe2be;
    padding: 6px 12px;
    border-radius: 999px;
    font-size: 0.8rem;
    white-space: nowrap;
  }}
  main {{
    padding: 20px 24px 48px;
  }}
  .kpis {{
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 12px;
    margin-bottom: 18px;
  }}
  .kpi {{
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 14px 16px;
  }}
  .kpi.highlight {{
    border-color: var(--gold);
    background: linear-gradient(180deg, #fffdf8 0%, #fff 100%);
  }}
  .kpi-label {{
    font-size: 0.74rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
    font-weight: 600;
  }}
  .kpi-val {{
    font-size: 1.65rem;
    font-weight: 800;
    margin: 3px 0 2px;
    font-variant-numeric: tabular-nums;
  }}
  .kpi-sub {{
    font-size: 0.78rem;
    color: var(--muted);
  }}
  .panel {{
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 16px;
    margin-bottom: 16px;
  }}
  .panel-title {{
    font-size: 0.78rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
    font-weight: 700;
    margin: 0 0 10px;
  }}
  .controls-grid {{
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
  }}
  .pill-group {{
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }}
  .pill {{
    border: 1px solid var(--border);
    background: #faf9f6;
    color: var(--ink);
    padding: 6px 11px;
    border-radius: 999px;
    font-size: 0.82rem;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.12s ease;
  }}
  .pill:hover {{
    border-color: var(--gold);
    background: var(--gold-soft);
  }}
  .pill.active {{
    background: var(--dark);
    color: #fff;
    border-color: var(--dark);
  }}
  .pill.active .count-chip {{
    background: rgba(181,154,87,0.3);
    color: #f6e7be;
  }}
  .count-chip {{
    display: inline-block;
    margin-left: 5px;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 0.74rem;
    background: #eae6dc;
    color: #464c52;
  }}
  .query-bar {{
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
    gap: 12px;
    align-items: end;
  }}
  label.field {{
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--muted);
  }}
  input[type="text"], select {{
    padding: 8px 10px;
    border: 1px solid #d4cfc2;
    border-radius: 8px;
    font-size: 0.88rem;
    background: #fff;
    color: var(--ink);
  }}
  input[type="text"]:focus, select:focus {{
    outline: 2px solid var(--gold);
    border-color: var(--gold);
  }}
  .inline-check {{
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.84rem;
    cursor: pointer;
    user-select: none;
  }}
  .tip-box {{
    margin-top: 10px;
    padding: 9px 12px;
    background: var(--gold-soft);
    border-left: 3px solid var(--gold);
    border-radius: 6px;
    font-size: 0.82rem;
    color: #43371a;
  }}
  .table-card {{
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 12px;
    overflow: hidden;
  }}
  .table-meta {{
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    padding: 12px 16px;
    border-bottom: 1px solid var(--border);
    background: #fbfaf7;
    font-size: 0.84rem;
    color: var(--muted);
  }}
  .table-scroll {{
    overflow-x: auto;
  }}
  table {{
    width: 100%;
    border-collapse: collapse;
    font-size: 0.88rem;
  }}
  th {{
    text-align: left;
    padding: 10px 12px;
    font-size: 0.74rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
    background: #f6f4ef;
    border-bottom: 1px solid var(--border);
    white-space: nowrap;
  }}
  td {{
    padding: 10px 12px;
    border-bottom: 1px solid #efece4;
    vertical-align: middle;
  }}
  tr:hover td {{ background: #fcfbf8; }}
  tr.is-checked td {{
    opacity: 0.52;
    background: #f4f4f2;
  }}
  .mono {{
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.83rem;
    white-space: nowrap;
  }}
  .badge {{
    display: inline-block;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 0.72rem;
    font-weight: 700;
    white-space: nowrap;
  }}
  .badge-priority {{ background: var(--priority-bg); color: var(--priority); }}
  .badge-di {{ background: var(--gold-soft); color: #6e5519; }}
  .badge-d2 {{ background: #e8eef7; color: #1e40af; }}
  .badge-pre {{ background: #ecebe7; color: #52525b; }}
  .res-w {{
    background: var(--win-bg);
    color: var(--win);
    padding: 2px 7px;
    border-radius: 6px;
    font-weight: 700;
    font-size: 0.8rem;
    white-space: nowrap;
  }}
  .res-l {{
    background: var(--loss-bg);
    color: var(--loss);
    padding: 2px 7px;
    border-radius: 6px;
    font-weight: 700;
    font-size: 0.8rem;
    white-space: nowrap;
  }}
  .opp-name {{
    font-weight: 700;
    color: var(--ink);
  }}
  .loc-tag {{
    font-size: 0.76rem;
    color: var(--muted);
    margin-right: 4px;
  }}
  .game-note {{
    display: block;
    font-size: 0.75rem;
    color: var(--muted);
    margin-top: 2px;
  }}
  .actions {{
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }}
  .btn-search {{
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: var(--dark);
    color: #fff;
    text-decoration: none;
    padding: 6px 11px;
    border-radius: 7px;
    font-size: 0.8rem;
    font-weight: 600;
    white-space: nowrap;
  }}
  .btn-search:hover {{
    background: var(--gold-dark);
  }}
  .btn-sub {{
    display: inline-flex;
    align-items: center;
    background: #f3f0e7;
    color: #363b40;
    border: 1px solid #dcd6c7;
    text-decoration: none;
    padding: 5px 8px;
    border-radius: 7px;
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }}
  .btn-sub:hover {{
    background: var(--gold-soft);
    border-color: var(--gold);
  }}
  .query-preview {{
    display: block;
    margin-top: 3px;
    font-size: 0.72rem;
    color: var(--muted);
    max-width: 340px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }}
  .manual-list {{
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 8px;
  }}
  .manual-chip {{
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: var(--win-bg);
    color: var(--win);
    border: 1px solid #bce3c8;
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 0.78rem;
    font-weight: 600;
    text-decoration: none;
  }}
  .empty-state {{
    padding: 36px 20px;
    text-align: center;
    color: var(--muted);
  }}
</style>
</head>
<body>
<header>
  <div class="wrap header-row">
    <div>
      <h1><span>GrizzThree</span> · Missing Box Scores Helper</h1>
      <p class="subtitle">
        Lists every Oakland Men&rsquo;s Basketball game without box score stats and generates direct
        <strong>Newspapers.com</strong> search links using both school names, boxscore keywords, and the date after the game.
      </p>
    </div>
    <div class="meta-pill">Generated {generated_at}</div>
  </div>
</header>

<main class="wrap">
  <section class="kpis" id="kpiStrip"></section>

  <section class="panel" id="manualCoveredPanel" style="display:none;">
    <div class="panel-title">Already Added via Manual / Newspaper Box Scores (Automatically Excluded Below)</div>
    <div class="manual-list" id="manualCoveredList"></div>
  </section>

  <section class="panel">
    <div class="panel-title">1. Newspapers.com Query Builder (Updates Every Link Live)</div>
    <div class="query-bar">
      <label class="field">
        Keyword Preset
        <select id="keywordMode">
          <option value="boxscore" selected>School names + boxscore (Default)</option>
          <option value="box_score_quoted">School names + &quot;box score&quot;</option>
          <option value="three_point">School names + &quot;3-point&quot; (Best for 3PT lines)</option>
          <option value="final_score">School names + Final Score (High OCR hit rate)</option>
          <option value="schools_only">School names only (Broadest)</option>
        </select>
      </label>
      <label class="field">
        Search Date Window
        <select id="dateMode">
          <option value="next1" selected>Day after game (+1 day exact)</option>
          <option value="next1_2">Day after + 2 days (+1 to +2 days)</option>
          <option value="game_to_2">Game day through +2 days (0 to +2)</option>
        </select>
      </label>
      <label class="field">
        Optional Extra Keyword (e.g. Totals, Halftime, Kampe)
        <input type="text" id="extraKeyword" placeholder="Optional extra term..." />
      </label>
    </div>
    <div class="tip-box">
      <strong>Tip:</strong> Newspapers often print <code>3-point goals</code> or final scores (e.g. <code>89 61</code>) inside the box score rather than the word <code>boxscore</code>. If the default link comes up empty, switch <strong>Keyword Preset</strong> or click the <strong>+2d</strong> button for late-night games printed two days later. Once you clip an article on Newspapers.com, share the screenshot + <code>/article/.../</code> link to add it permanently!
    </div>
  </section>

  <section class="panel">
    <div class="panel-title">2. Filter Missing Games</div>
    <div class="controls-grid" style="margin-bottom:12px;">
      <div class="pill-group" id="eraPills"></div>
    </div>
    <div class="query-bar">
      <label class="field">
        Season
        <select id="seasonFilter">
          <option value="">All Seasons in View</option>
        </select>
      </label>
      <label class="field">
        Search Opponent / Date / Note
        <input type="text" id="searchInput" placeholder="e.g. Marquette, Ohio State, 2004..." />
      </label>
      <label class="field">
        Location
        <select id="locationFilter">
          <option value="">All Locations</option>
          <option value="Home">Home</option>
          <option value="Away">Away</option>
          <option value="Neutral">Neutral</option>
        </select>
      </label>
      <label class="field">
        Sort Order
        <select id="sortMode">
          <option value="newest" selected>Newest First</option>
          <option value="oldest">Oldest First</option>
          <option value="opponent">Opponent (A–Z)</option>
        </select>
      </label>
    </div>
    <div class="controls-grid" style="margin-top:12px; justify-content:space-between;">
      <label class="inline-check">
        <input type="checkbox" id="hideChecked" />
        Hide checked-off games
      </label>
      <button type="button" class="btn-sub" id="resetCheckedBtn">Reset Local Checkmarks</button>
    </div>
  </section>

  <section class="table-card">
    <div class="table-meta">
      <span id="showingCount">Loading...</span>
      <span>Checkmarks save automatically in your browser (localStorage).</span>
    </div>
    <div class="table-scroll">
      <table>
        <thead>
          <tr>
            <th style="width:40px;" title="Mark checked/found locally">Done</th>
            <th>Game Date</th>
            <th>Search Date</th>
            <th>Season / Era</th>
            <th>Opponent</th>
            <th>Result</th>
            <th>Newspapers.com Query</th>
          </tr>
        </thead>
        <tbody id="gamesTbody"></tbody>
      </table>
    </div>
  </section>
</main>

<script>
const PAYLOAD = {data_json};
const STORAGE_KEY = "grizzthree_missing_helper_checked_v1";

let activeEra = "all_3pt_era";
let checkedSet = new Set();

try {{
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  if (Array.isArray(saved)) checkedSet = new Set(saved);
}} catch (_e) {{}}

function saveChecked() {{
  try {{
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(checkedSet)));
  }} catch (_e) {{}}
}}

function gameKey(g) {{
  return (g.gameDate || (g.season + ":" + g.dateDisplay)) + "|" + g.opponent;
}}

function escHtml(str) {{
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}}

function buildQuery(g, modeOverride, dateModeOverride) {{
  const mode = modeOverride || document.getElementById("keywordMode").value;
  const dateMode = dateModeOverride || document.getElementById("dateMode").value;
  const extra = (document.getElementById("extraKeyword").value || "").trim();

  const parts = ["Oakland"];
  if (g.searchOpponent) parts.push(g.searchOpponent);

  if (mode === "boxscore") {{
    parts.push("boxscore");
  }} else if (mode === "box_score_quoted") {{
    parts.push('"box score"');
  }} else if (mode === "three_point") {{
    parts.push('"3-point"');
  }} else if (mode === "final_score") {{
    if (g.oaklandScore != null && g.opponentScore != null) {{
      const hi = Math.max(Number(g.oaklandScore), Number(g.opponentScore));
      const lo = Math.min(Number(g.oaklandScore), Number(g.opponentScore));
      parts.push(String(hi), String(lo));
    }}
  }}
  if (extra) parts.push(extra);

  const keyword = parts.join(" ");
  const params = new URLSearchParams();
  params.set("keyword", keyword);

  let dateLabel = "No exact date";
  if (g.gameDate) {{
    if (dateMode === "next1" && g.nextDate) {{
      params.set("date", g.nextDate);
      dateLabel = g.nextDate;
    }} else if (dateMode === "next1_2" && g.nextDate && g.nextDate2) {{
      params.set("date-start", g.nextDate);
      params.set("date-end", g.nextDate2);
      dateLabel = g.nextDate + " .. " + g.nextDate2;
    }} else if (dateMode === "game_to_2" && g.nextDate2) {{
      params.set("date-start", g.gameDate);
      params.set("date-end", g.nextDate2);
      dateLabel = g.gameDate + " .. " + g.nextDate2;
    }}
  }}

  return {{
    url: "https://www.newspapers.com/search/results/?" + params.toString(),
    keyword,
    dateLabel,
  }};
}}

function matchesEra(g, era) {{
  if (era === "all") return true;
  if (era === "all_3pt_era") return g.era !== "pre_3pt";
  return g.era === era;
}}

function renderKpis() {{
  const c = PAYLOAD.counts;
  const checkedIn3pt = PAYLOAD.games.filter(g => g.era !== "pre_3pt" && checkedSet.has(gameKey(g))).length;
  const manualCount = (PAYLOAD.manualAdded || []).length;

  document.getElementById("kpiStrip").innerHTML = `
    <div class="kpi highlight">
      <div class="kpi-label">Priority: 2004&ndash;07 Modern Gaps</div>
      <div class="kpi-val">${{c.modern_gap}}</div>
      <div class="kpi-sub">Fill these to make 23 straight seasons (2004&ndash;27) 100% complete</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">3PT-Era Missing (1986&ndash;2007)</div>
      <div class="kpi-val">${{c.all_3pt_era.toLocaleString()}}</div>
      <div class="kpi-sub">${{c.di_pre2004}} D-I (1999&ndash;04) &middot; ${{c.d2_3pt}} D-II/Trans (1986&ndash;99)</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Manual Box Scores Added</div>
      <div class="kpi-val">${{manualCount}}</div>
      <div class="kpi-sub">Tracked in data/manual_boxscores.json</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Checked Off Locally</div>
      <div class="kpi-val">${{checkedIn3pt}}</div>
      <div class="kpi-sub">Saved in this browser (3PT-era games)</div>
    </div>
  `;

  const manualPanel = document.getElementById("manualCoveredPanel");
  const manualList = document.getElementById("manualCoveredList");
  if (manualCount > 0) {{
    manualPanel.style.display = "block";
    manualList.innerHTML = PAYLOAD.manualAdded.map(m => {{
      const label = `${{m.gameDate}} · ${{m.opponent}} (${{m.season}})`;
      if (m.sourceUrl) {{
        return `<a class="manual-chip" href="${{escHtml(m.sourceUrl)}}" target="_blank" rel="noopener noreferrer">&check; ${{escHtml(label)}} &nearr;</a>`;
      }}
      return `<span class="manual-chip">&check; ${{escHtml(label)}}</span>`;
    }}).join("");
  }}
}}

function renderEraPills() {{
  const c = PAYLOAD.counts;
  const defs = [
    ["modern_gap", "Priority: 2004–07", c.modern_gap],
    ["di_pre2004", "D-I: 1999–2004", c.di_pre2004],
    ["d2_3pt", "3PT Era: 1986–1999", c.d2_3pt],
    ["all_3pt_era", "All 3PT Era (1986–2007)", c.all_3pt_era],
    ["pre_3pt", "Pre-3PT Era (1967–1986)", c.pre_3pt],
  ];
  const container = document.getElementById("eraPills");
  container.innerHTML = defs.map(([id, label, count]) => `
    <button type="button" class="pill ${{activeEra === id ? "active" : ""}}" data-era="${{id}}">
      ${{escHtml(label)}}<span class="count-chip">${{count}}</span>
    </button>
  `).join("");
  container.querySelectorAll("button[data-era]").forEach(btn => {{
    btn.addEventListener("click", () => {{
      activeEra = btn.getAttribute("data-era");
      populateSeasonDropdown();
      renderEraPills();
      renderTable();
    }});
  }});
}}

function populateSeasonDropdown() {{
  const sel = document.getElementById("seasonFilter");
  const prev = sel.value;
  const seasons = Array.from(new Set(
    PAYLOAD.games.filter(g => matchesEra(g, activeEra)).map(g => g.season)
  ));
  sel.innerHTML = '<option value="">All Seasons in View (' + seasons.length + ')</option>' +
    seasons.map(s => `<option value="${{escHtml(s)}}">${{escHtml(s)}}</option>`).join("");
  if (seasons.includes(prev)) sel.value = prev;
}}

function eraBadge(era) {{
  if (era === "modern_gap") return '<span class="badge badge-priority">Priority 04–07</span>';
  if (era === "di_pre2004") return '<span class="badge badge-di">D-I</span>';
  if (era === "d2_3pt") return '<span class="badge badge-d2">3PT Era</span>';
  return '<span class="badge badge-pre">Pre-3PT</span>';
}}

function renderTable() {{
  const seasonVal = document.getElementById("seasonFilter").value;
  const q = (document.getElementById("searchInput").value || "").trim().toLowerCase();
  const locVal = document.getElementById("locationFilter").value;
  const sortMode = document.getElementById("sortMode").value;
  const hideChecked = document.getElementById("hideChecked").checked;

  let list = PAYLOAD.games.filter(g => {{
    if (!matchesEra(g, activeEra)) return false;
    if (seasonVal && g.season !== seasonVal) return false;
    if (locVal && g.location !== locVal) return false;
    if (hideChecked && checkedSet.has(gameKey(g))) return false;
    if (q) {{
      const hay = [g.gameDate, g.nextDate, g.season, g.opponent, g.note, g.scoreDisplay].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }}
    return true;
  }});

  if (sortMode === "oldest") {{
    list = [...list].reverse();
  }} else if (sortMode === "opponent") {{
    list = [...list].sort((a, b) => a.opponent.localeCompare(b.opponent) || String(b.gameDate || "").localeCompare(String(a.gameDate || "")));
  }}

  document.getElementById("showingCount").textContent =
    `Showing ${{list.length.toLocaleString()}} game${{list.length === 1 ? "" : "s"}}`;

  const tbody = document.getElementById("gamesTbody");
  if (list.length === 0) {{
    tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No games match the current filters.</td></tr>';
    return;
  }}

  tbody.innerHTML = list.map((g, idx) => {{
    const key = gameKey(g);
    const isChecked = checkedSet.has(key);
    const primary = buildQuery(g);
    const twoDay = buildQuery(g, null, "next1_2");
    const locPrep = g.location === "Away" ? "at" : (g.location === "Neutral" ? "vs. (N)" : "vs.");
    const resCls = g.result === "W" ? "res-w" : (g.result === "L" ? "res-l" : "");
    const resText = (g.result ? g.result + " " : "") + (g.scoreDisplay || "");

    return `
      <tr class="${{isChecked ? "is-checked" : ""}}" data-idx="${{idx}}">
        <td>
          <input type="checkbox" class="row-check" data-key="${{escHtml(key)}}" ${{isChecked ? "checked" : ""}} aria-label="Mark ${{escHtml(g.opponent)}} checked" />
        </td>
        <td class="mono">${{escHtml(g.gameDate || g.dateDisplay)}}</td>
        <td class="mono">${{escHtml(primary.dateLabel)}}</td>
        <td>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <strong>${{escHtml(g.season)}}</strong>
            ${{eraBadge(g.era)}}
          </div>
        </td>
        <td>
          <span class="loc-tag">${{locPrep}}</span><span class="opp-name">${{escHtml(g.opponent)}}</span>
          ${{g.note ? `<span class="game-note">${{escHtml(g.note)}}</span>` : ""}}
        </td>
        <td>${{resText ? `<span class="${{resCls}}">${{escHtml(resText)}}</span>` : "&mdash;"}}</td>
        <td>
          <div class="actions">
            <a class="btn-search" href="${{escHtml(primary.url)}}" target="_blank" rel="noopener noreferrer">
              Newspapers.com &nearr;
            </a>
            ${{g.nextDate2 ? `<a class="btn-sub" href="${{escHtml(twoDay.url)}}" target="_blank" rel="noopener noreferrer" title="Search +1 to +2 days after game">+2d</a>` : ""}}
            <button type="button" class="btn-sub copy-btn" data-url="${{escHtml(primary.url)}}">Copy</button>
          </div>
          <span class="query-preview" title="${{escHtml(primary.keyword)}}">${{escHtml(primary.keyword)}}</span>
        </td>
      </tr>
    `;
  }}).join("");

  tbody.querySelectorAll(".row-check").forEach(cb => {{
    cb.addEventListener("change", () => {{
      const k = cb.getAttribute("data-key");
      if (cb.checked) checkedSet.add(k);
      else checkedSet.delete(k);
      saveChecked();
      renderKpis();
      if (document.getElementById("hideChecked").checked) {{
        renderTable();
      }} else {{
        cb.closest("tr").classList.toggle("is-checked", cb.checked);
      }}
    }});
  }});

  tbody.querySelectorAll(".copy-btn").forEach(btn => {{
    btn.addEventListener("click", async () => {{
      const url = btn.getAttribute("data-url");
      try {{
        await navigator.clipboard.writeText(url);
        const old = btn.textContent;
        btn.textContent = "Copied!";
        setTimeout(() => {{ btn.textContent = old; }}, 1200);
      }} catch (_e) {{
        prompt("Copy Newspapers.com URL:", url);
      }}
    }});
  }});
}}

["keywordMode", "dateMode", "seasonFilter", "locationFilter", "sortMode", "hideChecked"].forEach(id => {{
  document.getElementById(id).addEventListener("change", renderTable);
}});
["extraKeyword", "searchInput"].forEach(id => {{
  document.getElementById(id).addEventListener("input", renderTable);
}});
document.getElementById("resetCheckedBtn").addEventListener("click", () => {{
  if (checkedSet.size === 0) return;
  if (confirm("Clear all locally checked-off games?")) {{
    checkedSet.clear();
    saveChecked();
    renderKpis();
    renderTable();
  }}
}});

renderKpis();
renderEraPills();
populateSeasonDropdown();
renderTable();
</script>
</body>
</html>
"""


def write_missing_boxscores_helper(
    output_path: str,
    csv_path: str = DEFAULT_OUTPUT_CSV,
    recordbook_path: str = DEFAULT_RECORDBOOK_SEASONS_JSON,
    manual_boxscores_path: str = DEFAULT_MANUAL_BOXSCORES_JSON,
) -> dict[str, Any]:
    """Build payload and write the standalone Newspapers.com missing-boxscores HTML helper."""
    payload = collect_missing_boxscore_games(
        csv_path=csv_path,
        recordbook_path=recordbook_path,
        manual_boxscores_path=manual_boxscores_path,
    )
    parent = os.path.dirname(output_path)
    if parent:
        os.makedirs(parent, exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        f.write(render_missing_boxscores_helper_html(payload))
    return payload
