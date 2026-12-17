"""Import official Oakland StatCrew HTML box scores and play-by-play logs (2003-04 through 2007-08)
from goldengrizzlies.com/custompages/sports/m-baskbl/stats/.
"""

from __future__ import annotations

import concurrent.futures
import glob
import json
import logging
import os
import re
import urllib.request
from typing import Any, Optional

from ou_bball.analyzer import analyze_game_record
from ou_bball.config import (
    DEFAULT_BUILD_DIR,
    DEFAULT_MANUAL_BOXSCORES_JSON,
    DEFAULT_RECORDBOOK_SEASONS_JSON,
    USER_AGENT,
)
from ou_bball.manual_boxscores import load_manual_boxscore_games
from ou_bball.normalize import normalize_opponent_name, normalize_player_name
from ou_bball.parsers.legacy import parse_legacy_game
from ou_bball.team_seasons import load_recordbook_seasons

logger = logging.getLogger(__name__)

CUSTOMPAGES_STATS_BASE = "https://goldengrizzlies.com/custompages/sports/m-baskbl/stats"

LEGACY_CUSTOMPAGES_SEASONS: list[tuple[str, str]] = [
    ("2003-04", "2003-2004"),
    ("2004-05", "2004-2005"),
    ("2005-06", "2005-2006"),
    ("2006-07", "2006-2007"),
    ("2007-08", "2007-2008"),
]


def _fetch_text(url: str, timeout: int = 12) -> Optional[str]:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read().decode("utf-8", "ignore")
    except Exception as exc:
        logger.debug("Failed to fetch %s: %s", url, exc)
        return None


def _parse_date_in_season(html: str, season: str) -> Optional[str]:
    """Extract MM/DD/YY(YY) from StatCrew HTML and fix common SID year typos using `season`."""
    try:
        start_yr = int(season.split("-")[0])
    except (ValueError, IndexError):
        return None

    m = re.search(r"\b(\d{1,2})/(\d{1,2})/(\d{2,4})\b", html[:2500])
    if not m:
        return None
    month, day = int(m.group(1)), int(m.group(2))
    if not (1 <= month <= 12 and 1 <= day <= 31):
        return None
    # Basketball season spans Nov-Dec (start_yr) and Jan-Apr (start_yr + 1)
    year = start_yr if month >= 10 else start_yr + 1
    return f"{year:04d}-{month:02d}-{day:02d}"


def _opponent_tokens(name: str) -> set[str]:
    s = re.sub(r"[^a-z0-9]+", " ", (name or "").lower()).strip()
    stop = {"university", "college", "of", "the", "st", "state", "at", "mich", "mi"}
    return {tok for tok in s.split() if len(tok) >= 2 and tok not in stop}


