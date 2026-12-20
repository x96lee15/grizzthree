"""Deep play-by-play 3-point analytics for Oakland University Men's Basketball.

Enriches 3-point play-by-play events with shot creation context (assists,
second-chance kick-outs) and live score context (clutch, go-ahead, game-tying,
final-10-second buzzer beaters, clock-time droughts, media-timeout splits),
and computes comprehensive team, player, duo, and opponent leaderboards.
"""

from __future__ import annotations

import collections
import re
from typing import Any, Optional

from ou_bball.normalize import (
    clock_to_seconds_remaining,
    compute_elapsed_seconds,
    is_oakland_team_label,
    normalize_opponent_name,
    normalize_player_name,
)


def _fmt_elapsed(seconds: int) -> str:
    mins, secs = divmod(max(0, int(seconds)), 60)
    return f"{mins}:{secs:02d}"


def _fmt_period_short(period: Optional[int]) -> str:
    if period is None:
        return ""
    if period == 1:
        return "1H"
    if period == 2:
        return "2H"
    if period == 3:
        return "OT"
    if period > 3:
        return f"{period - 2}OT"
    return str(period)


def _fmt_score_high_first(a: Optional[int], b: Optional[int]) -> str:
    if a is None or b is None:
        return "—"
    return f"{max(a, b)}–{min(a, b)}"


def _parse_play_score(
    raw_score: Any,
    opponent_name: str,
    legacy_oak_first: bool,
) -> Optional[tuple[int, int]]:
    """Parse a play's running score into (oakland_score, opponent_score)."""
    if raw_score is None:
        return None

    if isinstance(raw_score, dict):
        oak_val: Optional[int] = None
        opp_val: Optional[int] = None
        items = list(raw_score.items())
        if len(items) != 2:
            return None
        for k, v in items:
            try:
                iv = int(v)
            except (TypeError, ValueError):
                return None
            if is_oakland_team_label(str(k), opponent_name):
                oak_val = iv
            else:
                opp_val = iv
        if oak_val is not None and opp_val is not None:
            return oak_val, opp_val
        return None

    if isinstance(raw_score, str):
        s = raw_score.strip()
        # legacy_table format: 'MSU 2 - OU 0'
        m_lbl = re.match(r"^(.+?)\s+(\d+)\s*-\s*(.+?)\s+(\d+)$", s)
        if m_lbl:
            l1, n1, l2, n2 = m_lbl.group(1), int(m_lbl.group(2)), m_lbl.group(3), int(m_lbl.group(4))
            if is_oakland_team_label(l1, opponent_name):
                return n1, n2
            if is_oakland_team_label(l2, opponent_name):
                return n2, n1
            return (n1, n2) if legacy_oak_first else (n2, n1)

        # legacy_pre format: '0-2' (typically HOME-VISITOR or VISITOR-HOME depending on game)
        m_num = re.match(r"^(\d+)\s*-\s*(\d+)$", s)
        if m_num:
            n1, n2 = int(m_num.group(1)), int(m_num.group(2))
            return (n1, n2) if legacy_oak_first else (n2, n1)

    return None


def _detect_legacy_oak_first(game: dict[str, Any]) -> bool:
    """Determine whether 'A-B' string scores in legacy_pre put Oakland first or second."""
    final_oak = game.get("oakland_score")
    final_opp = game.get("opponent_score")
    plays = game.get("plays") or []

    # Check the last numeric 'A-B' score against the final box score
    if final_oak is not None and final_opp is not None and final_oak != final_opp:
        for pl in reversed(plays):
            sc = pl.get("score")
            if isinstance(sc, str):
                m = re.match(r"^\s*(\d+)\s*-\s*(\d+)\s*$", sc)
                if m:
                    n1, n2 = int(m.group(1)), int(m.group(2))
                    if n1 == final_oak and n2 == final_opp:
                        return True
                    if n2 == final_oak and n1 == final_opp:
                        return False
                    # Close match (in case last play wasn't final)
                    if abs(n1 - final_oak) + abs(n2 - final_opp) < abs(n2 - final_oak) + abs(n1 - final_opp):
                        return True
                    return False

    # Fallback: check first scoring play's team_side
    for pl in plays:
        sc = pl.get("score")
        if isinstance(sc, str):
            m = re.match(r"^\s*(\d+)\s*-\s*(\d+)\s*$", sc)
            if m:
                n1, n2 = int(m.group(1)), int(m.group(2))
                if n1 > 0 and n2 == 0:
                    return pl.get("team_side") == "oakland"
                if n2 > 0 and n1 == 0:
                    return pl.get("team_side") != "oakland"

    return game.get("location") == "Home"


def enrich_3pt_plays(game: dict[str, Any]) -> list[dict[str, Any]]:
    """Return all 3-point plays in `game` enriched with assist, second-chance, and pre-shot score.

    If plays were already enriched (e.g. unpacked from historical archive), preserves
    those fields cleanly without losing context.
    """
    plays = game.get("plays") or []
    if not plays:
        return []

    opponent_name = normalize_opponent_name(game.get("opponent_raw") or game.get("opponent"), season=game.get("season"))
    legacy_oak_first = _detect_legacy_oak_first(game)

    cur_oak = 0
    cur_opp = 0
    enriched: list[dict[str, Any]] = []

    for i, pl in enumerate(plays):
        if not isinstance(pl, dict):
            continue

        parsed_sc = _parse_play_score(pl.get("score"), opponent_name, legacy_oak_first)

        if pl.get("shot_type") == "3pt" and pl.get("shot_result") in ("made", "missed"):
            period = pl.get("period")
            if isinstance(period, int) and period < 1:
                if parsed_sc is not None:
                    cur_oak, cur_opp = parsed_sc
                continue

            made = pl.get("shot_result") == "made"
            side = pl.get("team_side") or "opponent"

            # Pre-shot score: use already-enriched fields if present, otherwise derive from running score
            if "oak_score_before" in pl and "opp_score_before" in pl:
                oak_before = pl.get("oak_score_before")
                opp_before = pl.get("opp_score_before")
            elif parsed_sc is not None:
                sc_oak, sc_opp = parsed_sc
                if made:
                    if side == "oakland" and sc_oak >= 3 and (sc_oak - cur_oak) >= 3:
                        oak_before, opp_before = sc_oak - 3, sc_opp
                    elif side == "opponent" and sc_opp >= 3 and (sc_opp - cur_opp) >= 3:
                        oak_before, opp_before = sc_oak, sc_opp - 3
                    else:
                        oak_before, opp_before = cur_oak, cur_opp
                else:
                    oak_before, opp_before = sc_oak, sc_opp
            else:
                oak_before, opp_before = cur_oak, cur_opp

            # Assist detection (preserve pre-enriched value if present)
            if "assisted_by" in pl:
                assisted_by = pl.get("assisted_by")
            else:
                assisted_by = None
                if made:
                    for j in range(i + 1, min(len(plays), i + 3)):
                        nxt = plays[j]
                        if not isinstance(nxt, dict):
                            continue
                        if nxt.get("period") != period or nxt.get("clock") != pl.get("clock"):
                            break
                        if nxt.get("event_type") == "assist" or "assist" in str(nxt.get("event_detail", "")).lower():
                            if nxt.get("team_side") == side:
                                assisted_by = normalize_player_name(nxt.get("player"))
                            break

            # Second-chance detection (preceded by same-side OFF rebound within <= 25s in same possession)
            if "second_chance" in pl:
                second_chance = bool(pl.get("second_chance"))
            else:
                second_chance = False
                shot_rem = clock_to_seconds_remaining(pl.get("clock"))
                for j in range(i - 1, max(-1, i - 5), -1):
                    prv = plays[j]
                    if not isinstance(prv, dict) or prv.get("period") != period:
                        break
                    prv_rem = clock_to_seconds_remaining(prv.get("clock"))
                    if shot_rem is not None and prv_rem is not None and (prv_rem - shot_rem) > 25:
                        break
                    det = str(prv.get("event_detail", "")).upper()
                    if prv.get("team_side") == side and "REBOUND" in det and "OFF" in det:
                        second_chance = True
                        break
                    if prv.get("team_side") != side and prv.get("event_type") in ("shot", "rebound", "turnover"):
                        break

            # 4-point play detection (made 3PT + single non-technical made FT by same shooter within <= 2s)
            if "four_point_play" in pl:
                four_point_play = bool(pl.get("four_point_play"))
            else:
                four_point_play = False
                if made:
                    shooter_norm = normalize_player_name(pl.get("player")) or "Unknown"
                    shot_rem_4 = clock_to_seconds_remaining(pl.get("clock"))
                    for j in range(i + 1, min(len(plays), i + 8)):
                        nxt = plays[j]
                        if not isinstance(nxt, dict) or nxt.get("period") != period:
                            break
                        nclk = str(nxt.get("clock") or "").strip()
                        nrem = clock_to_seconds_remaining(nclk)
                        if shot_rem_4 is not None and nrem is not None and abs(shot_rem_4 - nrem) > 2:
                            break
                        if nxt.get("shot_type") == "ft" and nxt.get("shot_result") == "made":
                            if nxt.get("team_side") != side:
                                continue
                            raw_ft = str(nxt.get("raw_text") or nxt.get("event_detail") or "").lower()
                            if "technical" in raw_ft:
                                continue
                            ft_player = normalize_player_name(nxt.get("player")) or "Team"
                            last_tok = shooter_norm.lower().split()[-1] if shooter_norm else ""
                            if ft_player == shooter_norm or (ft_player == "Team" and last_tok and last_tok in raw_ft):
                                same_clk_fts = sum(
                                    1
                                    for k in range(i + 1, min(len(plays), i + 10))
                                    if isinstance(plays[k], dict)
                                    and plays[k].get("period") == period
                                    and str(plays[k].get("clock") or "").strip() == nclk
                                    and plays[k].get("shot_type") == "ft"
                                    and (
                                        (normalize_player_name(plays[k].get("player")) or "") == shooter_norm
                                        or (last_tok and last_tok in str(plays[k].get("raw_text") or plays[k].get("event_detail") or "").lower())
                                    )
                                )
                                if same_clk_fts == 1:
                                    four_point_play = True
                                break

            item = dict(pl)
            item["player"] = normalize_player_name(pl.get("player")) or "Unknown"
            item["assisted_by"] = assisted_by
            item["second_chance"] = second_chance
            if four_point_play:
                item["four_point_play"] = True
            item["oak_score_before"] = oak_before
            item["opp_score_before"] = opp_before
            enriched.append(item)

        # Advance running score after processing this play
        if parsed_sc is not None:
            cur_oak, cur_opp = parsed_sc
        elif pl.get("shot_result") == "made":
            pts = 3 if pl.get("shot_type") == "3pt" else (1 if pl.get("shot_type") == "ft" else 2)
            if pl.get("team_side") == "oakland":
                cur_oak += pts
            elif pl.get("team_side") == "opponent":
                cur_opp += pts

    return enriched


