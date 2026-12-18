"""Sync and classify ESPN half-court 3-point shot coordinates (x, y, distance, court zone).

ESPN's NCAA MBB play-by-play summary API provides real half-court coordinates for
100% of Oakland's games starting in 2025-26 (plus select 2024-25 venues):
  - x in [0, 50] ft across the court (left sideline = 0, rim center = 25, right sideline = 50)
  - y = distance straight out from the rim center in feet (rim = 0, baseline = -5.25, midcourt = 41.75)
"""

from __future__ import annotations

import concurrent.futures
import datetime
import json
import logging
import math
import os
import re
import time
import urllib.request
from typing import Any, Optional

from ou_bball.config import DEFAULT_SHOT_COORDS_JSON, USER_AGENT
from ou_bball.normalize import normalize_opponent_name, normalize_player_name

logger = logging.getLogger(__name__)

OAKLAND_ESPN_TEAM_ID = "2473"
ESPN_SCHEDULE_URL = (
    "https://site.api.espn.com/apis/site/v2/sports/basketball/"
    "mens-college-basketball/teams/{team_id}/schedule?season={end_year}"
)
ESPN_SUMMARY_URL = (
    "https://site.api.espn.com/apis/site/v2/sports/basketball/"
    "mens-college-basketball/summary?event={event_id}"
)

ZONE_LABELS: dict[str, str] = {
    "left_corner": "Left Corner",
    "left_wing": "Left Wing",
    "top": "Top of the Key",
    "right_wing": "Right Wing",
    "right_corner": "Right Corner",
}
ZONE_ORDER: list[str] = ["left_corner", "left_wing", "top", "right_wing", "right_corner"]

_FOOT_RE = re.compile(r"\b(\d{2})-foot\b", re.IGNORECASE)
_PLAYER_TEXT_RE = re.compile(r"^(.+?)\s+(?:made|makes|missed|misses)\b", re.IGNORECASE)
# Align ESPN display names that carry a suffix omitted in Oakland Sidearm PBP
_ESPN_TO_ARCHIVE_NAME: dict[str, str] = {
    "Brett White II": "Brett White",
}


def _normalize_shot_player(raw: Optional[str]) -> str:
    name = normalize_player_name(raw) or (raw or "").strip() or "Unknown"
    return _ESPN_TO_ARCHIVE_NAME.get(name, name)


def classify_court_zone(x: float, y: float) -> str:
    """Classify an ESPN half-court 3PT shot (rim at (25, 0)) into one of 5 canonical zones."""
    dx = x - 25.0
    if y <= 5.0:
        return "left_corner" if dx < 0 else "right_corner"
    angle_deg = abs(math.degrees(math.atan2(dx, y)))
    if angle_deg <= 26.0:
        return "top"
    return "left_wing" if dx < 0 else "right_wing"


def compute_shot_distance_ft(x: float, y: float, text: str = "") -> int:
    """Return shot distance in feet, preferring ESPN's printed footage when sensible."""
    euclid = math.hypot(x - 25.0, y)
    m = _FOOT_RE.search(text or "")
    if m:
        printed = int(m.group(1))
        # Guard against rare data glitches (e.g., 99-foot typo when x,y is 24ft)
        if 19 <= printed <= 90 and abs(printed - euclid) <= 8:
            return printed
    return max(20, int(round(euclid)))


def _utc_iso_to_et_date(utc_iso: str) -> str:
    """Convert an ESPN UTC timestamp (e.g., '2026-11-19T02:00Z') to US/Eastern YYYY-MM-DD."""
    s = (utc_iso or "").strip()
    if not s:
        return ""
    try:
        dt = datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))
        # Basketball season (Nov–Mar) is EST (UTC-5); shift by -5h so late-night games keep game-day date
        et = dt - datetime.timedelta(hours=5)
        return et.date().isoformat()
    except ValueError:
        return s[:10]