def _load_canonical_schedule_for_season(
    season: str,
    build_dir: str,
    recordbook_path: str,
    manual_boxscores_path: str,
) -> list[dict[str, Any]]:
    """Collect canonical regular-season game metadata for `season` from build/, manual, and Record Book."""
    by_date: dict[str, dict[str, Any]] = {}

    # 1. Record Book (covers 2003-04 completely)
    rb = load_recordbook_seasons(path=recordbook_path)
    for s in rb.get("seasons") or []:
        if s.get("season") != season:
            continue
        for g in s.get("games") or []:
            gdate = str(g.get("gameDate") or "").strip()
            if not gdate:
                continue
            by_date[gdate] = {
                "season": season,
                "game_date": gdate,
                "location": g.get("location") or "Unknown",
                "opponent": normalize_opponent_name(g.get("opponent"), season=season),
                "opponent_rank": g.get("opponentRank"),
                "oakland_score": g.get("oaklandScore"),
                "opponent_score": g.get("opponentScore"),
                "existing_files": [],
                "existing_pbp": False,
            }

    # 2. Manual box scores
    for mg in load_manual_boxscore_games(manual_boxscores_path):
        if mg.get("season") != season:
            continue
        gdate = str(mg.get("game_date") or "").strip()
        if not gdate:
            continue
        cur = by_date.setdefault(
            gdate,
            {
                "season": season,
                "game_date": gdate,
                "location": mg.get("location") or "Unknown",
                "opponent": normalize_opponent_name(mg.get("opponent"), season=season),
                "opponent_rank": mg.get("opponent_rank"),
                "oakland_score": mg.get("oakland_score"),
                "opponent_score": mg.get("opponent_score"),
                "existing_files": [],
                "existing_pbp": False,
            },
        )
        if mg.get("opponent_rank") is not None:
            cur["opponent_rank"] = mg.get("opponent_rank")

    # 3. Existing build/{season} JSONs (ESPN / Sidearm / Legacy)
    season_dir = os.path.join(build_dir, season)
    if os.path.isdir(season_dir):
        for fp in glob.glob(os.path.join(season_dir, "*.json")):
            try:
                with open(fp, "r", encoding="utf-8") as f:
                    g = json.load(f)
            except (OSError, json.JSONDecodeError):
                continue
            gdate = str(g.get("game_date") or "").strip()
            if not gdate:
                continue
            cur = by_date.setdefault(
                gdate,
                {
                    "season": season,
                    "game_date": gdate,
                    "location": g.get("location") or "Unknown",
                    "opponent": normalize_opponent_name(g.get("opponent_raw") or g.get("opponent"), season=season),
                    "opponent_rank": g.get("opponent_rank"),
                    "oakland_score": g.get("oakland_score"),
                    "opponent_score": g.get("opponent_score"),
                    "existing_files": [],
                    "existing_pbp": False,
                },
            )
            cur["existing_files"].append(fp)
            if g.get("pbp_available") and len(g.get("plays") or []) >= 10:
                cur["existing_pbp"] = True
            if g.get("opponent_rank") is not None and cur.get("opponent_rank") is None:
                cur["opponent_rank"] = g.get("opponent_rank")

    return sorted(by_date.values(), key=lambda x: x["game_date"])


def _match_canonical_game(
    schedule: list[dict[str, Any]],
    parsed_date: Optional[str],
    oak_score: Optional[int],
    opp_score: Optional[int],
    opp_label: Optional[str],
    used_dates: set[str],
) -> Optional[dict[str, Any]]:
    """Match a parsed StatCrew game to its canonical schedule entry."""
    avail = [g for g in schedule if g["game_date"] not in used_dates]

    # 1. Exact date + exact scores
    if parsed_date:
        for g in avail:
            if g["game_date"] == parsed_date and (
                oak_score is None or g["oakland_score"] is None or (g["oakland_score"] == oak_score and g["opponent_score"] == opp_score)
            ):
                return g

    # 2. Exact scores + opponent token match (handles missing dates like mbb13.htm / mbb27.htm)
    opp_toks = _opponent_tokens(opp_label or "")
    score_matches = [
        g for g in avail
        if oak_score is not None and opp_score is not None
        and g["oakland_score"] == oak_score and g["opponent_score"] == opp_score
    ]
    if len(score_matches) == 1:
        return score_matches[0]
    if score_matches and opp_toks:
        best = max(score_matches, key=lambda g: len(opp_toks & _opponent_tokens(g["opponent"])))
        if opp_toks & _opponent_tokens(best["opponent"]):
            return best

    # 3. Exact date match alone (if scores had minor discrepancy)
    if parsed_date:
        for g in avail:
            if g["game_date"] == parsed_date:
                return g

    return None


