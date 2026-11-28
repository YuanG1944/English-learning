# Mac Hermes Agent + 飞书 + iOS 三端联动接入指南

本仓库 (`YuanG1944/English-learning`) 作为三端唯一数据源（Single Source of Truth）：
- **电脑端 Antigravity**：深度精读、长写作批改、通关测试、Skill 迭代。
- **iOS 手机端 PWA 网页**（GitHub Pages）：通勤盲读原文、原生英文朗读、FSRS 词卡复习与一键回写。
- **Mac 端 Hermes Agent + 飞书**：随时发语音/文字练口语复述、随手发链接建课、每日飞书定时推送到期复习。

---

## 第一步：开启 GitHub Pages（iOS 手机网页，10 秒完成）

1. 打开 GitHub 仓库页面：`https://github.com/YuanG1944/English-learning/settings/pages`
2. **Build and deployment → Source** 选择 `Deploy from a branch`。
3. **Branch** 选择 `main`，目录选择 **`/docs`**，点击 **Save**。
4. 等待约 1 分钟，在 iOS Safari 打开：
   `https://yuang1944.github.io/English-learning/`
5. 点击底部 **分享图标 → 添加到主屏幕**，即可像原生 App 一样使用。

> **可选（开启手机网页一键回写 `vocab.json`）**：
> 在 GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** 创建一个仅授权 `YuanG1944/English-learning` 仓库 `Contents: Read and write` 权限的 Token，填到手机网页的 **设置（Settings）** 页（仅存于本机浏览器 `localStorage`）。不填也能免费浏览与刷卡，并可一键复制复习结果发给飞书里的 Hermes 同步。

---

## 第二步：让 Mac 上的 Hermes 接入本仓库（飞书一句搞定）

直接把下面这段指令发给飞书里的 **Hermes Agent**（按你 Mac 的实际习惯可微调路径和提醒时间）：

```text
请帮我把我的个人英语学习仓库接入到你的工作流里，具体做以下 4 件事：

1. 在本地目录 ~/Documents/English-learning 克隆仓库：
   git clone https://github.com/YuanG1944/English-learning.git ~/Documents/English-learning
   （如果已存在则执行 git pull --rebase）

2. 将仓库里的 Skill `.agents/skills/english-immersion-coach` 挂载/链接到你的 skills 目录（如 ~/.hermes/skills/english-immersion-coach），阅读其中的 SKILL.md、AGENTS.md 和 profile.md。

3. 以后我在飞书跟你说“开始英语学习”、“练口语”、“英语复习”、“把这个链接建成英语课”或发英文语音/文章链接时，严格按 `english-immersion-coach` 的规则执行：
   - 每次开始前先在 ~/Documents/English-learning 执行 `git pull --rebase`
   - 词汇入库和 FSRS 复习只通过 `python3 .agents/skills/english-immersion-coach/scripts/srs_fsrs.py` 操作
   - 阶段结束或更新进度后，运行 `python3 .agents/skills/english-immersion-coach/scripts/build_site_data.py`，再 `git add -A && git commit -m "study: <简短进度>" && git push`

4. 帮我配置一个定时任务（每天早上 08:30）：在 ~/Documents/English-learning 先 `git pull --rebase`，运行 `python3 .agents/skills/english-immersion-coach/scripts/srs_fsrs.py due --limit 5`。如果今天有到期词汇，就在飞书发给我一段 3 分钟主动回忆小测（别直接剧透答案）；如果没有到期词汇且有进行中的课程，就提醒我当前停在哪一步。

做完后回复我确认状态，并告诉我能否正常 push 到 GitHub。
```

---

## 第三步：可选增强（在 Mac 上开启视频字幕 & 精听音频）

如果希望在飞书里丢一个 YouTube 链接给 Hermes，它就能自动抓干净字幕并生成精听朗读 mp3，可以在 Mac 上让 Hermes 顺手装两个轻量包：

```bash
pip3 install edge-tts youtube-transcript-api
```

---

## 日常三端配合节奏示例

- **早上通勤（飞书 + iOS 网页）**：收到 Hermes 8:30 的飞书复习推送，花 3 分钟回复完成热身；或者在 iOS 主屏幕点开学习网页盲看今天文章 + 听朗读。
- **午休/散步（飞书语音）**：在飞书给 Hermes 发几条英文语音，做当前文章的 3–5 轮口语复述问答，Hermes 集中批改并自动 `git push`。
- **晚上回电脑（Antigravity）**：说一句“继续今天的学习”，自动 `git pull` 拉下白天所有记录，做深度写作改写与通关测试，通过后解锁下一篇！
