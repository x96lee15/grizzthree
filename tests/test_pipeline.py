"""Automated unit tests for the OU Basketball 3-point statistics pipeline."""

from __future__ import annotations

import csv
import os
import tempfile
import unittest

from ou_bball.analyzer import analyze_game_record
from ou_bball.report import compute_three_point_streak, generate_reports
from ou_bball.normalize import (
    compute_elapsed_seconds,
    extract_opponent_rank,
    is_oakland_team_label,
    match_player_to_roster,
    normalize_opponent_name,
    normalize_player_name,
)
from ou_bball.parsers.legacy import parse_legacy_game
from ou_bball.parsers.schedule import (
    build_candidate_boxscore_urls,
    inspect_recap_html,
    parse_schedule_html,
)
from ou_bball.parsers.sidearm import parse_sidearm_game

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class NormalizationTests(unittest.TestCase):
    def test_player_name_normalization(self) -> None:
        cases = {
            "KANGAS, Erik": "Erik Kangas",
            "Kangas, Erik": "Erik Kangas",
            "WALKER,Martez": "Martez Walker",
            "HILL-MAIS,XAVIER": "Xavier Hill-Mais",
            "MADDOX JR.,TRAY": "Tray Maddox Jr.",
            "MADDOX,TRAY": "Tray Maddox Jr.",
            "Felder, Kahlil": "Kay Felder",
            "Felder, Kay": "Kay Felder",
            "BOWMAN II,LORNE": "Lorne Bowman II",
            "COLE,DQ": "DQ Cole",
            "McCUNE, Tommie": "Tommie McCune",
            "Travis Bader": "Travis Bader",
            "DORSEY-WALKER, S.": "Sherron Dorsey-Walker",
            "GETTELFINGER,Christo": "CJ Gettelfinger",
            "PITTMAN,KENNY": "Kenny Pittman Jr.",
            "B.-Jay Walker": "B-Jay Walker",
            "WHITE II,BRETT": "Brett White II",
        }
        for raw, expected in cases.items():
            with self.subTest(raw=raw):
                self.assertEqual(normalize_player_name(raw), expected)

    def test_match_player_to_roster_initial(self) -> None:
        roster = ["Sherron Dorsey-Walker", "Max Hooper", "Kay Felder"]
        self.assertEqual(match_player_to_roster("DORSEY-WALKER, S.", roster), "Sherron Dorsey-Walker")
        self.assertEqual(match_player_to_roster("HOOPER,MAX", roster), "Max Hooper")

    def test_opponent_normalization_and_rank(self) -> None:
        self.assertEqual(normalize_opponent_name("#7Michigan"), "Michigan")
        self.assertEqual(normalize_opponent_name("#11/18 Michigan State"), "Michigan State")
        self.assertEqual(normalize_opponent_name("#RV/23 Michigan State"), "Michigan State")
        self.assertEqual(normalize_opponent_name("[RV] Arkansas"), "Arkansas")
        self.assertEqual(normalize_opponent_name("[RV/RV] Arkansas"), "Arkansas")
        self.assertEqual(normalize_opponent_name("[7] Northern Kentucky"), "Northern Kentucky")
        self.assertEqual(normalize_opponent_name("No. 5 seed IPFW (Semifinals)"), "Purdue Fort Wayne")
        self.assertEqual(normalize_opponent_name("University_of_Illinois_-_Chicago"), "UIC")
        self.assertEqual(normalize_opponent_name("South_Dakota_St."), "South Dakota State")
        self.assertEqual(normalize_opponent_name("Michigan_State_University"), "Michigan State")
        self.assertEqual(normalize_opponent_name("IUPUI"), "IU Indy")
        self.assertEqual(normalize_opponent_name("IU Indianapolis"), "IU Indy")
        self.assertEqual(normalize_opponent_name("IU Indy"), "IU Indy")
        # Season-aware historical school names
        self.assertEqual(normalize_opponent_name("IU Indianapolis", season="2010-11"), "IUPUI")
        self.assertEqual(normalize_opponent_name("IUPUI", season="2023-24"), "IUPUI")
        self.assertEqual(normalize_opponent_name("IU Indy", season="2024-25"), "IU Indy")
        self.assertEqual(normalize_opponent_name("Purdue Fort Wayne", season="2010-11"), "IPFW")
        self.assertEqual(normalize_opponent_name("Fort Wayne", season="2017-18"), "Fort Wayne")
        self.assertEqual(normalize_opponent_name("Purdue Fort Wayne", season="2020-21"), "Purdue Fort Wayne")
        self.assertEqual(normalize_opponent_name("Kansas City", season="2006-07"), "UMKC")
        self.assertEqual(normalize_opponent_name("UMKC", season="2019-20"), "Kansas City")
        self.assertEqual(normalize_opponent_name("Detroit Mercy", season="2014-15"), "Detroit")
        self.assertEqual(normalize_opponent_name("Detroit", season="2016-17"), "Detroit Mercy")
        self.assertEqual(normalize_opponent_name("Rochester Christian", season="1995-96"), "Michigan Christian")
        self.assertEqual(normalize_opponent_name("Rochester Christian", season="2010-11"), "Rochester College")
        self.assertEqual(normalize_opponent_name("Rochester Christian", season="2021-22"), "Rochester University")
        self.assertEqual(normalize_opponent_name("Rochester Christian", season="2024-25"), "Rochester Christian")
        self.assertEqual(normalize_opponent_name("Louisiana", season="2012-13"), "Louisiana-Lafayette")
        self.assertEqual(normalize_opponent_name("Trine", season="1986-87"), "Tri-State")
        self.assertEqual(normalize_opponent_name("St. Mary's (MI)", season="2001-02"), "St. Mary's (MI)")
        self.assertEqual(normalize_opponent_name("St. Mary's (MI)"), "Madonna")
        self.assertEqual(normalize_opponent_name("St. Mary's"), "Madonna")
        self.assertEqual(normalize_opponent_name("Madonna", season="1986-87"), "Madonna")
        self.assertEqual(normalize_opponent_name("Saint Mary's (CA)", season="2026-27"), "Saint Mary's")
        self.assertEqual(normalize_opponent_name("Alma College (Exh.)"), "Alma College")

        self.assertEqual(extract_opponent_rank("#7 Michigan"), 7)
        self.assertEqual(extract_opponent_rank("#11/18 Michigan State"), 11)
        self.assertEqual(extract_opponent_rank("#RV/23 Michigan State"), 23)
        self.assertEqual(extract_opponent_rank("RV/23 Michigan State"), 23)
        self.assertEqual(extract_opponent_rank("#23/RV Michigan State"), 23)
        self.assertEqual(extract_opponent_rank("No. 3 Kansas"), 3)
        self.assertIsNone(extract_opponent_rank("#4 seed Texas"))
        self.assertIsNone(extract_opponent_rank("#RV Boise State"))
        self.assertIsNone(extract_opponent_rank("[RV] Arkansas"))

    def test_team_label_resolution(self) -> None:
        for lbl in ("OAK", "Oak", "Oakland", "Oakland University", "OU", "M-514", "Golden Grizzlies"):
            self.assertTrue(is_oakland_team_label(lbl, "Michigan State"))

        for lbl in ("SIU", "UMKC", "Home", "Visitor", "Unknown", "MSU", ""):
            self.assertFalse(is_oakland_team_label(lbl, "UMKC"))

        # Guard against "OU" colliding with Oklahoma
        self.assertFalse(is_oakland_team_label("OU", "Oklahoma"))
        self.assertTrue(is_oakland_team_label("OU", "Oklahoma State"))

    def test_elapsed_seconds(self) -> None:
        self.assertEqual(compute_elapsed_seconds(1, "19:01"), 59)
        self.assertEqual(compute_elapsed_seconds(1, "00:00"), 1200)
        self.assertEqual(compute_elapsed_seconds(2, "19:45"), 1215)
        self.assertEqual(compute_elapsed_seconds(3, "04:30"), 2430)
        self.assertIsNone(compute_elapsed_seconds(0, "7:00"))
        self.assertIsNone(compute_elapsed_seconds(1, "--"))


