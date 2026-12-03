#!/usr/bin/env python3
"""Build static GitHub Pages bundle into docs/ from web/ and core/ data."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import server

ROOT_DIR = Path(__file__).resolve().parent
WEB_DIR = ROOT_DIR / "web"
DOCS_DIR = ROOT_DIR / "docs"


def build_docs() -> None:
    """Copy frontend assets to docs/ and generate static_data.json."""
    if DOCS_DIR.exists():
        shutil.rmtree(DOCS_DIR)
    shutil.copytree(WEB_DIR, DOCS_DIR)

    payload = server.build_state_payload()
    static_data_path = DOCS_DIR / "static_data.json"
    with static_data_path.open("w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
        handle.write("\n")

    # Disable Jekyll processing on GitHub Pages
    (DOCS_DIR / ".nojekyll").write_text("", encoding="utf-8")
    print(f"Built static GitHub Pages bundle in {DOCS_DIR}")


if __name__ == "__main__":
    build_docs()
