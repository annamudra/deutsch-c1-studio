#!/usr/bin/env python3
"""Build static GitHub Pages bundle into docs/ from web/ and core/ data."""

from __future__ import annotations

import datetime as dt
import json
import shutil
from pathlib import Path

import server

ROOT_DIR = Path(__file__).resolve().parent
WEB_DIR = ROOT_DIR / "web"
DOCS_DIR = ROOT_DIR / "docs"


def clean_template_profile() -> dict:
    """Return a clean starter profile without personal data for public GitHub Pages."""
    return {
        "name": "Мандрівниця C1",
        "current_level_cefr": "B2 Beruf",
        "target_level_cefr": "C1",
        "xp": 0,
        "level": 1,
        "streak_days": 0,
        "streak_shields": 1,
        "daily_xp_goal": 60,
        "habit_reminder_time": "19:00",
        "habit_reminder_enabled": True,
        "unlocked_achievements": [],
        "completed_skills": [],
        "completed_readings": [],
        "unlocked_gear": ["boots_basic"],
        "daily_activity": {},
        "last_level_check": None,
        "level_history": [],
        "b2_audit": None,
    }


def clean_template_progress() -> dict:
    """Return a clean starter progress object for public GitHub Pages."""
    return {
        "active_module": "goethe_c1",
        "streak_days": 0,
        "completed_sessions": [],
        "mistake_log": [],
    }


def build_docs() -> None:
    """Copy frontend assets to docs/ and generate sanitized static_data.json."""
    if DOCS_DIR.exists():
        shutil.rmtree(DOCS_DIR)
    shutil.copytree(WEB_DIR, DOCS_DIR)

    payload = server.build_state_payload()
    payload["profile"] = clean_template_profile()
    payload["progress"] = clean_template_progress()
    payload["essays"] = {"entries": []}
    payload["level_info"] = server.compute_level(
        0, payload.get("gamification", {}).get("levels", [])
    )
    payload["today"] = dt.date.today().isoformat()

    static_data_path = DOCS_DIR / "static_data.json"
    with static_data_path.open("w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
        handle.write("\n")

    # Disable Jekyll processing on GitHub Pages
    (DOCS_DIR / ".nojekyll").write_text("", encoding="utf-8")
    print(f"Built static GitHub Pages bundle in {DOCS_DIR}")


if __name__ == "__main__":
    build_docs()
