# English Learning Workspace Instructions

This repository is a personal English immersion workspace powered by the local skill [`english-immersion-coach`](.agents/skills/english-immersion-coach/SKILL.md).

- When the user starts or continues a study session (e.g., "开始今天的学习", "继续", "找新文章/视频", "复习", "通关测试"), activate `english-immersion-coach` and follow its startup protocol:
  1. Run `git pull --rebase` first to sync progress from other devices (Mac Hermes / iOS PWA).
  2. Read `profile.md`, `dashboard.md`, `memory/mistakes.md`, and run `srs_fsrs.py due`.
- Keep isolated quick translation or vocabulary questions lightweight and unlogged unless the user asks to save them.
- Always update `dashboard.md`, `memory/mistakes.md`, and `memory/vocab.json` (via `srs_fsrs.py`) at phase transitions, then run `python .agents/skills/english-immersion-coach/scripts/build_site_data.py` and commit/push changes so iOS and Mac stay in sync.
- **Feishu Docs Auto-Sync (`lark-cli`)**: Whenever a new lesson's `source.md` (or cleaned transcript) is created in Step 1, automatically mirror a clean copy to the user's Feishu Drive folder `English Immersion` (`CN6efJ2xwl2P8cdN6Wpci90inie`) using `HERMES_HOME=~/.hermes/profiles/pc lark-cli docs +create --doc-format markdown --parent-token CN6efJ2xwl2P8cdN6Wpci90inie --title "YYYY-MM-DD | <Title>" --content "@./lessons/<slug>/source.md" --as user` (bound to the utility Hermes `pc` app `cli_aa56e92835789bb0`, never the fitness app), record the returned Feishu Doc URL in `source.md` and `dashboard.md`, and share the clickable Feishu Doc link with the user.
  - **Multi-Device Fallback**: If running on another computer or learning device that cannot operate Feishu (`lark-cli` unavailable or unauthenticated), mark `- **Feishu Doc**: pending` in `source.md`, commit and push to the GitHub branch, and let this Mac mini `git pull` the latest branch to run the `lark-cli` upload and write back the Feishu Doc URL.
  - **Reading Learner Stumble Comments**: When the learner highlights unknown words as comments in the Feishu Doc, pull them directly via `HERMES_HOME=~/.hermes/profiles/pc lark-cli drive +list-comments --url "<feishu_doc_url>" --solved-status all --as user`.