def backfill_legacy_custompages(
    seasons: Optional[list[str]] = None,
    build_dir: str = DEFAULT_BUILD_DIR,
    recordbook_path: str = DEFAULT_RECORDBOOK_SEASONS_JSON,
    manual_boxscores_path: str = DEFAULT_MANUAL_BOXSCORES_JSON,
    workers: int = 8,
) -> dict[str, Any]:
    """Fetch, parse, and import official StatCrew PBP + box score HTMLs from goldengrizzlies.com/custompages."""
    target_pairs = [
        (s, f) for s, f in LEGACY_CUSTOMPAGES_SEASONS
        if not seasons or s in seasons
    ]

    summary: dict[str, Any] = {
        "seasons": {},
        "total_imported": 0,
        "total_upgraded_from_espn": 0,
        "total_new_games": 0,
        "skipped_no_pbp": [],
        "unmatched_files": [],
        "mismatches": [],
    }

    for season, folder in target_pairs:
        schedule = _load_canonical_schedule_for_season(
            season=season,
            build_dir=build_dir,
            recordbook_path=recordbook_path,
            manual_boxscores_path=manual_boxscores_path,
        )
        tc_url = f"{CUSTOMPAGES_STATS_BASE}/{folder}/teamcume.htm"
        tc_html = _fetch_text(tc_url) or ""
        raw_links = sorted(set(re.findall(r'href="([^"]+\.htm)"', tc_html, re.I)))
        game_links = [
            l for l in raw_links
            if not any(k in l.lower() for k in ("team", "index", "conf", "leader", "gbg"))
        ]

        # Fetch all linked HTML pages concurrently
        pages: dict[str, str] = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
            futs = {ex.submit(_fetch_text, f"{CUSTOMPAGES_STATS_BASE}/{folder}/{fn}"): fn for fn in game_links}
            for fut in concurrent.futures.as_completed(futs):
                fn = futs[fut]
                body = fut.result()
                if body and len(body) > 800:
                    pages[fn] = body

        season_dir = os.path.join(build_dir, season)
        os.makedirs(season_dir, exist_ok=True)
        used_dates: set[str] = set()
        imported = 0
        upgraded = 0
        new_games = 0

        for fn in sorted(pages):
            html = pages[fn]
            url = f"{CUSTOMPAGES_STATS_BASE}/{folder}/{fn}"
            parsed_date = _parse_date_in_season(html, season)
            # Preliminary parse to read team scores & opponent name
            parsed = parse_legacy_game(html, location="Unknown", opponent_name=None)
            if not parsed:
                summary["unmatched_files"].append(f"{folder}/{fn} (parse returned None)")
                continue

            canon = _match_canonical_game(
                schedule=schedule,
                parsed_date=parsed_date,
                oak_score=parsed.oakland_score,
                opp_score=parsed.opponent_score,
                opp_label=parsed.opponent_team_label,
                used_dates=used_dates,
            )
            if not canon:
                summary["unmatched_files"].append(
                    f"{folder}/{fn} (date={parsed_date}, score={parsed.oakland_score}-{parsed.opponent_score}, opp={parsed.opponent_team_label})"
                )
                continue

            # Re-parse with exact canonical location & opponent name for crisp team-side assignment
            parsed = parse_legacy_game(html, location=canon["location"], opponent_name=canon["opponent"])
            if not parsed:
                summary["unmatched_files"].append(f"{folder}/{fn} (re-parse failed)")
                continue

            has_pbp = len(parsed.plays) >= 10
            if not has_pbp and canon["existing_files"]:
                summary["skipped_no_pbp"].append(f"{season} {canon['game_date']} {canon['opponent']} ({fn})")
                used_dates.add(canon["game_date"])
                continue

            used_dates.add(canon["game_date"])
            stem = re.sub(r"[^a-zA-Z0-9_-]", "", os.path.splitext(fn)[0]).lower()
            game_id = f"legacy_{stem}"
            oak_sc = parsed.oakland_score if parsed.oakland_score is not None else canon["oakland_score"]
            opp_sc = parsed.opponent_score if parsed.opponent_score is not None else canon["opponent_score"]
            result = "W" if (oak_sc is not None and opp_sc is not None and oak_sc > opp_sc) else (
                "L" if (oak_sc is not None and opp_sc is not None and oak_sc < opp_sc) else ""
            )

            oak_3pt_plays = [
                p for p in parsed.plays
                if p.get("team_side") == "oakland" and p.get("shot_type") == "3pt"
            ]
            pbp_oak_3pa = len(oak_3pt_plays)
            pbp_oak_misses = sum(1 for p in oak_3pt_plays if p.get("shot_result") == "missed")
            pbp_scoring_only = bool(
                has_pbp
                and parsed.oakland_3pa is not None
                and parsed.oakland_3pm is not None
                and parsed.oakland_3pa > parsed.oakland_3pm
                and pbp_oak_misses == 0
                and pbp_oak_3pa < parsed.oakland_3pa
            )

            record: dict[str, Any] = {
                "schema_version": 2,
                "season": season,
                "game_date": canon["game_date"],
                "game_id": game_id,
                "location": canon["location"],
                "opponent_raw": canon["opponent"],
                "opponent": canon["opponent"],
                "opponent_rank": canon.get("opponent_rank"),
                "is_exhibition": False,
                "result": result,
                "oakland_score": oak_sc,
                "opponent_score": opp_sc,
                "boxscore_url": url,
                "recap_url": None,
                "parser": parsed.parser,
                "pbp_available": has_pbp,
                "pbp_scoring_only": pbp_scoring_only,
                "oakland_team_label": parsed.oakland_team_label,
                "opponent_team_label": parsed.opponent_team_label,
                "oakland_roster": parsed.oakland_roster,
                "opponent_roster": parsed.opponent_roster,
                "boxscore_3pt": {
                    "oakland_3pm": parsed.oakland_3pm,
                    "oakland_3pa": parsed.oakland_3pa,
                    "opponent_3pm": parsed.opponent_3pm,
                    "opponent_3pa": parsed.opponent_3pa,
                },
                "boxscore_player_3pt": parsed.oakland_player_3pt,
                **({"player_2pa_totals": parsed.oakland_player_2pa} if (pbp_scoring_only or not has_pbp) and parsed.oakland_player_2pa else {}),
                "plays": parsed.plays,
            }

            _, mismatch = analyze_game_record(record)
            if mismatch:
                summary["mismatches"].append(f"{mismatch} [{fn}]")

            out_path = os.path.join(season_dir, f"{game_id}.json")
            # Remove superseded box-score-only ESPN files for this same date
            removed_old = False
            for old_fp in canon["existing_files"]:
                if os.path.abspath(old_fp) != os.path.abspath(out_path) and os.path.exists(old_fp):
                    os.remove(old_fp)
                    removed_old = True

            with open(out_path, "w", encoding="utf-8") as f:
                json.dump(record, f, indent=2)

            imported += 1
            if removed_old:
                upgraded += 1
            else:
                new_games += 1

        summary["seasons"][season] = {
            "linked_files": len(game_links),
            "imported": imported,
            "upgraded_from_espn": upgraded,
            "new_games": new_games,
        }
        summary["total_imported"] += imported
        summary["total_upgraded_from_espn"] += upgraded
        summary["total_new_games"] += new_games
        logger.info(
            "Season %s: imported %d legacy custompages games (%d upgraded from ESPN, %d new)",
            season,
            imported,
            upgraded,
            new_games,
        )

    return summary


