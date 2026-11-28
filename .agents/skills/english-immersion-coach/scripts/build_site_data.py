#!/usr/bin/env python3
"""
Build lightweight static index JSON for the GitHub Pages iOS PWA (`docs/data/lessons-index.json`).
Pure Python standard library (zero external dependencies).
"""

from __future__ import annotations

import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
LESSONS_DIR = ROOT / "lessons"
OUT_PATH = ROOT / "docs" / "data" / "lessons-index.json"


def extract_title(md_path: Path, fallback: str) -> str:
    if not md_path.exists():
        return fallback
    for line in md_path.read_text(encoding="utf-8", errors="replace").splitlines():
        s = line.strip()
        if s.startswith("# "):
            return s[2:].strip()
    return fallback


def extract_meta(md_path: Path) -> dict[str, str]:
    meta: dict[str, str] = {}
    if not md_path.exists():
        return meta
    for line in md_path.read_text(encoding="utf-8", errors="replace").splitlines()[:25]:
        m = re.match(r"^\s*[-*]\s*\*\*([^*]+)\*\*\s*[:：]\s*(.+)$", line)
        if m:
            k = m.group(1).strip().lower()
            v = m.group(2).strip()
            meta[k] = v
    return meta


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    lessons = []
    if LESSONS_DIR.exists():
        for d in sorted(LESSONS_DIR.iterdir(), reverse=True):
            if not d.is_dir() or d.name.startswith("."):
                continue
            src = d / "source.md"
            notes = d / "study-notes.md"
            assess = d / "assessment.md"
            audio_dir = d / "audio"
            audio_files = (
                sorted(f.name for f in audio_dir.glob("*.mp3"))
                if audio_dir.exists()
                else []
            )
            meta = extract_meta(src)
            lessons.append(
                {
                    "slug": d.name,
                    "title": extract_title(src, d.name),
                    "source": meta.get("source", ""),
                    "url": meta.get("url", ""),
                    "level": meta.get("level", ""),
                    "format": meta.get("format", ""),
                    "has_source": src.exists(),
                    "has_notes": notes.exists(),
                    "has_assessment": assess.exists(),
                    "audio_files": audio_files,
                }
            )

    payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "repo": "YuanG1944/English-learning",
        "branch": "main",
        "lessons": lessons,
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Generated {OUT_PATH.relative_to(ROOT)} ({len(lessons)} lessons)")


if __name__ == "__main__":
    main()
