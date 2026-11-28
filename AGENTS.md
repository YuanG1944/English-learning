# English Learning Workspace Instructions

This repository is a personal English immersion workspace powered by the local skill [`english-immersion-coach`](.agents/skills/english-immersion-coach/SKILL.md).

- When the user starts or continues a study session (e.g., "开始今天的学习", "继续", "找新文章/视频", "复习", "通关测试"), activate `english-immersion-coach` and follow its startup protocol:
  1. Run `git pull --rebase` first to sync progress from other devices (Mac Hermes / iOS PWA).
  2. Read `profile.md`, `dashboard.md`, `memory/mistakes.md`, and run `srs_fsrs.py due`.
- Keep isolated quick translation or vocabulary questions lightweight and unlogged unless the user asks to save them.
- Always update `dashboard.md`, `memory/mistakes.md`, and `memory/vocab.json` (via `srs_fsrs.py`) at phase transitions, then run `python .agents/skills/english-immersion-coach/scripts/build_site_data.py` and commit/push changes so iOS and Mac stay in sync.