def _fetch_json(url: str, timeout: int = 12, retries: int = 3) -> Optional[dict[str, Any]]:
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8", "ignore"))
        except Exception as exc:
            if attempt + 1 < retries:
                time.sleep(0.5 * (attempt + 1))
                continue
            logger.debug("Failed to fetch %s: %s", url, exc)
            return None
    return None


def extract_oakland_3pt_coords_from_summary(
    summary: dict[str, Any],
    season: str,
) -> Optional[list[dict[str, Any]]]:
    """Extract validated Oakland 3-point shots with (x, y, distFt, zone) from an ESPN summary JSON."""
    plays = summary.get("plays") or []
    if not plays:
        return None

    # Build athleteId -> full displayName lookup from boxscore if available
    athlete_map: dict[str, str] = {}
    for team_box in (summary.get("boxscore") or {}).get("players") or []:
        tid = str((team_box.get("team") or {}).get("id") or "")
        if tid != OAKLAND_ESPN_TEAM_ID:
            continue
        for stat_grp in team_box.get("statistics") or []:
            for ath in stat_grp.get("athletes") or []:
                a = ath.get("athlete") or {}
                aid = str(a.get("id") or "")
                aname = a.get("displayName") or a.get("shortName") or ""
                if aid and aname:
                    athlete_map[aid] = _normalize_shot_player(aname)

    all_3pt_unique_xy: set[tuple[float, float]] = set()
    oak_shots: list[dict[str, Any]] = []

    for p in plays:
        txt = str(p.get("text") or "")
        type_txt = str((p.get("type") or {}).get("text") or "")
        is_3pt = (
            "three point" in txt.lower()
            or "3-point" in txt.lower()
            or "three point" in type_txt.lower()
            or p.get("scoreValue") == 3
        )
        if not is_3pt:
            continue

        coord = p.get("coordinate") or {}
        x = coord.get("x")
        y = coord.get("y")
        if not isinstance(x, (int, float)) or not isinstance(y, (int, float)):
            continue
        # Valid half-court coordinate bounds (ESPN uses 2147483647 or negative outliers when missing)
        if not (0 <= x <= 50 and -6 <= y <= 47):
            continue
        all_3pt_unique_xy.add((float(x), float(y)))

        tid = str((p.get("team") or {}).get("id") or "")
        if tid != OAKLAND_ESPN_TEAM_ID:
            continue

        # Resolve player name from participants or text
        player = ""
        for part in p.get("participants") or []:
            aid = str((part.get("athlete") or {}).get("id") or "")
            if aid and aid in athlete_map:
                player = athlete_map[aid]
                break
        if not player:
            m = _PLAYER_TEXT_RE.match(txt)
            if m:
                player = _normalize_shot_player(m.group(1).strip())
        if not player:
            player = "Unknown"

        made = bool(p.get("scoringPlay")) or ("made " in txt.lower()) or ("makes " in txt.lower())
        period = (p.get("period") or {}).get("number")
        clock = str((p.get("clock") or {}).get("displayValue") or "")
        dist_ft = compute_shot_distance_ft(float(x), float(y), txt)
        zone = classify_court_zone(float(x), float(y))

        oak_shots.append(
            {
                "period": int(period) if isinstance(period, int) else 1,
                "clock": clock,
                "player": player,
                "made": made,
                "x": round(float(x), 1),
                "y": round(float(y), 1),
                "distFt": dist_ft,
                "zone": zone,
            }
        )

    # Filter out ESPN placeholder games where every shot has the exact same bogus (25, 0) coordinate
    if len(all_3pt_unique_xy) < 4 or not oak_shots:
        return None

    return oak_shots


def load_shot_coords_cache(path: str = DEFAULT_SHOT_COORDS_JSON) -> dict[str, Any]:
    """Load persisted shot coordinate cache from `data/shot_coordinates.json`."""
    if not path or not os.path.exists(path):
        return {"sourceNote": "", "games": {}}
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict) and isinstance(data.get("games"), dict):
            return data
    except (OSError, json.JSONDecodeError):
        pass
    return {"sourceNote": "", "games": {}}


