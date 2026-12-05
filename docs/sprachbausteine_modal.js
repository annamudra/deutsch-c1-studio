/* Interactive Sprachbausteine C1 (Lückentext) modal with timer,
 * inline dropdowns, detailed Ukrainian explanations, and XP rewards.
 */

(function () {
  let activeTaskId = null;
  let userAnswers = {};
  let checked = false;
  let timerSeconds = 0;
  let timerRunning = false;
  let timerHandle = null;

  function stopTimer() {
    timerRunning = false;
    if (timerHandle) {
      clearInterval(timerHandle);
      timerHandle = null;
    }
  }

  function formatTimer(sec) {
    const safe = Math.max(0, Number(sec || 0));
    const m = String(Math.floor(safe / 60)).padStart(2, "0");
    const s = String(safe % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  function ensureModal() {
    if (document.getElementById("sbModalOverlay")) return;
    const overlay = document.createElement("div");
    overlay.id = "sbModalOverlay";
    overlay.className = "modal-overlay";
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="modal-card modal-card-wide sb-modal" role="dialog" aria-modal="true" aria-labelledby="sbModalTitle">
        <div class="modal-header">
          <div class="modal-title-wrap">
            <h2 id="sbModalTitle">🧩 Sprachbausteine C1 (Lückentext)</h2>
            <p class="muted">Екзаменаційні тексти з пропусками для Goethe C1 та DTB C1 Beruf</p>
          </div>
          <button type="button" class="modal-close-btn" id="sbCloseBtn" aria-label="Закрити">✕</button>
        </div>
        <div id="sbModalBody" class="sb-modal-body"></div>
      </div>
    `;
    document.body.appendChild(overlay);

    const close = () => {
      stopTimer();
      if (typeof window.stopGermanSpeech === "function") {
        window.stopGermanSpeech();
      }
      overlay.hidden = true;
    };
    overlay.querySelector("#sbCloseBtn").addEventListener("click", close);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close();
    });
  }

  function getTasks() {
    return (state && state.sprachbausteine && state.sprachbausteine.tasks) || [];
  }

  function selectTask(task) {
    stopTimer();
    activeTaskId = task.id;
    userAnswers = {};
    checked = false;
    timerSeconds = (Number(task.time_minutes) || 10) * 60;
    renderModal();
  }

  function buildCompletedTextForSpeech(task) {
    return (task.text || "").replace(/\[(\d+)\]/g, (_, numStr) => {
      const num = Number(numStr);
      const gap = (task.gaps || []).find((g) => g.num === num);
      if (!gap) return "";
      const idx = checked ? gap.correct : userAnswers[num];
      if (idx === undefined || idx === null || idx === "") return "...";
      return gap.options[Number(idx)] || "";
    });
  }

  function renderTaskTextHtml(task) {
    const gapMap = new Map((task.gaps || []).map((g) => [g.num, g]));
    const escaped = escapeHtml(task.text || "");
    const withGaps = escaped.replace(/\[(\d+)\]/g, (_, numStr) => {
      const num = Number(numStr);
      const gap = gapMap.get(num);
      if (!gap) return `[${num}]`;
      const chosen = userAnswers[num];
      const hasChoice = chosen !== undefined && chosen !== "";
      let cls = "sb-gap-select";
      if (checked) {
        cls += Number(chosen) === Number(gap.correct) ? " ok" : " err";
      }
      const optionsHtml = (gap.options || [])
        .map((opt, idx) => {
          const sel = hasChoice && Number(chosen) === idx ? "selected" : "";
          return `<option value="${idx}" ${sel}>${escapeHtml(opt)}</option>`;
        })
        .join("");

      return `
        <span class="sb-gap-wrap">
          <span class="sb-gap-num">${num}</span>
          <select class="${cls}" data-gap-num="${num}" ${checked ? "disabled" : ""}>
            <option value="">— обери —</option>
            ${optionsHtml}
          </select>
        </span>
      `;
    });

    return withGaps
      .split(/\n\n+/)
      .map((para) => `<p>${para.replace(/\n/g, "<br/>")}</p>`)
      .join("");
  }

  function renderExplanationsHtml(task) {
    if (!checked) return "";
    const gaps = task.gaps || [];
    const correctCount = gaps.filter(
      (g) =>
        userAnswers[g.num] !== undefined &&
        userAnswers[g.num] !== "" &&
        Number(userAnswers[g.num]) === Number(g.correct)
    ).length;

    const rows = gaps
      .map((g) => {
        const chosen = userAnswers[g.num];
        const hasChoice = chosen !== undefined && chosen !== "";
        const isOk = hasChoice && Number(chosen) === Number(g.correct);
        const correctWord = g.options[g.correct] || "";
        const chosenWord = hasChoice ? g.options[Number(chosen)] : "не обрано";
        return `
          <div class="sb-exp-item ${isOk ? "ok" : "err"}">
            <div class="sb-exp-head">
              <strong>[${g.num}] ${escapeHtml(correctWord)}</strong>
              <span>${
                isOk
                  ? "✅ Правильно"
                  : `❌ Обрано: ${escapeHtml(chosenWord)}`
              }</span>
            </div>
            <div class="sb-exp-note">${escapeHtml(g.explanation_uk || "")}</div>
          </div>
        `;
      })
      .join("");

    return `
      <div class="sb-results-box">
        <div class="sb-results-summary">
          <strong>Результат: ${correctCount} / ${gaps.length}</strong>
          <span class="muted">${
            correctCount >= Math.ceil(gaps.length * 0.75)
              ? "Чудово! Рівень C1 підтверджено (+30 XP)."
              : "Переглянь пояснення нижче й спробуй ще раз."
          }</span>
        </div>
        <div class="sb-exp-list">${rows}</div>
      </div>
    `;
  }

  function renderModal() {
    const body = document.getElementById("sbModalBody");
    if (!body) return;
    const tasks = getTasks();
    if (!tasks.length) {
      body.innerHTML = `<p class="muted">Тексти Sprachbausteine поки що не завантажені.</p>`;
      return;
    }

    if (!activeTaskId || !tasks.some((t) => t.id === activeTaskId)) {
      const mod = (state && state.profile && state.profile.active_module) || "goethe_c1";
      const preferred = tasks.find((t) => t.module === mod) || tasks[0];
      activeTaskId = preferred.id;
      timerSeconds = (Number(preferred.time_minutes) || 10) * 60;
    }

    const task = tasks.find((t) => t.id === activeTaskId);
    const completedSet = new Set(
      (state && state.profile && state.profile.completed_sprachbausteine) || []
    );

    const tabsHtml = tasks
      .map((t) => {
        const isDone = completedSet.has(t.id);
        const isActive = t.id === task.id;
        return `
          <button type="button" class="sb-task-tab ${isActive ? "active" : ""}" data-sb-id="${escapeHtml(t.id)}">
            <span class="sb-tab-mod">${escapeHtml(moduleShortLabel(t.module))}</span>
            <span class="sb-tab-title">${escapeHtml(t.title)}</span>
            ${isDone ? `<span class="sb-tab-done">✓</span>` : ""}
          </button>
        `;
      })
      .join("");

    const filledCount = (task.gaps || []).filter(
      (g) => userAnswers[g.num] !== undefined && userAnswers[g.num] !== ""
    ).length;

    body.innerHTML = `
      <div class="sb-task-tabs">
        ${tabsHtml}
        <button type="button" class="sb-task-tab ai-gen-tab-btn" id="sbAiGenBtn">✨ Згенерувати з ШІ</button>
      </div>

      <div class="sb-toolbar">
        <div class="sb-toolbar-meta">
          <span class="pill purple">${escapeHtml(moduleShortLabel(task.module))}</span>
          <span class="pill neutral">${escapeHtml(task.category || "Sprachbausteine")}</span>
          <span class="muted">Заповнено: <strong>${filledCount}/${(task.gaps || []).length}</strong></span>
        </div>
        <div class="sb-timer-controls">
          <span class="pill ${timerSeconds <= 60 ? "red" : "blue"}" id="sbTimerBadge">⏱ ${formatTimer(timerSeconds)}</span>
          <button type="button" class="btn secondary sm" id="sbTimerToggleBtn">${timerRunning ? "⏸ Пауза" : "▶ Таймер"}</button>
          <button type="button" class="speak-btn" id="sbSpeakBtn" title="Озвучити текст (de-DE)">🔊 Озвучити</button>
        </div>
      </div>

      <p class="sb-intro muted">${escapeHtml(task.intro_uk || "")}</p>

      <div class="sb-paper">${renderTaskTextHtml(task)}</div>

      <div class="sb-actions">
        ${
          !checked
            ? `<button type="button" class="btn green" id="sbCheckBtn">✓ Перевірити відповіді</button>`
            : `<button type="button" class="btn blue" id="sbRetryBtn">🔄 Пройти заново</button>`
        }
      </div>

      ${renderExplanationsHtml(task)}
    `;

    body.querySelectorAll("button[data-sb-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = tasks.find((t) => t.id === btn.dataset.sbId);
        if (next) selectTask(next);
      });
    });

    body.querySelectorAll("select.sb-gap-select").forEach((sel) => {
      sel.addEventListener("change", () => {
        const num = Number(sel.dataset.gapNum);
        userAnswers[num] = sel.value;
        const countEl = body.querySelector(".sb-toolbar-meta strong");
        if (countEl) {
          const cnt = (task.gaps || []).filter(
            (g) => userAnswers[g.num] !== undefined && userAnswers[g.num] !== ""
          ).length;
          countEl.textContent = `${cnt}/${(task.gaps || []).length}`;
        }
      });
    });

    const sbAiGenBtn = document.getElementById("sbAiGenBtn");
    if (sbAiGenBtn) {
      sbAiGenBtn.addEventListener("click", async () => {
        if (typeof window.generateAiSprachbausteine !== "function") return;
        sbAiGenBtn.disabled = true;
        sbAiGenBtn.textContent = "⏳ Генерую...";
        try {
          const item = await window.generateAiSprachbausteine();
          if (item) {
            selectTask(item);
            showToast("✨ Новий Sprachbausteine C1 згенеровано!", "green");
          }
        } catch (err) {
          const msg =
            typeof window.friendlyGeminiError === "function"
              ? window.friendlyGeminiError(err)
              : String((err && err.message) || err);
          showToast(msg, "gold");
          renderModal();
        }
      });
    }

    const timerBtn = document.getElementById("sbTimerToggleBtn");
    if (timerBtn) {
      timerBtn.addEventListener("click", () => {
        if (timerRunning) {
          stopTimer();
          renderModal();
        } else {
          timerRunning = true;
          timerBtn.textContent = "⏸ Пауза";
          timerHandle = setInterval(() => {
            if (timerSeconds > 0) {
              timerSeconds -= 1;
              const badge = document.getElementById("sbTimerBadge");
              if (badge) {
                badge.textContent = `⏱ ${formatTimer(timerSeconds)}`;
                badge.className = `pill ${timerSeconds <= 60 ? "red" : "blue"}`;
              }
            } else {
              stopTimer();
              showToast("⏰ Час на Sprachbausteine вичерпано!", "gold");
              renderModal();
            }
          }, 1000);
        }
      });
    }

    const speakBtn = document.getElementById("sbSpeakBtn");
    if (speakBtn) {
      speakBtn.addEventListener("click", () => {
        if (typeof window.speakGermanText === "function") {
          window.speakGermanText(buildCompletedTextForSpeech(task), speakBtn, {
            rate: 0.95,
          });
        }
      });
    }

    const checkBtn = document.getElementById("sbCheckBtn");
    if (checkBtn) {
      checkBtn.addEventListener("click", async () => {
        stopTimer();
        checked = true;
        const gaps = task.gaps || [];
        const okCount = gaps.filter(
          (g) =>
            userAnswers[g.num] !== undefined &&
            userAnswers[g.num] !== "" &&
            Number(userAnswers[g.num]) === Number(g.correct)
        ).length;
        if (okCount >= Math.ceil(gaps.length * 0.75)) {
          const accuracyPct = gaps.length
            ? Math.round((okCount / gaps.length) * 100)
            : 100;
          state = await apiPost("/api/sprachbausteine/complete", {
            task_id: task.id,
            accuracy_pct: accuracyPct,
          });
          if (state.sprachbausteine_xp_earned > 0) {
            showToast(
              `🧩 Sprachbausteine пройдено! +${state.sprachbausteine_xp_earned} XP`,
              "green"
            );
          }
          renderAll();
          if (typeof window.autoCompletePillar === "function") {
            await window.autoCompletePillar("srs");
          }
        }
        renderModal();
      });
    }

    const retryBtn = document.getElementById("sbRetryBtn");
    if (retryBtn) {
      retryBtn.addEventListener("click", () => {
        selectTask(task);
      });
    }
  }

  window.openSprachbausteineModal = function () {
    ensureModal();
    document.getElementById("sbModalOverlay").hidden = false;
    renderModal();
  };
})();