_GBG_TEAM_ROW_RE = re.compile(
    r"^(?P<opp>.+?)\s+"
    r"(?P<mdy>\d{2}/\d{2}/\d{2})\s+"
    r"(?P<s1>\d+)-(?P<s2>\d+)\s+"
    r"(?P<wl>[WL](?:ot|OT)?)\s+"
    r"(?P<fgm>\d+)-(?P<fga>\d+)\s+\d*\.\d+\s+"
    r"(?P<tpm>\d+)-(?P<tpa>\d+)\s+\d*\.\d+\s+"
    r"(?P<ftm>\d+)-(?P<fta>\d+)\b"
)

_GBG_PLAYER_ROW_RE = re.compile(
    r"^(?P<opp>.+?)\s+"
    r"(?P<mdy>\d{2}/\d{2}/\d{2})\s+"
    r"(?:\*\s+)?"
    r"(?P<min>\d+)\s+"
    r"(?P<fgm>\d+)-(?P<fga>\d+)\s+\d*\.\d+\s+"
    r"(?P<tpm>\d+)-(?P<tpa>\d+)\s+\d*\.\d+\s+"
    r"(?P<ftm>\d+)-(?P<fta>\d+)\b"
)


def _mdy_to_iso(mdy: str, season: str) -> str:
    m, d, _ = [int(x) for x in mdy.split("/")]
    start_yr = int(season.split("-")[0])
    yr = start_yr if m >= 10 else start_yr + 1
    return f"{yr:04d}-{m:02d}-{d:02d}"


