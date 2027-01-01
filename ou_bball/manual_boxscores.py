"""Loader for manually verified archival box scores (e.g., Newspapers.com clippings).

Converts human-friendly entries in data/manual_boxscores.json into standard Schema v2
game records so they flow seamlessly through analyzer.py, pbp_analytics.py, and report.py
without ever being overwritten by live scrapers.
"""

from __future__ import annotations

import json
import os
from typing import Any

from ou_bball.config import DEFAULT_MANUAL_BOXSCORES_JSON
from ou_bball.normalize import normalize_opponent_name, normalize_player_name


def load_manual_boxscore_games(path: str = DEFAULT_MANUAL_BOXSCORES_JSON) -> list[dict[str, Any]]:
    """Load and convert manual box-score entries into Schema v2 game dicts."""
    if not path or not os.path.exists(path):
        return []

    try:
        with open(path, "r", encoding="utf-8") as f:
            raw = json.load(f)
    except (OSError, json.JSONDecodeError):
        return []

    items = raw.get("games") if isinstance(raw, dict) else None
    if not isinstance(items, list):
        return []

    records: list[dict[str, Any]] = []
    for entry in items:
        if not isinstance(entry, dict):
            continue
        season = str(entry.get("season") or "").strip()
        game_date = str(entry.get("game_date") or "").strip()
        if not season or not game_date:
            continue

        opp_raw = str(entry.get("opponent_raw") or entry.get("opponent") or "Unknown").strip()
        opp_norm = normalize_opponent_name(opp_raw, season=season)
        opp_rank = entry.get("opponent_rank")

        oak_roster: list[str] = []
        boxscore_player_3pt: list[dict[str, Any]] = []
        boxscore_players: list[dict[str, Any]] = []
        player_2pa_totals: dict[str, int] = {}

        for pl in entry.get("players") or []:
            if not isinstance(pl, dict):
                continue
            pname = normalize_player_name(pl.get("player")) or ""
            if not pname:
                continue
            if pname not in oak_roster:
                oak_roster.append(pname)

            line: dict[str, Any] = {"player": pname}
            for stat_key in ("fgm", "fga", "ftm", "fta", "pts"):
                val = pl.get(stat_key)
                if val is not None:
                    line[stat_key] = int(val)
            if len(line) > 1:
                boxscore_players.append(line)

            pm = pl.get("three_pm")
            pa = pl.get("three_pa")
            fga = pl.get("fga")
            if pm is not None and pa is not None:
                pm_i, pa_i = int(pm), int(pa)
                if pa_i > 0 or pm_i > 0:
                    boxscore_player_3pt.append({"player": pname, "made": pm_i, "attempts": pa_i})
            else:
                pa_i = 0

            if fga is not None:
                two_pa = max(0, int(fga) - pa_i)
                if two_pa > 0:
                    player_2pa_totals[pname] = player_2pa_totals.get(pname, 0) + two_pa

        game_id = str(entry.get("game_id") or f"manual_{game_date}").strip()
        boxscore_url = str(entry.get("boxscore_url") or "").strip()
        boxscore_image = str(entry.get("boxscore_image") or "").strip()
        source_label = str(entry.get("source") or "Archival newspaper box score").strip()
        notes = str(entry.get("notes") or "").strip()

        rec: dict[str, Any] = {
            "schema_version": 2,
            "season": season,
            "game_date": game_date,
            "game_id": game_id,
            "opponent_raw": f"#{opp_rank} {opp_raw}" if opp_rank else opp_raw,
            "opponent": opp_norm,
            "opponent_rank": opp_rank,
            "location": str(entry.get("location") or "Unknown"),
            "is_exhibition": False,
            "result": entry.get("result") or None,
            "oakland_score": entry.get("oakland_score"),
            "opponent_score": entry.get("opponent_score"),
            "boxscore_url": boxscore_url,
            "boxscore_image": boxscore_image or None,
            "source_label": source_label,
            "notes": notes or None,
            "source_url": boxscore_url or boxscore_image,
            "parser": "manual_boxscore",
            "pbp_available": False,
            "oakland_team_label": "OAK",
            "opponent_team_label": opp_norm,
            "oakland_roster": oak_roster,
            "boxscore_3pt": {
                "oakland_3pm": entry.get("oakland_3pm"),
                "oakland_3pa": entry.get("oakland_3pa"),
                "opponent_3pm": entry.get("opponent_3pm"),
                "opponent_3pa": entry.get("opponent_3pa"),
            },
            "boxscore_player_3pt": boxscore_player_3pt,
            "plays": [],
        }
        if boxscore_players:
            rec["boxscore_players"] = boxscore_players
        if player_2pa_totals:
            rec["player_2pa_totals"] = player_2pa_totals
        raw_articles = entry.get("articles") or []
        articles = [
            {
                "label": str(a.get("label") or "Newspaper Article").strip(),
                "url": str(a.get("url") or "").strip(),
            }
            for a in raw_articles
            if isinstance(a, dict) and str(a.get("url") or "").strip()
        ]
        if articles:
            rec["articles"] = articles

        records.append(rec)

    return records
