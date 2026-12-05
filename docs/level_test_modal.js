/* Diagnostic Placement Level Test Modal (B1 -> B2 -> C1) */

(function () {
  const SEEN_KEY = "c1_lt_seen_ids";
  const TIER_QUOTAS = { B1: 3, B2: 3, "B2+": 2, C1: 6 };
  const SESSION_SIZE = 14;

  let stepMode = "intro"; // "intro" | "question" | "result"
  let sessionQuestions = [];
  let isAiMode = false;
  let isGenerating = false;
  let qIndex = 0;
  let answers = {};
  let selectedOpt = null;
  let lastResult = null;

  function withShuffledOptions(questions) {
    return (questions || []).map((q) => ({
      ...q,
      shuffledOptions: shuffleArr(
        (q.options || []).map((text, origIdx) => ({ text, origIdx }))
      ),
    }));
  }

  async function startAiLevelTest(btnEl) {
    if (isGenerating) return;
    if (typeof window.generateAiLevelTest !== "function") {
      showToast("Генератор ШІ ще завантажується.", "gold");
      return;
    }
    const origText = btnEl ? btnEl.textContent : "";
    isGenerating = true;
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = "✨ Генерую 14 нових питань...";
    }
    try {
      const generated = await window.generateAiLevelTest();
      if (!generated || !generated.length) return;
      sessionQuestions = withShuffledOptions(generated);
      isAiMode = true;
      stepMode = "question";
      qIndex = 0;
      answers = {};
      selectedOpt = null;
      renderModal();
    } catch (err) {
      const msg =
        typeof window.friendlyGeminiError === "function"
          ? window.friendlyGeminiError(err)
          : err && err.message
            ? err.message
            : "Не вдалося згенерувати тест через ШІ.";
      showToast(msg, "gold");
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = origText;
      }
    } finally {
      isGenerating = false;
    }
  }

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

  function prepareSessionQuestions(allQuestions) {
    const bank = allQuestions || [];
    if (bank.length <= SESSION_SIZE) {
      return shuffleArr(bank).map((q) => ({
        ...q,
        shuffledOptions: shuffleArr(
          (q.options || []).map((text, origIdx) => ({ text, origIdx }))
        ),
      }));
    }

    const seen = loadSeenSet();
    const chosen = [];
    const chosenIds = new Set();

    const byTier = { B1: [], B2: [], "B2+": [], C1: [] };
    for (const q of bank) {
      const tier = byTier[q.cefr] ? q.cefr : "B2";
      byTier[tier].push(q);
    }

    for (const [tier, quota] of Object.entries(TIER_QUOTAS)) {
      const pool = byTier[tier] || [];
      let unseen = shuffleArr(pool.filter((q) => !seen.has(q.id)));
      if (unseen.length < quota) {
        // Clear seen flags for this tier when exhausted and top up with remaining
        for (const q of pool) seen.delete(q.id);
        const rest = shuffleArr(
          pool.filter((q) => !unseen.some((u) => u.id === q.id))
        );
        unseen = unseen.concat(rest);
      }
      for (const q of unseen.slice(0, quota)) {
        chosen.push(q);
        chosenIds.add(q.id);
      }
    }

    // Fill up to SESSION_SIZE if any tier had fewer questions than quota
    if (chosen.length < SESSION_SIZE) {
      const remaining = shuffleArr(bank.filter((q) => !chosenIds.has(q.id)));
      for (const q of remaining.slice(0, SESSION_SIZE - chosen.length)) {
        chosen.push(q);
      }
    }

    // Keep natural progression B1 -> B2 -> B2+ -> C1
    const tierOrder = { B1: 0, B2: 1, "B2+": 2, C1: 3 };
    chosen.sort((a, b) => (tierOrder[a.cefr] ?? 1) - (tierOrder[b.cefr] ?? 1));

    for (const q of chosen) seen.add(q.id);
    saveSeenSet(seen);

    return chosen.map((q) => ({
      ...q,
      shuffledOptions: shuffleArr(
        (q.options || []).map((text, origIdx) => ({ text, origIdx }))
      ),
    }));
  }

  function modalEl() {
    return document.getElementById("levelTestModalOverlay");
  }

  function closeModal() {
    const overlay = modalEl();
    if (!overlay) return;
    overlay.hidden = true;
    document.body.style.overflow = "";
  }

  function findSkillTitle(skillId) {
    const branches = (state && state.skill_tree && state.skill_tree.branches) || [];
    for (const b of branches) {
      for (const n of b.nodes || []) {
        if (n.id === skillId) return n.title;
      }
    }
    return skillId;
  }

  function renderModal() {
    const body = document.getElementById("levelTestModalBody");
    const badge = document.getElementById("levelTestBadge");
    if (!body || !state) return;

    const testData = state.level_test || {};
    const bankQuestions = testData.questions || [];
    const questions =
      sessionQuestions.length > 0
        ? sessionQuestions
        : bankQuestions.slice(0, SESSION_SIZE);
    const xpReward = testData.xp_reward || 30;
    const prevCheck = state.profile && state.profile.last_level_check;

    badge.textContent =
      stepMode === "question"
        ? `Питання ${qIndex + 1} / ${questions.length}`
        : `+${xpReward} XP`;
    badge.className = `pill ${stepMode === "result" ? "green" : "purple"}`;

    if (stepMode === "intro") {
      const perRunCount = Math.min(SESSION_SIZE, bankQuestions.length);
      body.innerHTML = `
        <p class="lesson-summary">${escapeHtml(
          testData.description ||
            "Короткий тест визначить твій поточний рівень між B1, B2 та C1 і підкаже зони росту."
        )}</p>
        <div class="level-test-stats-grid">
          <div class="lt-stat-box">
            <strong>${perRunCount}</strong>
            <span class="muted">нових питань (із ${bankQuestions.length})</span>
          </div>
          <div class="lt-stat-box">
            <strong>~4 хв</strong>
            <span class="muted">орієнтовний час</span>
          </div>
          <div class="lt-stat-box">
            <strong>+${xpReward} XP</strong>
            <span class="muted">за діагностику дня</span>
          </div>
        </div>
        ${
          prevCheck
            ? `
              <div class="lt-prev-banner">
                <span>Попередній замір (${escapeHtml(prevCheck.date)}):</span>
                <strong>${escapeHtml(prevCheck.cefr_label)} · ${prevCheck.score_pct}%</strong>
              </div>
            `
            : ""
        }
        <div class="lesson-footer">
          <button type="button" class="btn secondary" id="ltCancelBtn">Пізніше</button>
          <button type="button" class="btn secondary" id="ltStartBtn" ${
            bankQuestions.length === 0 ? "disabled" : ""
          }>Стандартний тест</button>
          <button type="button" class="btn purple" id="ltStartAiBtn">✨ Новий тест через ШІ →</button>
        </div>
      `;

      document
        .getElementById("ltCancelBtn")
        .addEventListener("click", closeModal);
      const startBtn = document.getElementById("ltStartBtn");
      if (startBtn) {
        startBtn.addEventListener("click", () => {
          sessionQuestions = prepareSessionQuestions(bankQuestions);
          isAiMode = false;
          stepMode = "question";
          qIndex = 0;
          answers = {};
          selectedOpt = null;
          renderModal();
        });
      }
      const startAiBtn = document.getElementById("ltStartAiBtn");
      if (startAiBtn) {
        startAiBtn.addEventListener("click", () => startAiLevelTest(startAiBtn));
      }
      return;
    }

    if (stepMode === "question") {
      const q = questions[qIndex];
      const pct = Math.round(((qIndex + (selectedOpt !== null ? 1 : 0)) / questions.length) * 100);
      const answered = selectedOpt !== null;
      const isCorrect = selectedOpt === q.correct_index;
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
            <button type="button" class="${cls}" data-lt-opt="${optObj.origIdx}" ${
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
          <span class="pill blue">${escapeHtml(q.cefr || "B2")} · ${escapeHtml(
        q.topic || "Загальне"
      )}${isAiMode ? " · ✨ ШІ" : ""}</span>
          <span class="muted">Питання ${qIndex + 1} із ${questions.length}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill green" style="width:${pct}%"></div>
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
                <strong>${isCorrect ? "✅ Точно!" : "❌ Правильна відповідь інша."}</strong>
                <p>${escapeHtml(q.explanation || "")}</p>
              </div>
            `
            : ""
        }
        <div class="lesson-footer">
          <button type="button" class="btn secondary sm" id="ltAbortBtn">Скасувати</button>
          ${
            answered
              ? `<button type="button" class="btn green" id="ltNextBtn">${
                  qIndex + 1 < questions.length
                    ? "Наступне питання →"
                    : "Показати мій рівень →"
                }</button>`
              : `<span class="muted">Обери один варіант</span>`
          }
        </div>
      `;

      body.querySelectorAll("button[data-lt-opt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.ltOpt);
          selectedOpt = idx;
          answers[q.id] = idx;
          renderModal();
        });
      });

      document
        .getElementById("ltAbortBtn")
        .addEventListener("click", closeModal);

      const nextBtn = document.getElementById("ltNextBtn");
      if (nextBtn) {
        nextBtn.addEventListener("click", async () => {
          if (qIndex + 1 < questions.length) {
            qIndex += 1;
            selectedOpt = null;
            renderModal();
          } else {
            nextBtn.disabled = true;
            nextBtn.textContent = "Рахую результат...";
            const payload = {
              answers,
              question_ids: questions.map((item) => item.id),
            };
            if (isAiMode) {
              payload.custom_questions = questions.map((item) => ({
                id: item.id,
                cefr: item.cefr,
                weight: item.weight,
                topic: item.topic,
                recommended_skill: item.recommended_skill,
                correct_index: item.correct_index,
                explanation: item.explanation,
              }));
            }
            const res = await apiPost("/api/level-test/submit", payload);
            state = res;
            lastResult = res.level_test_result || res.profile.last_level_check;
            stepMode = "result";
            renderAll();
            renderModal();
          }
        });
      }
      return;
    }

    // stepMode === "result"
    const res = lastResult || (state.profile && state.profile.last_level_check);
    if (!res) return;

    const topicsHtml = (res.topics || [])
      .map(
        (t) => `
        <div class="lt-topic-row">
          <div class="lt-topic-head">
            <span>${escapeHtml(t.topic)}</span>
            <strong>${t.correct} / ${t.total} (${t.pct}%)</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${
              t.pct >= 75 ? "green" : t.pct >= 50 ? "blue" : "gold"
            }" style="width:${t.pct}%"></div>
          </div>
        </div>
      `
      )
      .join("");

    const recHtml = (res.recommended_skills || []).length
      ? `
        <div class="lt-rec-box">
          <strong>🧭 Рекомендовані уроки в Дереві скілів:</strong>
          <div class="lt-rec-pills">
            ${res.recommended_skills
              .map((sid) => {
                const label =
                  typeof sid === "object" && sid !== null
                    ? sid.title || findSkillTitle(sid.id)
                    : findSkillTitle(sid);
                return `<span class="pill blue">${escapeHtml(label)}</span>`;
              })
              .join("")}
          </div>
        </div>
      `
      : `<div class="pill green">🌟 Усі теми на високому рівні!</div>`;

    body.innerHTML = `
      <div class="lesson-result-box passed">
        <div class="lesson-result-icon">🎓</div>
        <span class="pill gold" style="font-size:0.9rem;">Оцінений рівень: ${escapeHtml(
          res.cefr_code
        )}</span>
        <h3>${escapeHtml(res.cefr_label)}</h3>
        <p class="muted">Правильних відповідей: <strong>${res.correct} із ${
      res.total
    }</strong> (зважений бал: <strong>${res.score_pct}%</strong>)</p>
        ${
          res.xp_earned > 0
            ? `<div class="pill green">+${res.xp_earned} XP за діагностику!</div>`
            : ""
        }
      </div>

      <div class="lt-topics-wrap">${topicsHtml}</div>
      ${recHtml}

      <div class="lesson-footer">
        <button type="button" class="btn secondary" id="ltRetakeBtn">↺ Стандартний тест</button>
        <button type="button" class="btn purple" id="ltRetakeAiBtn">✨ Ще один ШІ-тест</button>
        <button type="button" class="btn blue" id="ltDoneBtn">Готово</button>
      </div>
    `;

    document.getElementById("ltRetakeBtn").addEventListener("click", () => {
      sessionQuestions = prepareSessionQuestions(bankQuestions);
      isAiMode = false;
      stepMode = "question";
      qIndex = 0;
      answers = {};
      selectedOpt = null;
      renderModal();
    });
    const retakeAiBtn = document.getElementById("ltRetakeAiBtn");
    if (retakeAiBtn) {
      retakeAiBtn.addEventListener("click", () => startAiLevelTest(retakeAiBtn));
    }
    document.getElementById("ltDoneBtn").addEventListener("click", closeModal);
  }

  window.openLevelTestModal = function () {
    stepMode = "intro";
    isAiMode = false;
    isGenerating = false;
    qIndex = 0;
    answers = {};
    selectedOpt = null;
    lastResult = null;
    const overlay = modalEl();
    if (!overlay) return;
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    renderModal();
  };

  document.addEventListener("DOMContentLoaded", () => {
    const closeBtn = document.getElementById("levelTestCloseBtn");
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