def _parse_statcrew_gbg_table(section_text: str, season: str) -> dict[str, dict[str, Any]]:
    rows: dict[str, dict[str, Any]] = {}
    for line in section_text.splitlines():
        m = _GBG_TEAM_ROW_RE.match(line.rstrip())
        if not m:
            continue
        gdate = _mdy_to_iso(m.group("mdy"), season)
        rows[gdate] = {
            "opp_raw": m.group("opp").strip(),
            "s1": int(m.group("s1")),
            "s2": int(m.group("s2")),
            "wl": m.group("wl").upper(),
            "fgm": int(m.group("fgm")),
            "fga": int(m.group("fga")),
            "tpm": int(m.group("tpm")),
            "tpa": int(m.group("tpa")),
        }
    return rows


def backfill_statcrew_gbg_games(
    season_folders: list[tuple[str, str]],
    build_dir: str = DEFAULT_BUILD_DIR,
    recordbook_path: str = DEFAULT_RECORDBOOK_SEASONS_JSON,
    manual_boxscores_path: str = DEFAULT_MANUAL_BOXSCORES_JSON,
    workers: int = 8,
) -> dict[str, Any]:
    """Import missing box-score-only games from official StatCrew teamgbg.htm + plyr_*.htm logs.

    Skips any date that already has a cached game in `build/{season}/` or `data/manual_boxscores.json`.
    """
    summary: dict[str, Any] = {
        "seasons": {},
        "total_imported": 0,
        "player_sum_mismatches": [],
        "skipped_existing": [],
    }

    for season, folder in season_folders:
        gbg_url = f"{CUSTOMPAGES_STATS_BASE}/{folder}/teamgbg.htm"
        gbg_html = _fetch_text(gbg_url) or ""
        if len(gbg_html) < 1000:
            continue

        # Split Team vs Opponent sections
        tem_anchor = gbg_html.find('name="TGBG.TEM"')
        opp_anchor = gbg_html.find('name="TGBG.OPP"')
        pra_anchor = gbg_html.find('name="TGBG.PRA"')
        if tem_anchor == -1 or opp_anchor == -1:
            continue
        tem_end = opp_anchor
        opp_end = pra_anchor if pra_anchor != -1 else len(gbg_html)

        oak_rows = _parse_statcrew_gbg_table(gbg_html[tem_anchor:tem_end], season)
        opp_rows = _parse_statcrew_gbg_table(gbg_html[opp_anchor:opp_end], season)

        # Fetch all player game-by-game pages (plyr_*.htm excluding plyr_tm.htm)
        plyr_files = sorted(
            {
                fn for fn in re.findall(r'href="(plyr_[a-z0-9_]+\.htm)"', gbg_html, re.I)
                if fn.lower() != "plyr_tm.htm"
            }
        )
        plyr_pages: dict[str, str] = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
            futs = {ex.submit(_fetch_text, f"{CUSTOMPAGES_STATS_BASE}/{folder}/{fn}"): fn for fn in plyr_files}
            for fut in concurrent.futures.as_completed(futs):
                fn = futs[fut]
                body = fut.result()
                if body and len(body) > 400:
                    plyr_pages[fn] = body

        # Parse per-game player lines
        players_by_date: dict[str, list[dict[str, Any]]] = {}
        for fn, body in sorted(plyr_pages.items()):
            title_m = re.search(r"<title>\s*(?:\d+\s+)?([^<]+?)\s*</title>", body, re.I)
            if not title_m:
                continue
            pname = normalize_player_name(title_m.group(1).strip()) or title_m.group(1).strip()
            for line in body.splitlines():
                pm = _GBG_PLAYER_ROW_RE.match(line.rstrip())
                if not pm:
                    continue
                gdate = _mdy_to_iso(pm.group("mdy"), season)
                players_by_date.setdefault(gdate, []).append(
                    {
                        "player": pname,
                        "fgm": int(pm.group("fgm")),
                        "fga": int(pm.group("fga")),
                        "made": int(pm.group("tpm")),
                        "attempts": int(pm.group("tpa")),
                    }
                )

        # Collect canonical schedule + already existing dates (build + manual)
        schedule = _load_canonical_schedule_for_season(
            season=season,
            build_dir=build_dir,
            recordbook_path=recordbook_path,
            manual_boxscores_path=manual_boxscores_path,
        )
        canon_by_date = {g["game_date"]: g for g in schedule}
        manual_dates = {
            str(mg.get("game_date") or "").strip()
            for mg in load_manual_boxscore_games(manual_boxscores_path)
            if mg.get("season") == season
        }

        season_dir = os.path.join(build_dir, season)
        os.makedirs(season_dir, exist_ok=True)
        imported = 0

        for gdate, oak in sorted(oak_rows.items()):
            canon = canon_by_date.get(gdate)
            if (canon and canon.get("existing_files")) or gdate in manual_dates:
                summary["skipped_existing"].append(f"{season} {gdate}")
                continue

            opp = opp_rows.get(gdate) or {}
            plines = players_by_date.get(gdate, [])
            sum_tpm = sum(p["made"] for p in plines)
            sum_tpa = sum(p["attempts"] for p in plines)
            sum_fga = sum(p["fga"] for p in plines)
            if sum_tpm != oak["tpm"] or sum_tpa != oak["tpa"] or sum_fga != oak["fga"]:
                summary["player_sum_mismatches"].append(
                    f"{season} {gdate}: players=({sum_tpm}-{sum_tpa} 3PT, {sum_fga} FGA) vs team=({oak['tpm']}-{oak['tpa']} 3PT, {oak['fga']} FGA)"
                )

            # Determine location & opponent
            raw_opp = oak["opp_raw"]
            if canon:
                location = canon["location"]
                opponent = canon["opponent"]
                opponent_rank = canon.get("opponent_rank")
                oak_sc = canon["oakland_score"] if canon.get("oakland_score") is not None else oak["s1"]
                opp_sc = canon["opponent_score"] if canon.get("opponent_score") is not None else oak["s2"]
            else:
                if raw_opp.lower().startswith("at "):
                    location = "Away"
                    opponent = normalize_opponent_name(raw_opp[3:].strip(), season=season)
                elif raw_opp.lower().startswith("vs "):
                    location = "Neutral"
                    opponent = normalize_opponent_name(raw_opp[3:].strip(), season=season)
                else:
                    location = "Home"
                    opponent = normalize_opponent_name(raw_opp, season=season)
                opponent_rank = None
                oak_sc, opp_sc = oak["s1"], oak["s2"]

            result = "W" if oak_sc > opp_sc else ("L" if oak_sc < opp_sc else "")
            boxscore_player_3pt = [
                {"player": p["player"], "made": p["made"], "attempts": p["attempts"]}
                for p in sorted(plines, key=lambda x: (-x["made"], -x["attempts"], x["player"]))
                if p["attempts"] > 0
            ]
            player_2pa_totals = {
                p["player"]: p["fga"] - p["attempts"]
                for p in plines
                if (p["fga"] - p["attempts"]) > 0
            }

            game_id = f"statcrew_gbg_{gdate.replace('-', '')}"
            record: dict[str, Any] = {
                "schema_version": 2,
                "season": season,
                "game_date": gdate,
                "game_id": game_id,
                "location": location,
                "opponent_raw": opponent,
                "opponent": opponent,
                "opponent_rank": opponent_rank,
                "is_exhibition": False,
                "result": result,
                "oakland_score": oak_sc,
                "opponent_score": opp_sc,
                "boxscore_url": gbg_url,
                "recap_url": None,
                "parser": "statcrew_gbg",
                "pbp_available": False,
                "oakland_team_label": "Oakland",
                "opponent_team_label": opponent,
                "oakland_roster": sorted({p["player"] for p in plines}),
                "opponent_roster": [],
                "boxscore_3pt": {
                    "oakland_3pm": oak["tpm"],
                    "oakland_3pa": oak["tpa"],
                    "opponent_3pm": opp.get("tpm"),
                    "opponent_3pa": opp.get("tpa"),
                },
                "boxscore_player_3pt": boxscore_player_3pt,
                **({"player_2pa_totals": player_2pa_totals} if player_2pa_totals else {}),
                "plays": [],
            }

            out_path = os.path.join(season_dir, f"{game_id}.json")
            with open(out_path, "w", encoding="utf-8") as f:
                json.dump(record, f, indent=2)
            imported += 1

        summary["seasons"][season] = {
            "gbg_games": len(oak_rows),
            "player_files": len(plyr_pages),
            "imported": imported,
        }
        summary["total_imported"] += imported

    return summary