def _is_clutch_situation(period: Optional[int], clock_rem: Optional[int], oak_before: Optional[int], opp_before: Optional[int], window_sec: int = 300) -> bool:
    if period is None or clock_rem is None or oak_before is None or opp_before is None:
        return False
    if period < 2:
        return False
    if period == 2 and clock_rem > window_sec:
        return False
    if period >= 3 and clock_rem > window_sec:
        return False
    return abs(oak_before - opp_before) <= 5


def _segment_index(period: Optional[int], clock_rem: Optional[int]) -> Optional[int]:
    """Return 0..4 for 1H 4-min segments, 5..9 for 2H 4-min segments, 10 for OT."""
    if period is None or clock_rem is None:
        return None
    if period >= 3:
        return 10
    if period not in (1, 2):
        return None
    # clock_rem in 0..1200 -> elapsed in half 0..1200
    elapsed_half = max(0, min(1199, 1200 - clock_rem))
    seg = min(4, elapsed_half // 240)
    return seg if period == 1 else 5 + seg


SEGMENT_LABELS = [
    "1H 20–16",
    "1H 16–12",
    "1H 12–8",
    "1H 8–4",
    "1H 4–0",
    "2H 20–16",
    "2H 16–12",
    "2H 12–8",
    "2H 8–4",
    "2H 4–0",
    "OT",
]


def _win_pct(w: int, l: int) -> float:
    tot = w + l
    return round((w / tot) * 100.0, 1) if tot > 0 else 0.0


def _pct3(m: int, a: int) -> float:
    return round((m / a) * 100.0, 1) if a > 0 else 0.0


def extract_oakland_player_2pa(game: dict[str, Any]) -> dict[str, int]:
    """Count Oakland player 2-point field goal attempts from a game record.

    Uses precomputed `player_2pa_totals` when present (e.g. from the compact
    historical archive), otherwise scans `plays` for Oakland 2pt shot attempts.
    """
    cached = game.get("player_2pa_totals")
    if isinstance(cached, dict):
        out: dict[str, int] = {}
        for k, v in cached.items():
            name = normalize_player_name(str(k)) or ""
            if name and name != "Team" and isinstance(v, (int, float)) and v > 0:
                out[name] = out.get(name, 0) + int(v)
        return out

    from ou_bball.analyzer import _resolve_play_side

    plays = game.get("plays") or []
    if not plays:
        return {}
    roster = game.get("oakland_roster") or []
    opponent = normalize_opponent_name(game.get("opponent_raw") or game.get("opponent"), season=game.get("season"))
    location = game.get("location") or "Unknown"

    counts: dict[str, int] = {}
    for pl in plays:
        if pl.get("shot_type") != "2pt" or pl.get("shot_result") not in ("made", "missed"):
            continue
        period = pl.get("period")
        if isinstance(period, int) and period < 1:
            continue
        if _resolve_play_side(pl, roster, opponent, location) != "oakland":
            continue
        pname = normalize_player_name(pl.get("player")) or "Team"
        if pname == "Team":
            raw = pl.get("raw_text") or pl.get("event_detail") or ""
            m = re.match(r"^([A-Za-z][A-Za-z.'\- ]+?)\s+(?:made|missed)\s+", raw)
            if m:
                pname = normalize_player_name(m.group(1)) or "Team"
        if pname and pname != "Team":
            counts[pname] = counts.get(pname, 0) + 1
    return counts


def compute_deep_analytics(
    rows: list[dict[str, str]],
    enriched_events_map: dict[tuple[str, str, str], list[dict[str, Any]]],
    boxscore_players_map: Optional[dict[tuple[str, str, str], list[dict[str, Any]]]] = None,
    player_2pa_map: Optional[dict[tuple[str, str, str], dict[str, int]]] = None,
    player_career_years: Optional[dict[str, dict[str, Any]]] = None,
    official_season_game_counts: Optional[dict[str, int]] = None,
    current_roster_players: Optional[list[dict[str, Any]]] = None,
    current_roster_season: Optional[str] = None,
    game_highlights: Optional[dict[str, dict[str, Any]]] = None,
    scoring_only_keys: Optional[set[tuple[str, str, str]]] = None,
) -> dict[str, Any]:
    """Compute comprehensive team, clutch, shot-creation, drought, player, and opponent 3PT analytics."""
    # --- 1. Winning Formula (game-level from CSV rows) ---
    tier_3pm = collections.OrderedDict([
        ("0–4 3PM", {"w": 0, "l": 0, "games": 0}),
        ("5–7 3PM", {"w": 0, "l": 0, "games": 0}),
        ("8–10 3PM", {"w": 0, "l": 0, "games": 0}),
        ("11–13 3PM", {"w": 0, "l": 0, "games": 0}),
        ("14+ 3PM", {"w": 0, "l": 0, "games": 0}),
    ])
    tier_pct = collections.OrderedDict([
        ("< 25%", {"w": 0, "l": 0, "games": 0}),
        ("25–32%", {"w": 0, "l": 0, "games": 0}),
        ("32–40%", {"w": 0, "l": 0, "games": 0}),
        ("40–48%", {"w": 0, "l": 0, "games": 0}),
        ("48%+", {"w": 0, "l": 0, "games": 0}),
    ])
    tier_diff = collections.OrderedDict([
        ("Outshot by 4+", {"w": 0, "l": 0, "games": 0}),
        ("-3 to -1 3PM", {"w": 0, "l": 0, "games": 0}),
        ("Even (0)", {"w": 0, "l": 0, "games": 0}),
        ("+1 to +3 3PM", {"w": 0, "l": 0, "games": 0}),
        ("+4 to +6 3PM", {"w": 0, "l": 0, "games": 0}),
        ("+7 or more", {"w": 0, "l": 0, "games": 0}),
    ])
    loc_stats: dict[str, dict[str, Any]] = {
        loc: {"location": loc, "games": 0, "w": 0, "l": 0, "oak3pm": 0, "oak3pa": 0, "opp3pm": 0, "opp3pa": 0, "oppGames": 0}
        for loc in ("Home", "Away", "Neutral")
    }
    opp_agg: dict[str, dict[str, Any]] = {}
    opp_torched: list[dict[str, Any]] = []

    def _to_int(v: Any) -> Optional[int]:
        s = str(v or "").strip()
        return int(s) if s and s.lstrip("-").isdigit() else None

    scraped_games_by_season: collections.Counter[str] = collections.Counter()
    for r in rows:
        if r.get("Season"):
            scraped_games_by_season[r["Season"]] += 1
        res = r.get("Result")
        is_w = res == "W"
        is_l = res == "L"
        oak_m = _to_int(r.get("Oakland_3PM"))
        oak_a = _to_int(r.get("Oakland_3PA"))
        opp_m = _to_int(r.get("Opponent_3PM"))
        opp_a = _to_int(r.get("Opponent_3PA"))
        oak_sc = _to_int(r.get("Oakland_Score"))
        opp_sc = _to_int(r.get("Opponent_Score"))
        loc = r.get("Location") or "Unknown"
        opp = r.get("Opponent") or "Unknown"

        if oak_m is not None:
            if oak_m <= 4:
                k = "0–4 3PM"
            elif oak_m <= 7:
                k = "5–7 3PM"
            elif oak_m <= 10:
                k = "8–10 3PM"
            elif oak_m <= 13:
                k = "11–13 3PM"
            else:
                k = "14+ 3PM"
            tier_3pm[k]["games"] += 1
            if is_w:
                tier_3pm[k]["w"] += 1
            elif is_l:
                tier_3pm[k]["l"] += 1

        if oak_m is not None and oak_a and oak_a > 0:
            pct = (oak_m / oak_a) * 100.0
            if pct < 25:
                k = "< 25%"
            elif pct < 32:
                k = "25–32%"
            elif pct < 40:
                k = "32–40%"
            elif pct < 48:
                k = "40–48%"
            else:
                k = "48%+"
            tier_pct[k]["games"] += 1
            if is_w:
                tier_pct[k]["w"] += 1
            elif is_l:
                tier_pct[k]["l"] += 1

        if oak_m is not None and opp_m is not None:
            diff = oak_m - opp_m
            if diff <= -4:
                k = "Outshot by 4+"
            elif diff <= -1:
                k = "-3 to -1 3PM"
            elif diff == 0:
                k = "Even (0)"
            elif diff <= 3:
                k = "+1 to +3 3PM"
            elif diff <= 6:
                k = "+4 to +6 3PM"
            else:
                k = "+7 or more"
            tier_diff[k]["games"] += 1
            if is_w:
                tier_diff[k]["w"] += 1
            elif is_l:
                tier_diff[k]["l"] += 1

        if loc in loc_stats and oak_m is not None and oak_a is not None:
            ls = loc_stats[loc]
            ls["games"] += 1
            if is_w:
                ls["w"] += 1
            elif is_l:
                ls["l"] += 1
            ls["oak3pm"] += oak_m
            ls["oak3pa"] += oak_a
            if opp_m is not None and opp_a is not None:
                ls["opp3pm"] += opp_m
                ls["opp3pa"] += opp_a
                ls["oppGames"] += 1

        # Opponent aggregation (merge renamed schools under their modern canonical name while tracking former names)
        canon_opp = normalize_opponent_name(opp) or opp
        oa = opp_agg.setdefault(
            canon_opp,
            {
                "opponent": canon_opp,
                "aliases": set(),
                "games": 0,
                "w": 0,
                "l": 0,
                "oak3pm": 0,
                "oak3pa": 0,
                "opp3pm": 0,
                "opp3pa": 0,
                "oppGames": 0,
            },
        )
        if opp and opp != canon_opp:
            oa["aliases"].add(opp)
        oa["games"] += 1
        if is_w:
            oa["w"] += 1
        elif is_l:
            oa["l"] += 1
        if oak_m is not None and oak_a is not None:
            oa["oak3pm"] += oak_m
            oa["oak3pa"] += oak_a
        if opp_m is not None and opp_a is not None:
            oa["opp3pm"] += opp_m
            oa["opp3pa"] += opp_a
            oa["oppGames"] += 1
            if opp_m >= 14:
                opp_torched.append(
                    {
                        "gameDate": r["Game_Date"],
                        "gameId": r["Game_ID"],
                        "season": r["Season"],
                        "opponent": opp,
                        "location": loc,
                        "result": res,
                        "score": _fmt_score_high_first(oak_sc, opp_sc),
                        "opp3pm": opp_m,
                        "opp3pa": opp_a,
                        "opp3pPct": _pct3(opp_m, opp_a),
                        "oak3pm": oak_m,
                        "oak3pa": oak_a,
                    }
                )

    # --- 2. Play-by-Play Deep Analytics ---
    total_3pm = 0
    total_3pa = 0
    assisted_3pm = 0
    unassisted_3pm = 0
    sc_3pm = 0
    sc_3pa = 0
    reg_3pm = 0
    reg_3pa = 0

    half_agg = {
        "1st Half": {"m": 0, "a": 0},
        "2nd Half": {"m": 0, "a": 0},
        "Overtime": {"m": 0, "a": 0},
    }
    seg_agg = [{"label": lbl, "m": 0, "a": 0} for lbl in SEGMENT_LABELS]

    clutch_5_m = 0
    clutch_5_a = 0
    clutch_2_m = 0
    clutch_2_a = 0
    go_ahead_count = 0
    game_tying_count = 0
    final_10s_count = 0

    assister_counts: collections.Counter[str] = collections.Counter()
    duo_counts: collections.Counter[tuple[str, str]] = collections.Counter()

    clutch_by_player: dict[str, dict[str, Any]] = {}
    notable_clutch_shots: list[dict[str, Any]] = []
    clock_droughts: list[dict[str, Any]] = []

    player_career: dict[str, dict[str, Any]] = {}
    single_game_explosions: list[dict[str, Any]] = []
    four_point_plays: list[dict[str, Any]] = []
    four_point_play_counts: collections.Counter[str] = collections.Counter()
    buzzer_beaters: list[dict[str, Any]] = []
    team_bursts: list[dict[str, Any]] = []
    player_bursts: list[dict[str, Any]] = []

    for r in rows:
        key = (r["Season"], r["Game_Date"], r["Game_ID"])
        shots = enriched_events_map.get(key) or []
        oak_sc_final = _to_int(r.get("Oakland_Score"))
        opp_sc_final = _to_int(r.get("Opponent_Score"))
        score_str = _fmt_score_high_first(oak_sc_final, opp_sc_final)

        if not shots:
            # Box-score-only game (e.g., 2004-05..2007-08 ESPN backfill): include individual player 3PT & FGA/2PA totals
            box_players = (boxscore_players_map or {}).get(key) or []
            game_2pa = (player_2pa_map or {}).get(key) or {}
            has_box_fga = bool(game_2pa)
            box_seen_in_game: set[str] = set()
            for bp in box_players:
                pname = normalize_player_name(bp.get("player")) or ""
                pm = bp.get("made")
                pa = bp.get("attempts")
                if not pname or pname == "Team" or pm is None or pa is None:
                    continue
                pc = player_career.setdefault(
                    pname,
                    {
                        "player": pname,
                        "games": 0,
                        "m": 0,
                        "a": 0,
                        "pbpTpa": 0,
                        "twoPa": 0,
                        "pbpGames": 0,
                        "boxOnlyGames": 0,
                        "boxOnlySeasons": set(),
                        "assistedM": 0,
                        "clutchM": 0,
                        "games5Plus": 0,
                        "games7Plus": 0,
                        "bestM": 0,
                        "bestA": 0,
                        "bestDate": "",
                        "bestOpp": "",
                        "seasons": set(),
                    },
                )
                pc["games"] += 1
                pc["m"] += int(pm)
                pc["a"] += int(pa)
                if has_box_fga:
                    pc["pbpTpa"] += int(pa)
                pc["seasons"].add(r["Season"])
                if pname not in box_seen_in_game:
                    box_seen_in_game.add(pname)
                    pc["boxOnlyGames"] += 1
                    pc["boxOnlySeasons"].add(r["Season"])
                if pm >= 5:
                    pc["games5Plus"] += 1
                if pm >= 7:
                    pc["games7Plus"] += 1
                    single_game_explosions.append(
                        {
                            "player": pname,
                            "made": int(pm),
                            "attempts": int(pa),
                            "pct3p": _pct3(int(pm), int(pa)),
                            "gameDate": r["Game_Date"],
                            "gameId": r["Game_ID"],
                            "season": r["Season"],
                            "opponent": r["Opponent"],
                            "result": r.get("Result"),
                            "score": score_str,
                        }
                    )
                if pm > pc["bestM"] or (pm == pc["bestM"] and pa < pc["bestA"]):
                    pc["bestM"] = int(pm)
                    pc["bestA"] = int(pa)
                    pc["bestDate"] = r["Game_Date"]
                    pc["bestOpp"] = r["Opponent"]
            for pname_2, cnt_2 in game_2pa.items():
                if not pname_2 or pname_2 == "Team" or cnt_2 <= 0:
                    continue
                pc = player_career.setdefault(
                    pname_2,
                    {
                        "player": pname_2,
                        "games": 0,
                        "m": 0,
                        "a": 0,
                        "pbpTpa": 0,
                        "twoPa": 0,
                        "pbpGames": 0,
                        "boxOnlyGames": 0,
                        "boxOnlySeasons": set(),
                        "assistedM": 0,
                        "clutchM": 0,
                        "games5Plus": 0,
                        "games7Plus": 0,
                        "bestM": 0,
                        "bestA": 0,
                        "bestDate": "",
                        "bestOpp": "",
                        "seasons": set(),
                    },
                )
                pc["twoPa"] += int(cnt_2)
                pc["seasons"].add(r["Season"])
                if pname_2 not in box_seen_in_game:
                    box_seen_in_game.add(pname_2)
                    pc["boxOnlyGames"] += 1
                    pc["boxOnlySeasons"].add(r["Season"])

            # Include curated video-verified iconic shots for pre-PBP games (without fabricating full PBP)
            hl = (game_highlights or {}).get(r["Game_Date"])
            for vshot in (hl.get("verifiedShots") or []) if isinstance(hl, dict) else []:
                vp = normalize_player_name(vshot.get("player")) or ""
                if not vp or vp == "Team":
                    continue
                v_per = vshot.get("period")
                v_per_lbl = str(vshot.get("periodLabel") or _fmt_period_short(v_per))
                v_clock = str(vshot.get("clock") or "0:01")
                v_clock_rem = clock_to_seconds_remaining(v_clock)
                v_go_ahead = bool(vshot.get("goAhead"))
                v_tying = bool(vshot.get("gameTying"))
                v_source = str(vshot.get("source") or "Verified via game video")
                v_exact = vshot.get("exactClock")
                v_has_video = bool(hl.get("youtubeId") or hl.get("videoUrl"))

                if vshot.get("isBuzzerBeater"):
                    buzzer_beaters.append(
                        {
                            "player": vp,
                            "gameDate": r["Game_Date"],
                            "gameId": r["Game_ID"],
                            "season": r["Season"],
                            "opponent": r["Opponent"],
                            "result": r.get("Result"),
                            "score": score_str,
                            "period": v_per,
                            "periodLabel": v_per_lbl,
                            "clock": v_clock,
                            "exactClock": v_exact,
                            "clockRemSec": v_clock_rem if v_clock_rem is not None else 1,
                            "isSecondHalfOrOt": bool(vshot.get("isSecondHalfOrOt", isinstance(v_per, int) and v_per >= 2)),
                            "goAhead": v_go_ahead,
                            "tying": v_tying,
                            "verifiedViaVideo": v_has_video,
                            "verifiedManual": True,
                            "source": v_source,
                        }
                    )

                if vshot.get("isClutch"):
                    if vp in player_career:
                        player_career[vp]["clutchM"] += 1
                    tag = "Go-Ahead" if v_go_ahead else ("Game-Tying" if v_tying else "Buzzer / Final 10s")
                    rem_val = v_clock_rem if v_clock_rem is not None else 1
                    drama = (
                        (100 - min(99, rem_val))
                        + (35 if isinstance(v_per, int) and v_per >= 3 else 0)
                        + (20 if r.get("Result") == "W" else 0)
                        + (15 if v_go_ahead else 10 if v_tying else 0)
                        + 5  # Iconic verified game-winner tiebreaker
                    )
                    notable_clutch_shots.append(
                        {
                            "drama": drama,
                            "gameDate": r["Game_Date"],
                            "gameId": r["Game_ID"],
                            "season": r["Season"],
                            "opponent": r["Opponent"],
                            "result": r.get("Result"),
                            "score": score_str,
                            "player": vp,
                            "assistedBy": normalize_player_name(vshot.get("assistedBy")) or None,
                            "period": v_per_lbl,
                            "clock": v_clock,
                            "exactClock": v_exact,
                            "clockRem": rem_val,
                            "scoreBefore": str(vshot.get("scoreBefore") or ""),
                            "scoreAfter": str(vshot.get("scoreAfter") or ""),
                            "tag": tag,
                            "verifiedViaVideo": v_has_video,
                            "verifiedManual": True,
                            "source": v_source,
                        }
                    )
            continue

        oak_m_tot = _to_int(r.get("Oakland_3PM"))
        oak_a_tot = _to_int(r.get("Oakland_3PA"))

        oak_shots_in_pbp = [ev for ev in shots if ev.get("side") == "oakland"]
        oak_misses_in_pbp = sum(1 for ev in oak_shots_in_pbp if not ev.get("made"))
        is_scoring_only = (key in (scoring_only_keys or set())) or (
            oak_a_tot is not None
            and oak_m_tot is not None
            and oak_m_tot >= 2
            and oak_a_tot > oak_m_tot
            and oak_misses_in_pbp == 0
            and len(oak_shots_in_pbp) == oak_m_tot
            and not any(ev.get("assisted_by") for ev in oak_shots_in_pbp)
        )

        # Track Oakland's made 3PT elapsed timestamps for clock-time drought & 5-minute burst calculations
        made_timestamps: list[tuple[int, str]] = []
        made_with_player: list[tuple[int, str, str, Optional[int], Optional[int]]] = []
        max_period_seen = 2
        per_game_player: dict[str, dict[str, int]] = {}

        for ev in shots:
            period = ev.get("period")
            if isinstance(period, int) and period > max_period_seen:
                max_period_seen = period

            if ev.get("side") != "oakland":
                continue

            made = bool(ev.get("made"))
            player = ev.get("player") or "Unknown"
            clock = ev.get("clock") or ""
            clock_rem = clock_to_seconds_remaining(clock)
            elapsed = compute_elapsed_seconds(period, clock)
            assisted_by = ev.get("assisted_by")
            second_chance = bool(ev.get("second_chance"))
            oak_b = ev.get("oak_score_before")
            opp_b = ev.get("opp_score_before")

            if not is_scoring_only:
                total_3pa += 1
            if made:
                if not is_scoring_only:
                    total_3pm += 1
                if elapsed is not None:
                    ts_lbl = f"{_fmt_period_short(period)} {clock}"
                    made_timestamps.append((elapsed, ts_lbl))
                    made_with_player.append((elapsed, ts_lbl, player, oak_b, opp_b))

                if ev.get("four_point_play") and player != "Team":
                    four_point_play_counts[player] += 1
                    four_point_plays.append(
                        {
                            "player": player,
                            "gameDate": r["Game_Date"],
                            "gameId": r["Game_ID"],
                            "season": r["Season"],
                            "opponent": r["Opponent"],
                            "result": r.get("Result"),
                            "score": score_str,
                            "period": period,
                            "periodLabel": _fmt_period_short(period),
                            "clock": clock,
                            "assistedBy": assisted_by if assisted_by and assisted_by != "Team" else None,
                        }
                    )

                if not is_scoring_only:
                    if assisted_by and assisted_by != "Team":
                        assisted_3pm += 1
                        assister_counts[assisted_by] += 1
                        if player != "Team":
                            duo_counts[(assisted_by, player)] += 1
                    else:
                        unassisted_3pm += 1

            if not is_scoring_only:
                if second_chance:
                    sc_3pa += 1
                    if made:
                        sc_3pm += 1
                else:
                    reg_3pa += 1
                    if made:
                        reg_3pm += 1

                # Half & 4-min segment splits
                if period == 1:
                    half_agg["1st Half"]["a"] += 1
                    if made:
                        half_agg["1st Half"]["m"] += 1
                elif period == 2:
                    half_agg["2nd Half"]["a"] += 1
                    if made:
                        half_agg["2nd Half"]["m"] += 1
                elif isinstance(period, int) and period >= 3:
                    half_agg["Overtime"]["a"] += 1
                    if made:
                        half_agg["Overtime"]["m"] += 1

                s_idx = _segment_index(period, clock_rem)
                if s_idx is not None:
                    seg_agg[s_idx]["a"] += 1
                    if made:
                        seg_agg[s_idx]["m"] += 1

            # Clutch / Go-Ahead / Game-Tying / Final-10s
            is_clutch_5 = _is_clutch_situation(period, clock_rem, oak_b, opp_b, window_sec=300)
            is_clutch_2 = _is_clutch_situation(period, clock_rem, oak_b, opp_b, window_sec=120)
            is_go_ahead = False
            is_tying = False
            is_final_10 = bool(made and clock_rem is not None and clock_rem <= 10)

            if is_final_10:
                final_10s_count += 1

            if made and period is not None and period >= 2 and oak_b is not None and opp_b is not None:
                if oak_b + 3 == opp_b:
                    is_tying = True
                    game_tying_count += 1
                elif oak_b <= opp_b and (oak_b + 3) > opp_b:
                    is_go_ahead = True
                    go_ahead_count += 1

            if made and clock_rem is not None and clock_rem <= 3 and player != "Team":
                buzzer_beaters.append(
                    {
                        "player": player,
                        "gameDate": r["Game_Date"],
                        "gameId": r["Game_ID"],
                        "season": r["Season"],
                        "opponent": r["Opponent"],
                        "result": r.get("Result"),
                        "score": score_str,
                        "period": period,
                        "periodLabel": _fmt_period_short(period),
                        "clock": clock,
                        "clockRemSec": clock_rem,
                        "isSecondHalfOrOt": bool(isinstance(period, int) and period >= 2),
                        "goAhead": is_go_ahead,
                        "tying": is_tying,
                    }
                )

            if is_clutch_5 and not is_scoring_only:
                clutch_5_a += 1
                if made:
                    clutch_5_m += 1
                if player != "Team":
                    cp = clutch_by_player.setdefault(
                        player,
                        {"player": player, "m": 0, "a": 0, "goAhead": 0, "tying": 0, "final2m": 0},
                    )
                    cp["a"] += 1
                    if made:
                        cp["m"] += 1
                        if is_go_ahead:
                            cp["goAhead"] += 1
                        if is_tying:
                            cp["tying"] += 1
                        if is_clutch_2:
                            cp["final2m"] += 1

            if is_clutch_2 and not is_scoring_only:
                clutch_2_a += 1
                if made:
                    clutch_2_m += 1

            # Notable dramatic clutch shots: final 2:00 of 2H/OT go-ahead or game-tying, OR final 10s clutch
            if made and period is not None and period >= 2 and clock_rem is not None and oak_b is not None and opp_b is not None:
                if (clock_rem <= 90 and (is_go_ahead or is_tying)) or (clock_rem <= 10 and abs(oak_b - opp_b) <= 5):
                    tag = "Go-Ahead" if is_go_ahead else ("Game-Tying" if is_tying else "Buzzer / Final 10s")
                    # Rank drama: closer to 0:00 + OT + win + go-ahead/tying
                    drama = (100 - min(99, clock_rem)) + (35 if period >= 3 else 0) + (20 if r.get("Result") == "W" else 0) + (15 if is_go_ahead else 10 if is_tying else 0)
                    notable_clutch_shots.append(
                        {
                            "drama": drama,
                            "gameDate": r["Game_Date"],
                            "gameId": r["Game_ID"],
                            "season": r["Season"],
                            "opponent": r["Opponent"],
                            "result": r.get("Result"),
                            "score": score_str,
                            "player": player,
                            "assistedBy": assisted_by,
                            "period": _fmt_period_short(period),
                            "clock": clock,
                            "clockRem": clock_rem,
                            "scoreBefore": f"{oak_b}–{opp_b}",
                            "scoreAfter": f"{oak_b + 3}–{opp_b}",
                            "tag": tag,
                        }
                    )

            # Per-player career & per-game accumulation
            if player != "Team" and not player.isdigit():
                pg = per_game_player.setdefault(player, {"m": 0, "a": 0, "ast": 0, "clutchM": 0})
                pg["a"] += 1
                if made:
                    pg["m"] += 1
                    if assisted_by and not is_scoring_only:
                        pg["ast"] += 1
                    if is_clutch_5:
                        pg["clutchM"] += 1

        # Finalize per-game player records
        game_2pa = (player_2pa_map or {}).get(key) or {}
        if is_scoring_only and (boxscore_players_map or {}).get(key):
            # Use official box-score per-player 3PM/3PA (since scoring-only PBP omits misses),
            # while keeping clutchM computed from made-shot timestamps.
            box_players = (boxscore_players_map or {}).get(key) or []
            has_box_fga = bool(game_2pa)
            box_seen_in_game: set[str] = set()
            for bp in box_players:
                pname = normalize_player_name(bp.get("player")) or ""
                pm = bp.get("made")
                pa = bp.get("attempts")
                if not pname or pname == "Team" or pm is None or pa is None:
                    continue
                pc = player_career.setdefault(
                    pname,
                    {
                        "player": pname,
                        "games": 0,
                        "m": 0,
                        "a": 0,
                        "pbpTpa": 0,
                        "twoPa": 0,
                        "pbpGames": 0,
                        "boxOnlyGames": 0,
                        "boxOnlySeasons": set(),
                        "assistedM": 0,
                        "clutchM": 0,
                        "games5Plus": 0,
                        "games7Plus": 0,
                        "bestM": 0,
                        "bestA": 0,
                        "bestDate": "",
                        "bestOpp": "",
                        "seasons": set(),
                    },
                )
                pc["games"] += 1
                pc["m"] += int(pm)
                pc["a"] += int(pa)
                if has_box_fga:
                    pc["pbpTpa"] += int(pa)
                pc["clutchM"] += per_game_player.get(pname, {}).get("clutchM", 0)
                pc["seasons"].add(r["Season"])
                if pname not in box_seen_in_game:
                    box_seen_in_game.add(pname)
                    pc["boxOnlyGames"] += 1
                    pc["boxOnlySeasons"].add(r["Season"])
                if pm >= 5:
                    pc["games5Plus"] += 1
                if pm >= 7:
                    pc["games7Plus"] += 1
                    single_game_explosions.append(
                        {
                            "player": pname,
                            "made": int(pm),
                            "attempts": int(pa),
                            "pct3p": _pct3(int(pm), int(pa)),
                            "gameDate": r["Game_Date"],
                            "gameId": r["Game_ID"],
                            "season": r["Season"],
                            "opponent": r["Opponent"],
                            "result": r.get("Result"),
                            "score": score_str,
                        }
                    )
                if pm > pc["bestM"] or (pm == pc["bestM"] and pa < pc["bestA"]):
                    pc["bestM"] = int(pm)
                    pc["bestA"] = int(pa)
                    pc["bestDate"] = r["Game_Date"]
                    pc["bestOpp"] = r["Opponent"]
            pbp_seen_in_game = box_seen_in_game
        else:
            pbp_seen_in_game: set[str] = set()
            for pname, pg in per_game_player.items():
                pc = player_career.setdefault(
                    pname,
                    {
                        "player": pname,
                        "games": 0,
                        "m": 0,
                        "a": 0,
                        "pbpTpa": 0,
                        "twoPa": 0,
                        "pbpGames": 0,
                        "boxOnlyGames": 0,
                        "boxOnlySeasons": set(),
                        "assistedM": 0,
                        "clutchM": 0,
                        "games5Plus": 0,
                        "games7Plus": 0,
                        "bestM": 0,
                        "bestA": 0,
                        "bestDate": "",
                        "bestOpp": "",
                        "seasons": set(),
                    },
                )
                pc["games"] += 1
                pc["m"] += pg["m"]
                pc["a"] += pg["a"]
                if player_2pa_map is not None:
                    pc["pbpTpa"] += pg["a"]
                if pname not in pbp_seen_in_game:
                    pbp_seen_in_game.add(pname)
                    pc["pbpGames"] += 1
                pc["assistedM"] += pg["ast"]
                pc["clutchM"] += pg["clutchM"]
                pc["seasons"].add(r["Season"])
                if pg["m"] >= 5:
                    pc["games5Plus"] += 1
                if pg["m"] >= 7:
                    pc["games7Plus"] += 1
                if pg["m"] > pc["bestM"] or (pg["m"] == pc["bestM"] and pg["a"] < pc["bestA"]):
                    pc["bestM"] = pg["m"]
                    pc["bestA"] = pg["a"]
                    pc["bestDate"] = r["Game_Date"]
                    pc["bestOpp"] = r["Opponent"]

                if pg["m"] >= 7:
                    single_game_explosions.append(
                        {
                            "player": pname,
                            "made": pg["m"],
                            "attempts": pg["a"],
                            "pct3p": _pct3(pg["m"], pg["a"]),
                            "gameDate": r["Game_Date"],
                            "gameId": r["Game_ID"],
                            "season": r["Season"],
                            "opponent": r["Opponent"],
                            "result": r.get("Result"),
                            "score": score_str,
                        }
                    )

        # Accumulate 2pt attempts for all Oakland players in this PBP game (including games where they took 0 threes)
        for pname_2, cnt_2 in game_2pa.items():
            if not pname_2 or pname_2 == "Team" or cnt_2 <= 0:
                continue
            pc = player_career.setdefault(
                pname_2,
                {
                    "player": pname_2,
                    "games": 0,
                    "m": 0,
                    "a": 0,
                    "pbpTpa": 0,
                    "twoPa": 0,
                    "pbpGames": 0,
                    "boxOnlyGames": 0,
                    "boxOnlySeasons": set(),
                    "assistedM": 0,
                    "clutchM": 0,
                    "games5Plus": 0,
                    "games7Plus": 0,
                    "bestM": 0,
                    "bestA": 0,
                    "bestDate": "",
                    "bestOpp": "",
                    "seasons": set(),
                },
            )
            pc["twoPa"] += int(cnt_2)
            pc["seasons"].add(r["Season"])
            if pname_2 not in pbp_seen_in_game:
                pbp_seen_in_game.add(pname_2)
                pc["pbpGames"] += 1

        # Hottest 5-minute (<= 300s) team & individual 3PT bursts in this game
        if made_with_player:
            made_with_player.sort(key=lambda x: x[0])
            best_t_cnt = 0
            best_t_dur = 9999
            best_t_slice: list[tuple[int, str, str, Optional[int], Optional[int]]] = []
            for a_idx in range(len(made_with_player)):
                b_idx = a_idx
                while b_idx + 1 < len(made_with_player) and made_with_player[b_idx + 1][0] - made_with_player[a_idx][0] <= 300:
                    b_idx += 1
                cnt = b_idx - a_idx + 1
                dur = made_with_player[b_idx][0] - made_with_player[a_idx][0]
                if cnt >= 6 and (cnt > best_t_cnt or (cnt == best_t_cnt and dur < best_t_dur)):
                    best_t_cnt = cnt
                    best_t_dur = dur
                    best_t_slice = made_with_player[a_idx : b_idx + 1]
            if best_t_cnt >= 6 and best_t_slice:
                shooter_cnts = collections.Counter(x[2] for x in best_t_slice if x[2] != "Team")
                t_ob0, t_op0 = best_t_slice[0][3], best_t_slice[0][4]
                t_ob1, t_op1 = best_t_slice[-1][3], best_t_slice[-1][4]
                t_has_sc = (
                    t_ob0 is not None
                    and t_op0 is not None
                    and t_ob1 is not None
                    and t_op1 is not None
                )
                team_bursts.append(
                    {
                        "count": best_t_cnt,
                        "durationSec": best_t_dur,
                        "durationFmt": _fmt_elapsed(best_t_dur),
                        "window": f"{best_t_slice[0][1]} -> {best_t_slice[-1][1]}",
                        "scoreBefore": f"{t_ob0}–{t_op0}" if t_has_sc else None,
                        "scoreAfter": f"{t_ob1 + 3}–{t_op1}" if t_has_sc else None,
                        "marginSwing": ((t_ob1 + 3 - t_op1) - (t_ob0 - t_op0)) if t_has_sc else None,
                        "shooters": [
                            {"player": sh, "count": sc}
                            for sh, sc in shooter_cnts.most_common()
                        ],
                        "gameDate": r["Game_Date"],
                        "gameId": r["Game_ID"],
                        "season": r["Season"],
                        "opponent": r["Opponent"],
                        "result": r.get("Result"),
                        "score": score_str,
                    }
                )

            by_shooter: dict[str, list[tuple[int, str, Optional[int], Optional[int]]]] = {}
            for el_s, lbl_s, pl_s, ob_s, op_s in made_with_player:
                if pl_s and pl_s != "Team" and not pl_s.isdigit():
                    by_shooter.setdefault(pl_s, []).append((el_s, lbl_s, ob_s, op_s))
            for pl_s, pl_makes in by_shooter.items():
                best_p_cnt = 0
                best_p_dur = 9999
                best_p_slice: list[tuple[int, str, Optional[int], Optional[int]]] = []
                for a_idx in range(len(pl_makes)):
                    b_idx = a_idx
                    while b_idx + 1 < len(pl_makes) and pl_makes[b_idx + 1][0] - pl_makes[a_idx][0] <= 300:
                        b_idx += 1
                    cnt = b_idx - a_idx + 1
                    dur = pl_makes[b_idx][0] - pl_makes[a_idx][0]
                    if cnt >= 4 and (cnt > best_p_cnt or (cnt == best_p_cnt and dur < best_p_dur)):
                        best_p_cnt = cnt
                        best_p_dur = dur
                        best_p_slice = pl_makes[a_idx : b_idx + 1]
                if best_p_cnt >= 4 and best_p_slice:
                    p_ob0, p_op0 = best_p_slice[0][2], best_p_slice[0][3]
                    p_ob1, p_op1 = best_p_slice[-1][2], best_p_slice[-1][3]
                    p_has_sc = (
                        p_ob0 is not None
                        and p_op0 is not None
                        and p_ob1 is not None
                        and p_op1 is not None
                    )
                    player_bursts.append(
                        {
                            "player": pl_s,
                            "count": best_p_cnt,
                            "durationSec": best_p_dur,
                            "durationFmt": _fmt_elapsed(best_p_dur),
                            "window": f"{best_p_slice[0][1]} -> {best_p_slice[-1][1]}",
                            "scoreBefore": f"{p_ob0}–{p_op0}" if p_has_sc else None,
                            "scoreAfter": f"{p_ob1 + 3}–{p_op1}" if p_has_sc else None,
                            "marginSwing": ((p_ob1 + 3 - p_op1) - (p_ob0 - p_op0)) if p_has_sc else None,
                            "gameDate": r["Game_Date"],
                            "gameId": r["Game_ID"],
                            "season": r["Season"],
                            "opponent": r["Opponent"],
                            "result": r.get("Result"),
                            "score": score_str,
                        }
                    )

        # Clock-time 3PT droughts within this game
        total_game_sec = 2400 + max(0, max_period_seen - 2) * 300
        if made_timestamps:
            made_timestamps.sort(key=lambda x: x[0])
            best_dur = 0
            best_win = ""
            # 1) Start of game -> first made 3
            if made_timestamps[0][0] > best_dur:
                best_dur = made_timestamps[0][0]
                best_win = f"Tip-off -> {made_timestamps[0][1]}"
            # 2) Between consecutive made 3s
            for idx_t in range(1, len(made_timestamps)):
                dur = made_timestamps[idx_t][0] - made_timestamps[idx_t - 1][0]
                if dur > best_dur:
                    best_dur = dur
                    best_win = f"{made_timestamps[idx_t - 1][1]} -> {made_timestamps[idx_t][1]}"
            # 3) Last made 3 -> end of game
            end_dur = total_game_sec - made_timestamps[-1][0]
            if end_dur > best_dur:
                best_dur = end_dur
                end_lbl = f"{_fmt_period_short(max_period_seen)} 00:00"
                best_win = f"{made_timestamps[-1][1]} -> {end_lbl}"

            if best_dur >= 1200:  # >= 20 minutes of game clock
                clock_droughts.append(
                    {
                        "durationSec": best_dur,
                        "durationFmt": _fmt_elapsed(best_dur),
                        "window": best_win,
                        "gameDate": r["Game_Date"],
                        "gameId": r["Game_ID"],
                        "season": r["Season"],
                        "opponent": r["Opponent"],
                        "result": r.get("Result"),
                        "score": score_str,
                        "oak3pm": oak_m_tot,
                        "oak3pa": oak_a_tot,
                    }
                )

    # Sort and finalize leaderboards
    notable_clutch_shots.sort(key=lambda x: (-x["drama"], x["clockRem"], x["gameDate"]))
    clock_droughts.sort(key=lambda x: (-x["durationSec"], x["gameDate"]))
    single_game_explosions.sort(key=lambda x: (-x["made"], -x["pct3p"], x["gameDate"]))
    opp_torched.sort(key=lambda x: (-x["opp3pm"], -x["opp3pPct"], x["gameDate"]))

    top_clutch_shooters = sorted(
        [
            {
                "player": v["player"],
                "threePm": v["m"],
                "threePa": v["a"],
                "pct3p": _pct3(v["m"], v["a"]),
                "goAhead": v["goAhead"],
                "tying": v["tying"],
                "final2Min": v["final2m"],
            }
            for v in clutch_by_player.values()
            if v["m"] >= 3
        ],
        key=lambda x: (-x["threePm"], -x["pct3p"], x["player"]),
    )[:15]

    # Compute per-season unarchived box-score gaps (e.g., 2004-05: 4, 2005-06: 1, 2006-07: 2, or partial pre-2004 seasons)
    season_missing_box: dict[str, int] = {}
    for s_key, off_g in (official_season_game_counts or {}).items():
        actual_g = scraped_games_by_season.get(s_key, 0)
        if s_key < "2004-05" and actual_g == 0:
            continue
        if off_g > actual_g:
            season_missing_box[s_key] = off_g - actual_g

    def _build_player_completeness(v: dict[str, Any]) -> dict[str, Any]:
        pname = v["player"]
        rb = (player_career_years or {}).get(pname) or {}
        rb_seasons = list(rb.get("seasons") or [])
        rb_years_display = rb.get("yearsDisplay") or None
        missing_pre_2004 = sorted(s for s in rb_seasons if s < "2004-05" and scraped_games_by_season.get(s, 0) == 0)
        known_archive_seasons = set(v["seasons"]) | {
            s for s in rb_seasons if s >= "2004-05" or scraped_games_by_season.get(s, 0) > 0
        }
        missing_box_seasons = [
            {"season": s, "missingGames": season_missing_box[s]}
            for s in sorted(known_archive_seasons)
            if s in season_missing_box
        ]
        missing_box_games = sum(item["missingGames"] for item in missing_box_seasons)
        missing_pbp_games = int(v.get("boxOnlyGames") or 0)
        box_only_seasons = sorted(v.get("boxOnlySeasons") or set())
        missing_box = bool(missing_pre_2004 or missing_box_games > 0)
        missing_pbp = bool(missing_pbp_games > 0)

        if missing_box and missing_pbp:
            status = "missing_box_and_pbp"
        elif missing_box:
            status = "missing_box"
        elif missing_pbp:
            status = "missing_pbp"
        else:
            status = "complete"

        parts: list[str] = []
        if missing_pre_2004:
            pre_lbl = ", ".join(missing_pre_2004)
            rb_tag = f" (OU Record Book: {rb_years_display})" if rb_years_display else ""
            parts.append(f"Box scores & play-by-play unavailable for pre-2004–05 season(s): {pre_lbl}{rb_tag}")
        if missing_box_games > 0:
            s_detail = ", ".join(f"{x['season']}: {x['missingGames']}" for x in missing_box_seasons)
            parts.append(
                f"Box scores missing for {missing_box_games} unarchived "
                f"{'game' if missing_box_games == 1 else 'games'} ({s_detail})"
            )
        if missing_pbp_games > 0:
            pbp_s = f" in {', '.join(box_only_seasons)}" if box_only_seasons else ""
            parts.append(
                f"Play-by-play missing for {missing_pbp_games} tracked "
                f"{'game' if missing_pbp_games == 1 else 'games'}{pbp_s} "
                f"(box-score totals included; First 3s, Ast%, & Clutch 3s unavailable)"
            )

        return {
            "status": status,
            "missingBoxScore": missing_box,
            "missingPbp": missing_pbp,
            "recordBookYears": rb_years_display,
            "missingPre2004Seasons": missing_pre_2004,
            "missingBoxScoreGames": missing_box_games,
            "missingBoxScoreSeasons": missing_box_seasons,
            "missingPbpGames": missing_pbp_games,
            "missingPbpSeasons": box_only_seasons,
            "note": "; ".join(parts) if parts else "Complete box-score and play-by-play coverage.",
        }

    # Include official Record Book letterwinners active >= 2004-05 and current-roster players
    # who have 0 tracked 2PA and 0 tracked 3PA (so the "0 3PA Only" list covers every player).
    existing_lower = {k.lower() for k in player_career}
    for rb_name, rb_info in (player_career_years or {}).items():
        modern_seasons = [s for s in (rb_info.get("seasons") or []) if s >= "2004-05"]
        if not modern_seasons:
            continue
        norm_rb = normalize_player_name(rb_name) or rb_name
        if norm_rb.lower() in existing_lower:
            continue
        existing_lower.add(norm_rb.lower())
        player_career[norm_rb] = {
            "player": norm_rb,
            "games": 0,
            "m": 0,
            "a": 0,
            "pbpTpa": 0,
            "twoPa": 0,
            "pbpGames": 0,
            "boxOnlyGames": 0,
            "boxOnlySeasons": set(),
            "assistedM": 0,
            "clutchM": 0,
            "games5Plus": 0,
            "games7Plus": 0,
            "bestM": 0,
            "bestA": 0,
            "bestDate": "",
            "bestOpp": "",
            "seasons": set(modern_seasons),
            "zeroFgaEntry": True,
        }

    for rp in current_roster_players or []:
        norm_rp = normalize_player_name(rp.get("name")) or ""
        if not norm_rp or norm_rp.lower() in existing_lower:
            continue
        existing_lower.add(norm_rp.lower())
        player_career[norm_rp] = {
            "player": norm_rp,
            "games": 0,
            "m": 0,
            "a": 0,
            "pbpTpa": 0,
            "twoPa": 0,
            "pbpGames": 0,
            "boxOnlyGames": 0,
            "boxOnlySeasons": set(),
            "assistedM": 0,
            "clutchM": 0,
            "games5Plus": 0,
            "games7Plus": 0,
            "bestM": 0,
            "bestA": 0,
            "bestDate": "",
            "bestOpp": "",
            "seasons": {current_roster_season} if current_roster_season else set(),
            "zeroFgaEntry": True,
        }

    career_list = sorted(
        [
            {
                "player": v["player"],
                "games": v["games"] if v["a"] >= 1 else (v["pbpGames"] + v["boxOnlyGames"]),
                "threePm": v["m"],
                "threePa": v["a"],
                "pct3p": _pct3(v["m"], v["a"]),
                "fga": 0 if v.get("zeroFgaEntry") else ((v["pbpTpa"] + v["twoPa"]) if (v["pbpTpa"] + v["twoPa"]) > 0 else None),
                "pbp3pa": 0 if v.get("zeroFgaEntry") else (v["pbpTpa"] if (v["pbpTpa"] + v["twoPa"]) > 0 else None),
                "threePtAttemptRate": (
                    _pct3(v["pbpTpa"], v["pbpTpa"] + v["twoPa"])
                    if (v["pbpTpa"] + v["twoPa"]) > 0
                    else None
                ),
                "assistedPct": _pct3(v["assistedM"], v["m"]),
                "clutch3pm": v["clutchM"],
                "games5Plus": v["games5Plus"],
                "games7Plus": v["games7Plus"],
                "bestGame": f"{v['bestM']}–{v['bestA']}" if v["bestM"] > 0 else "0–0",
                "bestGameDate": v["bestDate"],
                "bestGameOpponent": v["bestOpp"],
                "seasons": sorted(v["seasons"]),
                "dataCompleteness": _build_player_completeness(v),
            }
            for v in player_career.values()
            if v["a"] >= 1 or v["twoPa"] >= 1 or v.get("zeroFgaEntry")
        ],
        key=lambda x: (-x["threePm"], -x["threePa"], -(x["fga"] if x["fga"] is not None else -1), x["player"]),
    )

    opponent_list = sorted(
        [
            {
                "opponent": v["opponent"],
                **({"formerNames": sorted(v["aliases"])} if v["aliases"] else {}),
                "games": v["games"],
                "wins": v["w"],
                "losses": v["l"],
                "winPct": _win_pct(v["w"], v["l"]),
                "oak3pmPerGame": round(v["oak3pm"] / v["games"], 1) if v["games"] else 0.0,
                "oak3pPct": _pct3(v["oak3pm"], v["oak3pa"]),
                "opp3pmPerGame": round(v["opp3pm"] / v["oppGames"], 1) if v["oppGames"] else None,
                "opp3pPct": _pct3(v["opp3pm"], v["opp3pa"]) if v["opp3pa"] else None,
                "marginPerGame": round((v["oak3pm"] - v["opp3pm"]) / v["oppGames"], 1) if v["oppGames"] else None,
            }
            for v in opp_agg.values()
            if v["games"] >= 3
        ],
        key=lambda x: (-x["games"], x["opponent"]),
    )

    four_point_plays.sort(key=lambda x: (x["gameDate"], x["period"] or 0), reverse=True)
    buzzer_beaters.sort(key=lambda x: (x["gameDate"], x["period"] or 0), reverse=True)
    team_bursts.sort(key=lambda x: (-x["count"], x["durationSec"], x["gameDate"]))
    player_bursts.sort(key=lambda x: (-x["count"], x["durationSec"], x["gameDate"]))

    return {
        "winningFormula": {
            "by3pmTier": [
                {"label": k, "games": v["games"], "wins": v["w"], "losses": v["l"], "winPct": _win_pct(v["w"], v["l"])}
                for k, v in tier_3pm.items()
            ],
            "by3pPctTier": [
                {"label": k, "games": v["games"], "wins": v["w"], "losses": v["l"], "winPct": _win_pct(v["w"], v["l"])}
                for k, v in tier_pct.items()
            ],
            "by3pmDiff": [
                {"label": k, "games": v["games"], "wins": v["w"], "losses": v["l"], "winPct": _win_pct(v["w"], v["l"])}
                for k, v in tier_diff.items()
            ],
            "byLocation": [
                {
                    "location": "Home (O'rena)" if v["location"] == "Home" else v["location"],
                    "games": v["games"],
                    "wins": v["w"],
                    "losses": v["l"],
                    "winPct": _win_pct(v["w"], v["l"]),
                    "oak3pmPerGame": round(v["oak3pm"] / v["games"], 2) if v["games"] else 0.0,
                    "oak3paPerGame": round(v["oak3pa"] / v["games"], 2) if v["games"] else 0.0,
                    "oak3pPct": _pct3(v["oak3pm"], v["oak3pa"]),
                    "opp3pPct": _pct3(v["opp3pm"], v["opp3pa"]) if v["opp3pa"] else None,
                }
                for v in loc_stats.values()
            ],
        },
        "shotContext": {
            "total3pm": total_3pm,
            "total3pa": total_3pa,
            "pct3p": _pct3(total_3pm, total_3pa),
            "assisted3pm": assisted_3pm,
            "unassisted3pm": unassisted_3pm,
            "assistedPct": _pct3(assisted_3pm, total_3pm),
            "secondChance3pm": sc_3pm,
            "secondChance3pa": sc_3pa,
            "secondChancePct": _pct3(sc_3pm, sc_3pa),
            "regular3pm": reg_3pm,
            "regular3pa": reg_3pa,
            "regularPct": _pct3(reg_3pm, reg_3pa),
            "halfSplits": [
                {
                    "label": k,
                    "threePm": v["m"],
                    "threePa": v["a"],
                    "pct3p": _pct3(v["m"], v["a"]),
                    "sharePct": round((v["a"] / total_3pa) * 100.0, 1) if total_3pa else 0.0,
                }
                for k, v in half_agg.items()
            ],
            "segmentSplits": [
                {
                    "label": s["label"],
                    "threePm": s["m"],
                    "threePa": s["a"],
                    "pct3p": _pct3(s["m"], s["a"]),
                }
                for s in seg_agg
            ],
        },
        "clutch": {
            "clutch3pm": clutch_5_m,
            "clutch3pa": clutch_5_a,
            "clutch3pPct": _pct3(clutch_5_m, clutch_5_a),
            "final2Min3pm": clutch_2_m,
            "final2Min3pa": clutch_2_a,
            "final2Min3pPct": _pct3(clutch_2_m, clutch_2_a),
            "goAhead3pm": go_ahead_count,
            "gameTying3pm": game_tying_count,
            "final10Sec3pm": final_10s_count,
            "topClutchShooters": top_clutch_shooters,
            "notableClutchShots": [{k: v for k, v in s.items() if k != "drama"} for s in notable_clutch_shots[:20]],
        },
        "droughts": {
            "longestClockDroughts": clock_droughts[:15],
        },
        "passerCombos": {
            "topAssisters": [
                {"player": p, "assistsOn3s": c}
                for p, c in assister_counts.most_common(15)
            ],
            "topDuos": [
                {"passer": p, "shooter": sh, "count": c}
                for (p, sh), c in duo_counts.most_common(15)
            ],
        },
        "playerCareer3pt": career_list,
        "topSingleGames": single_game_explosions[:25],
        "opponentBreakdown": {
            "opponents": opponent_list,
            "mostOpp3pmGames": opp_torched[:15],
        },
        "specialtyVault": {
            "counts": {
                "fourPointPlays": len(four_point_plays),
                "buzzerBeaters": len(buzzer_beaters),
                "secondHalfBuzzers": sum(1 for b in buzzer_beaters if b["isSecondHalfOrOt"]),
                "teamBursts6Plus": len(team_bursts),
                "playerBursts4Plus": len(player_bursts),
            },
            "fourPointPlayLeaders": [
                {"player": p, "count": c}
                for p, c in four_point_play_counts.most_common(12)
                if c >= 2
            ],
            "fourPointPlays": four_point_plays,
            "buzzerBeaters": buzzer_beaters,
            "teamBursts": team_bursts[:15],
            "playerBursts": player_bursts[:20],
        },
    }
