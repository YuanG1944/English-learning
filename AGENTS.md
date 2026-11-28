# English Learning Workspace Instructions

This repository is a personal English immersion workspace powered by the local skill [`english-immersion-coach`](.agents/skills/english-immersion-coach/SKILL.md).

- When the user starts or continues a study session (e.g., "开始今天的学习", "继续", "找新文章/视频", "复习", "通关测试"), activate `english-immersion-coach` and follow its startup protocol: read `profile.md`, `dashboard.md`, `memory/mistakes.md`, and run `srs_fsrs.py due`.
- Keep isolated quick translation or vocabulary questions lightweight and unlogged unless the user asks to save them.
- Always update `dashboard.md`, `memory/mistakes.md`, and `memory/vocab.json` (via `srs_fsrs.py`) at phase transitions.
