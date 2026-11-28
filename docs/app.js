/* English Immersion Coach — iOS-first GitHub Pages PWA */
(() => {
  "use strict";

  const REPO_OWNER = "YuanG1944";
  const REPO_NAME = "English-learning";
  const BRANCH = "main";
  const RAW_BASE = `https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/${BRANCH}`;
  const API_BASE = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}`;

  const STORAGE_TOKEN = "engcoach_gh_pat";
  const STORAGE_PENDING = "engcoach_pending_reviews_v1";
  const STORAGE_VOCAB_CACHE = "engcoach_vocab_cache_v1";
  const STORAGE_TTS_VOICE = "engcoach_tts_voice";
  const STORAGE_TTS_RATE = "engcoach_tts_rate";

  // FSRS-4.5 parameters (identical to scripts/srs_fsrs.py)
  const W = [
    0.4072, 1.1829, 3.1262, 15.4722,
    7.2102, 0.5316, 1.0651, 0.0234,
    1.616, 0.1544, 1.0824, 1.9813,
    0.0953, 0.2975, 2.2042, 0.2407,
    2.9466,
  ];
  const REQUEST_RETENTION = 0.9;
  const MAX_INTERVAL = 365;
  const FACTOR = 19 / 81;
  const DECAY = -0.5;

  const state = {
    vocab: { schema_version: 1, cards: [] },
    vocabSha: null,
    dashboardMd: "",
    mistakesMd: "",
    lessons: [],
    currentLessonSlug: "",
    currentDocTab: "source",
    lessonDocCache: {},
    cardMode: "due",
    revealed: false,
    pendingReviews: loadJSON(STORAGE_PENDING, []),
    voices: [],
    ttsRate: parseFloat(localStorage.getItem(STORAGE_TTS_RATE) || "1") || 1,
    ttsVoiceName: localStorage.getItem(STORAGE_TTS_VOICE) || "",
  };

  // ---------- Helpers ----------
  function $(id) {
    return document.getElementById(id);
  }

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // ignore storage quota issues
    }
  }

  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function addDays(isoDate, days) {
    const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + days));
    return dt.toISOString().slice(0, 10);
  }

  function daysBetween(startIso, endIso) {
    if (!startIso) return 0;
    const [y1, m1, d1] = startIso.slice(0, 10).split("-").map(Number);
    const [y2, m2, d2] = endIso.slice(0, 10).split("-").map(Number);
    const t1 = Date.UTC(y1, m1 - 1, d1);
    const t2 = Date.UTC(y2, m2 - 1, d2);
    return Math.round((t2 - t1) / 86400000);
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
  }

  function base64ToUtf8(b64) {
    const bin = atob(b64.replace(/\n/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder("utf-8").decode(bytes);
  }

  // ---------- FSRS-4.5 Math ----------
  function initStability(rating) {
    return Math.max(0.1, W[rating - 1]);
  }

  function initDifficulty(rating) {
    return clamp(W[4] - Math.exp(W[5] * (rating - 1)) + 1.0, 1.0, 10.0);
  }

  function retrievability(elapsed, stability) {
    if (stability <= 0) return 0;
    return Math.pow(1.0 + (FACTOR * Math.max(0, elapsed)) / stability, DECAY);
  }

  function nextInterval(stability) {
    const raw = (stability / FACTOR) * (Math.pow(REQUEST_RETENTION, 1.0 / DECAY) - 1.0);
    return Math.round(clamp(raw, 1, MAX_INTERVAL));
  }

  function nextDifficulty(d, rating) {
    const d0Easy = initDifficulty(4);
    const nextD = d - W[6] * (rating - 3);
    return clamp(W[7] * d0Easy + (1.0 - W[7]) * nextD, 1.0, 10.0);
  }

  function nextRecallStability(d, s, r, rating) {
    const hardPenalty = rating === 2 ? W[15] : 1.0;
    const easyBonus = rating === 4 ? W[16] : 1.0;
    const ns =
      s *
      (1.0 +
        Math.exp(W[8]) *
          (11.0 - d) *
          Math.pow(s, -W[9]) *
          (Math.exp(W[10] * (1.0 - r)) - 1.0) *
          hardPenalty *
          easyBonus);
    return Math.max(0.1, ns);
  }

  function nextForgetStability(d, s, r) {
    const ns =
      W[11] *
      Math.pow(d, -W[12]) *
      (Math.pow(s + 1.0, W[13]) - 1.0) *
      Math.exp(W[14] * (1.0 - r));
    return Math.max(0.1, Math.min(ns, s));
  }

  function computeReviewOutcome(card, rating, refDate = todayStr()) {
    let newS, newD, interval, newState;
    let lapses = Number(card.lapses || 0);
    const reps = Number(card.reps || 0);

    if (reps === 0 || Number(card.stability || 0) <= 0) {
      newS = initStability(rating);
      newD = initDifficulty(rating);
      if (rating === 1) {
        lapses += 1;
        interval = 1;
        newState = "relearning";
      } else {
        interval = nextInterval(newS);
        newState = "review";
      }
    } else {
      const elapsed = Math.max(1, daysBetween(card.last_review, refDate));
      const oldS = Number(card.stability);
      const oldD = Number(card.difficulty);
      const r = retrievability(elapsed, oldS);
      newD = nextDifficulty(oldD, rating);
      if (rating === 1) {
        newS = nextForgetStability(oldD, oldS, r);
        lapses += 1;
        interval = 1;
        newState = "relearning";
      } else {
        newS = nextRecallStability(oldD, oldS, r, rating);
        interval = nextInterval(newS);
        newState = newS >= 21.0 ? "mature" : "review";
      }
    }

    return {
      stability: Math.round(newS * 100) / 100,
      difficulty: Math.round(newD * 100) / 100,
      interval,
      lapses,
      reps: reps + 1,
      state: newState,
      last_review: refDate,
      next_review: addDays(refDate, interval),
      updated_at: refDate,
    };
  }

  function getDueCards() {
    const today = todayStr();
    const cards = state.vocab.cards || [];
    const due = cards.filter((c) => !c.next_review || c.next_review.slice(0, 10) <= today);
    due.sort((a, b) => {
      const oa = daysBetween(a.next_review || today, today) / Math.max(1, Number(a.stability || 0.5));
      const ob = daysBetween(b.next_review || today, today) / Math.max(1, Number(b.stability || 0.5));
      if (ob !== oa) return ob - oa;
      const la = Number(a.lapses || 0);
      const lb = Number(b.lapses || 0);
      if (lb !== la) return lb - la;
      return Number(a.stability || 0) - Number(b.stability || 0);
    });
    return due;
  }

  // ---------- Lightweight Safe Markdown Renderer ----------
  function renderInline(text) {
    let s = escapeHtml(text);
    s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    return s;
  }

  function renderMarkdown(md) {
    if (!md || !md.trim()) return '<p class="muted">暂无内容</p>';
    const lines = md.replace(/\r\n/g, "\n").split("\n");
    let html = "";
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Code fence
      if (trimmed.startsWith("```")) {
        const buf = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith("```")) {
          buf.push(escapeHtml(lines[i]));
          i++;
        }
        i++;
        html += `<pre><code>${buf.join("\n")}</code></pre>`;
        continue;
      }

      // Headings
      const hm = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (hm) {
        const lvl = hm[1].length;
        html += `<h${lvl}>${renderInline(hm[2])}</h${lvl}>`;
        i++;
        continue;
      }

      // Horizontal rule
      if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
        html += "<hr />";
        i++;
        continue;
      }

      // Table
      if (trimmed.startsWith("|") && i + 1 < lines.length && /^\|[\s:-]+\|/.test(lines[i + 1].trim())) {
        const parseRow = (r) =>
          r
            .trim()
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .split("|")
            .map((c) => renderInline(c.trim()));
        const headers = parseRow(lines[i]);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          rows.push(parseRow(lines[i]));
          i++;
        }
        html += "<table><thead><tr>" + headers.map((h) => `<th>${h}</th>`).join("") + "</tr></thead><tbody>";
        html += rows.map((r) => "<tr>" + r.map((c) => `<td>${c}</td>`).join("") + "</tr>").join("");
        html += "</tbody></table>";
        continue;
      }

      // Blockquote
      if (trimmed.startsWith(">")) {
        const buf = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          buf.push(renderInline(lines[i].trim().replace(/^>\s?/, "")));
          i++;
        }
        html += `<blockquote>${buf.join("<br />")}</blockquote>`;
        continue;
      }

      // Unordered list
      if (/^[-*]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
          items.push(`<li>${renderInline(lines[i].trim().replace(/^[-*]\s+/, ""))}</li>`);
          i++;
        }
        html += `<ul>${items.join("")}</ul>`;
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(`<li>${renderInline(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`);
          i++;
        }
        html += `<ol>${items.join("")}</ol>`;
        continue;
      }

      // Paragraph
      const pbuf = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,3}\s+|[-*]\s+|\d+\.\s+|>|\||```|---|\*\*\*)/.test(lines[i].trim())
      ) {
        pbuf.push(renderInline(lines[i].trim()));
        i++;
      }
      html += `<p>${pbuf.join(" ")}</p>`;
    }

    return html;
  }

  // ---------- GitHub Fetch & Sync ----------
  function getToken() {
    return (localStorage.getItem(STORAGE_TOKEN) || "").trim();
  }

  async function fetchRaw(path) {
    const bust = `?t=${Date.now()}`;
    const res = await fetch(`${RAW_BASE}/${path}${bust}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${path}`);
    return res.text();
  }

  async function fetchVocab() {
    const token = getToken();
    if (token) {
      try {
        const res = await fetch(`${API_BASE}/contents/memory/vocab.json?ref=${BRANCH}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
          },
          cache: "no-store",
        });
        if (res.ok) {
          const data = await res.json();
          state.vocabSha = data.sha;
          const parsed = JSON.parse(base64ToUtf8(data.content));
          saveJSON(STORAGE_VOCAB_CACHE, parsed);
          return parsed;
        }
      } catch {
        // fall through to raw fetch
      }
    }
    const txt = await fetchRaw("memory/vocab.json");
    const parsed = JSON.parse(txt);
    saveJSON(STORAGE_VOCAB_CACHE, parsed);
    return parsed;
  }

  async function fetchLessonsIndex() {
    try {
      const res = await fetch(`./data/lessons-index.json?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        return data.lessons || [];
      }
    } catch {
      // ignore local fallback miss
    }
    try {
      const txt = await fetchRaw("docs/data/lessons-index.json");
      const data = JSON.parse(txt);
      return data.lessons || [];
    } catch {
      return [];
    }
  }

  function applyPendingReviewsToVocab() {
    if (!state.pendingReviews.length) return;
    const cards = state.vocab.cards || [];
    for (const rev of state.pendingReviews) {
      const card = cards.find((c) => c.id === rev.id || c.term === rev.term);
      if (!card) continue;
      // Only apply if remote hasn't already recorded a newer or equal review count
      if (Number(card.reps || 0) < Number(rev.repsAfter || 0)) {
        Object.assign(card, rev.snapshot);
      }
    }
  }

  async function syncAllData() {
    $("syncStatus").textContent = "同步仓库中…";
    try {
      const [vocab, dashboardMd, mistakesMd, lessons] = await Promise.all([
        fetchVocab().catch(() => loadJSON(STORAGE_VOCAB_CACHE, { schema_version: 1, cards: [] })),
        fetchRaw("dashboard.md").catch(() => ""),
        fetchRaw("memory/mistakes.md").catch(() => ""),
        fetchLessonsIndex(),
      ]);

      state.vocab = vocab;
      applyPendingReviewsToVocab();
      state.dashboardMd = dashboardMd;
      state.mistakesMd = mistakesMd;
      state.lessons = lessons;
      state.lessonDocCache = {};

      if (lessons.length && !lessons.some((l) => l.slug === state.currentLessonSlug)) {
        state.currentLessonSlug = lessons[0].slug;
      }

      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      $("syncStatus").textContent = `已同步 · ${hhmm}`;
      updateSyncIndicators();
      renderAll();
      if (state.currentLessonSlug) {
        await loadLessonDoc(state.currentLessonSlug, state.currentDocTab);
      }
    } catch (err) {
      $("syncStatus").textContent = "离线缓存模式";
      $("syncDot").className = "brand-dot error";
      showToast("拉取远端失败，已显示缓存");
    }
  }

  async function pushVocabToGitHub() {
    const token = getToken();
    if (!token) {
      showToast("请先在「错题/设置」填写 GitHub Token，或点「复制给飞书」");
      switchTab("more");
      return;
    }

    $("pushGithubBtn").disabled = true;
    $("pushGithubBtn").textContent = "同步中…";
    try {
      // 1. Always fetch latest remote vocab.json + SHA first to prevent clobbering
      const getRes = await fetch(`${API_BASE}/contents/memory/vocab.json?ref=${BRANCH}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
        },
        cache: "no-store",
      });
      if (!getRes.ok) throw new Error(`读取远端失败 (HTTP ${getRes.status})`);
      const remoteMeta = await getRes.json();
      const remoteVocab = JSON.parse(base64ToUtf8(remoteMeta.content));

      // 2. Replay pending reviews cleanly onto remote vocab
      for (const rev of state.pendingReviews) {
        const card = (remoteVocab.cards || []).find((c) => c.id === rev.id || c.term === rev.term);
        if (!card) continue;
        const outcome = computeReviewOutcome(card, rev.rating, rev.date);
        Object.assign(card, {
          stability: outcome.stability,
          difficulty: outcome.difficulty,
          reps: outcome.reps,
          lapses: outcome.lapses,
          state: outcome.state,
          last_review: outcome.last_review,
          next_review: outcome.next_review,
          updated_at: outcome.updated_at,
        });
        if (rev.reused) {
          card.active_reuses = Number(card.active_reuses || 0) + 1;
        }
      }

      // 3. Commit back via GitHub Contents API
      const contentStr = JSON.stringify(remoteVocab, null, 2) + "\n";
      const putRes = await fetch(`${API_BASE}/contents/memory/vocab.json`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: `study(ios): review ${state.pendingReviews.length} FSRS cards`,
          content: utf8ToBase64(contentStr),
          sha: remoteMeta.sha,
          branch: BRANCH,
        }),
      });
      if (!putRes.ok) {
        const errBody = await putRes.text();
        throw new Error(`提交失败 (HTTP ${putRes.status}): ${errBody.slice(0, 120)}`);
      }

      state.vocab = remoteVocab;
      state.pendingReviews = [];
      saveJSON(STORAGE_PENDING, []);
      saveJSON(STORAGE_VOCAB_CACHE, remoteVocab);
      updateSyncIndicators();
      renderAll();
      showToast("已同步到 GitHub 仓库！");
    } catch (err) {
      showToast(err.message || "同步失败");
    } finally {
      $("pushGithubBtn").disabled = false;
      $("pushGithubBtn").textContent = "同步到 GitHub";
    }
  }

  function copyPendingForHermes() {
    if (!state.pendingReviews.length) {
      showToast("目前没有待同步的刷卡记录");
      return;
    }
    const ratingNames = { 1: "Again", 2: "Hard", 3: "Good", 4: "Easy" };
    const lines = [
      "请帮我把今天在 iOS 网页端刷完的 FSRS 词卡结果同步进 English-learning 仓库（先 git pull --rebase，逐条执行 srs_fsrs.py review，再 git push）：",
      "",
      ...state.pendingReviews.map(
        (r) =>
          `- \`python3 .agents/skills/english-immersion-coach/scripts/srs_fsrs.py review --id "${r.term}" --rating ${r.rating}${r.reused ? " --reused" : ""}\` (${ratingNames[r.rating]})`
      ),
    ];
    copyToClipboard(lines.join("\n"), "已复制！直接粘贴发给飞书 Hermes 即可同步");
  }

  async function copyToClipboard(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(okMsg);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast(okMsg);
    }
  }

  // ---------- Rendering ----------
  function updateSyncIndicators() {
    const n = state.pendingReviews.length;
    const dot = $("syncDot");
    dot.className = n > 0 ? "brand-dot pending" : "brand-dot";
    const badge = $("pendingBadge");
    badge.hidden = n === 0;
    badge.textContent = `${n} 条待同步`;

    const banner = $("syncBanner");
    banner.hidden = n === 0;
    $("pendingText").textContent = `有 ${n} 条刷卡记录待同步`;
  }

  function renderAll() {
    renderToday();
    renderFlashcards();
    renderLessonSelector();
    renderMistakes();
    updateSyncIndicators();
  }

  function renderToday() {
    const cards = state.vocab.cards || [];
    const due = getDueCards();
    const mature = cards.filter((c) => Number(c.stability || 0) >= 21).length;
    const reuses = cards.reduce((acc, c) => acc + Number(c.active_reuses || 0), 0);

    $("statDue").textContent = String(due.length);
    $("statTotal").textContent = String(cards.length);
    $("statMature").textContent = String(mature);
    $("statReuses").textContent = String(reuses);
    $("dueTabCount").textContent = String(due.length);
    $("allTabCount").textContent = String(cards.length);

    $("dashboardContent").innerHTML = renderMarkdown(state.dashboardMd);
  }

  function renderFlashcards() {
    const stage = $("flashcardStage");
    const cards = state.vocab.cards || [];

    if (state.cardMode === "all") {
      if (!cards.length) {
        stage.innerHTML = `<div class="card"><p class="muted">词库还是空的。完成第 1 课 Step 3 后，高频 C1 搭配会自动出现在这里。</p></div>`;
        return;
      }
      stage.innerHTML =
        `<div class="card">` +
        cards
          .map(
            (c) => `
          <div class="card-list-item">
            <div class="card-list-head">
              <span class="card-list-term">${escapeHtml(c.term)}</span>
              <button class="btn small ghost" type="button" data-speak-text="${escapeHtml(c.term)}">🔊</button>
            </div>
            <div class="small-text">${escapeHtml(c.meaning || "")}</div>
            <div class="fc-meta">状态: ${escapeHtml(c.state || "new")} · 稳固度 ${Number(c.stability || 0).toFixed(1)}d · 下次 ${escapeHtml(c.next_review || "-")}</div>
          </div>`
          )
          .join("") +
        `</div>`;
      stage.querySelectorAll("[data-speak-text]").forEach((btn) => {
        btn.addEventListener("click", () => speakText(btn.dataset.speakText));
      });
      return;
    }

    const due = getDueCards();
    if (!due.length) {
      stage.innerHTML = `
        <div class="card">
          <h2 style="margin-top:0;">🎉 今日到期词卡已全部刷完</h2>
          <p class="muted">当前总词库 ${cards.length} 张。可以切换到「精读」看当期文章，或去飞书给 Hermes 发语音练口语。</p>
        </div>`;
      return;
    }

    const card = due[0];
    const previews = [1, 2, 3, 4].map((r) => computeReviewOutcome(card, r));

    const ctxMasked = card.context
      ? escapeHtml(card.context).replace(
          new RegExp(card.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig"),
          state.revealed ? `<strong>${escapeHtml(card.term)}</strong>` : "________"
        )
      : "";

    stage.innerHTML = `
      <div class="flashcard">
        <div class="fc-top">
          <span class="fc-meta">剩余 ${due.length} 张 · S=${Number(card.stability || 0).toFixed(1)}d · 错 ${card.lapses || 0} 次</span>
          <span class="fc-register">${escapeHtml(card.register || "neutral")}</span>
        </div>

        <div class="fc-term-row">
          <h2 class="fc-term">${escapeHtml(card.term)}</h2>
          <button class="btn small ghost" id="speakTermBtn" type="button">🔊 发音</button>
        </div>

        ${
          card.context
            ? `<p class="fc-context">${ctxMasked}</p>`
            : ""
        }

        ${
          !state.revealed
            ? `<button class="btn primary full" id="revealBtn" type="button">显示用法、对比与搭配</button>`
            : `
          <div class="fc-answer">
            <div class="fc-field">
              <strong>Usage &amp; Meaning</strong>
              <div>${escapeHtml(card.meaning || "")}</div>
            </div>
            ${
              card.contrast
                ? `<div class="fc-field"><strong>Contrast</strong><div>${escapeHtml(card.contrast)}</div></div>`
                : ""
            }
            ${
              card.collocations
                ? `<div class="fc-field"><strong>Collocations</strong><div>${escapeHtml(card.collocations)}</div></div>`
                : ""
            }
            <label class="reuse-toggle">
              <input type="checkbox" id="reusedCheck" />
              <span>我最近在写作/口语里主动用过这个表达</span>
            </label>
            <div class="rating-grid">
              <button class="rate-btn r1" data-rate="1" type="button"><strong>Again</strong><span>+${previews[0].interval}d</span></button>
              <button class="rate-btn r2" data-rate="2" type="button"><strong>Hard</strong><span>+${previews[1].interval}d</span></button>
              <button class="rate-btn r3" data-rate="3" type="button"><strong>Good</strong><span>+${previews[2].interval}d</span></button>
              <button class="rate-btn r4" data-rate="4" type="button"><strong>Easy</strong><span>+${previews[3].interval}d</span></button>
            </div>
          </div>`
        }
      </div>`;

    $("speakTermBtn").addEventListener("click", () => {
      speakText(card.context ? `${card.term}. ${card.context}` : card.term);
    });

    const revealBtn = $("revealBtn");
    if (revealBtn) {
      revealBtn.addEventListener("click", () => {
        state.revealed = true;
        renderFlashcards();
      });
    }

    stage.querySelectorAll(".rate-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rating = Number(btn.dataset.rate);
        const reused = Boolean($("reusedCheck") && $("reusedCheck").checked);
        gradeCard(card, rating, reused);
      });
    });
  }

  function gradeCard(card, rating, reused) {
    const today = todayStr();
    const outcome = computeReviewOutcome(card, rating, today);
    Object.assign(card, {
      stability: outcome.stability,
      difficulty: outcome.difficulty,
      reps: outcome.reps,
      lapses: outcome.lapses,
      state: outcome.state,
      last_review: outcome.last_review,
      next_review: outcome.next_review,
      updated_at: outcome.updated_at,
    });
    if (reused) {
      card.active_reuses = Number(card.active_reuses || 0) + 1;
    }

    state.pendingReviews.push({
      id: card.id,
      term: card.term,
      rating,
      reused,
      date: today,
      repsAfter: card.reps,
      snapshot: {
        stability: card.stability,
        difficulty: card.difficulty,
        reps: card.reps,
        lapses: card.lapses,
        state: card.state,
        active_reuses: card.active_reuses || 0,
        last_review: card.last_review,
        next_review: card.next_review,
        updated_at: card.updated_at,
      },
    });
    saveJSON(STORAGE_PENDING, state.pendingReviews);
    saveJSON(STORAGE_VOCAB_CACHE, state.vocab);

    state.revealed = false;
    renderAll();
    showToast(`已记录 · 下次复习 +${outcome.interval}天`);
  }

  function renderLessonSelector() {
    const sel = $("lessonSelect");
    if (!state.lessons.length) {
      sel.innerHTML = `<option value="">暂无已建课程</option>`;
      $("lessonMeta").innerHTML = "";
      $("lessonContent").innerHTML =
        `<p class="muted">还没有创建第 1 课。晚上回电脑或给飞书 Hermes 选定第 1 篇素材并推送后，这里就会出现原文和笔记。</p>`;
      return;
    }

    sel.innerHTML = state.lessons
      .map(
        (l) =>
          `<option value="${escapeHtml(l.slug)}" ${l.slug === state.currentLessonSlug ? "selected" : ""}>${escapeHtml(
            l.title || l.slug
          )}</option>`
      )
      .join("");
  }

  async function loadLessonDoc(slug, docTab) {
    stopSpeech();
    if (!slug) return;
    const lesson = state.lessons.find((l) => l.slug === slug);
    const metaParts = [];
    if (lesson && lesson.source) metaParts.push(escapeHtml(lesson.source));
    if (lesson && lesson.level) metaParts.push(`难度 ${escapeHtml(lesson.level)}`);
    if (lesson && lesson.url) {
      metaParts.push(`<a href="${escapeHtml(lesson.url)}" target="_blank" rel="noopener noreferrer">打开原链接 ↗</a>`);
    }
    $("lessonMeta").innerHTML = metaParts.join(" · ");

    const fileMap = {
      source: "source.md",
      notes: "study-notes.md",
      assessment: "assessment.md",
    };
    const file = fileMap[docTab] || "source.md";
    const key = `${slug}/${file}`;

    $("lessonContent").innerHTML = `<p class="muted">加载 ${file} 中…</p>`;
    try {
      let md = state.lessonDocCache[key];
      if (md === undefined) {
        md = await fetchRaw(`lessons/${slug}/${file}`);
        state.lessonDocCache[key] = md;
      }
      $("lessonContent").innerHTML = renderMarkdown(md);
      bindParagraphSpeech();
    } catch {
      const emptyTips = {
        source: "该课程尚未保存原文（source.md）。",
        notes: "精学笔记尚未生成——先完成盲读，再做 Step 2–4 训练。",
        assessment: "尚未进行 Step 5 通关测试。",
      };
      $("lessonContent").innerHTML = `<p class="muted">${emptyTips[docTab] || "暂无内容"}</p>`;
    }
  }

  function renderMistakes() {
    $("mistakesContent").innerHTML = renderMarkdown(state.mistakesMd);
  }

  // ---------- Web Speech API (iOS Native English TTS) ----------
  function loadVoices() {
    if (!("speechSynthesis" in window)) return;
    const all = window.speechSynthesis.getVoices() || [];
    const en = all.filter((v) => /^en[-_]/i.test(v.lang));
    state.voices = en.length ? en : all;

    const sel = $("voiceSelect");
    if (!state.voices.length) {
      sel.innerHTML = `<option value="">系统默认英文语音</option>`;
      return;
    }

    // Prefer natural voices on iOS/macOS if user hasn't picked one
    if (!state.ttsVoiceName) {
      const preferred =
        state.voices.find((v) => /Samantha|Ava|Daniel|Allison|Alex|Google US English/i.test(v.name)) ||
        state.voices[0];
      if (preferred) state.ttsVoiceName = preferred.name;
    }

    sel.innerHTML = state.voices
      .map(
        (v) =>
          `<option value="${escapeHtml(v.name)}" ${v.name === state.ttsVoiceName ? "selected" : ""}>${escapeHtml(
            `${v.name} (${v.lang})`
          )}</option>`
      )
      .join("");
  }

  function stopSpeech() {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    document.querySelectorAll(".prose-reading p.speaking").forEach((el) => el.classList.remove("speaking"));
  }

  function speakText(text, onEnd) {
    if (!("speechSynthesis" in window)) {
      showToast("当前浏览器不支持语音朗读");
      return;
    }
    stopSpeech();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    u.rate = state.ttsRate;
    const chosen = state.voices.find((v) => v.name === state.ttsVoiceName);
    if (chosen) {
      u.voice = chosen;
      u.lang = chosen.lang;
    }
    if (onEnd) u.onend = onEnd;
    window.speechSynthesis.speak(u);
  }

  function bindParagraphSpeech() {
    const paras = Array.from($("lessonContent").querySelectorAll("p"));
    paras.forEach((p) => {
      p.addEventListener("click", () => {
        const txt = p.textContent.trim();
        if (!txt) return;
        stopSpeech();
        p.classList.add("speaking");
        speakText(txt, () => p.classList.remove("speaking"));
      });
    });
  }

  function readFullLesson() {
    const paras = Array.from($("lessonContent").querySelectorAll("p")).filter((p) => p.textContent.trim().length > 10);
    if (!paras.length) {
      showToast("当前页面没有可朗读的段落");
      return;
    }
    stopSpeech();
    let idx = 0;
    const next = () => {
      if (idx >= paras.length) return;
      const p = paras[idx++];
      p.classList.add("speaking");
      p.scrollIntoView({ behavior: "smooth", block: "center" });
      speakText(p.textContent.trim(), () => {
        p.classList.remove("speaking");
        next();
      });
    };
    next();
  }

  function updateRateUI() {
    $("ttsRateBtn").textContent = `${state.ttsRate}x`;
    document.querySelectorAll(".rate-opt").forEach((b) => {
      b.classList.toggle("active", parseFloat(b.dataset.rate) === state.ttsRate);
    });
  }

  // ---------- Navigation & Event Wiring ----------
  function switchTab(tabName) {
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    const target = $(`view-${tabName}`);
    if (target) target.classList.add("active");
    const btn = document.querySelector(`.tab-btn[data-tab="${tabName}"]`);
    if (btn) btn.classList.add("active");
  }

  function initEvents() {
    document.querySelectorAll(".tab-btn").forEach((b) => {
      b.addEventListener("click", () => switchTab(b.dataset.tab));
    });

    $("refreshBtn").addEventListener("click", () => syncAllData());
    $("quickCardsBtn").addEventListener("click", () => switchTab("cards"));
    $("quickLessonBtn").addEventListener("click", () => switchTab("lessons"));

    document.querySelectorAll("[data-card-mode]").forEach((b) => {
      b.addEventListener("click", () => {
        document.querySelectorAll("[data-card-mode]").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        state.cardMode = b.dataset.cardMode;
        state.revealed = false;
        renderFlashcards();
      });
    });

    $("pushGithubBtn").addEventListener("click", pushVocabToGitHub);
    $("copyHermesBtn").addEventListener("click", copyPendingForHermes);

    $("lessonSelect").addEventListener("change", (e) => {
      state.currentLessonSlug = e.target.value;
      loadLessonDoc(state.currentLessonSlug, state.currentDocTab);
    });

    document.querySelectorAll("[data-doc-tab]").forEach((b) => {
      b.addEventListener("click", () => {
        document.querySelectorAll("[data-doc-tab]").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        state.currentDocTab = b.dataset.docTab;
        loadLessonDoc(state.currentLessonSlug, state.currentDocTab);
      });
    });

    $("ttsPlayBtn").addEventListener("click", readFullLesson);
    $("ttsStopBtn").addEventListener("click", stopSpeech);
    $("ttsRateBtn").addEventListener("click", () => {
      const steps = [0.85, 1, 1.15];
      const nextIdx = (steps.indexOf(state.ttsRate) + 1) % steps.length;
      state.ttsRate = steps[nextIdx];
      localStorage.setItem(STORAGE_TTS_RATE, String(state.ttsRate));
      updateRateUI();
    });

    $("voiceSelect").addEventListener("change", (e) => {
      state.ttsVoiceName = e.target.value;
      localStorage.setItem(STORAGE_TTS_VOICE, state.ttsVoiceName);
    });

    document.querySelectorAll(".rate-opt").forEach((b) => {
      b.addEventListener("click", () => {
        state.ttsRate = parseFloat(b.dataset.rate);
        localStorage.setItem(STORAGE_TTS_RATE, String(state.ttsRate));
        updateRateUI();
      });
    });

    $("testVoiceBtn").addEventListener("click", () => {
      speakText("The deal hinges on regulatory approval, but analysts remain cautiously optimistic.");
    });

    // Token settings
    const existingToken = getToken();
    if (existingToken) {
      $("tokenInput").value = existingToken;
      $("tokenStatus").textContent = "已配置本地 Token，可在刷卡页一键回写 GitHub。";
    }

    $("saveTokenBtn").addEventListener("click", () => {
      const val = $("tokenInput").value.trim();
      if (!val) {
        showToast("请输入有效的 GitHub Token");
        return;
      }
      localStorage.setItem(STORAGE_TOKEN, val);
      $("tokenStatus").textContent = "Token 已保存在本机浏览器，正在重新同步…";
      syncAllData();
    });

    $("clearTokenBtn").addEventListener("click", () => {
      localStorage.removeItem(STORAGE_TOKEN);
      $("tokenInput").value = "";
      $("tokenStatus").textContent = "已清除本地 Token。";
      showToast("已清除 Token");
    });

    $("copySetupPromptBtn").addEventListener("click", () => {
      const prompt = `请帮我把我的个人英语学习仓库接入到你的工作流里：
1. 克隆或更新仓库到 ~/Documents/English-learning：git clone https://github.com/YuanG1944/English-learning.git ~/Documents/English-learning
2. 挂载 .agents/skills/english-immersion-coach 到你的 skills 目录并阅读 SKILL.md、AGENTS.md 和 profile.md。
3. 每次在飞书开始英语学习/口语练习/复习前先 git pull --rebase；词汇更新通过 python3 .agents/skills/english-immersion-coach/scripts/srs_fsrs.py 操作；结束后运行 python3 .agents/skills/english-immersion-coach/scripts/build_site_data.py 并 git commit && git push。
4. 配一个每天早上 08:30 的定时任务：git pull --rebase 后跑 srs_fsrs.py due --limit 5，有到期词就在飞书给我发 3 分钟主动回忆小测。`;
      copyToClipboard(prompt, "已复制 Hermes 接入指令，直接发给飞书即可！");
    });
  }

  // ---------- Boot ----------
  document.addEventListener("DOMContentLoaded", () => {
    initEvents();
    updateRateUI();
    loadVoices();
    if ("speechSynthesis" in window) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
    syncAllData();
  });
})();
