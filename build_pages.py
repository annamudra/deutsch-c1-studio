#!/usr/bin/env python3
"""Build static GitHub Pages bundle into docs/ from web/ and core/ data."""

from __future__ import annotations

import datetime as dt
import json
import re
import shutil
from pathlib import Path

import server

ROOT_DIR = Path(__file__).resolve().parent
WEB_DIR = ROOT_DIR / "web"
DOCS_DIR = ROOT_DIR / "docs"


DEFAULTS_DIR = ROOT_DIR / "core" / "defaults"


def clean_template_profile() -> dict:
    """Return a clean starter profile (core/defaults/profile.json) without personal data."""
    return server.read_json(DEFAULTS_DIR / "profile.json")


def clean_template_progress() -> dict:
    """Return a clean starter progress object (core/defaults/progress.json)."""
    return server.read_json(DEFAULTS_DIR / "progress.json")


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

    # Bust browser/CDN cache for local CSS/JS assets on every build
    build_ver = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d%H%M%S")
    docs_index = DOCS_DIR / "index.html"
    if docs_index.exists():
        html = docs_index.read_text(encoding="utf-8")
        html = re.sub(
            r'((?:href|src)=")(?!https?:)([^"?]+\.(?:css|js))(")',
            rf"\1\2?v={build_ver}\3",
            html,
        )
        docs_index.write_text(html, encoding="utf-8")

    # Stamp service worker cache version so PWA updates seamlessly
    docs_sw = DOCS_DIR / "sw.js"
    if docs_sw.exists():
        sw_text = docs_sw.read_text(encoding="utf-8").replace("__BUILD_VER__", build_ver)
        docs_sw.write_text(sw_text, encoding="utf-8")

    print(f"Built static GitHub Pages bundle in {DOCS_DIR}")


if __name__ == "__main__":
    build_docs()
