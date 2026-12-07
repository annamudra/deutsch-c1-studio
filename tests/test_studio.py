#!/usr/bin/env python3
"""Automated unit and API integration tests for Deutsch C1 Studio.

All tests run against isolated temporary copies of core/ and modules/ so
the user's real study progress and cards are never modified.
"""

from __future__ import annotations

import datetime as dt
import json
import shutil
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import server


class PersistenceTests(unittest.TestCase):
    """Verify atomic JSON writes, rolling backups, and corruption recovery."""

    def test_atomic_write_creates_backup_and_recovers_corrupted_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "profile.json"
            server.write_json(target, {"xp": 100, "name": "Hanna"})
            server.write_json(target, {"xp": 250, "name": "Hanna"})

            bak = server.backup_path_for(target)
            self.assertTrue(bak.exists(), "Rolling backup should be created on overwrite")
            self.assertEqual(json.loads(bak.read_text(encoding="utf-8"))["xp"], 100)

            # Simulate an interrupted/corrupted primary file
            target.write_text("{corrupted json", encoding="utf-8")
            recovered = server.read_json(target)
            self.assertEqual(recovered["xp"], 100)
            # Primary file should also be repaired on disk
            self.assertEqual(json.loads(target.read_text(encoding="utf-8"))["xp"], 100)

            # No leftover .tmp files should remain
            leftovers = list(Path(tmp).glob("*.tmp"))
            self.assertEqual(leftovers, [])

    def test_ensure_user_files_creates_from_defaults_without_overwriting(self) -> None:
        orig_core = server.CORE_DIR
        with tempfile.TemporaryDirectory() as tmp:
            core = Path(tmp) / "core"
            shutil.copytree(server.ROOT_DIR / "core" / "defaults", core / "defaults")
            server.write_json(core / "progress.json", {"active_module": "dtb_c1_beruf"})
            server.CORE_DIR = core
            try:
                server.ensure_user_files()
            finally:
                server.CORE_DIR = orig_core
            profile = json.loads((core / "profile.json").read_text(encoding="utf-8"))
            self.assertEqual(profile["xp"], 0, "Profile must start from a clean template")
            self.assertEqual(
                json.loads((core / "essays.json").read_text(encoding="utf-8")), {"entries": []}
            )
            progress = json.loads((core / "progress.json").read_text(encoding="utf-8"))
            self.assertEqual(progress["active_module"], "dtb_c1_beruf", "Existing data must stay")

    def test_personal_files_are_git_ignored(self) -> None:
        ignore = (server.ROOT_DIR / ".gitignore").read_text(encoding="utf-8")
        for name in server.USER_DATA_FILES:
            self.assertIn(f"core/{name}", ignore)


class LogicUnitTests(unittest.TestCase):
    """Verify pure gamification and Gemini JSON import helpers."""

    def test_compute_level_boundaries(self) -> None:
        levels = server.read_json(server.ROOT_DIR / "core" / "gamification.json")["levels"]
        lvl1 = server.compute_level(0, levels)
        self.assertEqual(lvl1["current"]["level"], 1)
        self.assertEqual(lvl1["next"]["level"], 2)

        lvl_10 = server.compute_level(2700, levels)
        self.assertEqual(lvl_10["current"]["level"], 10)
        self.assertEqual(lvl_10["next"]["level"], 11)

        lvl_max = server.compute_level(5000, levels)
        self.assertEqual(lvl_max["current"]["level"], 14)
        self.assertEqual(lvl_max["next"]["level"], 15)

    def test_compute_streak(self) -> None:
        today = dt.date(2026, 12, 10)
        self.assertEqual(server.compute_streak({}, today), 0)

        # Active yesterday & day before (streak still alive today)
        activity = {
            "2026-12-09": {"xp": 60},
            "2026-12-08": {"xp": 45},
            "2026-12-06": {"xp": 80},
        }
        self.assertEqual(server.compute_streak(activity, today), 2)

        # Active today too -> 3-day streak
        activity["2026-12-10"] = {"xp": 30}
        self.assertEqual(server.compute_streak(activity, today), 3)

    def test_extract_and_prepare_gemini_import(self) -> None:
        raw_gemini = """Ось твої картки:
```json
[
  {
    "sentence_cloze": "{{In Anbetracht}} der Lage müssen wir handeln.",
    "answer": "In Anbetracht",
    "category": "Konnektoren",
    "translation_uk": "З огляду на ситуацію ми маємо діяти."
  },
  {
    "sentence_cloze": "Das Projekt hat {{Anklang gefunden}}.",
    "category": "Nomen-Verb-Verbindung",
    "translation_uk": "Проєкт знайшов відгук."
  },
  {
    "sentence_cloze": "Wir ziehen diese Option in Betracht.",
    "answer": "in Betracht",
    "category": "Nomen-Verb-Verbindung"
  },
  {
    "sentence_cloze": "Неповна картка без відповіді"
  }
]
```
Готово!"""
        items = server.extract_json_cards(raw_gemini)
        existing = [
            {
                "id": "c1-020",
                "sentence_cloze": "{{In Anbetracht}} der Lage müssen wir handeln.",
            }
        ]
        added, dupes, invalid = server.prepare_cards_import(
            items, existing, default_module="goethe_c1", today_str="2026-12-02"
        )
        self.assertEqual(len(added), 2)
        self.assertEqual(dupes, 1)
        self.assertEqual(invalid, 1)
        self.assertEqual(added[0]["id"], "c1-021")
        self.assertEqual(added[0]["answer"], "Anklang gefunden")
        self.assertEqual(added[1]["id"], "c1-022")
        self.assertIn("{{in Betracht}}", added[1]["sentence_cloze"])
        self.assertEqual(added[1]["module"], "goethe_c1")


