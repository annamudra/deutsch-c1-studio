/* Diagnostic Placement Level Test Modal (B1 -> B2 -> C1) */

(function () {
  let stepMode = "intro"; // "intro" | "question" | "result"
  let qIndex = 0;
  let answers = {};
  let selectedOpt = null;
  let lastResult = null;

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
    const questions = testData.questions || [];
    const xpReward = testData.xp_reward || 30;
    const prevCheck = state.profile && state.profile.last_level_check;

    badge.textContent =
      stepMode === "question"
        ? `Питання ${qIndex + 1} / ${questions.length}`
        : `+${xpReward} XP`;
    badge.className = `pill ${stepMode === "result" ? "green" : "purple"}`;

    if (stepMode === "intro") {
      body.innerHTML = `
        <p class="lesson-summary">${escapeHtml(
          testData.description ||
            "Короткий тест визначить твій поточний рівень між B1, B2 та C1 і підкаже зони росту."
        )}</p>
        <div class="level-test-stats-grid">
          <div class="lt-stat-box">
            <strong>${questions.length}</strong>
            <span class="muted">запитань (B1 → C1)</span>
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
          <button type="button" class="btn purple" id="ltStartBtn" ${
            questions.length === 0 ? "disabled" : ""
          }>Почати тест →</button>
        </div>
      `;

      document
        .getElementById("ltCancelBtn")
        .addEventListener("click", closeModal);
      const startBtn = document.getElementById("ltStartBtn");
      if (startBtn) {
        startBtn.addEventListener("click", () => {
          stepMode = "question";
          qIndex = 0;
          answers = {};
          selectedOpt = null;
          renderModal();
        });
      }
      return;
    }

    if (stepMode === "question") {
      const q = questions[qIndex];
      const pct = Math.round(((qIndex + (selectedOpt !== null ? 1 : 0)) / questions.length) * 100);
      const answered = selectedOpt !== null;
      const isCorrect = selectedOpt === q.correct_index;

      const optionsHtml = (q.options || [])
        .map((opt, idx) => {
          let cls = "quiz-option";
          if (answered) {
            if (idx === q.correct_index) cls += " correct";
            else if (idx === selectedOpt) cls += " wrong";
          }
          return `
            <button type="button" class="${cls}" data-lt-opt="${idx}" ${
            answered ? "disabled" : ""
          }>
              <span class="quiz-opt-num">${idx + 1}</span>
              <span>${escapeHtml(opt)}</span>
            </button>
          `;
        })
        .join("");

      body.innerHTML = `
        <div class="lesson-progress-strip">
          <span class="pill blue">${escapeHtml(q.cefr || "B2")} · ${escapeHtml(
        q.topic || "Загальне"
      )}</span>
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
            const res = await apiPost("/api/level-test/submit", { answers });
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
              .map((sid) => `<span class="pill blue">${escapeHtml(findSkillTitle(sid))}</span>`)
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
        <button type="button" class="btn secondary" id="ltRetakeBtn">↺ Пройти ще раз</button>
        <button type="button" class="btn blue" id="ltDoneBtn">Готово</button>
      </div>
    `;

    document.getElementById("ltRetakeBtn").addEventListener("click", () => {
      stepMode = "question";
      qIndex = 0;
      answers = {};
      selectedOpt = null;
      renderModal();
    });
    document.getElementById("ltDoneBtn").addEventListener("click", closeModal);
  }

  window.openLevelTestModal = function () {
    stepMode = "intro";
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
