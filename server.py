#!/usr/bin/env python3
"""Local HTTP server for the German C1 modular study studio."""

from __future__ import annotations

import datetime as dt
import json
import os
import re
import shutil
import tempfile
import threading
import urllib.parse
import urllib.request
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent
CORE_DIR = ROOT_DIR / "core"
MODULES_DIR = ROOT_DIR / "modules"
WEB_DIR = ROOT_DIR / "web"
DATA_LOCK = threading.RLock()
TRANSLATION_CACHE: dict[str, str] = {}


def translate_de_uk(word: str) -> str:
    """Translate a German word or short phrase into Ukrainian using free public translation."""
    cleaned = str(word or "").strip()
    if not cleaned:
        return ""
    cache_key = cleaned.lower()
    if cache_key in TRANSLATION_CACHE:
        return TRANSLATION_CACHE[cache_key]

    try:
        url = (
            "https://translate.googleapis.com/translate_a/single"
            "?client=gtx&sl=de&tl=uk&dt=t&q="
            + urllib.parse.quote(cleaned)
        )
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=5) as res:
            data = json.loads(res.read().decode("utf-8"))
        translated = "".join(
            str(part[0]) for part in (data[0] or []) if part and part[0]
        ).strip()
        if translated:
            TRANSLATION_CACHE[cache_key] = translated
        return translated
    except Exception:
        return ""


def backup_path_for(path: Path) -> Path:
    """Return the hidden backup path for a JSON data file."""
    return path.parent / ".backups" / f"{path.name}.bak"


def read_json(path: Path) -> Any:
    """Read and parse a UTF-8 JSON file, falling back to its backup if corrupted."""
    with DATA_LOCK:
        try:
            with path.open("r", encoding="utf-8") as handle:
                return json.load(handle)
        except (json.JSONDecodeError, OSError):
            bak = backup_path_for(path)
            if bak.exists():
                with bak.open("r", encoding="utf-8") as handle:
                    data = json.load(handle)
                write_json(path, data)
                return data
            raise


def write_json(path: Path, data: Any) -> None:
    """Atomically write JSON to disk with fsync and a rolling backup copy."""
    with DATA_LOCK:
        path.parent.mkdir(parents=True, exist_ok=True)
        if path.exists():
            bak = backup_path_for(path)
            bak.parent.mkdir(parents=True, exist_ok=True)
            try:
                with path.open("r", encoding="utf-8") as check_handle:
                    json.load(check_handle)
                shutil.copy2(path, bak)
            except (json.JSONDecodeError, OSError):
                pass

        serialized = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
        fd, tmp_name = tempfile.mkstemp(
            prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent)
        )
        tmp_path = Path(tmp_name)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                handle.write(serialized)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_path, path)
        except Exception:
            tmp_path.unlink(missing_ok=True)
            raise


USER_DATA_FILES = ("profile.json", "progress.json", "essays.json")


def ensure_user_files() -> None:
    """Create personal data files from clean templates in core/defaults/ if missing.

    Personal files are git-ignored so they never reach the public repository.
    """
    defaults_dir = CORE_DIR / "defaults"
    with DATA_LOCK:
        for name in USER_DATA_FILES:
            target = CORE_DIR / name
            template = defaults_dir / name
            if not target.exists() and template.exists():
                write_json(target, read_json(template))


def load_modules() -> list[dict[str, Any]]:
    """Load all exam modules from the modules/ directory."""
    modules: list[dict[str, Any]] = []
    if not MODULES_DIR.exists():
        return modules
    for exam_file in sorted(MODULES_DIR.glob("*/exam.json")):
        modules.append(read_json(exam_file))
    return modules


DEFAULT_SKILL_XP = {
    "srs": 0,
    "lesen": 0,
    "hoeren": 0,
    "schreiben": 0,
    "sprechen": 0,
}


def normalize_profile(profile: dict[str, Any]) -> dict[str, Any]:
    """Ensure new XP economy and 2.1 fields exist on older profiles."""
    skill_xp = profile.get("skill_xp")
    if not isinstance(skill_xp, dict):
        skill_xp = {}
    for key, default_val in DEFAULT_SKILL_XP.items():
        skill_xp.setdefault(key, default_val)
    profile["skill_xp"] = skill_xp
    profile.setdefault("streak_shields", 1)
    if not isinstance(profile.get("shielded_dates"), list):
        profile["shielded_dates"] = []
    profile.setdefault("last_shield_streak", 0)
    if not isinstance(profile.get("completed_speakings"), list):
        profile["completed_speakings"] = []
    if not isinstance(profile.get("completed_umformung"), list):
        profile["completed_umformung"] = []
    profile.setdefault("exam_date", "")
    return profile