class ApiIntegrationTests(unittest.TestCase):
    """End-to-end HTTP API tests against an isolated temporary workspace."""

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        tmp_root = Path(self._tmp.name)
        shutil.copytree(server.ROOT_DIR / "core", tmp_root / "core")
        shutil.copytree(server.ROOT_DIR / "modules", tmp_root / "modules")

        self._orig_core = server.CORE_DIR
        self._orig_modules = server.MODULES_DIR
        server.CORE_DIR = tmp_root / "core"
        server.MODULES_DIR = tmp_root / "modules"

        # Start from clean templates (core/defaults/) so tests never depend on live progress
        for name in server.USER_DATA_FILES:
            (server.CORE_DIR / name).unlink(missing_ok=True)
        server.ensure_user_files()
        tmp_profile = server.read_json(server.CORE_DIR / "profile.json")
        tmp_profile.pop("last_level_check", None)
        tmp_profile.pop("level_history", None)
        tmp_profile.pop("b2_audit", None)
        tmp_profile.pop("completed_readings", None)
        server.write_json(server.CORE_DIR / "profile.json", tmp_profile)

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.StudioHandler)
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()
        server.CORE_DIR = self._orig_core
        server.MODULES_DIR = self._orig_modules
        self._tmp.cleanup()

    def _get(self, path: str) -> dict:
        with urllib.request.urlopen(f"http://127.0.0.1:{self.port}{path}") as res:
            return json.loads(res.read().decode("utf-8"))

    def _post(self, path: str, payload: dict) -> tuple[int, dict]:
        data = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(
            f"http://127.0.0.1:{self.port}{path}",
            data=data,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req) as res:
                return res.status, json.loads(res.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            return err.code, json.loads(err.read().decode("utf-8"))

    def test_state_and_seeded_content(self) -> None:
        state = self._get("/api/state")
        self.assertGreaterEqual(len(state["srs"]["cards"]), 20)
        self.assertEqual(len(state["modules"]), 2)
        for mod in state["modules"]:
            self.assertGreaterEqual(len(mod.get("sample_tasks", [])), 5)

    def test_session_complete_prevents_same_day_duplicate(self) -> None:
        status1, state1 = self._post("/api/session/complete", {"pillar_id": "input"})
        self.assertEqual(status1, 200)
        xp_after_first = state1["profile"]["xp"]
        self.assertGreaterEqual(xp_after_first, 30)

        status2, state2 = self._post("/api/session/complete", {"pillar_id": "input"})
        self.assertEqual(status2, 200)
        self.assertEqual(state2["profile"]["xp"], xp_after_first)

    def test_srs_review_and_add_and_import(self) -> None:
        initial_count = len(self._get("/api/state")["srs"]["cards"])
        status, state = self._post(
            "/api/srs/review", {"card_id": "c1-001", "quality": "easy"}
        )
        self.assertEqual(status, 200)
        c1 = next(c for c in state["srs"]["cards"] if c["id"] == "c1-001")
        self.assertGreaterEqual(c1["interval_days"], 3)

        status, state = self._post(
            "/api/srs/add",
            {
                "module": "goethe_c1",
                "category": "Konnektoren",
                "sentence_cloze": "{{Ungeachtet}} der Risiken startete das Pilotprojekt.",
                "answer": "Ungeachtet",
                "translation_uk": "Попри ризики пілотний проєкт стартував.",
                "note": "Genitiv",
            },
        )
        self.assertEqual(status, 200)
        self.assertEqual(len(state["srs"]["cards"]), initial_count + 1)
        self.assertIn("card_creator", state["profile"]["unlocked_achievements"])
        self.assertIn("book_c1", state["profile"]["unlocked_gear"])

        # Import via raw_text: 1 duplicate + 1 brand new card
        raw_text = """```json
[
  {
    "sentence_cloze": "{{Ungeachtet}} der Risiken startete das Pilotprojekt.",
    "answer": "Ungeachtet"
  },
  {
    "sentence_cloze": "Diese Lösung hat sich {{als tragfähig erwiesen}}.",
    "answer": "als tragfähig erwiesen",
    "category": "Argumentation",
    "translation_uk": "Це рішення виявилося життєздатним."
  }
]
```"""
        status, imp = self._post(
            "/api/srs/import",
            {"raw_text": raw_text, "default_module": "dtb_c1_beruf"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(imp["import_summary"]["added"], 1)
        self.assertEqual(imp["import_summary"]["skipped_duplicates"], 1)
        self.assertEqual(imp["import_summary"]["xp_earned"], 15)
        self.assertEqual(len(imp["srs"]["cards"]), initial_count + 2)

    def test_skill_boss_and_module_switch(self) -> None:
        status, state = self._post("/api/skill/complete", {"skill_id": "goethe_boss"})
        self.assertEqual(status, 200)
        self.assertIn("badge_goethe", state["profile"]["unlocked_gear"])
        xp_once = state["profile"]["xp"]

        # Completing the same skill again must not double XP
        status2, state2 = self._post("/api/skill/complete", {"skill_id": "goethe_boss"})
        self.assertEqual(status2, 200)
        self.assertEqual(state2["profile"]["xp"], xp_once)

        # Valid vs invalid module switch
        status_ok, switched = self._post(
            "/api/module/switch", {"module_id": "dtb_c1_beruf"}
        )
        self.assertEqual(status_ok, 200)
        self.assertEqual(switched["progress"]["active_module"], "dtb_c1_beruf")

        status_bad, err = self._post("/api/module/switch", {"module_id": "unknown"})
        self.assertEqual(status_bad, 400)
        self.assertIn("error", err)

    def test_level_test_submit_and_xp_cap(self) -> None:
        state = self._get("/api/state")
        questions = state["level_test"]["questions"]
        self.assertGreaterEqual(len(questions), 14)

        all_correct = {q["id"]: q["correct_index"] for q in questions}
        status, res = self._post("/api/level-test/submit", {"answers": all_correct})
        self.assertEqual(status, 200)
        self.assertEqual(res["level_test_result"]["cefr_code"], "C1")
        self.assertEqual(res["level_test_result"]["score_pct"], 100)
        self.assertEqual(res["level_test_result"]["xp_earned"], 50)
        self.assertEqual(res["profile"]["last_level_check"]["cefr_code"], "C1")

        # Retaking on the same day should update assessment without awarding duplicate XP
        partial = {q["id"]: 3 if q["correct_index"] != 3 else 0 for q in questions[:7]}
        status2, res2 = self._post("/api/level-test/submit", {"answers": partial})
        self.assertEqual(status2, 200)
        self.assertEqual(res2["level_test_result"]["xp_earned"], 0)
        self.assertEqual(res2["profile"]["xp"], res["profile"]["xp"])
        self.assertEqual(len(res2["profile"]["level_history"]), 2)

    def test_b2_audit_gap_detection_and_partial_retest(self) -> None:
        state = self._get("/api/state")
        topics = state["b2_audit"]["topics"]
        self.assertEqual(len(topics), 6)

        # Make topic 0 fail 1 question, all other topics 100%
        answers = {}
        for t_idx, t in enumerate(topics):
            for q_idx, q in enumerate(t["questions"]):
                if t_idx == 0 and q_idx == 0:
                    answers[q["id"]] = (q["correct_index"] + 1) % 4
                else:
                    answers[q["id"]] = q["correct_index"]

        status, res = self._post("/api/b2-audit/submit", {"answers": answers})
        self.assertEqual(status, 200)
        audit = res["b2_audit_result"]
        self.assertEqual(audit["gaps"], [topics[0]["id"]])
        self.assertEqual(audit["xp_earned"], 50)

        # Re-test only the gap topic with 100% correct -> gap should close, no extra XP same day
        gap_answers = {q["id"]: q["correct_index"] for q in topics[0]["questions"]}
        status2, res2 = self._post(
            "/api/b2-audit/submit",
            {"answers": gap_answers, "topic_ids": [topics[0]["id"]]},
        )
        self.assertEqual(status2, 200)
        audit2 = res2["b2_audit_result"]
        self.assertEqual(audit2["gaps"], [])
        self.assertEqual(audit2["overall_pct"], 100)
        self.assertEqual(audit2["xp_earned"], 0)

    def test_b2_audit_ai_topics_submit(self) -> None:
        status, res = self._post(
            "/api/b2-audit/submit",
            {
                "ai_topics": [
                    {"id": "b2_passiv", "title": "Passiv & Alternativen", "correct": 2, "total": 2},
                    {"id": "b2_konjunktiv2", "title": "Konjunktiv II", "correct": 1, "total": 2},
                ]
            },
        )
        self.assertEqual(status, 200)
        audit = res["b2_audit_result"]
        self.assertEqual(audit["source"], "ai")
        self.assertEqual(audit["correct"], 3)
        self.assertEqual(audit["total"], 4)
        self.assertEqual(audit["overall_pct"], 75)
        self.assertEqual(audit["gaps"], ["b2_konjunktiv2"])
        self.assertGreater(audit["xp_earned"], 0)

    def test_quest_complete_awards_xp(self) -> None:
        status, res = self._post(
            "/api/quest/complete",
            {"quest_id": "quest-interview", "final_trust": 90},
        )
        self.assertEqual(status, 200)
        self.assertEqual(res["quest_xp_earned"], 55)
        self.assertIn("quest-interview", res["profile"]["completed_quests"])
        self.assertEqual(res["profile"]["skill_xp"]["sprechen"], 55)

        # Repeated completion of the same quest does not double-award XP
        status2, res2 = self._post(
            "/api/quest/complete",
            {"quest_id": "quest-interview", "final_trust": 90},
        )
        self.assertEqual(status2, 200)
        self.assertEqual(res2["quest_xp_earned"], 0)

        # AI-generated quest IDs are accepted
        status_ai, res_ai = self._post(
            "/api/quest/complete",
            {"quest_id": "ai-quest-999", "final_trust": 60},
        )
        self.assertEqual(status_ai, 200)
        self.assertEqual(res_ai["quest_xp_earned"], 45)

        # Unknown quest_id returns 400
        status_bad, _ = self._post(
            "/api/quest/complete",
            {"quest_id": "unknown-quest", "final_trust": 80},
        )
        self.assertEqual(status_bad, 400)

    def test_game_complete_awards_xp(self) -> None:
        status_b, res_b = self._post(
            "/api/game/complete",
            {"game_type": "blitz", "score": 16, "max_score": 25},
        )
        self.assertEqual(status_b, 200)
        self.assertEqual(res_b["game_xp_earned"], 24)
        self.assertEqual(res_b["profile"]["game_stats"]["blitz_best"], 16)

        status_u, res_u = self._post(
            "/api/game/complete",
            {"game_type": "style_upgrade", "score": 5, "max_score": 5},
        )
        self.assertEqual(status_u, 200)
        self.assertEqual(res_u["game_xp_earned"], 40)
        self.assertEqual(res_u["profile"]["game_stats"]["games_played"], 2)

        for arcade_type in ("swipe", "bomb", "runner", "snake"):
            st_a, res_a = self._post(
                "/api/game/complete",
                {"game_type": arcade_type, "score": 4, "max_score": 10},
            )
            self.assertEqual(st_a, 200)
            self.assertGreater(res_a["game_xp_earned"], 0)

        status_bad, _ = self._post(
            "/api/game/complete",
            {"game_type": "unknown_game", "score": 5, "max_score": 5},
        )
        self.assertEqual(status_bad, 400)

    def test_subset_question_ids_and_reset_tests(self) -> None:
        state = self._get("/api/state")
        lt_subset = state["level_test"]["questions"][:14]
        lt_answers = {q["id"]: q["correct_index"] for q in lt_subset}
        status, res = self._post(
            "/api/level-test/submit",
            {"answers": lt_answers, "question_ids": [q["id"] for q in lt_subset]},
        )
        self.assertEqual(status, 200)
        self.assertEqual(res["level_test_result"]["total"], 14)
        self.assertEqual(res["level_test_result"]["score_pct"], 100)

        xp_before_reset = res["profile"]["xp"]
        status_r, res_r = self._post("/api/reset-tests", {})
        self.assertEqual(status_r, 200)
        self.assertIsNone(res_r["profile"]["last_level_check"])
        self.assertEqual(res_r["profile"]["level_history"], [])
        self.assertIsNone(res_r["profile"]["b2_audit"])
        self.assertEqual(res_r["profile"]["xp"], xp_before_reset)

    def test_reset_progress_restores_defaults(self) -> None:
        self._post("/api/session/complete", {"pillar": "reading", "xp_bonus": 40})
        self._post("/api/essays/add", {"topic": "Test", "text": "Hallo Welt"})
        status, res = self._post("/api/reset-progress", {})
        self.assertEqual(status, 200)
        self.assertEqual(res["profile"]["xp"], 0)
        self.assertEqual(res["profile"]["level"], 1)
        self.assertEqual(res["profile"]["completed_skills"], [])
        self.assertEqual(res["progress"]["completed_sessions"], [])
        self.assertEqual(res["essays"]["entries"], [])
        self.assertIn("full_reset_at", res["profile"])

    def test_vocab_add_toggle_and_delete(self) -> None:
        state = self._get("/api/state")
        initial_count = len(state["vocab"]["words"])
        self.assertGreaterEqual(initial_count, 6)

        status, res = self._post(
            "/api/vocab/add",
            {
                "word": "die Zumutung",
                "level": "C1",
                "translation_uk": "нахабство, надмірна вимога",
                "example": "Diese Arbeitsbedingungen sind eine echte Zumutung.",
            },
        )
        self.assertEqual(status, 200)
        self.assertEqual(len(res["vocab"]["words"]), initial_count + 1)
        added = res["vocab"]["words"][-1]
        self.assertEqual(added["level"], "C1")
        self.assertEqual(added["status"], "learning")

        # Duplicate word at same level should be rejected
        status_dup, err = self._post(
            "/api/vocab/add",
            {"word": "die Zumutung", "level": "C1", "translation_uk": "дубль"},
        )
        self.assertEqual(status_dup, 400)
        self.assertIn("error", err)

        # Toggle learning -> mastered
        status_t, res_t = self._post("/api/vocab/toggle", {"id": added["id"]})
        self.assertEqual(status_t, 200)
        toggled = next(w for w in res_t["vocab"]["words"] if w["id"] == added["id"])
        self.assertEqual(toggled["status"], "mastered")

        # Update word
        status_u, res_u = self._post(
            "/api/vocab/update",
            {
                "id": added["id"],
                "word": "die Zumutung",
                "level": "B2",
                "translation_uk": "надмірна вимога",
                "example": "Das ist eine Zumutung.",
                "note": "оновлено",
            },
        )
        self.assertEqual(status_u, 200)
        updated = next(w for w in res_u["vocab"]["words"] if w["id"] == added["id"])
        self.assertEqual(updated["level"], "B2")
        self.assertEqual(updated["translation_uk"], "надмірна вимога")
        self.assertEqual(updated["note"], "оновлено")

        # Delete word
        status_d, res_d = self._post("/api/vocab/delete", {"id": added["id"]})
        self.assertEqual(status_d, 200)
        self.assertEqual(len(res_d["vocab"]["words"]), initial_count)

    def test_reading_texts_integrity_and_complete(self) -> None:
        state = self._get("/api/state")
        texts = state["reading_texts"]["texts"]
        self.assertGreaterEqual(len(texts), 14)
        for t in texts:
            body_low = t["body"].lower()
            self.assertGreaterEqual(len(t["vocab_items"]), 5)
            for item in t["vocab_items"]:
                self.assertIn(item["match"].lower(), body_low)

        status, res = self._post("/api/reading/complete", {"text_id": "rt-01"})
        self.assertEqual(status, 200)
        self.assertEqual(res["reading_xp_earned"], 25)
        self.assertIn("rt-01", res["profile"]["completed_readings"])

        # Completing the same text again should not duplicate XP
        status2, res2 = self._post("/api/reading/complete", {"text_id": "rt-01"})
        self.assertEqual(status2, 200)
        self.assertEqual(res2["reading_xp_earned"], 0)
        self.assertEqual(res2["profile"]["xp"], res["profile"]["xp"])

    def test_sprachbausteine_complete_awards_xp_once(self) -> None:
        state = self._get("/api/state")
        tasks = state.get("sprachbausteine", {}).get("tasks", [])
        self.assertGreaterEqual(len(tasks), 4)
        first_id = tasks[0]["id"]
        start_xp = state["profile"]["xp"]

        status, res = self._post(
            "/api/sprachbausteine/complete", {"task_id": first_id}
        )
        self.assertEqual(status, 200)
        self.assertEqual(res["sprachbausteine_xp_earned"], 30)
        self.assertGreaterEqual(res["profile"]["xp"], start_xp + 30)
        self.assertIn(first_id, res["profile"]["completed_sprachbausteine"])

        status2, res2 = self._post(
            "/api/sprachbausteine/complete", {"task_id": first_id}
        )
        self.assertEqual(status2, 200)
        self.assertEqual(res2["sprachbausteine_xp_earned"], 0)
        self.assertEqual(res2["profile"]["xp"], res["profile"]["xp"])

    def test_exam_reading_complete_awards_xp_once(self) -> None:
        state = self._get("/api/state")
        tasks = state.get("exam_reading", {}).get("tasks", [])
        self.assertGreaterEqual(len(tasks), 4)
        first_id = tasks[0]["id"]
        start_xp = state["profile"]["xp"]

        status, res = self._post(
            "/api/exam-reading/complete", {"task_id": first_id}
        )
        self.assertEqual(status, 200)
        self.assertEqual(res["exam_reading_xp_earned"], 30)
        self.assertGreaterEqual(res["profile"]["xp"], start_xp + 30)
        self.assertIn(first_id, res["profile"]["completed_exam_readings"])

        status2, res2 = self._post(
            "/api/exam-reading/complete", {"task_id": first_id}
        )
        self.assertEqual(status2, 200)
        self.assertEqual(res2["exam_reading_xp_earned"], 0)
        self.assertEqual(res2["profile"]["xp"], res["profile"]["xp"])

    def test_srs_update_and_delete(self) -> None:
        state = self._get("/api/state")
        initial_count = len(state["srs"]["cards"])

        status, res = self._post(
            "/api/srs/add",
            {
                "module": "goethe_c1",
                "category": "Konnektoren",
                "sentence_cloze": "{{Infolgedessen}} müssen wir umdenken.",
                "answer": "Infolgedessen",
                "translation_uk": "Внаслідок цього ми маємо переосмислити.",
                "note": "Kausal",
            },
        )
        self.assertEqual(status, 200)
        added = res["srs"]["cards"][-1]
        self.assertEqual(len(res["srs"]["cards"]), initial_count + 1)

        status_u, res_u = self._post(
            "/api/srs/update",
            {
                "id": added["id"],
                "module": "shared",
                "category": "Argumentation",
                "sentence_cloze": "{{Demzufolge}} müssen wir handeln.",
                "answer": "Demzufolge",
                "translation_uk": "Відповідно ми повинні діяти.",
                "note": "C1 gehoben",
            },
        )
        self.assertEqual(status_u, 200)
        updated = next(c for c in res_u["srs"]["cards"] if c["id"] == added["id"])
        self.assertEqual(updated["answer"], "Demzufolge")
        self.assertEqual(updated["module"], "shared")

        status_d, res_d = self._post("/api/srs/delete", {"id": added["id"]})
        self.assertEqual(status_d, 200)
        self.assertEqual(len(res_d["srs"]["cards"]), initial_count)

    def test_essays_add_and_delete(self) -> None:
        state = self._get("/api/state")
        initial_count = len(state.get("essays", {}).get("entries", []))

        status, res = self._post(
            "/api/essays/add",
            {
                "module": "goethe_c1",
                "topic_title": "Homeoffice in der Zukunft",
                "text": "Meiner Ansicht nach bietet Homeoffice viele Vorteile.",
                "scores": {
                    "task_fulfillment": 5,
                    "coherence": 4,
                    "lexis_register": 4,
                    "grammar_accuracy": 4,
                },
                "feedback": "Хороша структура, можна додати ще 1 конектор.",
            },
        )
        self.assertEqual(status, 200)
        entries = res["essays"]["entries"]
        self.assertEqual(len(entries), initial_count + 1)
        added = entries[-1]
        self.assertEqual(added["total_score"], 17)
        self.assertEqual(added["word_count"], 7)

        status_d, res_d = self._post("/api/essays/delete", {"id": added["id"]})
        self.assertEqual(status_d, 200)
        self.assertEqual(len(res_d["essays"]["entries"]), initial_count)

    def test_listening_complete_awards_xp_once(self) -> None:
        state = self._get("/api/state")
        tracks = state["listening_tasks"]["tracks"]
        self.assertGreaterEqual(len(tracks), 6)
        track_id = tracks[0]["id"]
        initial_xp = state["profile"]["xp"]

        status1, res1 = self._post("/api/listening/complete", {"track_id": track_id})
        self.assertEqual(status1, 200)
        self.assertIn(track_id, res1["profile"]["completed_listenings"])
        self.assertEqual(res1["listening_xp_earned"], 25)
        self.assertGreaterEqual(res1["profile"]["xp"], initial_xp + 25)

        xp_after_first = res1["profile"]["xp"]
        status2, res2 = self._post("/api/listening/complete", {"track_id": track_id})
        self.assertEqual(status2, 200)
        self.assertEqual(res2["listening_xp_earned"], 0)
        self.assertEqual(res2["profile"]["xp"], xp_after_first)

        status_bad, _ = self._post("/api/listening/complete", {"track_id": "nonexistent"})
        self.assertEqual(status_bad, 400)

    def test_srs_review_and_undo(self) -> None:
        initial = self._get("/api/state")
        card = initial["srs"]["cards"][0]
        prev_interval = card.get("interval_days", 1)
        prev_next = card.get("next_review", initial["today"])
        xp_before = initial["profile"]["xp"]

        status1, after_review = self._post(
            "/api/srs/review", {"card_id": card["id"], "quality": "easy"}
        )
        self.assertEqual(status1, 200)
        self.assertGreater(after_review["profile"]["xp"], xp_before)

        status2, after_undo = self._post(
            "/api/srs/undo",
            {
                "card_id": card["id"],
                "prev_interval_days": prev_interval,
                "prev_next_review": prev_next,
            },
        )
        self.assertEqual(status2, 200)
        restored = next(c for c in after_undo["srs"]["cards"] if c["id"] == card["id"])
        self.assertEqual(restored["interval_days"], prev_interval)
        self.assertEqual(restored["next_review"], prev_next)
        self.assertLess(after_undo["profile"]["xp"], after_review["profile"]["xp"])
        self.assertEqual(
            after_undo["progress"].get("srs_reviews_total", 0),
            initial["progress"].get("srs_reviews_total", 0),
        )

    def test_backup_restore_endpoint(self) -> None:
        status_bad, res_bad = self._post("/api/backup/restore", {"profile": None})
        self.assertEqual(status_bad, 400)
        self.assertIn("error", res_bad)

        initial = self._get("/api/state")
        backup_payload = {
            "format": "deutsch-c1-backup-v1",
            "profile": {**initial["profile"], "name": "BackupUser", "xp": 420},
            "progress": {**initial["progress"], "active_module": "dtb_c1_beruf"},
            "srs": initial["srs"],
            "vocab": {
                "words": [
                    {
                        "id": "v-bkp-1",
                        "word": "der Fortschritt",
                        "translation_uk": "прогрес",
                        "level": "C1",
                        "status": "learning",
                    }
                ]
            },
            "essays": {"entries": [{"id": "essay-bkp", "topic_title": "Bkp", "text": "Text", "total_score": 16}]},
        }
        status_ok, restored = self._post("/api/backup/restore", backup_payload)
        self.assertEqual(status_ok, 200)
        self.assertEqual(restored["profile"]["name"], "BackupUser")
        self.assertEqual(restored["profile"]["xp"], 420)
        self.assertEqual(restored["progress"]["active_module"], "dtb_c1_beruf")
        self.assertEqual(len(restored["vocab"]["words"]), 1)
        self.assertEqual(len(restored["essays"]["entries"]), 1)
        self.assertIn("full_reset_at", restored["profile"])

    def test_sm2_review_and_mock_exam_complete(self) -> None:
        initial = self._get("/api/state")
        card_id = initial["srs"]["cards"][0]["id"]
        st1, after_again = self._post("/api/srs/review", {"card_id": card_id, "quality": "again"})
        self.assertEqual(st1, 200)
        c1 = next(c for c in after_again["srs"]["cards"] if c["id"] == card_id)
        self.assertEqual(c1["lapses"], 1)
        self.assertAlmostEqual(c1["ease_factor"], 2.3)

        st2, after_easy = self._post("/api/srs/review", {"card_id": card_id, "quality": "easy"})
        self.assertEqual(st2, 200)
        c2 = next(c for c in after_easy["srs"]["cards"] if c["id"] == card_id)
        self.assertEqual(c2["reps"], 1)
        self.assertGreaterEqual(c2["interval_days"], 4)

        st_m, after_mock = self._post(
            "/api/mock-exam/complete",
            {
                "module": "goethe_c1",
                "sections": {"lesen": 80, "sprachbausteine": 75, "hoeren": 100, "schreiben": 75},
            },
        )
        self.assertEqual(st_m, 200)
        self.assertTrue(after_mock["mock_exam_result"]["passed"])
        self.assertGreaterEqual(after_mock["mock_exam_result"]["total_pct"], 80)
        self.assertGreaterEqual(after_mock["mock_exam_result"]["xp_earned"], 105)
        self.assertEqual(len(after_mock["profile"]["mock_exam_history"]), 1)
        self.assertIn("mock_passed", after_mock["profile"]["unlocked_achievements"])

    def test_srs_mistake_log_tracks_and_clears(self) -> None:
        initial = self._get("/api/state")
        card_id = initial["srs"]["cards"][0]["id"]

        status1, after_again = self._post(
            "/api/srs/review", {"card_id": card_id, "quality": "again"}
        )
        self.assertEqual(status1, 200)
        self.assertIn(card_id, after_again["progress"].get("mistake_log", []))

        status2, after_good = self._post(
            "/api/srs/review", {"card_id": card_id, "quality": "good"}
        )
        self.assertEqual(status2, 200)
        self.assertNotIn(card_id, after_good["progress"].get("mistake_log", []))
        self.assertEqual(after_again.get("srs_xp_earned"), 2)
        self.assertEqual(after_good.get("srs_xp_earned"), 8)

    def test_srs_status_master_and_due_today(self) -> None:
        initial = self._get("/api/state")
        card_id = initial["srs"]["cards"][0]["id"]
        self._post("/api/srs/review", {"card_id": card_id, "quality": "again"})

        st_master, after_master = self._post(
            "/api/srs/status", {"id": card_id, "action": "master"}
        )
        self.assertEqual(st_master, 200)
        card_m = next(c for c in after_master["srs"]["cards"] if c["id"] == card_id)
        self.assertEqual(card_m["interval_days"], 14)
        self.assertGreater(card_m["next_review"], after_master["today"])
        self.assertNotIn(card_id, after_master["progress"].get("mistake_log", []))

        st_due, after_due = self._post(
            "/api/srs/status", {"id": card_id, "action": "due_today"}
        )
        self.assertEqual(st_due, 200)
        card_d = next(c for c in after_due["srs"]["cards"] if c["id"] == card_id)
        self.assertEqual(card_d["interval_days"], 1)
        self.assertEqual(card_d["next_review"], after_due["today"])

    def test_xp_combo_skill_tracks_and_mastery(self) -> None:
        initial = self._get("/api/state")
        reading_id = initial["reading_texts"]["texts"][0]["id"]
        listening_id = initial["listening_tasks"]["tracks"][0]["id"]
        card_id = initial["srs"]["cards"][0]["id"]

        # 1st skill: srs
        s1, st1 = self._post("/api/srs/review", {"card_id": card_id, "quality": "easy"})
        self.assertEqual(s1, 200)
        self.assertGreaterEqual(st1["profile"]["skill_xp"]["srs"], 7)

        # 2nd skill: lesen -> triggers +10 balance bonus
        s2, st2 = self._post("/api/reading/complete", {"text_id": reading_id, "accuracy_pct": 100})
        self.assertEqual(s2, 200)
        self.assertGreaterEqual(st2["profile"]["skill_xp"]["lesen"], 40)

        # 3rd skill: hoeren -> triggers x1.25 combo multiplier
        s3, st3 = self._post("/api/listening/complete", {"track_id": listening_id, "accuracy_pct": 100})
        self.assertEqual(s3, 200)
        today_entry = st3["profile"]["daily_activity"][st3["today"]]
        self.assertTrue(today_entry.get("combo_active"))
        self.assertGreaterEqual(len(today_entry.get("skills", [])), 3)

        # C1+ Mastery levels after 2700 XP
        levels = initial["gamification"]["levels"]
        lvl_info = server.compute_level(3250, levels, 500)
        self.assertEqual(lvl_info["current"]["level"], 11)
        self.assertIn("C1+", lvl_info["current"]["title_uk"])

    def test_streak_shield_protects_single_missed_day(self) -> None:
        import datetime as dt
        today = dt.date(2026, 12, 5)
        two_days_ago = (today - dt.timedelta(days=2)).isoformat()
        profile = {"streak_shields": 1, "shielded_dates": []}
        activity = {
            two_days_ago: {"xp": 40},
            today.isoformat(): {"xp": 30},
        }
        streak = server.compute_streak(activity, today, profile=profile)
        self.assertEqual(streak, 2)
        self.assertEqual(profile["streak_shields"], 0)
        self.assertIn((today - dt.timedelta(days=1)).isoformat(), profile["shielded_dates"])

    def test_evaluate_level_test_with_custom_questions(self) -> None:
        custom_qs = [
            {
                "id": "ai-lt-1",
                "weight": 1,
                "topic": "Граматика",
                "recommended_skill": "core_grammar",
                "correct_index": 2,
            },
            {
                "id": "ai-lt-2",
                "weight": 3,
                "topic": "Конектори",
                "recommended_skill": "core_konnektoren",
                "correct_index": 0,
            },
        ]
        res = server.evaluate_level_test(
            {"ai-lt-1": 2, "ai-lt-2": 1},
            {"questions": []},
            question_ids=["ai-lt-1", "ai-lt-2"],
            custom_questions=custom_qs,
        )
        self.assertEqual(res["total"], 2)
        self.assertEqual(res["correct"], 1)
        self.assertEqual(res["score_pct"], 25)
        self.assertEqual(res["recommended_skills"], ["core_konnektoren"])

    def test_speaking_complete_awards_xp_once(self) -> None:
        status, data = self._post(
            "/api/speaking/complete",
            {
                "task_id": "goethe_sprechen_vortrag",
                "word_count": 90,
                "used_redemittel_count": 2,
                "ai_score_pct": 85,
            },
        )
        self.assertEqual(status, 200)
        self.assertGreaterEqual(data["speaking_xp_earned"], 42)
        self.assertIn("goethe_sprechen_vortrag", data["profile"]["completed_speakings"])
        self.assertGreater(data["profile"]["skill_xp"]["sprechen"], 0)

        status2, data2 = self._post(
            "/api/speaking/complete",
            {"task_id": "goethe_sprechen_vortrag"},
        )
        self.assertEqual(status2, 200)
        self.assertEqual(data2["speaking_xp_earned"], 0)

        status3, data3 = self._post(
            "/api/speaking/complete",
            {"task_id": "ai-speaking-12345", "word_count": 70},
        )
        self.assertEqual(status3, 200)
        self.assertGreater(data3["speaking_xp_earned"], 0)

    def test_umformung_complete_and_exam_date(self) -> None:
        status, data = self._post("/api/umformung/complete", {"item_id": "umf-01"})
        self.assertEqual(status, 200)
        self.assertGreater(data["umformung_xp_earned"], 0)
        self.assertIn("umf-01", data["profile"]["completed_umformung"])

        status_dup, data_dup = self._post("/api/umformung/complete", {"item_id": "umf-01"})
        self.assertEqual(status_dup, 200)
        self.assertEqual(data_dup["umformung_xp_earned"], 0)

        st_set, d_set = self._post("/api/profile/update", {"exam_date": "2027-06-10"})
        self.assertEqual(st_set, 200)
        self.assertEqual(d_set["profile"]["exam_date"], "2027-06-10")

        st_clr, d_clr = self._post("/api/profile/update", {"exam_date": ""})
        self.assertEqual(st_clr, 200)
        self.assertEqual(d_clr["profile"]["exam_date"], "")

    def test_v21_content_banks_valid(self) -> None:
        state = self._get("/api/state")
        umf_items = state.get("umformung", {}).get("items", [])
        self.assertGreaterEqual(len(umf_items), 18)
        self.assertEqual(
            {it["category"] for it in umf_items},
            {"nominalisierung", "partizipial", "passiversatz"},
        )
        er_tasks = state.get("exam_reading", {}).get("tasks", [])
        er_types = {t.get("task_type", "rf_nit") for t in er_tasks}
        self.assertTrue({"rf_nit", "reconstruction", "matching"}.issubset(er_types))
        lt_tracks = state.get("listening_tasks", {}).get("tracks", [])
        self.assertTrue(any(t.get("task_type") == "phone_note" for t in lt_tracks))


class SyncTests(unittest.TestCase):
    """Run Node unit tests for Supabase cloud sync & merge logic."""

    def test_supabase_sync_and_merge(self) -> None:
        import subprocess
        node_bin = shutil.which("node") or str(Path.home() / ".local" / "bin" / "node")
        if not Path(node_bin).exists():
            self.skipTest("node binary not available")
        res = subprocess.run(
            [node_bin, str(server.ROOT_DIR / "tests" / "test_sync.js")],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(res.returncode, 0, msg=res.stdout + res.stderr)

    def test_static_backend_parity(self) -> None:
        import subprocess
        node_bin = shutil.which("node") or str(Path.home() / ".local" / "bin" / "node")
        if not Path(node_bin).exists():
            self.skipTest("node binary not available")
        res = subprocess.run(
            [node_bin, str(server.ROOT_DIR / "tests" / "test_static_backend.js")],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(res.returncode, 0, msg=res.stdout + res.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