def sync_shot_coordinates(
    end_years: Optional[list[int]] = None,
    cache_path: str = DEFAULT_SHOT_COORDS_JSON,
    force: bool = False,
    workers: int = 8,
) -> dict[str, Any]:
    """Sync ESPN 3-point shot coordinates for Oakland games into `data/shot_coordinates.json`.

    By default checks 2024-25 (2025), 2025-26 (2026), and 2026-27 (2027), skipping
    dates already cached unless `force=True`.
    """
    target_years = end_years or [2025, 2026, 2027]
    cache = load_shot_coords_cache(cache_path)
    games_map: dict[str, dict[str, Any]] = dict(cache.get("games") or {})
    # Keep track of checked-but-unavailable dates so we don't re-hit historical games with no coords
    checked_empty: set[str] = set(cache.get("checkedNoCoords") or [])
    initial_checked_empty = set(checked_empty)

    to_fetch: list[tuple[str, str, str, str]] = []  # (season, game_date, event_id, opponent)
    for yr in target_years:
        season = f"{yr - 1}-{str(yr)[-2:]}"
        sched = _fetch_json(ESPN_SCHEDULE_URL.format(team_id=OAKLAND_ESPN_TEAM_ID, end_year=yr))
        if not sched:
            continue
        for ev in sched.get("events") or []:
            comp = (ev.get("competitions") or [{}])[0]
            if not (comp.get("status") or {}).get("type", {}).get("completed"):
                continue
            eid = str(ev.get("id") or "")
            gdate = _utc_iso_to_et_date(str(ev.get("date") or ""))
            if not eid or not gdate:
                continue
            # Skip exhibitions (October)
            if re.match(r"^\d{4}-10-", gdate):
                continue
            if not force and (gdate in games_map or gdate in checked_empty):
                continue
            opp_name = ""
            for c in comp.get("competitors") or []:
                t = c.get("team") or {}
                if str(t.get("id") or "") != OAKLAND_ESPN_TEAM_ID:
                    opp_name = normalize_opponent_name(t.get("location") or t.get("shortDisplayName") or t.get("displayName"), season=season)
                    break
            to_fetch.append((season, gdate, eid, opp_name))

    added = 0
    if to_fetch:
        def _fetch_one(item: tuple[str, str, str, str]) -> tuple[str, str, str, str, Optional[list[dict[str, Any]]]]:
            season, gdate, eid, opp = item
            summary = _fetch_json(ESPN_SUMMARY_URL.format(event_id=eid))
            if not summary:
                return season, gdate, eid, opp, None
            shots = extract_oakland_3pt_coords_from_summary(summary, season=season)
            return season, gdate, eid, opp, shots

        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
            for season, gdate, eid, opp, shots in ex.map(_fetch_one, to_fetch):
                if shots:
                    games_map[gdate] = {
                        "season": season,
                        "gameDate": gdate,
                        "espnId": eid,
                        "opponent": opp,
                        "shots": shots,
                    }
                    checked_empty.discard(gdate)
                    added += 1
                else:
                    # Only permanently mark completed past seasons as empty (not live 2026-27)
                    if season < "2026-27":
                        checked_empty.add(gdate)

    # Sort games newest-first for clean diffs
    sorted_games = dict(sorted(games_map.items(), reverse=True))
    out_payload = {
        "sourceNote": "Half-court 3-point shot coordinates (x, y, distance, zone) synced from ESPN NCAA MBB play-by-play API (100% coverage from 2025-26 onward + select 2024-25 games).",
        "gameCount": len(sorted_games),
        "shotCount": sum(len(v.get("shots") or []) for v in sorted_games.values()),
        "checkedNoCoords": sorted(checked_empty),
        "games": sorted_games,
    }

    changed = added > 0 or checked_empty != initial_checked_empty or not os.path.exists(cache_path)
    if changed:
        parent = os.path.dirname(cache_path)
        if parent:
            os.makedirs(parent, exist_ok=True)
        with open(cache_path, "w", encoding="utf-8") as f:
            json.dump(out_payload, f, indent=2)
            f.write("\n")

    return {
        "added": added,
        "total_games": out_payload["gameCount"],
        "total_shots": out_payload["shotCount"],
        "cache_path": cache_path,
    }


