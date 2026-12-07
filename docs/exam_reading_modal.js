/* Interactive Exam Leseverstehen C1 modal:
 * Supports 3 authentic C1 exam formats:
 *  1. Richtig / Falsch / Nicht im Text & DTB C1 regulations (default)
 *  2. Text Reconstruction / Textrekonstruktion (Goethe C1 Lesen Teil 2)
 *  3. Expert Opinion Matching / Zuordnung (Goethe C1 Lesen Teil 4 / DTB)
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
    if (document.getElementById("erModalOverlay")) return;
    const overlay = document.createElement("div");
    overlay.id = "erModalOverlay";
    overlay.className = "modal-overlay";
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="modal-card modal-card-wide er-modal" role="dialog" aria-modal="true" aria-labelledby="erModalTitle">
        <div class="modal-header">
          <div class="modal-title-wrap">
            <h2 id="erModalTitle">📰 Екзаменаційний Leseverstehen C1</h2>
            <p class="muted">Richtig/Falsch/NiT, Реконструкція тексту (Teil 2) та Зіставлення позицій (Zuordnung)</p>
          </div>
          <button type="button" class="modal-close-btn" id="erCloseBtn" aria-label="Закрити">✕</button>
        </div>
        <div id="erModalBody" class="sb-modal-body"></div>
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
    overlay.querySelector("#erCloseBtn").addEventListener("click", close);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close();
    });
  }

  function getTasks() {
    return (state && state.exam_reading && state.exam_reading.tasks) || [];
  }

  function selectTask(task) {
    stopTimer();
    if (typeof window.stopGermanSpeech === "function") {
      window.stopGermanSpeech();
    }
    activeTaskId = task.id;
    userAnswers = {};
    checked = false;
    timerSeconds = (Number(task.time_minutes) || 10) * 60;
    renderModal();
  }

  function buildSpeechTextForTask(task) {
    if (task.task_type === "matching") {
      return (task.experts || [])
        .map((ex) => `${ex.key}. ${ex.name}. ${ex.text}`)
        .join(" ");
    }
    if (task.task_type === "reconstruction") {
      const snippets = task.snippets || [];
      return (task.text || "").replace(/\[(\d+)\]/g, (_, n) => {
        const q = (task.questions || []).find((x) => Number(x.gap_num) === Number(n));
        if (!q) return "";
        const idx = checked ? q.correct : userAnswers[q.id];
        if (idx === undefined || idx === "") return "...";
        const key = (q.options || [])[Number(idx)];
        const sn = snippets.find((s) => s.key === key);
        return sn ? sn.text : "";
      });
    }
    return task.text || "";
  }

  function renderLeftPane(task) {
    if (task.task_type === "matching") {
      const experts = task.experts || [];
      return `
        <div class="er-experts-list">
          ${experts
            .map(
              (ex) => `
            <div class="er-expert-card">
              <div class="er-expert-head">
                <span class="pill blue">${escapeHtml(ex.key)}</span>
                <strong>${escapeHtml(ex.name)}</strong>
                <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(ex.text)}" title="Озвучити позицію ${escapeHtml(ex.key)}">🔊</button>
              </div>
              <p>${escapeHtml(ex.text)}</p>
            </div>
          `
            )
            .join("")}
        </div>
      `;
    }

    if (task.task_type === "reconstruction") {
      const snippets = task.snippets || [];
      const usedKeys = new Set();
      (task.questions || []).forEach((q) => {
        const ch = userAnswers[q.id];
        if (ch !== undefined && ch !== "") {
          const letter = (q.options || [])[Number(ch)];
          if (letter) usedKeys.add(letter);
        }
      });

      const formatted = escapeHtml(task.text || "").replace(/\[(\d+)\]/g, (_, n) => {
        const q = (task.questions || []).find((x) => Number(x.gap_num) === Number(n));
        const ch = q ? userAnswers[q.id] : undefined;
        const hasChoice = ch !== undefined && ch !== "";
        const letter = hasChoice ? (q.options || [])[Number(ch)] : null;
        let cls = "neutral";
        if (checked && q) {
          cls = hasChoice && Number(ch) === Number(q.correct) ? "green" : "red";
        } else if (hasChoice) {
          cls = "blue";
        }
        return `<strong class="pill ${cls}" style="margin:0 3px;">[${n}] ${letter ? escapeHtml(letter) : "___"}</strong>`;
      });

      const paragraphs = formatted
        .split(/\n\n+/)
        .map((p) => `<p>${p.replace(/\n/g, "<br/>")}</p>`)
        .join("");

      const bankHtml = snippets
        .map(
          (sn) => `
          <div class="er-snippet-item ${usedKeys.has(sn.key) ? "used" : ""}">
            <span class="pill ${usedKeys.has(sn.key) ? "blue" : "neutral"}">${escapeHtml(sn.key)}</span>
            <span>${escapeHtml(sn.text)}</span>
          </div>
        `
        )
        .join("");

      return `
        <div class="sb-paper er-text-pane">
          ${paragraphs}
          <div class="er-snippets-bank">
            <div style="font-weight:800;margin-bottom:8px;">🧩 Варіанти речень (1 зайвий):</div>
            ${bankHtml}
          </div>
        </div>
      `;
    }

    const paragraphsHtml = (task.text || "")
      .split(/\n\n+/)
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`)
      .join("");
    return `<div class="sb-paper er-text-pane">${paragraphsHtml}</div>`;
  }

  function renderModal() {
    const body = document.getElementById("erModalBody");
    if (!body) return;
    const tasks = getTasks();
    if (!tasks.length) {
      body.innerHTML = `<p class="muted">Тексти Leseverstehen поки що не завантажені.</p>`;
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
      (state && state.profile && state.profile.completed_exam_readings) || []
    );

    const tabsHtml = tasks
      .map((t) => {
        const isDone = completedSet.has(t.id);
        const isActive = t.id === task.id;
        const typeTag =
          t.task_type === "reconstruction"
            ? "🧩"
            : t.task_type === "matching"
            ? "👥"
            : "📰";
        return `
          <button type="button" class="sb-task-tab ${isActive ? "active" : ""}" data-er-id="${escapeHtml(t.id)}">
            <span class="sb-tab-mod">${typeTag} ${escapeHtml(moduleShortLabel(t.module))}</span>
            <span class="sb-tab-title">${escapeHtml(t.title)}</span>
            ${isDone ? `<span class="sb-tab-done">✓</span>` : ""}
          </button>
        `;
      })
      .join("");

    const questions = task.questions || [];
    const answeredCount = questions.filter(
      (q) => userAnswers[q.id] !== undefined && userAnswers[q.id] !== ""
    ).length;

    const questionsHtml = questions
      .map((q, idx) => {
        const chosen = userAnswers[q.id];
        const hasChoice = chosen !== undefined && chosen !== "";
        const isOk = checked && hasChoice && Number(chosen) === Number(q.correct);
        const isErr = checked && (!hasChoice || Number(chosen) !== Number(q.correct));

        const optsHtml = (q.options || [])
          .map((opt, oIdx) => {
            let cls = "er-opt-btn";
            if (hasChoice && Number(chosen) === oIdx) cls += " selected";
            if (checked) {
              if (oIdx === Number(q.correct)) cls += " ok";
              else if (hasChoice && Number(chosen) === oIdx) cls += " err";
            }
            return `
              <button type="button" class="${cls}" data-er-q="${escapeHtml(q.id)}" data-er-opt="${oIdx}" ${checked ? "disabled" : ""}>
                ${escapeHtml(opt)}
              </button>
            `;
          })
          .join("");

        return `
          <div class="er-q-card ${isOk ? "ok" : isErr ? "err" : ""}">
            <div class="er-q-title">${idx + 1}. ${escapeHtml(q.statement)}</div>
            <div class="er-opts-row">${optsHtml}</div>
            ${
              checked
                ? `<div class="er-q-exp">💡 ${escapeHtml(q.explanation_uk || "")}</div>`
                : ""
            }
          </div>
        `;
      })
      .join("");

    const okCount = questions.filter(
      (q) =>
        userAnswers[q.id] !== undefined &&
        userAnswers[q.id] !== "" &&
        Number(userAnswers[q.id]) === Number(q.correct)
    ).length;

    body.innerHTML = `
      <div class="sb-task-tabs">
        ${tabsHtml}
        <button type="button" class="sb-task-tab ai-gen-tab-btn" id="erAiGenBtn">✨ Згенерувати з ШІ</button>
      </div>

      <div class="sb-toolbar">
        <div class="sb-toolbar-meta">
          <span class="pill purple">${escapeHtml(moduleShortLabel(task.module))}</span>
          <span class="pill neutral">${escapeHtml(task.format_label || "Leseverstehen")}</span>
          <span class="muted">Відповідей: <strong>${answeredCount}/${questions.length}</strong></span>
        </div>
        <div class="sb-timer-controls">
          <span class="pill ${timerSeconds <= 60 ? "red" : "blue"}" id="erTimerBadge">⏱ ${formatTimer(timerSeconds)}</span>
          <button type="button" class="btn secondary sm" id="erTimerToggleBtn">${timerRunning ? "⏸ Пауза" : "▶ Таймер"}</button>
          <button type="button" class="speak-btn" id="erSpeakBtn" title="Озвучити текст (de-DE)">🔊 Озвучити</button>
        </div>
      </div>

      <p class="sb-intro muted">${escapeHtml(task.intro_uk || "")}</p>

      <div class="er-split">
        ${renderLeftPane(task)}
        <div class="er-questions-pane">
          ${questionsHtml}
        </div>
      </div>

      ${
        checked
          ? `
        <div class="sb-results-box">
          <div class="sb-results-summary">
            <strong>Результат: ${okCount} / ${questions.length}</strong>
            <span class="muted">${
              okCount >= Math.ceil(questions.length * 0.75)
                ? "Супер! Завдання C1 пройдено (+30 XP)."
                : "Переглянь пояснення під кожним питанням і спробуй ще раз."
            }</span>
          </div>
        </div>
      `
          : ""
      }

      <div class="sb-actions">
        ${
          !checked
            ? `<button type="button" class="btn green" id="erCheckBtn">✓ Перевірити відповіді</button>`
            : `<button type="button" class="btn blue" id="erRetryBtn">🔄 Пройти заново</button>`
        }
      </div>
    `;

    body.querySelectorAll("button[data-er-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = tasks.find((t) => t.id === btn.dataset.erId);
        if (next) selectTask(next);
      });
    });

    const erAiGenBtn = document.getElementById("erAiGenBtn");
    if (erAiGenBtn) {
      erAiGenBtn.addEventListener("click", async () => {
        if (typeof window.generateAiExamReading !== "function") return;
        erAiGenBtn.disabled = true;
        erAiGenBtn.textContent = "⏳ Генерую...";
        try {
          const item = await window.generateAiExamReading();
          if (item) {
            selectTask(item);
            showToast("✨ Новий Leseverstehen C1 згенеровано!", "green");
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

    body.querySelectorAll("button[data-er-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        userAnswers[btn.dataset.erQ] = Number(btn.dataset.erOpt);
        renderModal();
      });
    });

    const timerBtn = document.getElementById("erTimerToggleBtn");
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
              const badge = document.getElementById("erTimerBadge");
              if (badge) {
                badge.textContent = `⏱ ${formatTimer(timerSeconds)}`;
                badge.className = `pill ${timerSeconds <= 60 ? "red" : "blue"}`;
              }
            } else {
              stopTimer();
              showToast("⏰ Час на Leseverstehen вичерпано!", "gold");
              renderModal();
            }
          }, 1000);
        }
      });
    }

    const speakBtn = document.getElementById("erSpeakBtn");
    if (speakBtn) {
      speakBtn.addEventListener("click", () => {
        if (typeof window.speakGerman === "function") {
          window.speakGerman(buildSpeechTextForTask(task), speakBtn, { rate: 0.95 });
        }
      });
    }

    const checkBtn = document.getElementById("erCheckBtn");
    if (checkBtn) {
      checkBtn.addEventListener("click", async () => {
        stopTimer();
        checked = true;
        if (okCount >= Math.ceil(questions.length * 0.75)) {
          const accuracyPct = questions.length
            ? Math.round((okCount / questions.length) * 100)
            : 100;
          state = await apiPost("/api/exam-reading/complete", {
            task_id: task.id,
            accuracy_pct: accuracyPct,
          });
          if (state.exam_reading_xp_earned > 0) {
            showToast(
              `📰 Leseverstehen C1 пройдено! +${state.exam_reading_xp_earned} XP`,
              "green"
            );
          }
          renderAll();
          if (typeof window.autoCompletePillar === "function") {
            await window.autoCompletePillar("input");
          }
        }
        renderModal();
      });
    }

    const retryBtn = document.getElementById("erRetryBtn");
    if (retryBtn) {
      retryBtn.addEventListener("click", () => {
        selectTask(task);
      });
    }
  }

  window.openExamReadingModal = function () {
    ensureModal();
    document.getElementById("erModalOverlay").hidden = false;
    renderModal();
  };
})();