class ScheduleAndRecapTests(unittest.TestCase):
    def test_recap_skips_teamstat_and_finds_boxscore(self) -> None:
        html = """
        <html><head><title>Oakland Tops Utah Valley</title></head><body><article>
          <a href="http://www.ougrizzlies.com/sports/m-baskbl/stats/2011-2012/teamstat.html">Season Stats</a>
          <a href="/documents/2018/5/21/boxscore.pdf">Box Score (PDF)</a>
          <a href="http://www.ougrizzlies.com/sports/m-baskbl/stats/2011-2012/uvu1125.html">Box Score</a>
        </article></body></html>
        """
        url, is_exh = inspect_recap_html(html)
        self.assertEqual(url, "http://www.ougrizzlies.com/sports/m-baskbl/stats/2011-2012/uvu1125.html")
        self.assertFalse(is_exh)

    def test_recap_detects_exhibition(self) -> None:
        html = """
        <html><head><title>Oakland Rolls Past GVSU in Exhibition Game</title></head>
        <body><article><h1>Oakland Rolls Past GVSU in Exhibition Game</h1></article></body></html>
        """
        _, is_exh = inspect_recap_html(html)
        self.assertTrue(is_exh)

    def test_migrated_aspx_candidates(self) -> None:
        url = "https://goldengrizzlies.com/sports/2018/5/31/_m_baskbl_stats_2016_2017_gm1bgsu_html.aspx"
        cands = build_candidate_boxscore_urls(url, "2016-17")
        self.assertEqual(
            cands[0],
            "http://oaklandu_ftp.sidearmsports.com/custompages/sports/m-baskbl/stats/2016-2017/gm1bgsu.htm",
        )
        self.assertIn(url, cands)

    def test_schedule_html_exhibition_detection(self) -> None:
        html = """
        <ul>
          <li class="sidearm-schedule-game sidearm-schedule-home-game sidearm-schedule-game-completed" data-game-id="13040">
            <div class="sidearm-schedule-game-opponent-date"><span>Nov 2 (Thu)</span></div>
            <div class="sidearm-schedule-game-opponent-name"><a>Rochester College</a></div>
            <div class="sidearm-schedule-game-result"><span>W,</span><span>91-73</span></div>
          </li>
          <li class="sidearm-schedule-game sidearm-schedule-home-game sidearm-schedule-game-completed" data-game-id="13041">
            <div class="sidearm-schedule-game-opponent-date"><span>Nov 6 (Mon)</span></div>
            <div class="sidearm-schedule-game-opponent-name"><a>Davenport (Exh.)</a></div>
            <div class="sidearm-schedule-game-result"><span>W,</span><span>102-61</span></div>
            <a href="/sports/mens-basketball/stats/2025-26/davenport-exh-/boxscore/13041">Box Score</a>
          </li>
          <li class="sidearm-schedule-game sidearm-schedule-away-game sidearm-schedule-game-completed" data-game-id="13043">
            <div class="sidearm-schedule-game-opponent-date"><span>Nov 10 (Fri)</span></div>
            <div class="sidearm-schedule-game-opponent-name"><a>#7 Michigan</a></div>
            <div class="sidearm-schedule-game-result"><span>L,</span><span>78-121</span></div>
            <a href="/sports/mens-basketball/stats/2025-26/michigan/boxscore/13043">Box Score</a>
          </li>
        </ul>
        """
        sched = parse_schedule_html(html, "2025-26", "https://goldengrizzlies.com/sports/mens-basketball/schedule/2025-26")
        self.assertEqual(len(sched.games), 3)
        # Nov 2 game precedes Nov 6 exhibition -> also flagged as exhibition
        self.assertTrue(sched.games[0].is_exhibition)
        self.assertIn("precedes_exhibition", sched.games[0].exhibition_reasons)
        self.assertTrue(sched.games[1].is_exhibition)
        self.assertFalse(sched.games[2].is_exhibition)
        self.assertEqual(sched.games[2].opponent, "Michigan")
        self.assertEqual(sched.games[2].opponent_rank, 7)
        self.assertEqual(sched.games[2].location, "Away")
        self.assertEqual(sched.games[2].result, "L")
        self.assertEqual(sched.games[2].oakland_score, 78)
        self.assertEqual(sched.games[2].opponent_score, 121)


class AnalyzerRegressionTests(unittest.TestCase):
    def test_no_opponent_player_false_positive(self) -> None:
        """Ensure SIU's Barret Benson and UMKC's Reggie Hamilton are NOT attributed to Oakland."""
        game = {
            "schema_version": 2,
            "season": "2019-20",
            "game_date": "2019-11-10",
            "game_id": "6805",
            "opponent": "Southern Illinois",
            "location": "Neutral",
            "is_exhibition": False,
            "pbp_available": True,
            "oakland_roster": ["Xavier Hill-Mais", "Kevin Kangu", "Blake Lampman"],
            "boxscore_3pt": {"oakland_3pm": 3, "oakland_3pa": 14, "opponent_3pm": 7, "opponent_3pa": 20},
            "plays": [
                {
                    "period": 1,
                    "clock": "19:42",
                    "team": "SIU",
                    "team_side": "opponent",
                    "player": "Barret Benson",
                    "event_type": "shot",
                    "shot_type": "3pt",
                    "shot_result": "made",
                },
                {
                    "period": 1,
                    "clock": "15:10",
                    "team": "Oak",
                    "team_side": "oakland",
                    "player": "Blake Lampman",
                    "event_type": "shot",
                    "shot_type": "3pt",
                    "shot_result": "made",
                },
            ],
        }
        row, _ = analyze_game_record(game)
        self.assertEqual(row["First_3Pt_Player"], "Blake Lampman")
        self.assertEqual(row["First_3Pt_Clock"], "15:10")
        self.assertEqual(row["Opponent_First_3Pt_Player"], "Barret Benson")
        self.assertEqual(row["Oakland_3PM"], 3)
        self.assertEqual(row["Oakland_3PA"], 14)

    def test_in_game_consecutive_make_and_miss_runs(self) -> None:
        game = {
            "schema_version": 2,
            "season": "2013-14",
            "game_date": "2013-11-26",
            "game_id": "wmu",
            "opponent": "Western Michigan",
            "location": "Home",
            "is_exhibition": False,
            "pbp_available": True,
            "oakland_roster": ["Travis Bader"],
            "boxscore_3pt": {"oakland_3pm": 3, "oakland_3pa": 7},
            "plays": [
                {"period": 1, "clock": "19:00", "team_side": "oakland", "player": "Travis Bader", "shot_type": "3pt", "shot_result": "missed"},
                {"period": 1, "clock": "18:00", "team_side": "oakland", "player": "Travis Bader", "shot_type": "3pt", "shot_result": "made"},
                {"period": 1, "clock": "17:00", "team_side": "oakland", "player": "Travis Bader", "shot_type": "3pt", "shot_result": "made"},
                {"period": 1, "clock": "16:00", "team_side": "oakland", "player": "Travis Bader", "shot_type": "3pt", "shot_result": "made"},
                {"period": 1, "clock": "15:00", "team_side": "oakland", "player": "Travis Bader", "shot_type": "3pt", "shot_result": "missed"},
                {"period": 1, "clock": "14:00", "team_side": "oakland", "player": "Travis Bader", "shot_type": "3pt", "shot_result": "missed"},
                {"period": 2, "clock": "19:00", "team_side": "oakland", "player": "Travis Bader", "shot_type": "3pt", "shot_result": "missed"},
            ],
        }
        row, _ = analyze_game_record(game)
        self.assertEqual(row["Max_Consecutive_3PM"], 3)
        self.assertEqual(row["Max_Consecutive_3PM_Window"], "1H 18:00 -> 1H 16:00")
        self.assertEqual(row["Max_Consecutive_3PMiss"], 3)
        self.assertEqual(row["Max_Consecutive_3PMiss_Window"], "1H 15:00 -> 2H 19:00")

    def test_legacy_parser_ignores_period_zero_clock(self) -> None:
        html = """
        <html><head><title>Oakland vs Cleveland State</title></head><body>
        <pre>
        Men's Basketball
        02/05/21 7:00 PM at Cleveland, OH
        </pre></body></html>
        """
        parsed = parse_legacy_game(html, location="Away", opponent_name="Cleveland State")
        self.assertIsNone(parsed)


class InlineParserTests(unittest.TestCase):
    """Self-contained parser tests covering modern Sidearm, legacy <pre>, and legacy <table>."""

    def test_sidearm_boxscore_and_pbp(self) -> None:
        html = """
        <html><body>
          <h3>Oakland 78</h3>
          <table>
            <thead><tr><th>##</th><th>Player</th><th>FG</th><th>3PT</th><th>PTS</th></tr></thead>
            <tbody>
              <tr><td>10</td><td><a class="boxscore_player_link" href="/sports/mens-basketball/roster/brett-white-ii/1">White II, Brett</a></td><td>5-9</td><td data-label="3PT">5-8</td><td>15</td></tr>
              <tr><td>55</td><td><a class="boxscore_player_link" href="/sports/mens-basketball/roster/brody-robinson/2">Robinson, Brody</a></td><td>3-7</td><td data-label="3PT">3-7</td><td>9</td></tr>
              <tr><td>Totals</td><td></td><td>8-16</td><td data-label="3PT">8-15</td><td>78</td></tr>
            </tbody>
          </table>
          <h3>Youngstown St. 70</h3>
          <table>
            <thead><tr><th>##</th><th>Player</th><th>FG</th><th>3PT</th><th>PTS</th></tr></thead>
            <tbody>
              <tr><td>01</td><td>Smith, John</td><td>4-10</td><td data-label="3PT">2-6</td><td>10</td></tr>
              <tr><td>Totals</td><td></td><td>20-50</td><td data-label="3PT">6-20</td><td>70</td></tr>
            </tbody>
          </table>
          <div id="period-1">
            <table class="play-by-play">
              <thead><tr><th>Time</th><th>Oak</th><th>Score</th><th>Ind</th><th>Score</th><th>YSU</th></tr></thead>
              <tbody>
                <tr><td>19:10</td><td></td><td>0</td><td></td><td>3</td><td>GOOD 3PTR by SMITH,JOHN</td></tr>
                <tr><td>18:45</td><td>GOOD 3PTR by ROBINSON,BRODY</td><td>3</td><td></td><td>3</td><td></td></tr>
                <tr><td>--</td><td>ASSIST by WHITE II,BRETT</td><td>3</td><td></td><td>3</td><td></td></tr>
              </tbody>
            </table>
          </div>
        </body></html>
        """
        parsed = parse_sidearm_game(html, location="Away", opponent_name="Youngstown State")
        self.assertIsNotNone(parsed)
        assert parsed is not None
        self.assertEqual(parsed.oakland_3pm, 8)
        self.assertEqual(parsed.oakland_3pa, 15)
        self.assertEqual(parsed.opponent_3pm, 6)
        self.assertEqual(parsed.opponent_3pa, 20)
        self.assertEqual(len(parsed.plays), 3)
        self.assertEqual(parsed.plays[0]["team_side"], "opponent")
        self.assertEqual(parsed.plays[1]["team_side"], "oakland")
        self.assertEqual(parsed.plays[1]["player"], "Brody Robinson")
        # "--" clock carries forward last valid clock
        self.assertEqual(parsed.plays[2]["clock"], "18:45")

    def test_legacy_pre_boxscore_and_pbp(self) -> None:
        html = """
        <html><head><title>Oakland University vs Iowa Hawkeyes (11/23/08)</title></head><body>
        <pre>
        VISITORS: Oakland University 1-3
                                  TOT-FG  3-PT         REBOUNDS
        ## Player Name            FG-FGA FG-FGA FT-FTA OF DE TOT PF TP A TO BLK S MIN
        30 Kangas, Erik........ g  6-15   4-11   2-2    1  2  3   1  18 1 1 0 1 36
           Totals..............   22-51   7-19   6-11   9 15 24  20  57 10 11 2 7 200
        HOME TEAM: Iowa Hawkeyes 4-0
                                  TOT-FG  3-PT         REBOUNDS
        ## Player Name            FG-FGA FG-FGA FT-FTA OF DE TOT PF TP A TO BLK S MIN
        01 Tucker, Anthony..... g  7-12   5-10   0-0    1  5  6   1  19 1 1 0 0 35
           Totals..............   22-40  10-25  12-18   7 24 31  12  66 19 16 1 6 200
        </pre>
        <pre>
        Play-by-Play
        11/23/08 5:05 p.m. at Iowa City, IA
        1st PERIOD Play-by-Play (Page 1)
        HOME TEAM: Iowa Hawkeyes                        TIME   SCORE  MAR  VISITORS: Oakland University
        GOOD! 3 PTR by Tucker, Anthony                  17:05   3-0   H 3
                                                        14:09   3-3   T 1  GOOD! 3 PTR by Kangas, Erik
                                                        13:50   3-4   V 1  GOOD! FT SHOT by Kangas, Erik
        MISSED JUMPER by Tucker, Anthony                13:20              REBOUND (DEF) by Kangas, Erik
        FOUL by Tucker, Anthony                         13:00
        TURNOVR by Tucker, Anthony                      12:40              STEAL by Kangas, Erik
        MISSED 3 PTR by Tucker, Anthony                 12:10              REBOUND (DEF) by Kangas, Erik
        </pre></body></html>
        """
        parsed = parse_legacy_game(html, location="Away", opponent_name="Iowa")
        self.assertIsNotNone(parsed)
        assert parsed is not None
        self.assertEqual(parsed.oakland_3pm, 7)
        self.assertEqual(parsed.oakland_3pa, 19)
        oak_3s = [
            p for p in parsed.plays
            if p["team_side"] == "oakland" and p["shot_type"] == "3pt" and p["shot_result"] == "made"
        ]
        self.assertEqual(len(oak_3s), 1)
        self.assertEqual(oak_3s[0]["player"], "Erik Kangas")
        # Free throws must be classified as 'ft', not '2pt'
        fts = [p for p in parsed.plays if p["shot_type"] == "ft"]
        self.assertEqual(len(fts), 1)
        # Period-0 header line ("5:05 p.m.") must not produce any plays
        self.assertTrue(all(p["period"] >= 1 for p in parsed.plays))


