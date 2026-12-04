/* B2 Level Audit & Gap-Closing Study Modal */

(function () {
  const SEEN_KEY = "c1_b2_seen_ids";
  const QUESTIONS_PER_TOPIC = 3;

  let stepMode = "overview"; // "overview" | "quiz" | "study_gap"
  let activeTopicIds = null; // null = all topics, or array of topic IDs
  let flatQuestions = [];
  let qIndex = 0;
  let answers = {};
  let selectedOpt = null;
  let studyTopicId = null;

  function shuffleArr(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function loadSeenSet() {
    try {
      const raw = localStorage.getItem(SEEN_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  }

  function saveSeenSet(set) {
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify([...set]));
    } catch {
      // Ignore storage quota issues
    }
  }

  function modalEl() {
    return document.getElementById("b2AuditModalOverlay");
  }

  function closeModal() {
    const overlay = modalEl();
    if (!overlay) return;
    overlay.hidden = true;
    document.body.style.overflow = "";
  }

  function getTopics() {
    return (state && state.b2_audit && state.b2_audit.topics) || [];
  }

  function startQuizForTopics(topicIdsOrNull) {
    const topics = getTopics();
    activeTopicIds = topicIdsOrNull;
    const allowed = topicIdsOrNull ? new Set(topicIdsOrNull) : null;
    const seen = loadSeenSet();
    flatQuestions = [];
    for (const t of topics) {
      if (allowed && !allowed.has(t.id)) continue;
      const pool = t.questions || [];
      let picked = shuffleArr(pool.filter((q) => !seen.has(q.id)));
      if (picked.length < QUESTIONS_PER_TOPIC) {
        for (const q of pool) seen.delete(q.id);
        const rest = shuffleArr(
          pool.filter((q) => !picked.some((p) => p.id === q.id))
        );
        picked = picked.concat(rest);
      }
      const chosen = picked.slice(0, QUESTIONS_PER_TOPIC);
      for (const q of chosen) {
        seen.add(q.id);
        flatQuestions.push({
          ...q,
          topic_id: t.id,
          topic_title: t.title,
          shuffledOptions: shuffleArr(
            (q.options || []).map((text, origIdx) => ({ text, origIdx }))
          ),
        });
      }
    }
    saveSeenSet(seen);
    if (flatQuestions.length === 0) return;
    stepMode = "quiz";
    qIndex = 0;
    answers = {};
    selectedOpt = null;
    renderModal();
  }

  async function importGapCardsToSrs(gapIds) {
    const topics = getTopics();
    const gapSet = new Set(gapIds);
    const cardsToImport = [];
    for (const t of topics) {
      if (!gapSet.has(t.id)) continue;
      for (const c of t.srs_cards || []) {
        cardsToImport.push({
          ...c,
          module: "shared",
        });
      }
    }
    if (cardsToImport.length === 0) return;

    const res = await apiPost("/api/srs/import", {
      cards: cardsToImport,
      default_module: "shared",
    });
    state = res;
    const summary = res.import_summary || {};
    renderAll();
    if (summary.added > 0) {
      showToast(
        `⚡ Додано ${summary.added} карток із прогалин B2 у тренажер!`,
        "green"
      );
    } else {
      showToast("Усі картки з цих прогалин уже є у твоїй картотеці ✓", "blue");
    }
  }

  function renderModal() {
    const body = document.getElementById("b2AuditModalBody");
    const badge = document.getElementById("b2AuditBadge");
    if (!body || !state) return;

    const b2Data = state.b2_audit || {};
    const topics = b2Data.topics || [];
    const savedAudit = state.profile && state.profile.b2_audit;
    const xpReward = b2Data.xp_reward || 35;

    if (stepMode === "overview") {
      badge.textContent = savedAudit
        ? `B2: ${savedAudit.overall_pct}%`
        : `+${xpReward} XP`;
      badge.className = `pill ${
        savedAudit && savedAudit.overall_pct >= 85 ? "green" : "gold"
      }`;

      const resultMap = new Map(
        ((savedAudit && savedAudit.topics) || []).map((t) => [t.id, t])
      );
      const gaps = (savedAudit && savedAudit.gaps) || [];

      const topicsHtml = topics
        .map((t) => {
          const r = resultMap.get(t.id);
          const statusBadge = !r
            ? `<span class="pill neutral">${Math.min(
                QUESTIONS_PER_TOPIC,
                (t.questions || []).length
              )} із ${(t.questions || []).length} пит.</span>`
            : r.has_gap
            ? `<span class="pill gold">Пробіл · ${r.correct}/${r.total} (${r.pct}%)</span>`
            : `<span class="pill green">✓ ${r.correct}/${r.total} (100%)</span>`;

          return `
            <div class="b2-topic-card ${r && r.has_gap ? "has-gap" : r ? "clean" : ""}">
              <div class="b2-topic-top">
                <strong>${escapeHtml(t.title)}</strong>
                ${statusBadge}
              </div>
              <p class="muted">${escapeHtml(t.description)}</p>
              <div class="b2-topic-actions">
                <button type="button" class="btn secondary sm" data-study-topic="${escapeHtml(
                  t.id
                )}">📘 Вивчити правило</button>
                <button type="button" class="btn blue sm" data-test-topic="${escapeHtml(
                  t.id
                )}">▶ Перевірити тему</button>
              </div>
            </div>
          `;
        })
        .join("");

      const totalQ = topics.reduce(
        (acc, t) => acc + (t.questions || []).length,
        0
      );

      body.innerHTML = `
        <p class="lesson-summary">
          Перевір 6 ключових граматико-лексичних тем рівня <strong>B2</strong>, знайди точні прогалини та закрий їх шпаргалками й картками з пропусками.
        </p>

        ${
          savedAudit
            ? `
              <div class="b2-summary-banner ${gaps.length === 0 ? "clean" : ""}">
                <div>
                  <strong>${
                    gaps.length === 0
                      ? "🎉 Рівень B2 повністю без прогалин!"
                      : `🩹 Виявлено прогалин: ${gaps.length} із ${topics.length} тем`
                  }</strong>
                  <div class="muted">Останній аудит (${escapeHtml(
                    savedAudit.date
                  )}): ${savedAudit.correct} із ${savedAudit.total} (${
                savedAudit.overall_pct
              }%)</div>
                </div>
                ${
                  gaps.length > 0
                    ? `<button type="button" id="b2ImportAllGapsBtn" class="btn green sm">⚡ Додати картки з прогалин у тренажер</button>`
                    : ""
                }
              </div>
            `
            : ""
        }

        <div class="b2-topics-grid">${topicsHtml}</div>

        <div class="lesson-footer">
          <button type="button" class="btn secondary" id="b2CloseBtn">Закрити</button>
          <div class="prompt-action-row">
            ${
              gaps.length > 0
                ? `<button type="button" class="btn gold" id="b2RetestGapsBtn">🔁 Перевірити прогалини (${gaps.length})</button>`
                : ""
            }
            <button type="button" class="btn blue" id="b2StartAllBtn">▶ Пройти весь аудит B2 (${
              topics.length * QUESTIONS_PER_TOPIC
            } із ${totalQ} пит.)</button>
          </div>
        </div>
      `;

      document.getElementById("b2CloseBtn").addEventListener("click", closeModal);
      document
        .getElementById("b2StartAllBtn")
        .addEventListener("click", () => startQuizForTopics(null));

      const retestGapsBtn = document.getElementById("b2RetestGapsBtn");
      if (retestGapsBtn) {
        retestGapsBtn.addEventListener("click", () => startQuizForTopics(gaps));
      }

      const importBtn = document.getElementById("b2ImportAllGapsBtn");
      if (importBtn) {
        importBtn.addEventListener("click", () => importGapCardsToSrs(gaps));
      }

      body.querySelectorAll("button[data-study-topic]").forEach((btn) => {
        btn.addEventListener("click", () => {
          studyTopicId = btn.dataset.studyTopic;
          stepMode = "study_gap";
          renderModal();
        });
      });

      body.querySelectorAll("button[data-test-topic]").forEach((btn) => {
        btn.addEventListener("click", () => {
          startQuizForTopics([btn.dataset.testTopic]);
        });
      });
      return;
    }

    if (stepMode === "study_gap") {
      const topic = topics.find((t) => t.id === studyTopicId);
      if (!topic) {
        stepMode = "overview";
        renderModal();
        return;
      }
      const guide = topic.guide || {};
      badge.textContent = "Розбір теми B2";
      badge.className = "pill blue";

      body.innerHTML = `
        <div class="lesson-progress-strip">
          <span class="pill blue">📘 ${escapeHtml(topic.title)}</span>
          <span class="muted">Шпаргалка закриття прогалини</span>
        </div>
        <p class="lesson-summary">${escapeHtml(guide.summary || topic.description)}</p>
        <div class="b2-guide-box">
          <strong>Ключові правила B2:</strong>
          <ul>
            ${(guide.tips || [])
              .map((tip) => `<li>${escapeHtml(tip)}</li>`)
              .join("")}
          </ul>
        </div>
        <div class="b2-examples-box">
          <strong>Живі приклади:</strong>
          ${(guide.examples || [])
            .map((ex) => `<div>💬 ${escapeHtml(ex)}</div>`)
            .join("")}
        </div>
        <div class="lesson-footer">
          <button type="button" class="btn secondary" id="b2BackOverviewBtn">← До карти B2</button>
          <div class="prompt-action-row">
            <button type="button" class="btn green sm" id="b2ImportTopicCardsBtn">⚡ Картки теми в тренажер</button>
            <button type="button" class="btn blue sm" id="b2TestThisTopicBtn">▶ Перевірити цю тему</button>
          </div>
        </div>
      `;

      document
        .getElementById("b2BackOverviewBtn")
        .addEventListener("click", () => {
          stepMode = "overview";
          renderModal();
        });
      document
        .getElementById("b2ImportTopicCardsBtn")
        .addEventListener("click", () => importGapCardsToSrs([topic.id]));
      document
        .getElementById("b2TestThisTopicBtn")
        .addEventListener("click", () => startQuizForTopics([topic.id]));
      return;
    }

    // stepMode === "quiz"
    const q = flatQuestions[qIndex];
    const pct = Math.round(
      ((qIndex + (selectedOpt !== null ? 1 : 0)) / flatQuestions.length) * 100
    );
    const answered = selectedOpt !== null;
    const isCorrect = selectedOpt === q.correct_index;

    badge.textContent = `Питання ${qIndex + 1} / ${flatQuestions.length}`;
    badge.className = "pill blue";

    const opts =
      q.shuffledOptions ||
      (q.options || []).map((text, origIdx) => ({ text, origIdx }));

    const optionsHtml = opts
      .map((optObj, displayIdx) => {
        let cls = "quiz-option";
        if (answered) {
          if (optObj.origIdx === q.correct_index) cls += " correct";
          else if (optObj.origIdx === selectedOpt) cls += " wrong";
        }
        return `
          <button type="button" class="${cls}" data-b2-opt="${optObj.origIdx}" ${
          answered ? "disabled" : ""
        }>
            <span class="quiz-opt-num">${displayIdx + 1}</span>
            <span>${escapeHtml(optObj.text)}</span>
          </button>
        `;
      })
      .join("");

    body.innerHTML = `
      <div class="lesson-progress-strip">
        <span class="pill gold">${escapeHtml(q.topic_title)}</span>
        <span class="muted">Питання ${qIndex + 1} із ${flatQuestions.length}</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill blue" style="width:${pct}%"></div>
      </div>
      <h3 class="quiz-question">${escapeHtml(q.question)}</h3>
      ${
        q.prompt_de
          ? `<div class="quiz-prompt-de">${escapeHtml(q.prompt_de)}</div>`
          : ""
      }
      <div class="quiz-options-list">${optionsHtml}</div>
      ${
        answered
          ? `
            <div class="quiz-feedback ${isCorrect ? "ok" : "err"}">
              <strong>${isCorrect ? "✅ Без прогалин!" : "❌ Тут є прогалина B2."}</strong>
              <p>${escapeHtml(q.explanation || "")}</p>
            </div>
          `
          : ""
      }
      <div class="lesson-footer">
        <button type="button" class="btn secondary sm" id="b2QuizBackBtn">← До карти B2</button>
        ${
          answered
            ? `<button type="button" class="btn green" id="b2QuizNextBtn">${
                qIndex + 1 < flatQuestions.length
                  ? "Наступне питання →"
                  : "Зберегти карту прогалин →"
              }</button>`
            : `<span class="muted">Обери правильний варіант</span>`
        }
      </div>
    `;

    body.querySelectorAll("button[data-b2-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.b2Opt);
        selectedOpt = idx;
        answers[q.id] = idx;
        renderModal();
      });
    });

    document.getElementById("b2QuizBackBtn").addEventListener("click", () => {
      stepMode = "overview";
      renderModal();
    });

    const nextBtn = document.getElementById("b2QuizNextBtn");
    if (nextBtn) {
      nextBtn.addEventListener("click", async () => {
        if (qIndex + 1 < flatQuestions.length) {
          qIndex += 1;
          selectedOpt = null;
          renderModal();
        } else {
          nextBtn.disabled = true;
          nextBtn.textContent = "Аналізую прогалини...";
          const res = await apiPost("/api/b2-audit/submit", {
            answers,
            topic_ids: activeTopicIds,
            question_ids: flatQuestions.map((item) => item.id),
          });
          state = res;
          stepMode = "overview";
          renderAll();
          renderModal();
        }
      });
    }
  }

  window.openB2AuditModal = function () {
    stepMode = "overview";
    activeTopicIds = null;
    flatQuestions = [];
    qIndex = 0;
    answers = {};
    selectedOpt = null;
    const overlay = modalEl();
    if (!overlay) return;
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    renderModal();
  };

  document.addEventListener("DOMContentLoaded", () => {
    const closeBtn = document.getElementById("b2AuditCloseBtn");
    const overlay = modalEl();
    if (closeBtn) closeBtn.addEventListener("click", closeModal);
    if (overlay) {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) closeModal();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && overlay && !overlay.hidden) {
        closeModal();
      }
    });
  });
})();