def to_roman(num: int) -> str:
    """Convert positive integer to Roman numeral for C1+ mastery tiers."""
    pairs = [(10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")]
    out: list[str] = []
    n = max(1, num)
    for val, sym in pairs:
        while n >= val:
            out.append(sym)
            n -= val
    return "".join(out)


def compute_sm2_review(card: dict[str, Any], quality: str) -> dict[str, Any]:
    """Compute SM-2 spaced repetition state (interval, ease_factor, reps, lapses)."""
    cur = max(1, int(card.get("interval_days", 1) or 1))
    try:
        ef = float(card.get("ease_factor", 2.5))
    except (TypeError, ValueError):
        ef = 2.5
    ef = max(1.3, min(3.0, ef))
    reps = int(card.get("reps", 0 if cur <= 1 else 1) or 0)
    lapses = int(card.get("lapses", 0) or 0)

    if quality == "again":
        next_ef = max(1.3, round(ef - 0.20, 2))
        next_reps = 0
        next_lapses = lapses + 1
        next_interval = 1
    elif quality == "hard":
        next_ef = max(1.3, round(ef - 0.15, 2))
        next_reps = max(1, reps)
        next_lapses = lapses
        next_interval = max(1, min(120, round(cur * 1.2)))
    elif quality == "easy":
        next_ef = min(3.0, round(ef + 0.15, 2))
        next_reps = reps + 1
        next_lapses = lapses
        next_interval = 4 if reps == 0 else max(4, min(240, round(cur * next_ef * 1.3)))
    else:
        next_ef = ef
        next_reps = reps + 1
        next_lapses = lapses
        if reps == 0:
            next_interval = 2
        elif reps == 1:
            next_interval = 5
        else:
            next_interval = max(3, min(180, round(cur * next_ef)))

    return {
        "interval_days": next_interval,
        "ease_factor": next_ef,
        "reps": next_reps,
        "lapses": next_lapses,
    }


def accuracy_bonus_xp(accuracy_pct: Any, full_bonus: int = 25, high_bonus: int = 15) -> int:
    """Return bonus XP for high accuracy in tests."""
    try:
        pct = float(accuracy_pct)
    except (TypeError, ValueError):
        return 0
    if pct >= 100:
        return full_bonus
    if pct >= 80:
        return high_bonus
    return 0


def compute_level(
    xp: int,
    levels: list[dict[str, Any]],
    mastery_step_xp: int = 500,
) -> dict[str, Any]:
    """Determine the current level object (including C1+ mastery) and next threshold."""
    sorted_levels = sorted(levels, key=lambda item: item["min_xp"])
    top_lvl = sorted_levels[-1]
    base_max_xp = int(top_lvl["min_xp"])
    step = max(100, int(mastery_step_xp or 500))

    if xp >= base_max_xp + step:
        tier = (xp - base_max_xp) // step
        roman = to_roman(tier)
        next_roman = to_roman(tier + 1)
        current = {
            "level": int(top_lvl["level"]) + tier,
            "min_xp": base_max_xp + tier * step,
            "title_uk": f"C1+ Майстерність {roman}",
            "title_de": f"C1+ Souveränität {roman}",
            "milestone": "Поглиблена автоматизація рівня C1+",
            "is_mastery": True,
        }
        next_level = {
            "level": int(top_lvl["level"]) + tier + 1,
            "min_xp": base_max_xp + (tier + 1) * step,
            "title_uk": f"C1+ Майстерність {next_roman}",
            "title_de": f"C1+ Souveränität {next_roman}",
        }
        return {"current": current, "next": next_level}

    current = sorted_levels[0]
    next_level = None
    for lvl in sorted_levels:
        if xp >= lvl["min_xp"]:
            current = lvl
        elif next_level is None:
            next_level = lvl
            break
    if current["level"] == top_lvl["level"] and next_level is None:
        next_level = {
            "level": int(top_lvl["level"]) + 1,
            "min_xp": base_max_xp + step,
            "title_uk": "C1+ Майстерність I",
            "title_de": "C1+ Souveränität I",
        }
    return {"current": current, "next": next_level}


def compute_streak(
    daily_activity: dict[str, Any],
    today: dt.date,
    profile: dict[str, Any] | None = None,
) -> int:
    """Count consecutive active days, consuming a streak shield for a single missed day."""
    active_dates = {
        date_str
        for date_str, info in daily_activity.items()
        if info.get("xp", 0) > 0
    }
    if not active_dates:
        return 0

    shielded = set(profile.get("shielded_dates", []) if profile else [])
    yesterday = today - dt.timedelta(days=1)
    day_before = today - dt.timedelta(days=2)
    if (
        profile is not None
        and yesterday.isoformat() not in active_dates
        and yesterday.isoformat() not in shielded
        and (day_before.isoformat() in active_dates or day_before.isoformat() in shielded)
        and int(profile.get("streak_shields", 0)) > 0
    ):
        profile["streak_shields"] = int(profile.get("streak_shields", 0)) - 1
        shielded.add(yesterday.isoformat())
        profile["shielded_dates"] = sorted(shielded)

    covered = active_dates | shielded
    cursor = today if today.isoformat() in covered else yesterday
    if cursor.isoformat() not in covered:
        return 0
    streak = 0
    while cursor.isoformat() in covered:
        if cursor.isoformat() in active_dates:
            streak += 1
        cursor -= dt.timedelta(days=1)
    return streak


def apply_gamification(
    xp_gain: int,
    pillar_id: str | None = None,
    srs_review_inc: int = 0,
    skill_id: str | None = None,
) -> int:
    """Record activity, award XP (with combo/balance/shields), and update achievements."""
    profile_path = CORE_DIR / "profile.json"
    progress_path = CORE_DIR / "progress.json"
    gamification = read_json(CORE_DIR / "gamification.json")
    profile = normalize_profile(read_json(profile_path))
    progress = read_json(progress_path)
    srs_data = read_json(CORE_DIR / "srs_cards.json")

    today = dt.date.today()
    today_str = today.isoformat()

    activity = profile.setdefault("daily_activity", {})
    day_entry = activity.setdefault(
        today_str,
        {"xp": 0, "actions": 0, "pillars": [], "skills": [], "srs_reviews": 0},
    )
    day_skills = day_entry.setdefault("skills", [])
    if skill_id and skill_id not in day_skills:
        day_skills.append(skill_id)

    combo_active = len(day_skills) >= 3
    final_xp = round(xp_gain * 1.25) if (combo_active and xp_gain > 0) else xp_gain

    balance_bonus = 0
    if len(day_skills) >= 2 and not day_entry.get("balance_bonus_given"):
        day_entry["balance_bonus_given"] = True
        balance_bonus = int(gamification.get("xp_rewards", {}).get("balance_bonus", 10))

    day_entry["combo_active"] = combo_active
    day_entry["xp"] = int(day_entry.get("xp", 0)) + final_xp + balance_bonus
    day_entry["actions"] = int(day_entry.get("actions", 0)) + 1
    day_entry["srs_reviews"] = int(day_entry.get("srs_reviews", 0)) + srs_review_inc
    if pillar_id and pillar_id not in day_entry.setdefault("pillars", []):
        day_entry["pillars"].append(pillar_id)

    if skill_id and skill_id in profile["skill_xp"] and final_xp > 0:
        profile["skill_xp"][skill_id] = int(profile["skill_xp"].get(skill_id, 0)) + final_xp

    profile["xp"] = int(profile.get("xp", 0)) + final_xp + balance_bonus
    profile["streak_days"] = compute_streak(activity, today, profile=profile)
    progress["streak_days"] = profile["streak_days"]

    # Award streak shield (max 2) for every 5-day streak milestone or 4/4 pillars in a day
    shields = int(profile.get("streak_shields", 0))
    streak = profile["streak_days"]
    if streak > 0 and streak % 5 == 0 and int(profile.get("last_shield_streak", 0)) != streak:
        profile["last_shield_streak"] = streak
        if shields < 2:
            shields += 1
    if len(day_entry.get("pillars", [])) >= 4 and not day_entry.get("shield_awarded"):
        day_entry["shield_awarded"] = True
        if shields < 2:
            shields += 1
    profile["streak_shields"] = min(2, shields)

    total_actions = sum(int(d.get("actions", 0)) for d in activity.values())
    total_reviews = sum(int(d.get("srs_reviews", 0)) for d in activity.values())
    daily_goal = int(profile.get("daily_xp_goal", 60))
    any_day_goal_met = any(int(d.get("xp", 0)) >= daily_goal for d in activity.values())
    full_4_pillars = any(len(d.get("pillars", [])) >= 4 for d in activity.values())
    modules_used = len(
        {s.get("module") for s in progress.get("completed_sessions", []) if s.get("module")}
        | {progress.get("active_module")}
    )

    essays_path = CORE_DIR / "essays.json"
    essays_count = (
        len(read_json(essays_path).get("entries", []))
        if essays_path.exists()
        else 0
    )
    games_played = int((profile.get("game_stats") or {}).get("games_played", 0) or 0)
    quests_completed = len(profile.get("completed_quests") or [])
    exam_reading_total = len(profile.get("completed_exam_readings") or []) + len(
        profile.get("completed_sprachbausteine") or []
    )
    listenings_completed = len(profile.get("completed_listenings") or [])
    mock_exam_passed = sum(
        1 for m in (profile.get("mock_exam_history") or []) if m.get("passed")
    )

    rules_met = {
        "total_actions >= 1": total_actions >= 1,
        "any_day_goal_met": any_day_goal_met,
        "full_4_pillars_day": full_4_pillars,
        "cards_count >= 4": len(srs_data.get("cards", [])) >= 4,
        "srs_reviews >= 5": total_reviews >= 5,
        "modules_used >= 2": modules_used >= 2,
        "streak >= 3": profile["streak_days"] >= 3,
        "streak >= 7": profile["streak_days"] >= 7,
        "games_played >= 3": games_played >= 3,
        "quests_completed >= 1": quests_completed >= 1,
        "exam_reading_total >= 2": exam_reading_total >= 2,
        "listenings_completed >= 2": listenings_completed >= 2,
        "essays_count >= 1": essays_count >= 1,
        "mock_exam_passed >= 1": mock_exam_passed >= 1,
    }

    unlocked = set(profile.get("unlocked_achievements", []))
    for ach in gamification.get("achievements", []):
        if ach["id"] not in unlocked and rules_met.get(ach["rule"], False):
            unlocked.add(ach["id"])
            bonus = int(ach.get("xp_bonus", 0))
            profile["xp"] += bonus
            day_entry["xp"] += bonus

    profile["unlocked_achievements"] = sorted(unlocked)
    lvl_info = compute_level(
        profile["xp"],
        gamification.get("levels", []),
        int(gamification.get("mastery_step_xp", 500)),
    )
    profile["level"] = lvl_info["current"]["level"]

    completed_skills = set(profile.get("completed_skills", []))
    gear_ids = set(profile.get("unlocked_gear", ["boots_basic"]))
    for gear in gamification.get("avatar_gear", []):
        rule = gear.get("unlock_rule", "")
        if rule == "always":
            gear_ids.add(gear["id"])
        elif rule.startswith("achievement:") and rule.split(":", 1)[1] in unlocked:
            gear_ids.add(gear["id"])
        elif rule.startswith("skill:") and rule.split(":", 1)[1] in completed_skills:
            gear_ids.add(gear["id"])
        elif rule.startswith("level:") and profile["level"] >= int(rule.split(":", 1)[1]):
            gear_ids.add(gear["id"])
    profile["unlocked_gear"] = sorted(gear_ids)

    write_json(profile_path, profile)
    write_json(progress_path, progress)
    return final_xp


def build_state_payload() -> dict[str, Any]:
    """Aggregate profile, gamification, skill tree, methodology, progress, SRS, and modules."""
    ensure_user_files()
    profile = normalize_profile(read_json(CORE_DIR / "profile.json"))
    gamification = read_json(CORE_DIR / "gamification.json")
    lvl_info = compute_level(
        int(profile.get("xp", 0)),
        gamification.get("levels", []),
        int(gamification.get("mastery_step_xp", 500)),
    )
    level_test_path = CORE_DIR / "level_test.json"
    level_test = read_json(level_test_path) if level_test_path.exists() else {"questions": []}
    b2_audit_path = CORE_DIR / "b2_audit.json"
    b2_audit = read_json(b2_audit_path) if b2_audit_path.exists() else {"topics": []}
    vocab_path = CORE_DIR / "vocab.json"
    vocab = read_json(vocab_path) if vocab_path.exists() else {"words": []}
    reading_path = CORE_DIR / "reading_texts.json"
    reading_texts = (
        read_json(reading_path) if reading_path.exists() else {"texts": []}
    )
    listening_path = CORE_DIR / "listening_tasks.json"
    listening_tasks = (
        read_json(listening_path) if listening_path.exists() else {"tracks": []}
    )
    sb_path = CORE_DIR / "sprachbausteine.json"
    sprachbausteine = (
        read_json(sb_path) if sb_path.exists() else {"tasks": []}
    )
    er_path = CORE_DIR / "exam_reading.json"
    exam_reading = (
        read_json(er_path) if er_path.exists() else {"tasks": []}
    )
    quests_path = CORE_DIR / "quests.json"
    quests = (
        read_json(quests_path) if quests_path.exists() else {"quests": []}
    )
    mini_games_path = CORE_DIR / "mini_games.json"
    mini_games = (
        read_json(mini_games_path) if mini_games_path.exists() else {}
    )
    umformung_path = CORE_DIR / "umformung.json"
    umformung = (
        read_json(umformung_path) if umformung_path.exists() else {"items": []}
    )
    essays_path = CORE_DIR / "essays.json"
    essays = read_json(essays_path) if essays_path.exists() else {"entries": []}
    return {
        "profile": profile,
        "level_info": lvl_info,
        "gamification": gamification,
        "skill_tree": read_json(CORE_DIR / "skill_tree.json"),
        "methodology": read_json(CORE_DIR / "methodology.json"),
        "progress": read_json(CORE_DIR / "progress.json"),
        "srs": read_json(CORE_DIR / "srs_cards.json"),
        "level_test": level_test,
        "b2_audit": b2_audit,
        "vocab": vocab,
        "reading_texts": reading_texts,
        "listening_tasks": listening_tasks,
        "sprachbausteine": sprachbausteine,
        "exam_reading": exam_reading,
        "quests": quests,
        "mini_games": mini_games,
        "umformung": umformung,
        "essays": essays,
        "modules": load_modules(),
        "today": dt.date.today().isoformat(),
    }


def evaluate_b2_audit(
    answers: dict[str, int],
    b2_data: dict[str, Any],
    topic_ids: list[str] | None = None,
    question_ids: list[str] | None = None,
) -> dict[str, Any]:
    """Evaluate B2 topic mastery and identify specific grammar/lexical gaps."""
    topics = b2_data.get("topics", [])
    selected_set = set(topic_ids) if topic_ids else None
    q_filter = set(question_ids) if question_ids else None
    topic_results: list[dict[str, Any]] = []
    gaps: list[str] = []
    total_q = 0
    total_correct = 0

    for topic in topics:
        tid = str(topic.get("id", ""))
        if selected_set is not None and tid not in selected_set:
            continue
        questions = topic.get("questions", [])
        if q_filter is not None:
            questions = [q for q in questions if str(q.get("id", "")) in q_filter]
        correct = 0
        for q in questions:
            qid = str(q.get("id", ""))
            chosen = answers.get(qid)
            if chosen is not None and int(chosen) == int(q.get("correct_index", -1)):
                correct += 1
        q_count = len(questions)
        pct = round((correct / q_count) * 100) if q_count > 0 else 0
        has_gap = pct < 100
        if has_gap:
            gaps.append(tid)
        total_q += q_count
        total_correct += correct
        topic_results.append(
            {
                "id": tid,
                "title": topic.get("title", tid),
                "correct": correct,
                "total": q_count,
                "pct": pct,
                "has_gap": has_gap,
            }
        )

    overall_pct = round((total_correct / total_q) * 100) if total_q > 0 else 0
    return {
        "date": dt.date.today().isoformat(),
        "correct": total_correct,
        "total": total_q,
        "overall_pct": overall_pct,
        "topics": topic_results,
        "gaps": gaps,
    }


def evaluate_ai_b2_audit(ai_topics: list[dict[str, Any]]) -> dict[str, Any]:
    """Normalize and evaluate AI-generated B2 audit topic results."""
    topic_results: list[dict[str, Any]] = []
    gaps: list[str] = []
    total_q = 0
    total_correct = 0

    for idx, item in enumerate(ai_topics):
        if not isinstance(item, dict):
            continue
        tid = str(item.get("id") or f"ai_topic_{idx + 1}")
        title = str(item.get("title") or tid)
        try:
            q_count = max(0, int(item.get("total", 0)))
            correct = max(0, min(q_count, int(item.get("correct", 0))))
        except (TypeError, ValueError):
            continue
        if q_count <= 0:
            continue
        pct = round((correct / q_count) * 100)
        has_gap = pct < 100
        if has_gap:
            gaps.append(tid)
        total_q += q_count
        total_correct += correct
        topic_results.append(
            {
                "id": tid,
                "title": title,
                "correct": correct,
                "total": q_count,
                "pct": pct,
                "has_gap": has_gap,
            }
        )

    overall_pct = round((total_correct / total_q) * 100) if total_q > 0 else 0
    return {
        "date": dt.date.today().isoformat(),
        "source": "ai",
        "correct": total_correct,
        "total": total_q,
        "overall_pct": overall_pct,
        "topics": topic_results,
        "gaps": gaps,
    }


def evaluate_level_test(
    answers: dict[str, int],
    level_test_data: dict[str, Any],
    question_ids: list[str] | None = None,
    custom_questions: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Score a diagnostic placement test and determine estimated CEFR level."""
    questions = (
        custom_questions
        if custom_questions
        else level_test_data.get("questions", [])
    )
    if question_ids is not None:
        q_filter = set(question_ids)
        questions = [q for q in questions if str(q.get("id", "")) in q_filter]
    total_count = len(questions)
    correct_count = 0
    earned_weight = 0
    max_weight = 0
    topic_stats: dict[str, dict[str, int]] = {}
    weak_skills: list[str] = []

    for q in questions:
        qid = str(q.get("id", ""))
        weight = int(q.get("weight", 1))
        topic = str(q.get("topic", "Загальне"))
        max_weight += weight
        t_entry = topic_stats.setdefault(topic, {"correct": 0, "total": 0})
        t_entry["total"] += 1

        chosen = answers.get(qid)
        if chosen is not None and int(chosen) == int(q.get("correct_index", -1)):
            correct_count += 1
            earned_weight += weight
            t_entry["correct"] += 1
        else:
            rec_skill = str(q.get("recommended_skill", "")).strip()
            if rec_skill and rec_skill not in weak_skills:
                weak_skills.append(rec_skill)

    score_pct = round((earned_weight / max_weight) * 100) if max_weight > 0 else 0
    if score_pct >= 85:
        cefr_code, cefr_label = "C1", "Впевнений C1"
    elif score_pct >= 68:
        cefr_code, cefr_label = "B2+", "B2+ (Перехід до C1)"
    elif score_pct >= 50:
        cefr_code, cefr_label = "B2.2", "B2 Beruf (Стійкий B2)"
    elif score_pct >= 32:
        cefr_code, cefr_label = "B2.1", "Початковий B2"
    else:
        cefr_code, cefr_label = "B1", "База B1 (потрібне зміцнення)"

    return {
        "date": dt.date.today().isoformat(),
        "correct": correct_count,
        "total": total_count,
        "score_pct": score_pct,
        "cefr_code": cefr_code,
        "cefr_label": cefr_label,
        "topics": [
            {
                "topic": name,
                "correct": stat["correct"],
                "total": stat["total"],
                "pct": round((stat["correct"] / stat["total"]) * 100)
                if stat["total"] > 0
                else 0,
            }
            for name, stat in topic_stats.items()
        ],
        "recommended_skills": weak_skills[:3],
    }


def _normalize_sentence_key(sentence: str) -> str:
    """Create a canonical key for duplicate detection."""
    cleaned = re.sub(r"\s+", " ", sentence.strip().lower())
    return cleaned


def next_card_number(cards: list[dict[str, Any]]) -> int:
    """Return the next sequential numeric suffix for c1-NNN card IDs."""
    max_num = len(cards)
    for card in cards:
        match = re.match(r"^c1-(\d+)$", str(card.get("id", "")))
        if match:
            max_num = max(max_num, int(match.group(1)))
    return max_num + 1


def extract_json_cards(raw_text: str) -> list[Any]:
    """Extract a JSON array (or single object) of cards from raw Gemini output."""
    text = raw_text.strip()
    if not text:
        raise ValueError("Empty input")
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", text, flags=re.IGNORECASE)
    if fence_match:
        text = fence_match.group(1).strip()
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        arr_start = text.find("[")
        arr_end = text.rfind("]")
        if arr_start != -1 and arr_end > arr_start:
            parsed = json.loads(text[arr_start : arr_end + 1])
        else:
            obj_start = text.find("{")
            obj_end = text.rfind("}")
            if obj_start != -1 and obj_end > obj_start:
                parsed = json.loads(text[obj_start : obj_end + 1])
            else:
                raise
    if isinstance(parsed, dict):
        if isinstance(parsed.get("cards"), list):
            return parsed["cards"]
        return [parsed]
    if isinstance(parsed, list):
        return parsed
    raise ValueError("Expected a JSON array of cards")


def normalize_card_item(
    raw: Any,
    default_module: str = "shared",
    valid_modules: set[str] | None = None,
) -> dict[str, Any] | None:
    """Validate and normalize a single card payload."""
    if not isinstance(raw, dict):
        return None
    sentence = str(raw.get("sentence_cloze") or raw.get("sentence") or "").strip()
    answer = str(raw.get("answer") or "").strip()
    if not sentence:
        return None

    cloze_match = re.search(r"\{\{(.*?)\}\}", sentence)
    if cloze_match and not answer:
        answer = cloze_match.group(1).strip()
    elif not cloze_match and answer:
        pattern = re.compile(re.escape(answer), flags=re.IGNORECASE)
        if pattern.search(sentence):
            sentence = pattern.sub(lambda m: f"{{{{{m.group(0)}}}}}", sentence, count=1)
        else:
            return None

    if not answer or "{{" not in sentence or "}}" not in sentence:
        return None

    allowed_mods = valid_modules or {"shared", "goethe_c1", "dtb_c1_beruf"}
    raw_mod = str(raw.get("module") or default_module or "shared").strip()
    module_val = raw_mod if raw_mod in allowed_mods else (
        default_module if default_module in allowed_mods else "shared"
    )
    category_val = str(raw.get("category") or "Wortschatz").strip() or "Wortschatz"

    return {
        "module": module_val,
        "category": category_val,
        "sentence_cloze": sentence,
        "answer": answer,
        "hint_uk": str(raw.get("hint_uk") or "").strip(),
        "translation_uk": str(raw.get("translation_uk") or "").strip(),
        "note": str(raw.get("note") or "").strip(),
    }


def prepare_cards_import(
    raw_items: list[Any],
    existing_cards: list[dict[str, Any]],
    default_module: str = "shared",
    today_str: str | None = None,
    valid_modules: set[str] | None = None,
) -> tuple[list[dict[str, Any]], int, int]:
    """Filter, deduplicate, and assign IDs to imported cards without mutating input."""
    today_iso = today_str or dt.date.today().isoformat()
    seen_keys = {
        _normalize_sentence_key(str(c.get("sentence_cloze", "")))
        for c in existing_cards
    }
    seq = next_card_number(existing_cards)
    added: list[dict[str, Any]] = []
    skipped_duplicates = 0
    skipped_invalid = 0

    for item in raw_items:
        norm = normalize_card_item(
            item, default_module=default_module, valid_modules=valid_modules
        )
        if norm is None:
            skipped_invalid += 1
            continue
        key = _normalize_sentence_key(norm["sentence_cloze"])
        if key in seen_keys:
            skipped_duplicates += 1
            continue
        seen_keys.add(key)
        added.append(
            {
                "id": f"c1-{seq:03d}",
                **norm,
                "interval_days": 1,
                "next_review": today_iso,
            }
        )
        seq += 1

    return added, skipped_duplicates, skipped_invalid


class StudioHandler(SimpleHTTPRequestHandler):
    """Serve static frontend assets and local JSON API endpoints."""

    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".woff2": "font/woff2",
    }

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(WEB_DIR), **kwargs)

    def log_message(self, format: str, *args: Any) -> None:
        """Keep console output concise."""
        return

    def end_headers(self) -> None:
        """Prevent browser caching of local studio assets and API responses."""
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _send_json(self, status: HTTPStatus, payload: Any) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_body(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(raw.decode("utf-8"))

    def do_GET(self) -> None:
        if self.path == "/api/state":
            with DATA_LOCK:
                self._send_json(HTTPStatus.OK, build_state_payload())
            return
        if self.path.startswith("/api/translate"):
            parsed = urllib.parse.urlparse(self.path)
            params = urllib.parse.parse_qs(parsed.query)
            word = (params.get("word") or [""])[0].strip()
            translation = translate_de_uk(word)
            self._send_json(
                HTTPStatus.OK, {"word": word, "translation_uk": translation}
            )
            return
        if self.path == "/":
            self.path = "/index.html"
        super().do_GET()

    def do_POST(self) -> None:
        try:
            body = self._read_body()
        except json.JSONDecodeError:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON"})
            return
        with DATA_LOCK:
            ensure_user_files()
            self._handle_post(body)

    def _handle_post(self, body: dict[str, Any]) -> None:

        if self.path == "/api/profile/update":
            profile = read_json(CORE_DIR / "profile.json")
            if "name" in body and str(body["name"]).strip():
                profile["name"] = str(body["name"]).strip()
            if "daily_xp_goal" in body:
                profile["daily_xp_goal"] = max(20, min(300, int(body["daily_xp_goal"])))
            if "habit_reminder_time" in body and str(body["habit_reminder_time"]).strip():
                profile["habit_reminder_time"] = str(body["habit_reminder_time"]).strip()
            if "habit_reminder_enabled" in body:
                profile["habit_reminder_enabled"] = bool(body["habit_reminder_enabled"])
            if "exam_date" in body:
                raw_date = str(body["exam_date"] or "").strip()
                if raw_date == "" or re.match(r"^\d{4}-\d{2}-\d{2}$", raw_date):
                    profile["exam_date"] = raw_date
            profile["settings_updated_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
            write_json(CORE_DIR / "profile.json", profile)
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/module/switch":
            module_id = str(body.get("module_id", "")).strip()
            valid_ids = {m["id"] for m in load_modules()}
            if module_id not in valid_ids:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Unknown module"})
                return
            progress = read_json(CORE_DIR / "progress.json")
            progress["active_module"] = module_id
            write_json(CORE_DIR / "progress.json", progress)
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/srs/review":
            card_id = str(body.get("card_id", "")).strip()
            quality = str(body.get("quality", "good"))
            srs_data = read_json(CORE_DIR / "srs_cards.json")
            today = dt.date.today()
            for card in srs_data.get("cards", []):
                if card.get("id") == card_id:
                    sm2 = compute_sm2_review(card, quality)
                    card["interval_days"] = sm2["interval_days"]
                    card["ease_factor"] = sm2["ease_factor"]
                    card["reps"] = sm2["reps"]
                    card["lapses"] = sm2["lapses"]
                    card["next_review"] = (
                        today + dt.timedelta(days=sm2["interval_days"])
                    ).isoformat()
                    break
            write_json(CORE_DIR / "srs_cards.json", srs_data)
            was_mistake = False
            if card_id:
                progress = read_json(CORE_DIR / "progress.json")
                mistakes = list(progress.get("mistake_log") or [])
                was_mistake = card_id in mistakes
                if quality in ("again", "hard"):
                    if card_id not in mistakes:
                        mistakes.append(card_id)
                        progress["mistake_log"] = mistakes
                        write_json(CORE_DIR / "progress.json", progress)
                elif quality in ("good", "easy") and card_id in mistakes:
                    progress["mistake_log"] = [m for m in mistakes if m != card_id]
                    write_json(CORE_DIR / "progress.json", progress)
            gamification = read_json(CORE_DIR / "gamification.json")
            rewards = gamification.get("xp_rewards", {})
            if was_mistake and quality in ("good", "easy"):
                base_srs_xp = int(rewards.get("srs_mistake_fix", 8))
            elif quality == "again":
                base_srs_xp = int(rewards.get("srs_review_again", 2))
            elif quality == "easy":
                base_srs_xp = int(rewards.get("srs_review_easy", 7))
            elif quality == "hard":
                base_srs_xp = int(rewards.get("srs_review_hard", 5))
            else:
                base_srs_xp = int(rewards.get("srs_review_good", rewards.get("srs_review", 5)))
            earned_srs_xp = apply_gamification(
                base_srs_xp,
                srs_review_inc=1,
                skill_id="srs",
            )
            payload = build_state_payload()
            payload["srs_xp_earned"] = earned_srs_xp
            self._send_json(HTTPStatus.OK, payload)
            return

        if self.path == "/api/srs/undo":
            card_id = str(body.get("card_id", "")).strip()
            prev_interval = max(1, int(body.get("prev_interval_days", 1) or 1))
            prev_next_review = str(body.get("prev_next_review", "")).strip() or dt.date.today().isoformat()
            srs_data = read_json(CORE_DIR / "srs_cards.json")
            found = False
            for card in srs_data.get("cards", []):
                if card.get("id") == card_id:
                    card["interval_days"] = prev_interval
                    card["next_review"] = prev_next_review
                    if "prev_ease_factor" in body and body["prev_ease_factor"] is not None:
                        card["ease_factor"] = float(body["prev_ease_factor"])
                    if "prev_reps" in body and body["prev_reps"] is not None:
                        card["reps"] = int(body["prev_reps"])
                    if "prev_lapses" in body and body["prev_lapses"] is not None:
                        card["lapses"] = int(body["prev_lapses"])
                    found = True
                    break
            if found:
                write_json(CORE_DIR / "srs_cards.json", srs_data)
                gamification = read_json(CORE_DIR / "gamification.json")
                default_srs_xp = int(gamification["xp_rewards"].get("srs_review", 5))
                srs_xp = int(body.get("xp_earned") or default_srs_xp)
                profile = normalize_profile(read_json(CORE_DIR / "profile.json"))
                progress = read_json(CORE_DIR / "progress.json")
                today_str = dt.date.today().isoformat()
                day_entry = profile.get("daily_activity", {}).get(today_str)
                if isinstance(day_entry, dict):
                    day_entry["xp"] = max(0, int(day_entry.get("xp", 0)) - srs_xp)
                    day_entry["actions"] = max(0, int(day_entry.get("actions", 0)) - 1)
                    day_entry["srs_reviews"] = max(0, int(day_entry.get("srs_reviews", 0)) - 1)
                profile["xp"] = max(0, int(profile.get("xp", 0)) - srs_xp)
                profile["skill_xp"]["srs"] = max(0, int(profile["skill_xp"].get("srs", 0)) - srs_xp)
                progress["srs_reviews_total"] = max(0, int(progress.get("srs_reviews_total", 0)) - 1)
                write_json(CORE_DIR / "profile.json", profile)
                write_json(CORE_DIR / "progress.json", progress)
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/srs/add":
            sentence = str(body.get("sentence_cloze", "")).strip()
            answer = str(body.get("answer", "")).strip()
            if not sentence or not answer:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Both sentence_cloze and answer are required"},
                )
                return
            srs_data = read_json(CORE_DIR / "srs_cards.json")
            cards = srs_data.setdefault("cards", [])
            new_card = {
                "id": f"c1-{next_card_number(cards):03d}",
                "module": str(body.get("module", "shared")).strip() or "shared",
                "category": str(body.get("category", "Wortschatz")).strip()
                or "Wortschatz",
                "sentence_cloze": sentence,
                "answer": answer,
                "hint_uk": str(body.get("hint_uk", "")).strip(),
                "translation_uk": str(body.get("translation_uk", "")).strip(),
                "note": str(body.get("note", "")).strip(),
                "interval_days": 1,
                "next_review": dt.date.today().isoformat(),
            }
            cards.append(new_card)
            write_json(CORE_DIR / "srs_cards.json", srs_data)
            gamification = read_json(CORE_DIR / "gamification.json")
            apply_gamification(
                int(gamification["xp_rewards"].get("srs_add", 15)),
                skill_id="srs",
            )
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/srs/update":
            card_id = str(body.get("id", "")).strip()
            sentence = str(body.get("sentence_cloze", "")).strip()
            answer = str(body.get("answer", "")).strip()
            if not card_id or not sentence or not answer:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "id, sentence_cloze and answer are required"},
                )
                return
            srs_data = read_json(CORE_DIR / "srs_cards.json")
            cards = srs_data.get("cards", [])
            found = False
            for card in cards:
                if card.get("id") == card_id:
                    card["module"] = str(body.get("module", card.get("module", "shared"))).strip() or "shared"
                    card["category"] = str(body.get("category", card.get("category", "Wortschatz"))).strip() or "Wortschatz"
                    card["sentence_cloze"] = sentence
                    card["answer"] = answer
                    card["hint_uk"] = str(body.get("hint_uk", "")).strip()
                    card["translation_uk"] = str(body.get("translation_uk", "")).strip()
                    card["note"] = str(body.get("note", "")).strip()
                    found = True
                    break
            if not found:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Card not found"})
                return
            write_json(CORE_DIR / "srs_cards.json", srs_data)
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/srs/delete":
            card_id = str(body.get("id", "")).strip()
            srs_data = read_json(CORE_DIR / "srs_cards.json")
            cards = srs_data.get("cards", [])
            before = len(cards)
            srs_data["cards"] = [c for c in cards if c.get("id") != card_id]
            if len(srs_data["cards"]) == before:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Card not found"})
                return
            write_json(CORE_DIR / "srs_cards.json", srs_data)
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/srs/status":
            card_id = str(body.get("id", "")).strip()
            action = str(body.get("action", "")).strip()
            if not card_id or action not in ("due_today", "master"):
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "id and valid action (due_today|master) are required"},
                )
                return
            srs_data = read_json(CORE_DIR / "srs_cards.json")
            cards = srs_data.get("cards", [])
            today = dt.date.today()
            found = False
            for card in cards:
                if card.get("id") == card_id:
                    if action == "due_today":
                        card["interval_days"] = 1
                        card["next_review"] = today.isoformat()
                    else:
                        card["interval_days"] = 14
                        card["next_review"] = (today + dt.timedelta(days=14)).isoformat()
                    found = True
                    break
            if not found:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Card not found"})
                return
            write_json(CORE_DIR / "srs_cards.json", srs_data)
            if action == "master":
                progress = read_json(CORE_DIR / "progress.json")
                mistakes = progress.get("mistake_log", [])
                if card_id in mistakes:
                    progress["mistake_log"] = [m for m in mistakes if m != card_id]
                    write_json(CORE_DIR / "progress.json", progress)
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/srs/import":
            default_module = str(body.get("default_module", "shared")).strip() or "shared"
            valid_modules = {"shared"} | {m["id"] for m in load_modules()}
            raw_items: list[Any]
            if isinstance(body.get("cards"), list):
                raw_items = body["cards"]
            elif isinstance(body.get("raw_text"), str):
                try:
                    raw_items = extract_json_cards(body["raw_text"])
                except (json.JSONDecodeError, ValueError) as exc:
                    self._send_json(
                        HTTPStatus.BAD_REQUEST,
                        {"error": f"Не вдалося розпізнати JSON-масив карток: {exc}"},
                    )
                    return
            else:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Очікується масив cards або текст raw_text із JSON."},
                )
                return

            srs_data = read_json(CORE_DIR / "srs_cards.json")
            cards = srs_data.setdefault("cards", [])
            added_cards, skipped_duplicates, skipped_invalid = prepare_cards_import(
                raw_items=raw_items,
                existing_cards=cards,
                default_module=default_module,
                valid_modules=valid_modules,
            )

            xp_earned = 0
            if added_cards:
                cards.extend(added_cards)
                write_json(CORE_DIR / "srs_cards.json", srs_data)
                gamification = read_json(CORE_DIR / "gamification.json")
                xp_per_card = int(gamification["xp_rewards"].get("srs_add", 15))
                xp_earned = len(added_cards) * xp_per_card
                apply_gamification(xp_earned, skill_id="srs")

            payload = build_state_payload()
            payload["import_summary"] = {
                "added": len(added_cards),
                "skipped_duplicates": skipped_duplicates,
                "skipped_invalid": skipped_invalid,
                "xp_earned": xp_earned,
            }
            self._send_json(HTTPStatus.OK, payload)
            return

        if self.path == "/api/skill/complete":
            skill_id = str(body.get("skill_id", "")).strip()
            skill_tree = read_json(CORE_DIR / "skill_tree.json")
            target_node = None
            for branch in skill_tree.get("branches", []):
                for node in branch.get("nodes", []):
                    if node.get("id") == skill_id:
                        target_node = node
                        break
            if not target_node:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Unknown skill"})
                return
            profile = read_json(CORE_DIR / "profile.json")
            completed = profile.setdefault("completed_skills", [])
            if skill_id not in completed:
                completed.append(skill_id)
                write_json(CORE_DIR / "profile.json", profile)
                apply_gamification(int(target_node.get("xp", 45)))
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/session/complete":
            pillar_id = str(body.get("pillar_id", "")).strip()
            progress = read_json(CORE_DIR / "progress.json")
            today = dt.date.today().isoformat()
            sessions = progress.setdefault("completed_sessions", [])
            already_done = any(
                s.get("date") == today and s.get("pillar_id") == pillar_id
                for s in sessions
            )
            if already_done:
                self._send_json(HTTPStatus.OK, build_state_payload())
                return
            entry = {
                "date": today,
                "pillar_id": pillar_id,
                "module": progress.get("active_module"),
            }
            sessions.append(entry)
            write_json(CORE_DIR / "progress.json", progress)

            gamification = read_json(CORE_DIR / "gamification.json")
            xp_key = f"pillar_{pillar_id}"
            xp_gain = int(gamification["xp_rewards"].get(xp_key, 25))
            skill_map = {
                "input": "lesen",
                "capture": "srs",
                "srs": "srs",
                "output": "sprechen",
            }
            apply_gamification(
                xp_gain,
                pillar_id=pillar_id,
                skill_id=skill_map.get(pillar_id),
            )
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/level-test/submit":
            answers_raw = body.get("answers", {})
            if not isinstance(answers_raw, dict):
                self._send_json(
                    HTTPStatus.BAD_REQUEST, {"error": "Expected answers mapping"}
                )
                return
            level_test_path = CORE_DIR / "level_test.json"
            if not level_test_path.exists():
                self._send_json(
                    HTTPStatus.NOT_FOUND, {"error": "Level test bank not found"}
                )
                return
            level_test_data = read_json(level_test_path)
            parsed_answers: dict[str, int] = {}
            for k, v in answers_raw.items():
                try:
                    parsed_answers[str(k)] = int(v)
                except (TypeError, ValueError):
                    continue

            q_ids_raw = body.get("question_ids")
            selected_q_ids = (
                [str(qid) for qid in q_ids_raw] if isinstance(q_ids_raw, list) else None
            )
            custom_q_raw = body.get("custom_questions")
            custom_questions = (
                [
                    q
                    for q in custom_q_raw
                    if isinstance(q, dict) and q.get("id") and "correct_index" in q
                ]
                if isinstance(custom_q_raw, list)
                else None
            )
            result = evaluate_level_test(
                parsed_answers,
                level_test_data,
                question_ids=selected_q_ids,
                custom_questions=custom_questions,
            )
            profile = read_json(CORE_DIR / "profile.json")
            prev_check = profile.get("last_level_check") or {}
            today_iso = dt.date.today().isoformat()
            already_checked_today = prev_check.get("date") == today_iso

            profile["last_level_check"] = result
            history = profile.setdefault("level_history", [])
            history.append(
                {
                    "date": result["date"],
                    "cefr_code": result["cefr_code"],
                    "score_pct": result["score_pct"],
                }
            )
            profile["level_history"] = history[-10:]
            write_json(CORE_DIR / "profile.json", profile)

            xp_earned = 0
            if not already_checked_today:
                base_xp = int(level_test_data.get("xp_reward", 30))
                xp_earned = apply_gamification(
                    base_xp + accuracy_bonus_xp(result.get("score_pct"), full_bonus=20, high_bonus=15),
                    skill_id="srs",
                )

            payload = build_state_payload()
            payload["level_test_result"] = {**result, "xp_earned": xp_earned}
            self._send_json(HTTPStatus.OK, payload)
            return

        if self.path == "/api/b2-audit/submit":
            b2_path = CORE_DIR / "b2_audit.json"
            b2_data = read_json(b2_path) if b2_path.exists() else {"xp_reward": 35, "topics": []}
            profile = read_json(CORE_DIR / "profile.json")
            prev_audit = profile.get("b2_audit") or {}
            today_iso = dt.date.today().isoformat()
            already_done_today = prev_audit.get("date") == today_iso

            ai_topics = body.get("ai_topics")
            if isinstance(ai_topics, list):
                result = evaluate_ai_b2_audit(ai_topics)
                if result["total"] <= 0:
                    self._send_json(
                        HTTPStatus.BAD_REQUEST,
                        {"error": "Expected at least one evaluated AI topic"},
                    )
                    return
            else:
                answers_raw = body.get("answers", {})
                topic_ids = body.get("topic_ids")
                if not isinstance(answers_raw, dict):
                    self._send_json(
                        HTTPStatus.BAD_REQUEST, {"error": "Expected answers mapping"}
                    )
                    return
                if not b2_path.exists():
                    self._send_json(
                        HTTPStatus.NOT_FOUND, {"error": "B2 audit bank not found"}
                    )
                    return
                parsed_answers: dict[str, int] = {}
                for k, v in answers_raw.items():
                    try:
                        parsed_answers[str(k)] = int(v)
                    except (TypeError, ValueError):
                        continue

                selected_topics = (
                    [str(t) for t in topic_ids] if isinstance(topic_ids, list) else None
                )
                q_ids_raw = body.get("question_ids")
                selected_q_ids = (
                    [str(qid) for qid in q_ids_raw] if isinstance(q_ids_raw, list) else None
                )
                result = evaluate_b2_audit(
                    parsed_answers,
                    b2_data,
                    topic_ids=selected_topics,
                    question_ids=selected_q_ids,
                )

                # Merge partial re-checks with previous topic scores if applicable
                if selected_topics is not None and prev_audit.get("topics"):
                    merged_map = {t["id"]: t for t in prev_audit["topics"]}
                    for t in result["topics"]:
                        merged_map[t["id"]] = t
                    ordered_topics = [
                        merged_map[str(t["id"])]
                        for t in b2_data.get("topics", [])
                        if str(t["id"]) in merged_map
                    ]
                    tot_c = sum(t["correct"] for t in ordered_topics)
                    tot_q = sum(t["total"] for t in ordered_topics)
                    result = {
                        "date": today_iso,
                        "correct": tot_c,
                        "total": tot_q,
                        "overall_pct": round((tot_c / tot_q) * 100) if tot_q > 0 else 0,
                        "topics": ordered_topics,
                        "gaps": [t["id"] for t in ordered_topics if t["has_gap"]],
                    }

            profile["b2_audit"] = result
            write_json(CORE_DIR / "profile.json", profile)

            xp_earned = 0
            if not already_done_today:
                base_xp = int(b2_data.get("xp_reward", 35))
                xp_earned = apply_gamification(
                    base_xp + accuracy_bonus_xp(result.get("overall_pct"), full_bonus=20, high_bonus=15),
                    skill_id="srs",
                )

            payload = build_state_payload()
            payload["b2_audit_result"] = {**result, "xp_earned": xp_earned}
            self._send_json(HTTPStatus.OK, payload)
            return

        if self.path == "/api/reset-tests":
            profile = read_json(CORE_DIR / "profile.json")
            profile["last_level_check"] = None
            profile["level_history"] = []
            profile["b2_audit"] = None
            profile["current_level_cefr"] = "B2 Beruf"
            profile["tests_reset_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
            write_json(CORE_DIR / "profile.json", profile)
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/reset-progress":
            defaults_dir = CORE_DIR / "defaults"
            old_profile = read_json(CORE_DIR / "profile.json")
            profile = read_json(defaults_dir / "profile.json")
            if old_profile.get("name"):
                profile["name"] = old_profile["name"]
            profile["full_reset_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
            write_json(CORE_DIR / "profile.json", profile)
            write_json(CORE_DIR / "progress.json", read_json(defaults_dir / "progress.json"))
            write_json(CORE_DIR / "essays.json", read_json(defaults_dir / "essays.json"))

            srs_path = CORE_DIR / "srs_cards.json"
            if srs_path.exists():
                srs_data = read_json(srs_path)
                today_str = dt.date.today().isoformat()
                for card in srs_data.get("cards", []):
                    card["interval_days"] = 1
                    card["next_review"] = today_str
                    card["ease_factor"] = 2.5
                    card["reps"] = 0
                    card["lapses"] = 0
                write_json(srs_path, srs_data)

            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/backup/restore":
            profile_in = body.get("profile")
            progress_in = body.get("progress")
            srs_in = body.get("srs")
            vocab_in = body.get("vocab")
            essays_in = body.get("essays")
            if (
                not isinstance(profile_in, dict)
                or not isinstance(progress_in, dict)
                or not isinstance(srs_in, dict)
                or not isinstance(srs_in.get("cards"), list)
                or not isinstance(vocab_in, dict)
                or not isinstance(vocab_in.get("words"), list)
            ):
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Невірний формат файлу бекапу. Обери експортований JSON із Deutsch C1 Studio."},
                )
                return
            restored_profile = normalize_profile(dict(profile_in))
            restored_profile["full_reset_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
            restored_progress = dict(progress_in)
            restored_progress.setdefault("active_module", "goethe_c1")
            restored_progress.setdefault("completed_sessions", [])
            restored_progress.setdefault("mistake_log", [])
            restored_essays = (
                dict(essays_in)
                if isinstance(essays_in, dict) and isinstance(essays_in.get("entries"), list)
                else {"entries": []}
            )
            write_json(CORE_DIR / "profile.json", restored_profile)
            write_json(CORE_DIR / "progress.json", restored_progress)
            write_json(CORE_DIR / "srs_cards.json", dict(srs_in))
            write_json(CORE_DIR / "vocab.json", dict(vocab_in))
            write_json(CORE_DIR / "essays.json", restored_essays)
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/vocab/add":
            word = str(body.get("word", "")).strip()
            translation_uk = str(body.get("translation_uk", "")).strip()
            level_raw = str(body.get("level", "C1")).strip().upper()
            level_val = level_raw if level_raw in {"B2", "C1"} else "C1"
            if not word or not translation_uk:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Потрібно вказати слово та переклад українською."},
                )
                return

            vocab_path = CORE_DIR / "vocab.json"
            vocab_data = (
                read_json(vocab_path) if vocab_path.exists() else {"words": []}
            )
            words = vocab_data.setdefault("words", [])
            norm_key = re.sub(r"\s+", " ", word.lower())
            if any(
                re.sub(r"\s+", " ", str(w.get("word", "")).lower()) == norm_key
                and str(w.get("level", "")).upper() == level_val
                for w in words
            ):
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": f"Слово «{word}» ({level_val}) вже є у словничку."},
                )
                return

            max_num = len(words)
            for item in words:
                m = re.match(r"^v-(\d+)$", str(item.get("id", "")))
                if m:
                    max_num = max(max_num, int(m.group(1)))

            new_entry = {
                "id": f"v-{max_num + 1:03d}",
                "level": level_val,
                "word": word,
                "translation_uk": translation_uk,
                "example": str(body.get("example", "")).strip(),
                "note": str(body.get("note", "")).strip(),
                "source": str(body.get("source", "")).strip(),
                "status": "learning",
                "added_at": dt.date.today().isoformat(),
            }
            words.append(new_entry)
            write_json(vocab_path, vocab_data)
            apply_gamification(10, skill_id="srs")
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/vocab/toggle":
            word_id = str(body.get("id", "")).strip()
            vocab_path = CORE_DIR / "vocab.json"
            if not vocab_path.exists():
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Vocab not found"})
                return
            vocab_data = read_json(vocab_path)
            found = False
            for item in vocab_data.get("words", []):
                if item.get("id") == word_id:
                    item["status"] = (
                        "mastered" if item.get("status") != "mastered" else "learning"
                    )
                    found = True
                    break
            if not found:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Word not found"})
                return
            write_json(vocab_path, vocab_data)
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/vocab/update":
            word_id = str(body.get("id", "")).strip()
            word = str(body.get("word", "")).strip()
            translation_uk = str(body.get("translation_uk", "")).strip()
            level_raw = str(body.get("level", "C1")).strip().upper()
            level_val = level_raw if level_raw in {"B2", "C1"} else "C1"
            if not word_id or not word or not translation_uk:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Потрібно вказати слово та переклад українською."},
                )
                return
            vocab_path = CORE_DIR / "vocab.json"
            if not vocab_path.exists():
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Vocab not found"})
                return
            vocab_data = read_json(vocab_path)
            words = vocab_data.get("words", [])
            norm_key = re.sub(r"\s+", " ", word.lower())
            if any(
                w.get("id") != word_id
                and re.sub(r"\s+", " ", str(w.get("word", "")).lower()) == norm_key
                and str(w.get("level", "")).upper() == level_val
                for w in words
            ):
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": f"Слово «{word}» ({level_val}) вже є у словничку."},
                )
                return
            found = False
            for item in words:
                if item.get("id") == word_id:
                    item["word"] = word
                    item["level"] = level_val
                    item["translation_uk"] = translation_uk
                    item["example"] = str(body.get("example", "")).strip()
                    item["note"] = str(body.get("note", "")).strip()
                    found = True
                    break
            if not found:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Word not found"})
                return
            write_json(vocab_path, vocab_data)
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/vocab/delete":
            word_id = str(body.get("id", "")).strip()
            vocab_path = CORE_DIR / "vocab.json"
            if not vocab_path.exists():
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Vocab not found"})
                return
            vocab_data = read_json(vocab_path)
            before = len(vocab_data.get("words", []))
            vocab_data["words"] = [
                w for w in vocab_data.get("words", []) if w.get("id") != word_id
            ]
            if len(vocab_data["words"]) == before:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Word not found"})
                return
            write_json(vocab_path, vocab_data)
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        if self.path == "/api/reading/complete":
            text_id = str(body.get("text_id", "")).strip()
            reading_path = CORE_DIR / "reading_texts.json"
            if not reading_path.exists():
                self._send_json(
                    HTTPStatus.NOT_FOUND, {"error": "Reading texts not found"}
                )
                return
            reading_data = read_json(reading_path)
            valid_ids = {t.get("id") for t in reading_data.get("texts", [])}
            if not text_id or (text_id not in valid_ids and not text_id.startswith("ai-")):
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Unknown text_id"})
                return

            profile = read_json(CORE_DIR / "profile.json")
            completed = profile.setdefault("completed_readings", [])
            xp_earned = 0
            if text_id not in completed:
                completed.append(text_id)
                write_json(CORE_DIR / "profile.json", profile)
                base_xp = int(reading_data.get("xp_reward", 25))
                bonus = accuracy_bonus_xp(body.get("accuracy_pct"), full_bonus=15, high_bonus=10)
                xp_earned = apply_gamification(base_xp + bonus, skill_id="lesen")

            payload = build_state_payload()
            payload["reading_xp_earned"] = xp_earned
            self._send_json(HTTPStatus.OK, payload)
            return

        if self.path == "/api/listening/complete":
            track_id = str(body.get("track_id", "")).strip()
            listening_path = CORE_DIR / "listening_tasks.json"
            if not listening_path.exists():
                self._send_json(
                    HTTPStatus.NOT_FOUND, {"error": "Listening tasks not found"}
                )
                return
            listening_data = read_json(listening_path)
            valid_ids = {t.get("id") for t in listening_data.get("tracks", [])}
            if not track_id or (track_id not in valid_ids and not track_id.startswith("ai-")):
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Unknown track_id"})
                return

            profile = read_json(CORE_DIR / "profile.json")
            completed = profile.setdefault("completed_listenings", [])
            xp_earned = 0
            if track_id not in completed:
                completed.append(track_id)
                write_json(CORE_DIR / "profile.json", profile)
                base_xp = int(listening_data.get("xp_reward", 25))
                bonus = accuracy_bonus_xp(body.get("accuracy_pct"), full_bonus=25, high_bonus=15)
                xp_earned = apply_gamification(base_xp + bonus, skill_id="hoeren")

            payload = build_state_payload()
            payload["listening_xp_earned"] = xp_earned
            self._send_json(HTTPStatus.OK, payload)
            return

        if self.path == "/api/sprachbausteine/complete":
            task_id = str(body.get("task_id", "")).strip()
            sb_path = CORE_DIR / "sprachbausteine.json"
            if not sb_path.exists():
                self._send_json(
                    HTTPStatus.NOT_FOUND, {"error": "Sprachbausteine not found"}
                )
                return
            sb_data = read_json(sb_path)
            valid_ids = {t.get("id") for t in sb_data.get("tasks", [])}
            if not task_id or (task_id not in valid_ids and not task_id.startswith("ai-")):
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Unknown task_id"})
                return

            profile = read_json(CORE_DIR / "profile.json")
            completed = profile.setdefault("completed_sprachbausteine", [])
            xp_earned = 0
            if task_id not in completed:
                completed.append(task_id)
                write_json(CORE_DIR / "profile.json", profile)
                base_xp = int(sb_data.get("xp_reward", 30))
                bonus = accuracy_bonus_xp(body.get("accuracy_pct"), full_bonus=25, high_bonus=15)
                xp_earned = apply_gamification(base_xp + bonus, skill_id="lesen")

            payload = build_state_payload()
            payload["sprachbausteine_xp_earned"] = xp_earned
            self._send_json(HTTPStatus.OK, payload)
            return

        if self.path == "/api/exam-reading/complete":
            task_id = str(body.get("task_id", "")).strip()
            er_path = CORE_DIR / "exam_reading.json"
            if not er_path.exists():
                self._send_json(
                    HTTPStatus.NOT_FOUND, {"error": "Exam reading not found"}
                )
                return
            er_data = read_json(er_path)
            valid_ids = {t.get("id") for t in er_data.get("tasks", [])}
            if not task_id or (task_id not in valid_ids and not task_id.startswith("ai-")):
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Unknown task_id"})
                return

            profile = read_json(CORE_DIR / "profile.json")
            completed = profile.setdefault("completed_exam_readings", [])
            xp_earned = 0
            if task_id not in completed:
                completed.append(task_id)
                write_json(CORE_DIR / "profile.json", profile)
                base_xp = int(er_data.get("xp_reward", 30))
                bonus = accuracy_bonus_xp(body.get("accuracy_pct"), full_bonus=25, high_bonus=15)
                xp_earned = apply_gamification(base_xp + bonus, skill_id="lesen")

            payload = build_state_payload()
            payload["exam_reading_xp_earned"] = xp_earned
            self._send_json(HTTPStatus.OK, payload)
            return

        if self.path == "/api/quest/complete":
            quest_id = str(body.get("quest_id", "")).strip()
            quests_path = CORE_DIR / "quests.json"
            quests_data = (
                read_json(quests_path) if quests_path.exists() else {"quests": []}
            )
            valid_ids = {q.get("id") for q in quests_data.get("quests", [])}
            is_ai_quest = quest_id.startswith("ai-quest-")
            if not quest_id or (quest_id not in valid_ids and not is_ai_quest):
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Unknown quest_id"})
                return

            try:
                trust_val = max(0, min(100, int(body.get("final_trust", 50))))
            except (TypeError, ValueError):
                trust_val = 50

            profile = read_json(CORE_DIR / "profile.json")
            completed = profile.setdefault("completed_quests", [])
            xp_earned = 0
            if quest_id not in completed:
                completed.append(quest_id)
                write_json(CORE_DIR / "profile.json", profile)
                base_xp = int(quests_data.get("xp_reward", 35))
                bonus = 20 if trust_val >= 80 else (10 if trust_val >= 50 else 0)
                xp_earned = apply_gamification(base_xp + bonus, skill_id="sprechen")

            payload = build_state_payload()
            payload["quest_xp_earned"] = xp_earned
            self._send_json(HTTPStatus.OK, payload)
            return

        if self.path == "/api/game/complete":
            game_type = str(body.get("game_type", "")).strip()
            if game_type not in {
                "blitz",
                "style_upgrade",
                "sentence_builder",
                "swipe",
                "bomb",
                "runner",
                "snake",
            }:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Unknown game_type"})
                return
            try:
                score = max(0, int(body.get("score", 0)))
                max_score = max(1, int(body.get("max_score", 1)))
            except (TypeError, ValueError):
                score, max_score = 0, 1

            profile = read_json(CORE_DIR / "profile.json")
            stats = profile.setdefault("game_stats", {"games_played": 0, "blitz_best": 0})
            stats["games_played"] = int(stats.get("games_played", 0)) + 1
            if game_type == "blitz":
                stats["blitz_best"] = max(int(stats.get("blitz_best", 0)), score)
                raw_xp = min(40, max(5, round(score * 1.5))) if score > 0 else 0
                skill_id = "srs"
            elif game_type in {"runner", "snake"}:
                stats[f"{game_type}_best"] = max(int(stats.get(f"{game_type}_best", 0)), score)
                raw_xp = min(45, max(5, round(score * 3))) if score > 0 else 0
                skill_id = "srs"
            elif game_type == "style_upgrade":
                ratio = min(1.0, score / max_score)
                raw_xp = min(45, max(8, round(10 + ratio * 30))) if score > 0 else 5
                skill_id = "schreiben"
            else:
                ratio = min(1.0, score / max_score)
                raw_xp = min(45, max(8, round(10 + ratio * 30))) if score > 0 else 5
                skill_id = "srs"

            write_json(CORE_DIR / "profile.json", profile)
            xp_earned = apply_gamification(raw_xp, skill_id=skill_id) if raw_xp > 0 else 0
            payload = build_state_payload()
            payload["game_xp_earned"] = xp_earned
            self._send_json(HTTPStatus.OK, payload)
            return

        if self.path == "/api/mock-exam/complete":
            module_id = str(body.get("module", "goethe_c1")).strip() or "goethe_c1"
            raw_sections = body.get("sections", {})
            if not isinstance(raw_sections, dict):
                raw_sections = {}

            def clamp_pct(key: str) -> int:
                try:
                    return max(0, min(100, int(round(float(raw_sections.get(key, 0))))))
                except (TypeError, ValueError):
                    return 0

            sections = {
                "lesen": clamp_pct("lesen"),
                "sprachbausteine": clamp_pct("sprachbausteine"),
                "hoeren": clamp_pct("hoeren"),
                "schreiben": clamp_pct("schreiben"),
            }
            total_pct = round(sum(sections.values()) / 4)
            passed = total_pct >= 60

            profile = normalize_profile(read_json(CORE_DIR / "profile.json"))
            history = list(profile.get("mock_exam_history") or [])
            entry = {
                "date": dt.date.today().isoformat(),
                "module": module_id,
                "sections": sections,
                "total_pct": total_pct,
                "passed": passed,
            }
            history.append(entry)
            profile["mock_exam_history"] = history[-20:]
            profile["skill_xp"]["lesen"] = int(profile["skill_xp"].get("lesen", 0)) + 20
            profile["skill_xp"]["hoeren"] = int(profile["skill_xp"].get("hoeren", 0)) + 20
            write_json(CORE_DIR / "profile.json", profile)

            raw_xp = 60 + (25 if passed else 0) + (20 if total_pct >= 80 else 0)
            xp_earned = apply_gamification(raw_xp, skill_id="schreiben")
            payload = build_state_payload()
            payload["mock_exam_result"] = {**entry, "xp_earned": xp_earned}
            self._send_json(HTTPStatus.OK, payload)
            return

        if self.path == "/api/speaking/complete":
            task_id = str(body.get("task_id", "")).strip()
            valid_ids: set[str] = set()
            for mod in load_modules():
                for t in mod.get("sample_tasks", []):
                    if t.get("prompt_mode") == "sprechen" and t.get("id"):
                        valid_ids.add(str(t["id"]))
            if not task_id or (task_id not in valid_ids and not task_id.startswith("ai-")):
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Unknown speaking task_id"})
                return

            profile = normalize_profile(read_json(CORE_DIR / "profile.json"))
            completed = profile.setdefault("completed_speakings", [])
            xp_earned = 0
            if task_id not in completed:
                completed.append(task_id)
                write_json(CORE_DIR / "profile.json", profile)
                bonus = accuracy_bonus_xp(body.get("ai_score_pct"), full_bonus=20, high_bonus=12)
                if bonus == 0:
                    wc = int(body.get("word_count") or 0)
                    rm = int(body.get("used_redemittel_count") or 0)
                    if wc >= 60 or rm >= 2:
                        bonus = 10
                xp_earned = apply_gamification(30 + bonus, skill_id="sprechen")

            payload = build_state_payload()
            payload["speaking_xp_earned"] = xp_earned
            self._send_json(HTTPStatus.OK, payload)
            return

        if self.path == "/api/umformung/complete":
            umf_path = CORE_DIR / "umformung.json"
            umf_data = read_json(umf_path) if umf_path.exists() else {"items": []}
            valid_ids = {str(it.get("id")) for it in umf_data.get("items", []) if it.get("id")}
            raw_ids: list[str] = []
            if isinstance(body.get("item_ids"), list):
                raw_ids = [str(x).strip() for x in body["item_ids"] if str(x).strip()]
            elif body.get("item_id"):
                raw_ids = [str(body["item_id"]).strip()]
            valid_incoming = [
                iid for iid in raw_ids if iid in valid_ids or iid.startswith("ai-")
            ]
            if not valid_incoming:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Unknown umformung item_id"})
                return

            profile = normalize_profile(read_json(CORE_DIR / "profile.json"))
            completed = profile.setdefault("completed_umformung", [])
            newly_added: list[str] = []
            for iid in valid_incoming:
                if iid not in completed:
                    completed.append(iid)
                    newly_added.append(iid)
            xp_earned = 0
            if newly_added:
                write_json(CORE_DIR / "profile.json", profile)
                xp_per_item = int(umf_data.get("xp_per_item", 12))
                xp_earned = apply_gamification(
                    min(72, len(newly_added) * xp_per_item), skill_id="schreiben"
                )

            payload = build_state_payload()
            payload["umformung_xp_earned"] = xp_earned
            self._send_json(HTTPStatus.OK, payload)
            return

        if self.path == "/api/essays/add":
            topic_title = str(body.get("topic_title", "")).strip()
            text = str(body.get("text", "")).strip()
            if not topic_title or not text:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Both topic_title and text are required"},
                )
                return
            raw_scores = body.get("scores", {})
            if not isinstance(raw_scores, dict):
                raw_scores = {}

            def clamp_score(key: str) -> int:
                try:
                    val = int(raw_scores.get(key, 3))
                except (TypeError, ValueError):
                    val = 3
                return max(1, min(5, val))

            scores = {
                "task_fulfillment": clamp_score("task_fulfillment"),
                "coherence": clamp_score("coherence"),
                "lexis_register": clamp_score("lexis_register"),
                "grammar_accuracy": clamp_score("grammar_accuracy"),
            }
            total_score = sum(scores.values())
            essays_path = CORE_DIR / "essays.json"
            essays_data = read_json(essays_path) if essays_path.exists() else {"entries": []}
            entries = essays_data.setdefault("entries", [])
            max_num = 0
            for item in entries:
                match = re.search(r"(\d+)$", str(item.get("id", "")))
                if match:
                    max_num = max(max_num, int(match.group(1)))

            new_entry = {
                "id": f"essay-{max_num + 1:03d}",
                "date": dt.date.today().isoformat(),
                "module": str(body.get("module", "goethe_c1")).strip() or "goethe_c1",
                "topic_title": topic_title,
                "text": text,
                "word_count": len(text.split()),
                "scores": scores,
                "total_score": total_score,
                "max_score": 20,
                "feedback": str(body.get("feedback", "")).strip(),
            }
            entries.append(new_entry)
            write_json(essays_path, essays_data)
            essay_xp = apply_gamification(15 + total_score, skill_id="schreiben")
            payload = build_state_payload()
            payload["essay_xp_earned"] = essay_xp
            self._send_json(HTTPStatus.OK, payload)
            return

        if self.path == "/api/essays/delete":
            essay_id = str(body.get("id", "")).strip()
            essays_path = CORE_DIR / "essays.json"
            if not essays_path.exists():
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Essays not found"})
                return
            essays_data = read_json(essays_path)
            before = len(essays_data.get("entries", []))
            essays_data["entries"] = [
                e for e in essays_data.get("entries", []) if e.get("id") != essay_id
            ]
            if len(essays_data["entries"]) == before:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Essay not found"})
                return
            write_json(essays_path, essays_data)
            self._send_json(HTTPStatus.OK, build_state_payload())
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found"})


def main(host: str = "127.0.0.1", port: int = 8765) -> None:
    """Start the local C1 studio server."""
    ensure_user_files()
    server = ThreadingHTTPServer((host, port), StudioHandler)
    print(f"Deutsch C1 Studio running at http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()


if __name__ == "__main__":
    main()
