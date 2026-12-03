/* Interactive Skill Lesson & Quiz Modal for Deutsch C1 Studio */

(function () {
  let activeNode = null;
  let stepMode = "theory"; // "theory" | "quiz" | "result"
  let qIndex = 0;
  let score = 0;
  let selectedOpt = null;
  let alreadyCompleted = false;

  function modalEl() {
    return document.getElementById("skillModalOverlay");
  }

  function closeSkillModal() {
    const overlay = modalEl();
    if (!overlay) return;
    overlay.hidden = true;
    document.body.style.overflow = "";
    activeNode = null;
  }

  function renderModal() {
    const body = document.getElementById("skillModalBody");
    const titleEl = document.getElementById("skillModalTitle");
    const badgeEl = document.getElementById("skillModalBadge");
    if (!body || !activeNode) return;

    const lesson = activeNode.lesson || {};
    const rules = lesson.rules || [];
    const quiz = lesson.quiz || [];
    const passThreshold = lesson.pass_threshold || Math.max(1, quiz.length - 1);

    titleEl.textContent = `${activeNode.is_boss ? "⚔️ " : "📘 "}${activeNode.title}`;
    badgeEl.textContent = alreadyCompleted
      ? "Повторення ✓"
      : activeNode.is_boss
      ? `Бос · +${activeNode.xp} XP`
      : `+${activeNode.xp} XP`;
    badgeEl.className = `pill ${
      alreadyCompleted ? "green" : activeNode.is_boss ? "gold" : "blue"
    }`;

    if (stepMode === "theory") {
      const rulesHtml = rules
        .map(
          (r) => `
          <div class="lesson-rule-card">
            <div class="lesson-compare-row">
              <span class="pill neutral">B2: ${escapeHtml(r.b2)}</span>
              <span class="lesson-arrow">→</span>
              <span class="pill green">C1: ${escapeHtml(r.c1)}</span>
            </div>
            <div class="lesson-example">💬 ${escapeHtml(r.example)}</div>
          </div>
        `
        )
        .join("");

      body.innerHTML = `
        <div class="lesson-progress-strip">
          <span class="pill blue">Крок 1 із 2 · Шпаргалка B2 → C1</span>
          <span class="muted">Для зарахування квізу: ${passThreshold} із ${quiz.length}</span>
        </div>
        <p class="lesson-summary">${escapeHtml(lesson.summary || activeNode.description)}</p>
        ${
          activeNode.reward_gear
            ? `<div class="boss-reward-tag">🎁 Трофей за перемогу: ${escapeHtml(
                activeNode.reward_gear
              )}</div>`
            : ""
        }
        <div class="lesson-rules-list">${rulesHtml}</div>
        <div class="lesson-footer">
          <button type="button" class="btn secondary" id="lessonCancelBtn">Закрити</button>
          <button type="button" class="btn green" id="lessonStartQuizBtn">
            ${quiz.length > 0 ? `Почати міні-квіз (${quiz.length} пит.) →` : "Завершити"}
          </button>
        </div>
      `;

      document
        .getElementById("lessonCancelBtn")
        .addEventListener("click", closeSkillModal);
      document
        .getElementById("lessonStartQuizBtn")
        .addEventListener("click", () => {
          if (quiz.length === 0) {
            finishSkillQuiz();
            return;
          }
          stepMode = "quiz";
          qIndex = 0;
          score = 0;
          selectedOpt = null;
          renderModal();
        });
      return;
    }

    if (stepMode === "quiz") {
      const q = quiz[qIndex];
      const pct = Math.round(((qIndex + (selectedOpt !== null ? 1 : 0)) / quiz.length) * 100);
      const answered = selectedOpt !== null;
      const isCorrect = selectedOpt === q.correct_index;

      const optionsHtml = q.options
        .map((opt, idx) => {
          let cls = "quiz-option";
          if (answered) {
            if (idx === q.correct_index) cls += " correct";
            else if (idx === selectedOpt) cls += " wrong";
          }
          return `
            <button type="button" class="${cls}" data-opt-idx="${idx}" ${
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
          <span class="pill purple">Питання ${qIndex + 1} із ${quiz.length}</span>
          <span class="muted">Бали: ${score} / ${quiz.length}</span>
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
                <strong>${isCorrect ? "✅ Правильно!" : "❌ Не зовсім так."}</strong>
                <p>${escapeHtml(q.explanation || "")}</p>
              </div>
            `
            : ""
        }
        <div class="lesson-footer">
          <button type="button" class="btn secondary sm" id="lessonBackTheoryBtn">← До шпаргалки</button>
          ${
            answered
              ? `<button type="button" class="btn green" id="quizNextBtn">${
                  qIndex + 1 < quiz.length ? "Наступне питання →" : "Перевірити результат →"
                }</button>`
              : `<span class="muted">Обери правильний варіант</span>`
          }
        </div>
      `;

      body.querySelectorAll("button[data-opt-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.optIdx);
          selectedOpt = idx;
          if (idx === q.correct_index) score += 1;
          renderModal();
        });
      });

      document
        .getElementById("lessonBackTheoryBtn")
        .addEventListener("click", () => {
          stepMode = "theory";
          renderModal();
        });

      const nextBtn = document.getElementById("quizNextBtn");
      if (nextBtn) {
        nextBtn.addEventListener("click", async () => {
          if (qIndex + 1 < quiz.length) {
            qIndex += 1;
            selectedOpt = null;
            renderModal();
          } else {
            await finishSkillQuiz();
          }
        });
      }
      return;
    }

    // stepMode === "result"
    const passed = score >= passThreshold;
    body.innerHTML = `
      <div class="lesson-result-box ${passed ? "passed" : "retry"}">
        <div class="lesson-result-icon">${passed ? (activeNode.is_boss ? "🏆" : "🎉") : "💪"}</div>
        <h3>${
          passed
            ? alreadyCompleted
              ? "Чудове повторення!"
              : activeNode.is_boss
              ? "Боса переможено!"
              : "Скіл прокачано!"
            : "Майже вийшло — спробуй ще раз!"
        }</h3>
        <p class="muted">Твій результат: <strong>${score} із ${quiz.length}</strong> (поріг: ${passThreshold})</p>
        ${
          passed && !alreadyCompleted
            ? `<div class="pill green" style="font-size:0.95rem;">+${activeNode.xp} XP зараховано!</div>`
            : ""
        }
        ${
          passed && !alreadyCompleted && activeNode.reward_gear
            ? `<div class="pill gold">🎁 Відкрито: ${escapeHtml(activeNode.reward_gear)}</div>`
            : ""
        }
      </div>
      <div class="lesson-footer">
        <button type="button" class="btn secondary" id="resultRetryBtn">↺ Пройти ще раз</button>
        <button type="button" class="btn blue" id="resultDoneBtn">Готово</button>
      </div>
    `;

    document
      .getElementById("resultRetryBtn")
      .addEventListener("click", () => {
        stepMode = "quiz";
        qIndex = 0;
        score = 0;
        selectedOpt = null;
        renderModal();
      });
    document
      .getElementById("resultDoneBtn")
      .addEventListener("click", closeSkillModal);
  }

  async function finishSkillQuiz() {
    const lesson = activeNode.lesson || {};
    const quiz = lesson.quiz || [];
    const passThreshold = lesson.pass_threshold || Math.max(1, quiz.length - 1);
    const passed = score >= passThreshold;

    if (passed && !alreadyCompleted) {
      state = await apiPost("/api/skill/complete", {
        skill_id: activeNode.id,
      });
      renderAll();
    }
    stepMode = "result";
    renderModal();
  }

  window.openSkillLesson = function (node, isCompleted) {
    activeNode = node;
    alreadyCompleted = Boolean(isCompleted);
    stepMode = "theory";
    qIndex = 0;
    score = 0;
    selectedOpt = null;

    const overlay = modalEl();
    if (!overlay) return;
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    renderModal();
  };

  document.addEventListener("DOMContentLoaded", () => {
    const closeBtn = document.getElementById("skillModalCloseBtn");
    const overlay = modalEl();
    if (closeBtn) closeBtn.addEventListener("click", closeSkillModal);
    if (overlay) {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) closeSkillModal();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && overlay && !overlay.hidden) {
        closeSkillModal();
      }
    });
  });
})();