def compute_shot_chart_analytics(
    games: list[dict[str, Any]],
    coords_cache: dict[str, Any],
) -> dict[str, Any]:
    """Attach (x, y, distFt, zone) to game records and compute aggregate 5-zone + deepest 3PT analytics."""
    coords_by_date: dict[str, dict[str, Any]] = coords_cache.get("games") or {}
    zone_agg: dict[str, dict[str, int]] = {z: {"m": 0, "a": 0} for z in ZONE_ORDER}
    deepest_makes: list[dict[str, Any]] = []
    seasons_covered: set[str] = set()
    games_covered = 0
    total_shots = 0
    total_makes = 0

    for g in games:
        gdate = str(g.get("gameDate") or "")
        entry = coords_by_date.get(gdate)
        if not entry or not entry.get("shots"):
            continue
        shots = [
            {**s, "player": _normalize_shot_player(s.get("player"))}
            for s in entry["shots"]
        ]
        g["shotChartEvents"] = shots
        games_covered += 1
        seasons_covered.add(str(g.get("season") or ""))

        oak_sc = g.get("oaklandScore")
        opp_sc = g.get("opponentScore")
        score_str = (
            f"{max(oak_sc, opp_sc)}–{min(oak_sc, opp_sc)}"
            if isinstance(oak_sc, int) and isinstance(opp_sc, int)
            else ""
        )

        for s in shots:
            z = s.get("zone")
            made = bool(s.get("made"))
            total_shots += 1
            if made:
                total_makes += 1
            if z in zone_agg:
                zone_agg[z]["a"] += 1
                if made:
                    zone_agg[z]["m"] += 1
            dist_ft = s.get("distFt")
            if made and isinstance(dist_ft, (int, float)) and dist_ft >= 25:
                per = s.get("period")
                per_lbl = "1H" if per == 1 else ("2H" if per == 2 else (f"OT" if per == 3 else f"{per - 2}OT"))
                deepest_makes.append(
                    {
                        "player": s.get("player") or "Unknown",
                        "distFt": int(dist_ft),
                        "zone": z,
                        "zoneLabel": ZONE_LABELS.get(str(z), str(z)),
                        "x": s.get("x"),
                        "y": s.get("y"),
                        "period": per_lbl,
                        "clock": s.get("clock") or "",
                        "gameDate": gdate,
                        "gameId": g.get("gameId") or "",
                        "season": g.get("season") or "",
                        "opponent": g.get("opponent") or "",
                        "result": g.get("result"),
                        "score": score_str,
                    }
                )

    # Sort deepest first, newest tiebreaker
    deepest_makes.sort(key=lambda d: (-d["distFt"], -int(d["gameDate"].replace("-", "") or 0)))

    zones = [
        {
            "zone": z,
            "label": ZONE_LABELS[z],
            "made": zone_agg[z]["m"],
            "attempts": zone_agg[z]["a"],
            "pct3p": round((zone_agg[z]["m"] / zone_agg[z]["a"]) * 100.0, 1) if zone_agg[z]["a"] > 0 else 0.0,
            "sharePct": round((zone_agg[z]["a"] / total_shots) * 100.0, 1) if total_shots > 0 else 0.0,
        }
        for z in ZONE_ORDER
    ]

    return {
        "gamesCovered": games_covered,
        "seasonsCovered": sorted(seasons_covered, reverse=True),
        "totalShots": total_shots,
        "totalMakes": total_makes,
        "overallPct": round((total_makes / total_shots) * 100.0, 1) if total_shots > 0 else 0.0,
        "zones": zones,
        "deepestMakes": deepest_makes[:25],
    }