class ReportGeneratorTests(unittest.TestCase):
    def test_generate_markdown_and_html_reports(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            csv_path = os.path.join(tmp, "stats.csv")
            report_dir = os.path.join(tmp, "reports")
            fieldnames = [
                "Season", "Game_Date", "Game_ID", "Location", "Opponent", "Opponent_Rank",
                "Result", "Oakland_Score", "Opponent_Score", "Oakland_3PM", "Oakland_3PA",
                "Oakland_3P_Pct", "Opponent_3PM", "Opponent_3PA", "First_3Pt_Player",
                "First_3Pt_Period", "First_3Pt_Clock", "First_3Pt_Elapsed_Sec",
                "Opponent_First_3Pt_Player", "Opponent_First_3Pt_Period", "Opponent_First_3Pt_Clock",
                "PBP_Available", "Boxscore_URL",
            ]
            rows = [
                {
                    "Season": "2024-25", "Game_Date": "2025-02-21", "Game_ID": "12052",
                    "Location": "Away", "Opponent": "Purdue Fort Wayne", "Opponent_Rank": "",
                    "Result": "L", "Oakland_Score": "66", "Opponent_Score": "80",
                    "Oakland_3PM": "1", "Oakland_3PA": "21", "Oakland_3P_Pct": "0.048",
                    "Opponent_3PM": "10", "Opponent_3PA": "25", "First_3Pt_Player": "DQ Cole",
                    "First_3Pt_Period": "1", "First_3Pt_Clock": "19:08", "First_3Pt_Elapsed_Sec": "52",
                    "Opponent_First_3Pt_Player": "Opp", "Opponent_First_3Pt_Period": "1",
                    "Opponent_First_3Pt_Clock": "18:00", "PBP_Available": "True", "Boxscore_URL": "",
                },
                {
                    "Season": "2020-21", "Game_Date": "2020-12-13", "Game_ID": "7222",
                    "Location": "Away", "Opponent": "Michigan State", "Opponent_Rank": "4",
                    "Result": "L", "Oakland_Score": "91", "Opponent_Score": "109",
                    "Oakland_3PM": "18", "Oakland_3PA": "34", "Oakland_3P_Pct": "0.529",
                    "Opponent_3PM": "12", "Opponent_3PA": "28", "First_3Pt_Player": "Rashad Williams",
                    "First_3Pt_Period": "2", "First_3Pt_Clock": "12:54", "First_3Pt_Elapsed_Sec": "1626",
                    "Opponent_First_3Pt_Player": "Opp", "Opponent_First_3Pt_Period": "1",
                    "Opponent_First_3Pt_Clock": "19:00", "PBP_Available": "True", "Boxscore_URL": "",
                },
            ]
            with open(csv_path, "w", newline="", encoding="utf-8") as f:
                w = csv.DictWriter(f, fieldnames=fieldnames)
                w.writeheader()
                w.writerows(rows)

            web_json = os.path.join(tmp, "ou_3pt_data.json")
            res = generate_reports(csv_path=csv_path, report_dir=report_dir, build_dir="", web_json_path=web_json)
            self.assertEqual(res.total_games, 2)
            self.assertTrue(os.path.exists(res.markdown_path))
            self.assertTrue(os.path.exists(res.html_path))
            self.assertTrue(os.path.exists(web_json))
            self.assertTrue(os.path.exists(os.path.join(tmp, "missing_boxscores_helper.html")))

            with open(res.markdown_path, encoding="utf-8") as f:
                md = f.read()
            self.assertIn("DQ Cole", md)
            self.assertIn("18–34", md)
            self.assertIn("Purdue Fort Wayne", md)

            with open(res.html_path, encoding="utf-8") as f:
                html_txt = f.read()
            self.assertIn("Minute of Oakland's First Made 3-Pointer", html_txt)
            self.assertIn("Rashad Williams", html_txt)

    def test_three_point_streak_increments_and_resets(self) -> None:
        rows = [
            {"Season": "2026-27", "Game_Date": "2026-11-18", "Game_ID": "1", "Opponent": "Arizona State", "Location": "Away", "Oakland_3PM": "7", "Oakland_3PA": "23"},
            {"Season": "2026-27", "Game_Date": "2026-11-20", "Game_ID": "2", "Opponent": "Purdue", "Location": "Away", "Oakland_3PM": "4", "Oakland_3PA": "19"},
            {"Season": "2026-27", "Game_Date": "2026-11-27", "Game_ID": "3", "Opponent": "Houston", "Location": "Away", "Oakland_3PM": "6", "Oakland_3PA": "20"},
        ]
        s = compute_three_point_streak(rows)
        self.assertTrue(s["active"])
        self.assertEqual(s["count"], 1208)
        self.assertEqual(s["gamesSinceAnchor"], 2)

        # If a future game has 0 made 3-pointers, streak resets cleanly
        rows.append({"Season": "2026-27", "Game_Date": "2026-12-02", "Game_ID": "4", "Opponent": "NKU", "Location": "Home", "Oakland_3PM": "0", "Oakland_3PA": "15"})
        s2 = compute_three_point_streak(rows)
        self.assertFalse(s2["active"])
        self.assertEqual(s2["count"], 0)
        self.assertEqual(s2["lastZeroDate"], "2026-12-02")


class NcaaStreakTrackerTests(unittest.TestCase):
    def test_evaluate_extend_close_call_and_snap(self) -> None:
        from ou_bball.ncaa_streaks import TrackedProgram, evaluate_team_streak

        prog = TrackedProgram(
            school="Test U",
            espn_id="999",
            abbr="TST",
            conference="Test Conf",
            anchor_date="2026-11-24",
            anchor_count=1200,
        )
        res = evaluate_team_streak(
            prog,
            [
                {"eventId": "1", "date": "2026-11-25", "opponent": "Alpha", "threePm": 8, "threePa": 20},
                {"eventId": "2", "date": "2026-11-27", "opponent": "Beta", "threePm": 1, "threePa": 15},
            ],
        )
        self.assertTrue(res["active"])
        self.assertEqual(res["count"], 1202)
        self.assertEqual(len(res["closeCalls"]), 1)
        self.assertEqual(res["closeCalls"][0]["opponent"], "Beta")

        # Now test a 0-for-12 snap
        snapped = evaluate_team_streak(
            prog,
            [
                {"eventId": "1", "date": "2026-11-25", "opponent": "Alpha", "threePm": 8, "threePa": 20},
                {"eventId": "2", "date": "2026-11-28", "opponent": "Gamma", "threePm": 0, "threePa": 12},
            ],
        )
        self.assertFalse(snapped["active"])
        self.assertEqual(snapped["count"], 0)
        self.assertEqual(snapped["snappedAt"], 1201)
        self.assertEqual(snapped["snappedOpponent"], "Gamma")
        self.assertEqual(snapped["snappedLine"], "0–12")

    def test_leaderboard_promotes_teams_when_leader_snaps(self) -> None:
        import json
        from ou_bball.ncaa_streaks import NCAA_TRACKED_PROGRAMS, build_ncaa_streaks_leaderboard, evaluate_team_streak

        with tempfile.TemporaryDirectory() as tmp:
            cache_path = os.path.join(tmp, "ncaa.json")
            teams = []
            for p in NCAA_TRACKED_PROGRAMS:
                if p.school == "Duke":
                    teams.append(
                        evaluate_team_streak(
                            p,
                            [{"eventId": "1", "date": "2026-11-26", "opponent": "Rival", "threePm": 0, "threePa": 14}],
                        )
                    )
                else:
                    teams.append(evaluate_team_streak(p, []))
            with open(cache_path, "w", encoding="utf-8") as f:
                json.dump({"syncedAt": "2026-11-28T20:00:00Z", "teams": teams}, f)

            oak = {"active": True, "count": 1208, "asOfDate": "2026-11-27", "anchorDate": "2026-11-18", "anchorCount": 1206, "gamesSinceAnchor": 2}
            board = build_ncaa_streaks_leaderboard(oak, cache_path=cache_path)
            self.assertEqual(len(board["top10"]), 10)
            self.assertEqual(len(board["snappedTeams"]), 1)
            self.assertEqual(board["snappedTeams"][0]["school"], "Duke")
            # Oakland moves up to 3rd behind UNLV and East Tennessee State, and Long Island enters Top 10!
            self.assertEqual(board["oaklandRank"], 3)
            self.assertIn("3rd among NCAA D-I", board["ncaaRankNote"])
            self.assertIn("Long Island", [t["school"] for t in board["top10"]])


class CurrentRosterTests(unittest.TestCase):
    def test_roster_lookup_and_report_tagging(self) -> None:
        import json
        from ou_bball.roster import build_roster_lookup, canonical_roster_key

        roster = {
            "season": "2026-27",
            "players": [
                {"name": "Nassim Mashhour", "jersey": "0", "position": "G", "classYear": "Jr."},
                {"name": "Chris Fields Jr.", "jersey": "2", "position": "F", "classYear": "Sr."},
            ],
        }
        lookup = build_roster_lookup(roster)
        self.assertIn(canonical_roster_key("Nassim Mashhour"), lookup)
        self.assertIn(canonical_roster_key("Chris Fields Jr"), lookup)
        self.assertEqual(lookup[canonical_roster_key("Nassim Mashhour")]["jersey"], "0")

        with tempfile.TemporaryDirectory() as tmp:
            roster_path = os.path.join(tmp, "roster.json")
            with open(roster_path, "w", encoding="utf-8") as f:
                json.dump(roster, f)
            csv_path = os.path.join(tmp, "stats.csv")
            report_dir = os.path.join(tmp, "reports")
            web_json = os.path.join(tmp, "ou_3pt_data.json")
            fieldnames = [
                "Season", "Game_Date", "Game_ID", "Location", "Opponent", "Opponent_Rank",
                "Result", "Oakland_Score", "Opponent_Score", "Oakland_3PM", "Oakland_3PA",
                "Oakland_3P_Pct", "Opponent_3PM", "Opponent_3PA", "First_3Pt_Player",
                "First_3Pt_Period", "First_3Pt_Clock", "First_3Pt_Elapsed_Sec",
                "Opponent_First_3Pt_Player", "Opponent_First_3Pt_Period", "Opponent_First_3Pt_Clock",
                "PBP_Available", "Boxscore_URL",
            ]
            with open(csv_path, "w", newline="", encoding="utf-8") as f:
                w = csv.DictWriter(f, fieldnames=fieldnames)
                w.writeheader()
                w.writerow({
                    "Season": "2026-27", "Game_Date": "2026-11-27", "Game_ID": "999",
                    "Location": "Away", "Opponent": "Houston", "Opponent_Rank": "",
                    "Result": "L", "Oakland_Score": "45", "Opponent_Score": "81",
                    "Oakland_3PM": "7", "Oakland_3PA": "22", "Oakland_3P_Pct": "0.318",
                    "Opponent_3PM": "10", "Opponent_3PA": "24", "First_3Pt_Player": "Nassim Mashhour",
                    "First_3Pt_Period": "1", "First_3Pt_Clock": "11:38", "First_3Pt_Elapsed_Sec": "502",
                    "Opponent_First_3Pt_Player": "Opp", "Opponent_First_3Pt_Period": "1",
                    "Opponent_First_3Pt_Clock": "19:00", "PBP_Available": "True", "Boxscore_URL": "",
                })
            res = generate_reports(
                csv_path=csv_path,
                report_dir=report_dir,
                build_dir="",
                web_json_path=web_json,
                roster_cache_path=roster_path,
            )
            with open(res.markdown_path, encoding="utf-8") as f:
                md = f.read()
            self.assertIn("Current 2026-27 Roster", md)
            self.assertIn("Chris Fields Jr.", md)
            with open(web_json, encoding="utf-8") as f:
                payload = json.load(f)
            self.assertEqual(payload["currentRoster"]["season"], "2026-27")
            self.assertEqual(len(payload["currentRoster"]["players"]), 2)


    def test_analyze_build_dir_ignores_metadata_caches(self) -> None:
        # Ensure non-game metadata JSONs in build/ (e.g., ncaa_streaks.json, current_roster.json) are skipped
        with tempfile.TemporaryDirectory() as tmp:
            with open(os.path.join(tmp, "ncaa_streaks.json"), "w", encoding="utf-8") as f:
                f.write('{"syncedAt": "2026-12-01", "teams": []}')
            with open(os.path.join(tmp, "current_roster.json"), "w", encoding="utf-8") as f:
                f.write('{"season": "2026-27", "players": []}')
            out_csv = os.path.join(tmp, "out.csv")
            from ou_bball.analyzer import analyze_build_dir
            rep = analyze_build_dir(build_dir=tmp, output_csv=out_csv)
            self.assertEqual(rep.regular_games_exported, 0)

    def test_historical_archive_pack_and_unpack_roundtrip(self) -> None:
        import json
        from ou_bball.archive import pack_historical_archive, unpack_historical_archive

        with tempfile.TemporaryDirectory() as tmp:
            src_build = os.path.join(tmp, "src_build")
            os.makedirs(os.path.join(src_build, "2024-25"))
            os.makedirs(os.path.join(src_build, "2026-27"))
            sample_old = {
                "schema_version": 2,
                "season": "2024-25",
                "game_date": "2025-02-21",
                "game_id": "12052",
                "opponent_raw": "Purdue Fort Wayne",
                "location": "Away",
                "is_exhibition": False,
                "pbp_available": True,
                "plays": [
                    {"period": 1, "clock": "19:30", "team_side": "oakland", "shot_type": "2pt", "shot_result": "missed", "player": "A"},
                    {"period": 1, "clock": "19:08", "team_side": "oakland", "shot_type": "3pt", "shot_result": "made", "player": "DQ Cole"},
                ],
            }
            sample_cur = dict(sample_old, season="2026-27", game_date="2026-11-27", game_id="13525")
            with open(os.path.join(src_build, "2024-25", "game1.json"), "w", encoding="utf-8") as f:
                json.dump(sample_old, f)
            with open(os.path.join(src_build, "2026-27", "game2.json"), "w", encoding="utf-8") as f:
                json.dump(sample_cur, f)

            archive_path = os.path.join(tmp, "hist.json.gz")
            _, packed, size_bytes = pack_historical_archive(src_build, archive_path, before_season="2026-27")
            self.assertEqual(packed, 1)
            self.assertGreater(size_bytes, 0)

            dst_build = os.path.join(tmp, "dst_build")
            written, skipped = unpack_historical_archive(archive_path, dst_build)
            self.assertEqual(written, 1)
            self.assertEqual(skipped, 0)

            with open(os.path.join(dst_build, "2024-25", "game1.json"), encoding="utf-8") as f:
                unpacked = json.load(f)
            # Only 3pt plays kept, pbp_available explicitly preserved
            self.assertTrue(unpacked["pbp_available"])
            self.assertEqual(len(unpacked["plays"]), 1)
            self.assertEqual(unpacked["plays"][0]["player"], "DQ Cole")

            # Re-unpacking without overwrite keeps existing files untouched
            written2, skipped2 = unpack_historical_archive(archive_path, dst_build)
            self.assertEqual(written2, 0)
            self.assertEqual(skipped2, 1)

    def test_deep_pbp_analytics_assists_second_chance_and_clutch(self) -> None:
        from ou_bball.pbp_analytics import compute_deep_analytics, enrich_3pt_plays

        game = {
            "season": "2015-16",
            "game_date": "2016-02-01",
            "game_id": "5001",
            "opponent": "Detroit Mercy",
            "location": "Home",
            "oakland_score": 78,
            "opponent_score": 76,
            "plays": [
                {"period": 2, "clock": "01:15", "team_side": "oakland", "event_type": "rebound", "event_detail": "REBOUND OFF by HAYES,JALEN", "score": {"OAK": 75, "UDM": 76}},
                {"period": 2, "clock": "01:08", "team_side": "oakland", "player": "Max Hooper", "event_type": "shot", "shot_type": "3pt", "shot_result": "made", "score": {"OAK": 78, "UDM": 76}},
                {"period": 2, "clock": "01:08", "team_side": "oakland", "player": "Kay Felder", "event_type": "assist", "event_detail": "ASSIST by FELDER,KAY", "score": {"OAK": 78, "UDM": 76}},
            ],
        }
        enriched = enrich_3pt_plays(game)
        self.assertEqual(len(enriched), 1)
        self.assertEqual(enriched[0]["assisted_by"], "Kay Felder")
        self.assertTrue(enriched[0]["second_chance"])
        self.assertEqual(enriched[0]["oak_score_before"], 75)
        self.assertEqual(enriched[0]["opp_score_before"], 76)

        row = {
            "Season": "2015-16", "Game_Date": "2016-02-01", "Game_ID": "5001",
            "Location": "Home", "Opponent": "Detroit Mercy", "Result": "W",
            "Oakland_Score": "78", "Opponent_Score": "76",
            "Oakland_3PM": "10", "Oakland_3PA": "25", "Opponent_3PM": "7", "Opponent_3PA": "22",
        }
        ev_map = {
            ("2015-16", "2016-02-01", "5001"): [
                {
                    "period": 2, "clock": "01:08", "side": "oakland", "player": "Max Hooper", "made": True,
                    "assisted_by": "Kay Felder", "second_chance": True, "oak_score_before": 75, "opp_score_before": 76,
                }
            ]
        }
        deep = compute_deep_analytics([row], ev_map)
        self.assertEqual(deep["shotContext"]["assisted3pm"], 1)
        self.assertEqual(deep["shotContext"]["secondChance3pm"], 1)
        self.assertEqual(deep["clutch"]["clutch3pm"], 1)
        self.assertEqual(deep["clutch"]["goAhead3pm"], 1)
        self.assertEqual(deep["passerCombos"]["topDuos"][0]["passer"], "Kay Felder")
        self.assertEqual(deep["passerCombos"]["topDuos"][0]["shooter"], "Max Hooper")

    def test_espn_backfill_summary_parser_pbp_and_boxscore(self) -> None:
        from ou_bball.espn_backfill import parse_espn_game_summary

        comp = {
            "neutralSite": False,
            "competitors": [
                {"id": "2473", "homeAway": "away", "score": {"value": 71}, "winner": False, "team": {"location": "Oakland", "abbreviation": "OAK"}},
                {"id": "127", "homeAway": "home", "score": {"value": 75}, "winner": True, "curatedRank": {"current": 10}, "team": {"location": "Michigan State", "abbreviation": "MSU"}},
            ],
        }
        summary = {
            "boxscore": {
                "teams": [
                    {"team": {"id": "2473"}, "statistics": [{"name": "threePointFieldGoalsMade-threePointFieldGoalsAttempted", "displayValue": "7-22"}]},
                    {"team": {"id": "127"}, "statistics": [{"name": "threePointFieldGoalsMade-threePointFieldGoalsAttempted", "displayValue": "5-14"}]},
                ],
                "players": [
                    {
                        "team": {"id": "2473"},
                        "statistics": [
                            {
                                "names": ["MIN", "PTS", "FG", "3PT"],
                                "athletes": [
                                    {"athlete": {"displayName": "Brandon Cassise"}, "stats": ["38", "20", "7-21", "5-17"]},
                                    {"athlete": {"displayName": "Erik Kangas"}, "stats": ["30", "11", "4-10", "2-5"]},
                                ],
                            }
                        ],
                    }
                ],
            },
            "plays": [],
        }
        rec = parse_espn_game_summary("2007-08", "273280127", "2007-11-24T22:00Z", comp, summary)
        self.assertIsNotNone(rec)
        assert rec is not None
        self.assertEqual(rec["game_date"], "2007-11-24")
        self.assertEqual(rec["opponent"], "Michigan State")
        self.assertEqual(rec["opponent_rank"], 10)
        self.assertEqual(rec["boxscore_3pt"]["oakland_3pm"], 7)
        self.assertEqual(rec["boxscore_3pt"]["opponent_3pm"], 5)
        self.assertFalse(rec["pbp_available"])
        self.assertEqual(len(rec["boxscore_player_3pt"]), 2)
        self.assertEqual(rec["boxscore_player_3pt"][0]["player"], "Brandon Cassise")
        self.assertEqual(rec["player_2pa_totals"], {"Brandon Cassise": 4, "Erik Kangas": 5})

    def test_team_seasons_merges_official_and_live(self) -> None:
        from ou_bball.team_seasons import build_team_seasons_payload

        official_path = os.path.join(REPO_ROOT, "data", "official_team_seasons.json")
        sample_rows = [
            {
                "Season": "2026-27",
                "Game_Date": "2026-11-10",
                "Result": "W",
                "Oakland_3PM": "10",
                "Oakland_3PA": "25",
                "Opponent_3PM": "6",
                "Opponent_3PA": "20",
                "PBP_Available": "True",
                "First_3Pt_Elapsed_Sec": "95",
                "First_3Pt_Player": "Brody Robinson",
            },
            {
                "Season": "2023-24",
                "Game_Date": "2024-03-21",
                "Result": "W",
                "Oakland_3PM": "15",
                "Oakland_3PA": "31",
                "Opponent_3PM": "9",
                "Opponent_3PA": "28",
                "PBP_Available": "True",
                "First_3Pt_Elapsed_Sec": "42",
                "First_3Pt_Player": "Jack Gohlke",
            },
            {
                "Season": "1986-87",
                "Game_Date": "1986-11-21",
                "Result": "W",
                "Oakland_3PM": "1",
                "Oakland_3PA": "6",
                "Opponent_3PM": "2",
                "Opponent_3PA": "5",
                "PBP_Available": "False",
                "First_3Pt_Elapsed_Sec": "",
                "First_3Pt_Player": "Johnny Johnson",
            },
        ]
        payload = build_team_seasons_payload(sample_rows, official_path=official_path)
        self.assertEqual(payload["seasonCount"], 28)
        self.assertNotIn("1986-87", [s["season"] for s in payload["seasons"]])
        self.assertEqual(payload["seasons"][0]["season"], "2026-27")
        self.assertTrue(payload["seasons"][0]["isLiveSeason"])
        self.assertEqual(payload["seasons"][0]["total3pm"], 10)
        self.assertEqual(payload["seasons"][-1]["season"], "1999-00")
        self.assertFalse(payload["seasons"][-1]["hasGameLog"])
        self.assertEqual(payload["seasons"][-1]["total3pm"], 271)

        s24 = next(s for s in payload["seasons"] if s["season"] == "2023-24")
        self.assertEqual(s24["total3pm"], 318)
        self.assertTrue(s24["hasGameLog"])
        self.assertEqual(s24["topFirst3Player"], "Jack Gohlke")
        self.assertGreaterEqual(len(payload["d2Milestones"]), 8)

    def test_historical_recordbook_seasons_loaded(self) -> None:
        from ou_bball.team_seasons import load_recordbook_seasons

        rb_path = os.path.join(REPO_ROOT, "data", "historical_recordbook_seasons.json")
        rb = load_recordbook_seasons(rb_path)
        self.assertEqual(rb["seasonCount"], 37)
        self.assertEqual(rb["totalGames"], 1014)
        self.assertEqual(rb["seasons"][0]["season"], "2003-04")
        self.assertEqual(rb["seasons"][-1]["season"], "1967-68")
        s88 = next(s for s in rb["seasons"] if s["season"] == "1987-88")
        ws = next(g for g in s88["games"] if g["gameDate"] == "1988-01-30")
        self.assertEqual(ws["opponent"], "Wayne State")
        self.assertEqual(ws["result"], "L")
        self.assertEqual(ws["oaklandScore"], 72)
        self.assertEqual(ws["opponentScore"], 88)

    def test_boxscore_only_sole_3pt_scorer_infers_first_3pt_player(self) -> None:
        sole_game = {
            "season": "2005-06",
            "game_date": "2006-01-19",
            "game_id": "260192473",
            "location": "Home",
            "opponent": "Oral Roberts",
            "result": "L",
            "oakland_score": 63,
            "opponent_score": 74,
            "pbp_available": False,
            "boxscore_3pt": {"oakland_3pm": 6, "oakland_3pa": 19, "opponent_3pm": 7, "opponent_3pa": 18},
            "boxscore_player_3pt": [
                {"player": "Calvin Wooten", "made": 6, "attempts": 11},
                {"player": "Brandon Cassise", "made": 0, "attempts": 5},
                {"player": "Erik Kangas", "made": 0, "attempts": 3},
            ],
            "plays": [],
        }
        row, _ = analyze_game_record(sole_game)
        self.assertEqual(row["First_3Pt_Player"], "Calvin Wooten")
        self.assertEqual(row["First_3Pt_Period"], "")
        self.assertEqual(row["First_3Pt_Clock"], "")
        self.assertEqual(row["First_3Pt_Elapsed_Sec"], "")
        self.assertEqual(row["PBP_Available"], "False")

        # Multi-scorer box-score-only game must NOT guess a first 3PT player
        multi_game = dict(sole_game)
        multi_game["boxscore_player_3pt"] = [
            {"player": "Calvin Wooten", "made": 5, "attempts": 11},
            {"player": "Brandon Cassise", "made": 1, "attempts": 5},
        ]
        row_multi, _ = analyze_game_record(multi_game)
        self.assertEqual(row_multi["First_3Pt_Player"], "")

    def test_player_three_pt_attempt_rate_and_archive_roundtrip(self) -> None:
        from ou_bball.archive import _compact_game_record
        from ou_bball.pbp_analytics import compute_deep_analytics, enrich_3pt_plays, extract_oakland_player_2pa

        game = {
            "season": "2015-16",
            "game_date": "2016-01-23",
            "game_id": "9999",
            "location": "Away",
            "opponent": "Green Bay",
            "oakland_score": 111,
            "opponent_score": 95,
            "pbp_available": True,
            "oakland_roster": ["Max Hooper", "Kay Felder"],
            "plays": [
                {"period": 1, "clock": "19:00", "team": "OAK", "team_side": "oakland", "player": "Max Hooper", "shot_type": "3pt", "shot_result": "made", "score": {"OAK": 3, "GB": 0}},
                {"period": 1, "clock": "18:00", "team": "OAK", "team_side": "oakland", "player": "Max Hooper", "shot_type": "3pt", "shot_result": "missed", "score": {"OAK": 3, "GB": 0}},
                {"period": 1, "clock": "17:00", "team": "OAK", "team_side": "oakland", "player": "Kay Felder", "shot_type": "2pt", "shot_result": "made", "score": {"OAK": 5, "GB": 0}},
                {"period": 1, "clock": "16:30", "team": "OAK", "team_side": "oakland", "player": "Kay Felder", "shot_type": "2pt", "shot_result": "missed", "score": {"OAK": 5, "GB": 0}},
                {"period": 1, "clock": "16:00", "team": "OAK", "team_side": "oakland", "player": "Kay Felder", "shot_type": "3pt", "shot_result": "made", "score": {"OAK": 8, "GB": 0}},
            ],
        }
        compact = _compact_game_record(game)
        self.assertEqual(compact["player_2pa_totals"], {"Kay Felder": 2})
        self.assertEqual(extract_oakland_player_2pa(compact), {"Kay Felder": 2})

        key = ("2015-16", "2016-01-23", "9999")
        rows = [{
            "Season": "2015-16",
            "Game_Date": "2016-01-23",
            "Game_ID": "9999",
            "Location": "Away",
            "Opponent": "Green Bay",
            "Result": "W",
            "Oakland_Score": "111",
            "Opponent_Score": "95",
            "Oakland_3PM": "2",
            "Oakland_3PA": "3",
            "Opponent_3PM": "0",
            "Opponent_3PA": "0",
            "PBP_Available": "True",
        }]
        events = [
            {
                "period": ev["period"],
                "clock": ev["clock"],
                "side": ev["team_side"],
                "player": ev["player"],
                "made": ev["shot_result"] == "made",
                "assisted_by": ev.get("assisted_by"),
                "second_chance": ev.get("second_chance", False),
                "oak_score_before": ev.get("oak_score_before"),
                "opp_score_before": ev.get("opp_score_before"),
            }
            for ev in enrich_3pt_plays(compact)
        ]
        deep = compute_deep_analytics(
            rows,
            {key: events},
            player_2pa_map={key: extract_oakland_player_2pa(compact)},
        )
        by_p = {p["player"]: p for p in deep["playerCareer3pt"]}
        self.assertEqual(by_p["Max Hooper"]["fga"], 2)
        self.assertEqual(by_p["Max Hooper"]["threePtAttemptRate"], 100.0)
        self.assertEqual(by_p["Kay Felder"]["fga"], 3)
        self.assertEqual(by_p["Kay Felder"]["threePtAttemptRate"], 33.3)

    def test_ncaa_streak_extracts_first_3pt_time_from_espn_plays(self) -> None:
        from ou_bball.ncaa_streaks import _extract_first_3pt_from_espn_plays

        summary = {
            "plays": [
                {
                    "team": {"id": "2439"},
                    "period": {"number": 1},
                    "clock": {"displayValue": "18:40"},
                    "scoringPlay": False,
                    "scoreValue": 0,
                    "text": "Player A missed Three Point Jumper.",
                },
                {
                    "team": {"id": "265"},
                    "period": {"number": 1},
                    "clock": {"displayValue": "17:10"},
                    "scoringPlay": True,
                    "scoreValue": 3,
                    "text": "Opp Player made Three Point Jumper.",
                },
                {
                    "team": {"id": "2439"},
                    "period": {"number": 2},
                    "clock": {"displayValue": "11:25"},
                    "scoringPlay": True,
                    "scoreValue": 3,
                    "text": "Dedan Thomas Jr. made Three Point Jumper.",
                },
            ]
        }
        res = _extract_first_3pt_from_espn_plays("2439", summary)
        self.assertEqual(res["first3ptPeriod"], "2")
        self.assertEqual(res["first3ptClock"], "11:25")
        self.assertEqual(res["first3ptElapsedSec"], 1715)
        self.assertEqual(res["first3ptPlayer"], "Dedan Thomas Jr.")

        from ou_bball.ncaa_streaks import is_streak_close_call

        self.assertTrue(is_streak_close_call({"threePm": 6, "first3ptPeriod": "2", "first3ptElapsedSec": 1715}))
        self.assertTrue(is_streak_close_call({"threePm": 2, "first3ptPeriod": "1", "first3ptElapsedSec": 120}))
        self.assertFalse(is_streak_close_call({"threePm": 6, "first3ptPeriod": "1", "first3ptElapsedSec": 120}))
        self.assertFalse(is_streak_close_call({"threePm": 0, "first3ptPeriod": None, "first3ptElapsedSec": None}))

    def test_sidearm_parser_drops_leaked_ten_minute_period_3_quarters(self) -> None:
        html = """
        <html><body>
          <div id="period-1"><table class="play-by-play">
            <thead><tr><th>Time</th><th>OAK</th><th>Score</th><th></th><th>Score</th><th>NKU</th></tr></thead>
            <tbody>
              <tr><td>18:10</td><td>GOOD 3PTR by CUMBERLAND,JAEVIN</td><td>3</td><td>-</td><td>0</td><td></td></tr>
            </tbody>
          </table></div>
          <div id="period-3"><table class="play-by-play">
            <thead><tr><th>Time</th><th>OAK</th><th>Score</th><th></th><th>Score</th><th>NKU</th></tr></thead>
            <tbody>
              <tr><td>09:45</td><td>MISS JUMPER by 05</td><td>64</td><td>-</td><td>79</td><td></td></tr>
              <tr><td>00:49</td><td>GOOD 3PTR by 00</td><td>76</td><td>-</td><td>98</td><td></td></tr>
            </tbody>
          </table></div>
        </body></html>
        """
        parsed = parse_sidearm_game(html, location="Away", opponent_name="Northern Kentucky")
        self.assertIsNotNone(parsed)
        assert parsed is not None
        self.assertEqual(len(parsed.plays), 1)
        self.assertEqual(parsed.plays[0]["period"], 1)
        self.assertEqual(parsed.plays[0]["player"], "Jaevin Cumberland")

    def test_espn_plays_deduplicates_shifted_score_replays_but_keeps_free_throws(self) -> None:
        from ou_bball.espn_backfill import _parse_espn_plays

        raw_plays = [
            {
                "period": {"number": 1},
                "clock": {"displayValue": "14:07"},
                "team": {"id": "2473"},
                "homeScore": 12,
                "awayScore": 7,
                "shootingPlay": True,
                "scoringPlay": True,
                "scoreValue": 3,
                "text": "Erik Kangas made Three Point Jumper. Assisted by Johnathon Jones.",
            },
            {
                "period": {"number": 1},
                "clock": {"displayValue": "14:07"},
                "team": {"id": "2473"},
                "homeScore": 51,
                "awayScore": 32,
                "shootingPlay": True,
                "scoringPlay": True,
                "scoreValue": 3,
                "text": "Erik Kangas made Three Point Jumper. Assisted by Johnathon Jones.",
            },
            {
                "period": {"number": 1},
                "clock": {"displayValue": "10:00"},
                "team": {"id": "2473"},
                "homeScore": 15,
                "awayScore": 8,
                "shootingPlay": True,
                "scoringPlay": True,
                "scoreValue": 1,
                "text": "Erik Kangas made Free Throw.",
            },
            {
                "period": {"number": 1},
                "clock": {"displayValue": "10:00"},
                "team": {"id": "2473"},
                "homeScore": 15,
                "awayScore": 9,
                "shootingPlay": True,
                "scoringPlay": True,
                "scoreValue": 1,
                "text": "Erik Kangas made Free Throw.",
            },
        ]
        plays = _parse_espn_plays(raw_plays, oak_is_home=False, opp_label="KSU")
        threes = [p for p in plays if p["shot_type"] == "3pt"]
        fts = [p for p in plays if p["shot_type"] == "ft"]
        self.assertEqual(len(threes), 1)
        self.assertEqual(threes[0]["score"], {"OAK": 7, "KSU": 12})
        self.assertEqual(len(fts), 2)
        self.assertEqual(fts[0]["player"], "Erik Kangas")

    def test_player_data_completeness_flags_missing_box_and_pbp(self) -> None:
        from ou_bball.pbp_analytics import compute_deep_analytics

        rows = [
            {
                "Season": "2004-05",
                "Game_Date": "2004-11-20",
                "Game_ID": "espn_1",
                "Location": "Away",
                "Opponent": "Xavier",
                "Result": "L",
                "Oakland_Score": "58",
                "Opponent_Score": "69",
                "Oakland_3PM": "2",
                "Oakland_3PA": "10",
                "Opponent_3PM": "5",
                "Opponent_3PA": "15",
            },
            {
                "Season": "2014-15",
                "Game_Date": "2015-01-10",
                "Game_ID": "espn_2",
                "Location": "Away",
                "Opponent": "Detroit",
                "Result": "L",
                "Oakland_Score": "54",
                "Opponent_Score": "74",
                "Oakland_3PM": "3",
                "Oakland_3PA": "8",
                "Opponent_3PM": "7",
                "Opponent_3PA": "18",
            },
            {
                "Season": "2023-24",
                "Game_Date": "2024-03-21",
                "Game_ID": "1001",
                "Location": "Neutral",
                "Opponent": "Kentucky",
                "Result": "W",
                "Oakland_Score": "80",
                "Opponent_Score": "76",
                "Oakland_3PM": "10",
                "Oakland_3PA": "20",
                "Opponent_3PM": "9",
                "Opponent_3PA": "28",
            },
        ]
        events_map = {
            ("2004-05", "2004-11-20", "espn_1"): [],
            ("2014-15", "2015-01-10", "espn_2"): [],
            ("2023-24", "2024-03-21", "1001"): [
                {"period": 1, "clock": "18:00", "side": "oakland", "player": "Jack Gohlke", "made": True, "assisted_by": "Trey Townsend", "second_chance": False, "oak_score_before": 0, "opp_score_before": 0},
            ],
        }
        box_map = {
            ("2004-05", "2004-11-20", "espn_1"): [{"player": "Rawle Marshall", "made": 2, "attempts": 6}],
            ("2014-15", "2015-01-10", "espn_2"): [{"player": "Max Hooper", "made": 3, "attempts": 8}],
        }
        two_pa_map = {
            ("2004-05", "2004-11-20", "espn_1"): {"Rawle Marshall": 8},
            ("2014-15", "2015-01-10", "espn_2"): {"Max Hooper": 0},
            ("2023-24", "2024-03-21", "1001"): {"Jack Gohlke": 0, "Isaiah Brock": 5},
        }
        career_years = {
            "Rawle Marshall": {"yearsDisplay": "2002–05", "seasons": ["2002-03", "2003-04", "2004-05"]},
            "Max Hooper": {"yearsDisplay": "2014–16", "seasons": ["2014-15", "2015-16"]},
            "Jack Gohlke": {"yearsDisplay": "2023–24", "seasons": ["2023-24"]},
            "Evan Solomon": {"yearsDisplay": "2022–24", "seasons": ["2022-23", "2023-24"]},
        }
        official_counts = {"2004-05": 5, "2014-15": 1, "2023-24": 1}

        analytics = compute_deep_analytics(
            rows,
            events_map,
            boxscore_players_map=box_map,
            player_2pa_map=two_pa_map,
            player_career_years=career_years,
            official_season_game_counts=official_counts,
        )
        by_name = {p["player"]: p["dataCompleteness"] for p in analytics["playerCareer3pt"]}

        self.assertEqual(by_name["Rawle Marshall"]["status"], "missing_box_and_pbp")
        self.assertEqual(by_name["Rawle Marshall"]["missingPre2004Seasons"], ["2002-03", "2003-04"])
        self.assertEqual(by_name["Rawle Marshall"]["missingBoxScoreGames"], 4)
        self.assertEqual(by_name["Rawle Marshall"]["missingPbpGames"], 1)

        self.assertEqual(by_name["Max Hooper"]["status"], "missing_pbp")
        self.assertFalse(by_name["Max Hooper"]["missingBoxScore"])
        self.assertTrue(by_name["Max Hooper"]["missingPbp"])
        self.assertEqual(by_name["Max Hooper"]["missingPbpGames"], 1)

        self.assertEqual(by_name["Jack Gohlke"]["status"], "complete")
        self.assertFalse(by_name["Jack Gohlke"]["missingBoxScore"])
        self.assertFalse(by_name["Jack Gohlke"]["missingPbp"])

        by_player = {p["player"]: p for p in analytics["playerCareer3pt"]}
        self.assertIn("Isaiah Brock", by_player)
        self.assertEqual(by_player["Isaiah Brock"]["threePa"], 0)
        self.assertEqual(by_player["Isaiah Brock"]["fga"], 5)
        self.assertEqual(by_player["Isaiah Brock"]["threePtAttemptRate"], 0.0)
        self.assertEqual(by_player["Isaiah Brock"]["seasons"], ["2023-24"])
        self.assertIn("Evan Solomon", by_player)
        self.assertEqual(by_player["Evan Solomon"]["threePa"], 0)
        self.assertEqual(by_player["Evan Solomon"]["fga"], 0)
        self.assertIsNone(by_player["Evan Solomon"]["threePtAttemptRate"])
        self.assertEqual(by_player["Evan Solomon"]["seasons"], ["2022-23", "2023-24"])

    def test_specialty_vault_4pt_plays_buzzers_and_5min_bursts(self) -> None:
        from ou_bball.pbp_analytics import compute_deep_analytics, enrich_3pt_plays

        game = {
            "season": "2017-18",
            "game_date": "2017-12-16",
            "game_id": "9999",
            "location": "Home",
            "opponent": "Michigan State",
            "oakland_score": 73,
            "opponent_score": 86,
            "plays": [
                {"period": 2, "clock": "16:56", "team_side": "oakland", "player": "Martez Walker", "event_type": "shot", "shot_type": "3pt", "shot_result": "made", "score": {"OAK": 43, "MSU": 50}},
                {"period": 2, "clock": "16:56", "team_side": "oakland", "player": "Kendrick Nunn", "event_type": "assist", "shot_type": None, "shot_result": None, "event_detail": "ASSIST by NUNN,Kendrick"},
                {"period": 2, "clock": "16:55", "team_side": "oakland", "player": "Martez Walker", "event_type": "shot", "shot_type": "ft", "shot_result": "made", "event_detail": "GOOD! FT SHOT by WALKER,Martez"},
                {"period": 2, "clock": "15:30", "team_side": "oakland", "player": "Martez Walker", "event_type": "shot", "shot_type": "3pt", "shot_result": "made", "score": {"OAK": 47, "MSU": 52}},
                {"period": 2, "clock": "14:40", "team_side": "oakland", "player": "Martez Walker", "event_type": "shot", "shot_type": "3pt", "shot_result": "made", "score": {"OAK": 50, "MSU": 52}},
                {"period": 2, "clock": "14:00", "team_side": "oakland", "player": "Martez Walker", "event_type": "shot", "shot_type": "3pt", "shot_result": "made", "score": {"OAK": 53, "MSU": 52}},
                {"period": 2, "clock": "00:01", "team_side": "oakland", "player": "Kendrick Nunn", "event_type": "shot", "shot_type": "3pt", "shot_result": "made", "score": {"OAK": 73, "MSU": 72}},
            ],
        }
        enriched = enrich_3pt_plays(game)
        self.assertTrue(enriched[0].get("four_point_play"))
        self.assertFalse(enriched[1].get("four_point_play", False))
        # Preserved on second pass (archive roundtrip)
        re_enriched = enrich_3pt_plays({**game, "plays": enriched})
        self.assertTrue(re_enriched[0].get("four_point_play"))

        rows = [
            {
                "Season": "2017-18",
                "Game_Date": "2017-12-16",
                "Game_ID": "9999",
                "Location": "Home",
                "Opponent": "Michigan State",
                "Result": "L",
                "Oakland_Score": "73",
                "Opponent_Score": "86",
                "Oakland_3PM": "5",
                "Oakland_3PA": "5",
                "Opponent_3PM": "5",
                "Opponent_3PA": "10",
            }
        ]
        ev_map = {
            ("2017-18", "2017-12-16", "9999"): [
                {
                    "period": p["period"],
                    "clock": p["clock"],
                    "side": p["team_side"],
                    "player": p["player"],
                    "made": p["shot_result"] == "made",
                    "assisted_by": p.get("assisted_by"),
                    "second_chance": bool(p.get("second_chance")),
                    "four_point_play": bool(p.get("four_point_play")),
                    "oak_score_before": p.get("oak_score_before"),
                    "opp_score_before": p.get("opp_score_before"),
                }
                for p in re_enriched
            ]
        }
        analytics = compute_deep_analytics(rows, ev_map)
        vault = analytics["specialtyVault"]
        self.assertEqual(vault["counts"]["fourPointPlays"], 1)
        self.assertEqual(vault["fourPointPlays"][0]["player"], "Martez Walker")
        self.assertEqual(vault["fourPointPlays"][0]["assistedBy"], "Kendrick Nunn")
        self.assertEqual(vault["counts"]["buzzerBeaters"], 1)
        self.assertEqual(vault["buzzerBeaters"][0]["player"], "Kendrick Nunn")
        self.assertEqual(vault["counts"]["playerBursts4Plus"], 1)
        self.assertEqual(vault["playerBursts"][0]["player"], "Martez Walker")
        self.assertEqual(vault["playerBursts"][0]["count"], 4)

    def test_manual_boxscores_loader_and_merge(self) -> None:
        from ou_bball.manual_boxscores import load_manual_boxscore_games

        manual_path = os.path.join(REPO_ROOT, "data", "manual_boxscores.json")
        games = load_manual_boxscore_games(manual_path)
        self.assertGreaterEqual(len(games), 1)
        osu = next(g for g in games if g["game_date"] == "1998-11-13")
        self.assertEqual(osu["opponent"], "Ohio State")
        self.assertEqual(osu["boxscore_3pt"]["oakland_3pm"], 11)
        self.assertEqual(osu["boxscore_3pt"]["oakland_3pa"], 26)
        self.assertEqual(osu["boxscore_url"], "https://www.newspapers.com/article/the-pantagraph/212159513/")
        self.assertEqual(osu["player_2pa_totals"]["Mychal Covington"], 8)
        self.assertEqual(osu["player_2pa_totals"]["Ryan Hiller"], 2)

    def test_missing_boxscores_helper_urls_and_exclusions(self) -> None:
        from ou_bball.missing_helper import (
            add_days_iso,
            build_newspapers_search_url,
            collect_missing_boxscore_games,
            render_missing_boxscores_helper_html,
        )

        # Next-day math including year rollover
        self.assertEqual(add_days_iso("1998-11-13", 1), "1998-11-14")
        self.assertEqual(add_days_iso("1999-12-31", 1), "2000-01-01")
        self.assertIsNone(add_days_iso("", 1))

        # Default Newspapers.com URL includes school names, boxscore, and day after game
        url = build_newspapers_search_url("Marquette", "2004-11-27")
        self.assertIn("https://www.newspapers.com/search/results/?", url)
        self.assertIn("keyword=Oakland+Marquette+boxscore", url)
        self.assertIn("date=2004-11-28", url)

        # Range URL (+1 to +2 days) uses date-start and date-end
        range_url = build_newspapers_search_url(
            "Ohio State",
            "1998-11-13",
            day_offset_start=1,
            day_offset_end=2,
        )
        self.assertIn("date-start=1998-11-14", range_url)
        self.assertIn("date-end=1998-11-15", range_url)

        # Collection includes ALL Oakland games (modern PBP, covered manual box scores,
        # partial no-3PA games, and missing historical Record Book games) with accurate status flags
        payload = collect_missing_boxscore_games(
            csv_path=os.path.join(REPO_ROOT, "oakland_complete_3pt_stats.csv"),
            recordbook_path=os.path.join(REPO_ROOT, "data", "historical_recordbook_seasons.json"),
            manual_boxscores_path=os.path.join(REPO_ROOT, "data", "manual_boxscores.json"),
        )
        self.assertEqual(payload["counts"]["modern_gap"], 0)
        by_date = {g["gameDate"]: g for g in payload["games"] if g["gameDate"]}
        # Missing 1999-00 games are still flagged as missing
        self.assertEqual(by_date["1999-11-27"]["status"], "missing")
        self.assertEqual(by_date["2000-01-15"]["status"], "missing")
        # Covered manual box scores are included with covered status + 3PT display
        self.assertEqual(by_date["1998-11-15"]["status"], "boxscore")
        self.assertEqual(by_date["1998-11-13"]["status"], "boxscore")
        self.assertEqual(by_date["2004-11-27"]["status"], "pbp")
        self.assertTrue(by_date["2004-11-27"]["hasBoxscore"])
        # Partial condensed box scores (missing 3PA) are flagged as partial_3pa
        self.assertEqual(by_date["1998-01-24"]["status"], "partial_3pa")
        # Modern PBP games are included with pbp status
        self.assertGreater(payload["statusCounts"]["pbp"], 700)
        self.assertEqual(
            payload["statusCounts"]["all"],
            payload["statusCounts"]["covered"] + payload["statusCounts"]["missing"],
        )

        html_out = render_missing_boxscores_helper_html(payload)
        self.assertIn("Newspapers.com Box Score Helper (All Games)", html_out)
        self.assertIn('content="noindex, nofollow"', html_out)
        self.assertIn("https://www.newspapers.com/search/results/?", html_out)

    def test_game_highlights_inject_video_verified_buzzer_and_clutch_shot(self) -> None:
        import json
        from ou_bball.pbp_analytics import compute_deep_analytics

        hl_path = os.path.join(REPO_ROOT, "data", "game_highlights.json")
        with open(hl_path, "r", encoding="utf-8") as f:
            hl_raw = json.load(f)
        hl_map = {h["gameDate"]: h for h in hl_raw["highlights"]}
        self.assertIn("2005-03-08", hl_map)
        self.assertEqual(hl_map["2005-03-08"]["youtubeId"], "6q2dc2UixlI")

        key = ("2004-05", "2005-03-08", "espn_250670198")
        rows = [
            {
                "Season": "2004-05",
                "Game_Date": "2005-03-08",
                "Game_ID": "espn_250670198",
                "Location": "Away",
                "Opponent": "Oral Roberts",
                "Result": "W",
                "Oakland_Score": "61",
                "Opponent_Score": "60",
                "Oakland_3PM": "5",
                "Oakland_3PA": "11",
                "Opponent_3PM": "7",
                "Opponent_3PA": "19",
                "PBP_Available": "False",
            }
        ]
        deep = compute_deep_analytics(
            rows,
            {},
            boxscore_players_map={key: [{"player": "Pierre Dukes", "made": 2, "attempts": 3}]},
            game_highlights=hl_map,
        )
        buzzers = deep["specialtyVault"]["buzzerBeaters"]
        self.assertEqual(len(buzzers), 1)
        self.assertEqual(buzzers[0]["player"], "Pierre Dukes")
        self.assertTrue(buzzers[0]["verifiedViaVideo"])
        self.assertEqual(buzzers[0]["exactClock"], "1.3s")

        clutch_shots = deep["clutch"]["notableClutchShots"]
        self.assertEqual(len(clutch_shots), 1)
        self.assertEqual(clutch_shots[0]["player"], "Pierre Dukes")
        self.assertEqual(clutch_shots[0]["scoreAfter"], "61–60")

        dukes = next(p for p in deep["playerCareer3pt"] if p["player"] == "Pierre Dukes")
        self.assertEqual(dukes["clutch3pm"], 1)

    def test_scoring_only_pbp_suppresses_fake_streaks_and_uses_boxscore_attempts(self) -> None:
        from ou_bball.analyzer import analyze_game_record
        from ou_bball.pbp_analytics import compute_deep_analytics

        key = ("2006-07", "2006-11-10", "legacy_ou0701")
        game = {
            "season": "2006-07",
            "game_date": "2006-11-10",
            "game_id": "legacy_ou0701",
            "location": "Home",
            "opponent": "Defiance",
            "result": "W",
            "oakland_score": 81,
            "opponent_score": 45,
            "pbp_available": True,
            "pbp_scoring_only": True,
            "oakland_roster": ["Erik Kangas", "Johnathon Jones"],
            "boxscore_3pt": {"oakland_3pm": 4, "oakland_3pa": 12, "opponent_3pm": 2, "opponent_3pa": 10},
            "boxscore_player_3pt": [
                {"player": "Erik Kangas", "made": 3, "attempts": 8},
                {"player": "Johnathon Jones", "made": 1, "attempts": 4},
            ],
            "player_2pa_totals": {"Erik Kangas": 4, "Johnathon Jones": 6},
            "plays": [
                {"period": 1, "clock": "14:25", "team": "OAK", "team_side": "oakland", "player": "Erik Kangas", "shot_type": "3pt", "shot_result": "made", "score": {"OAK": 11, "DEF": 4}},
                {"period": 1, "clock": "05:47", "team": "OAK", "team_side": "oakland", "player": "Johnathon Jones", "shot_type": "3pt", "shot_result": "made", "score": {"OAK": 29, "DEF": 10}},
                {"period": 1, "clock": "05:02", "team": "OAK", "team_side": "oakland", "player": "Erik Kangas", "shot_type": "3pt", "shot_result": "made", "score": {"OAK": 32, "DEF": 10}},
                {"period": 2, "clock": "11:10", "team": "OAK", "team_side": "oakland", "player": "Erik Kangas", "shot_type": "3pt", "shot_result": "made", "score": {"OAK": 55, "DEF": 25}},
            ],
        }
        row, mismatch = analyze_game_record(game)
        self.assertIsNone(mismatch)
        # First 3PT clock is preserved, but bogus +4/-0 consecutive runs are cleared
        self.assertEqual(row["First_3Pt_Player"], "Erik Kangas")
        self.assertEqual(row["First_3Pt_Clock"], "14:25")
        self.assertEqual(row["Max_Consecutive_3PM"], "")
        self.assertEqual(row["Max_Consecutive_3PMiss"], "")

        events = [
            {"period": p["period"], "clock": p["clock"], "side": "oakland", "player": p["player"], "made": True}
            for p in game["plays"]
        ]
        deep = compute_deep_analytics(
            [row],
            {key: events},
            boxscore_players_map={key: game["boxscore_player_3pt"]},
            player_2pa_map={key: game["player_2pa_totals"]},
            scoring_only_keys={key},
        )
        # Shot context excludes scoring-only games so 3P% isn't inflated to 100%
        self.assertEqual(deep["shotContext"]["total3pa"], 0)
        # Career player stats use true box-score attempts (3-8 and 1-4), not 3-3 and 1-1!
        by_p = {p["player"]: p for p in deep["playerCareer3pt"]}
        self.assertEqual(by_p["Erik Kangas"]["threePm"], 3)
        self.assertEqual(by_p["Erik Kangas"]["threePa"], 8)
        self.assertEqual(by_p["Erik Kangas"]["fga"], 12)
        self.assertEqual(by_p["Johnathon Jones"]["threePa"], 4)

    def test_shot_coordinates_classification_extraction_and_analytics(self) -> None:
        from ou_bball.shot_coords import (
            classify_court_zone,
            compute_shot_chart_analytics,
            compute_shot_distance_ft,
            extract_oakland_3pt_coords_from_summary,
        )

        # 5-zone classification checks
        self.assertEqual(classify_court_zone(2.0, 1.0), "left_corner")
        self.assertEqual(classify_court_zone(48.0, 2.0), "right_corner")
        self.assertEqual(classify_court_zone(7.0, 18.0), "left_wing")
        self.assertEqual(classify_court_zone(43.0, 18.0), "right_wing")
        self.assertEqual(classify_court_zone(25.0, 24.0), "top")
        self.assertEqual(classify_court_zone(21.0, 29.0), "top")

        # Distance helper prefers sensible printed footage and rejects typos
        self.assertEqual(compute_shot_distance_ft(25.0, 28.0, "Nassim Mashhour made 28-foot Three Point Jumper."), 28)
        self.assertEqual(compute_shot_distance_ft(25.0, 24.0, "Player made 99-foot Three Point Jumper."), 24)

        # Rejects degenerate placeholder (25, 0) games
        degenerate_summary = {
            "plays": [
                {"team": {"id": "2473"}, "text": "Brody Robinson made Three Point Jumper.", "scoringPlay": True, "coordinate": {"x": 25, "y": 0}, "period": {"number": 1}, "clock": {"displayValue": "18:00"}},
                {"team": {"id": "2473"}, "text": "Brody Robinson missed Three Point Jumper.", "scoringPlay": False, "coordinate": {"x": 25, "y": 0}, "period": {"number": 1}, "clock": {"displayValue": "17:00"}},
            ]
        }
        self.assertIsNone(extract_oakland_3pt_coords_from_summary(degenerate_summary, season="2024-25"))

        # Extracts valid Oakland 3PT coordinates + normalizes Brett White II -> Brett White
        valid_summary = {
            "boxscore": {
                "players": [
                    {
                        "team": {"id": "2473"},
                        "statistics": [
                            {
                                "athletes": [
                                    {"athlete": {"id": "101", "displayName": "Nassim Mashhour"}},
                                    {"athlete": {"id": "102", "displayName": "Brett White II"}},
                                ]
                            }
                        ],
                    }
                ]
            },
            "plays": [
                {"team": {"id": "2473"}, "text": "Nassim Mashhour made 32-foot Three Point Jumper.", "scoringPlay": True, "coordinate": {"x": 43, "y": 27}, "period": {"number": 1}, "clock": {"displayValue": "5:04"}, "participants": [{"athlete": {"id": "101"}}]},
                {"team": {"id": "2473"}, "text": "Brett White II missed Three Point Jumper.", "scoringPlay": False, "coordinate": {"x": 2, "y": 1}, "period": {"number": 1}, "clock": {"displayValue": "4:00"}, "participants": [{"athlete": {"id": "102"}}]},
                {"team": {"id": "2473"}, "text": "Nassim Mashhour made Three Point Jumper.", "scoringPlay": True, "coordinate": {"x": 25, "y": 24}, "period": {"number": 2}, "clock": {"displayValue": "10:12"}, "participants": [{"athlete": {"id": "101"}}]},
                {"team": {"id": "9999"}, "text": "Opponent made Three Point Jumper.", "scoringPlay": True, "coordinate": {"x": 48, "y": 2}, "period": {"number": 2}, "clock": {"displayValue": "9:50"}},
            ],
        }
        shots = extract_oakland_3pt_coords_from_summary(valid_summary, season="2026-27")
        self.assertIsNotNone(shots)
        self.assertEqual(len(shots), 3)
        self.assertEqual(shots[0]["player"], "Nassim Mashhour")
        self.assertEqual(shots[0]["distFt"], 32)
        self.assertEqual(shots[0]["zone"], "right_wing")
        self.assertEqual(shots[1]["player"], "Brett White")
        self.assertEqual(shots[1]["zone"], "left_corner")

        # Analytics aggregation attaches shotChartEvents and builds 5-zone + deepestMakes
        games = [
            {
                "season": "2026-27",
                "gameDate": "2026-11-02",
                "gameId": "13433",
                "opponent": "Michigan",
                "result": "L",
                "oaklandScore": 68,
                "opponentScore": 84,
            }
        ]
        analytics = compute_shot_chart_analytics(games, {"games": {"2026-11-02": {"shots": shots}}})
        self.assertEqual(len(games[0]["shotChartEvents"]), 3)
        self.assertEqual(analytics["gamesCovered"], 1)
        self.assertEqual(analytics["totalShots"], 3)
        self.assertEqual(analytics["totalMakes"], 2)
        self.assertEqual(len(analytics["zones"]), 5)
        self.assertEqual(analytics["deepestMakes"][0]["distFt"], 32)
        self.assertEqual(analytics["deepestMakes"][0]["score"], "84–68")


if __name__ == "__main__":
    unittest.main()
