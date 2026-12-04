/* ---------- Exam Simulator, Task Bank & AI Prompt Bridge Module ---------- */
(function () {
  let examSubtab = localStorage.getItem("c1_exam_subtab") || "sim";
  let promptTaskType = "schreiben";
  let taskBankFilter = "all";

  let timerInterval = null;
  let timerTotalSeconds = 0;
  let timerRemainingSeconds = 0;
  let timerRunning = false;
  let timerSectionId = null;
  let timerSectionTitle = "";

  function setExamSubtab(subtab) {
    examSubtab = subtab === "ai" ? "ai" : "sim";
    localStorage.setItem("c1_exam_subtab", examSubtab);

    document.querySelectorAll("[data-exam-subtab]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.examSubtab === examSubtab);
    });

    const simEl = document.getElementById("examSimLayout");
    const aiEl = document.getElementById("examAiLayout");
    if (simEl) simEl.hidden = examSubtab !== "sim";
    if (aiEl) aiEl.hidden = examSubtab !== "ai";
  }

  function formatClock(totalSeconds) {
    const safe = Math.max(0, totalSeconds);
    const mins = String(Math.floor(safe / 60)).padStart(2, "0");
    const secs = String(safe % 60).padStart(2, "0");
    return `${mins}:${secs}`;
  }

  function updateTimerUi() {
    const display = document.getElementById("timerDisplay");
    const label = document.getElementById("timerSectionLabel");
    const badge = document.getElementById("timerStatusBadge");
    const bar = document.getElementById("timerProgressBar");
    const consoleEl = document.getElementById("timerConsole");
    const toggleBtn = document.getElementById("timerToggleBtn");
    const resetBtn = document.getElementById("timerResetBtn");
    const plusBtn = document.getElementById("timerPlus5Btn");
    if (!display) return;

    display.textContent = formatClock(timerRemainingSeconds);
    label.textContent = timerSectionTitle || "Обери секцію екзамену нижче";

    const hasSection = timerTotalSeconds > 0;
    toggleBtn.disabled = !hasSection;
    resetBtn.disabled = !hasSection;
    plusBtn.disabled = !hasSection;

    const pct = hasSection
      ? Math.max(
          0,
          Math.min(100, Math.round((timerRemainingSeconds / timerTotalSeconds) * 100))
        )
      : 100;
    bar.style.width = `${pct}%`;

    const isFinished = hasSection && timerRemainingSeconds === 0;
    consoleEl.classList.toggle("running", timerRunning);
    consoleEl.classList.toggle("finished", isFinished);

    if (isFinished) {
      badge.textContent = "Час вийшов ✓";
      badge.className = "pill green";
      toggleBtn.textContent = "▶ Почати знову";
      toggleBtn.className = "btn green";
    } else if (timerRunning) {
      badge.textContent = "Йде відлік";
      badge.className = "pill blue";
      toggleBtn.textContent = "⏸ Пауза";
      toggleBtn.className = "btn gold";
    } else if (hasSection) {
      badge.textContent = "На паузі";
      badge.className = "pill neutral";
      toggleBtn.textContent = "▶ Старт";
      toggleBtn.className = "btn green";
    } else {
      badge.textContent = "Готовий";
      badge.className = "pill neutral";
      toggleBtn.textContent = "▶ Старт";
      toggleBtn.className = "btn green";
    }
  }

  function selectExamTimer(section) {
    clearInterval(timerInterval);
    timerRunning = false;
    timerSectionId = section.id;
    timerSectionTitle = `${section.title} (${section.duration_min} хв)`;
    timerTotalSeconds = section.duration_min * 60;
    timerRemainingSeconds = timerTotalSeconds;
    startExamTimer();
    renderExamSections();
  }

  function startExamTimer() {
    if (timerTotalSeconds <= 0) return;
    if (timerRemainingSeconds <= 0) {
      timerRemainingSeconds = timerTotalSeconds;
    }
    clearInterval(timerInterval);
    timerRunning = true;
    updateTimerUi();
    timerInterval = setInterval(() => {
      if (timerRemainingSeconds <= 1) {
        timerRemainingSeconds = 0;
        timerRunning = false;
        clearInterval(timerInterval);
        updateTimerUi();
        showToast(`⏱️ Час секції «${timerSectionTitle}» завершено!`, "gold");
        return;
      }
      timerRemainingSeconds -= 1;
      updateTimerUi();
    }, 1000);
  }

  function pauseExamTimer() {
    clearInterval(timerInterval);
    timerRunning = false;
    updateTimerUi();
  }

  function renderExamSections() {
    const mod = activeModule();
    if (!mod) return;

    document.getElementById("examProviderBadge").textContent = mod.provider || "C1";
    document.getElementById("examModuleTitle").textContent = mod.name;
    document.getElementById("examModuleNote").textContent = mod.format_note || "";

    const pillsBox = document.getElementById("examModulePills");
    pillsBox.innerHTML = state.modules
      .map(
        (m) => `
        <button type="button" class="btn sm ${
          m.id === mod.id ? "blue" : "secondary"
        }" data-switch-mod="${escapeHtml(m.id)}">
          ${escapeHtml(moduleShortLabel(m.id))}
        </button>
      `
      )
      .join("");

    pillsBox.querySelectorAll("button[data-switch-mod]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (btn.dataset.switchMod === state.progress.active_module) return;
        clearInterval(timerInterval);
        timerRunning = false;
        timerSectionId = null;
        timerSectionTitle = "";
        timerTotalSeconds = 0;
        timerRemainingSeconds = 0;
        state = await apiPost("/api/module/switch", {
          module_id: btn.dataset.switchMod,
        });
        renderAll();
      });
    });

    const list = document.getElementById("sectionsList");
    list.innerHTML = mod.sections
      .map((sec) => {
        const isSelected = timerSectionId === sec.id;
        return `
          <div class="section-item ${isSelected ? "selected" : ""}">
            <div>
              <strong>${escapeHtml(sec.title)}</strong>
              <div class="section-badges">
                <span class="mini-tag">⏱ ${sec.duration_min} хв</span>
                ${sec.parts ? `<span class="mini-tag">${sec.parts} част.</span>` : ""}
                ${
                  sec.prep_min
                    ? `<span class="mini-tag">Підготовка: ${sec.prep_min} хв</span>`
                    : ""
                }
              </div>
              <span class="muted">${escapeHtml(sec.tasks_summary)}</span>
            </div>
            <button type="button" class="btn sm ${
              isSelected ? "blue" : "secondary"
            }" data-sec-id="${escapeHtml(sec.id)}">
              ${isSelected ? "Обрано" : "Старт"}
            </button>
          </div>
        `;
      })
      .join("");

    list.querySelectorAll("button[data-sec-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sec = mod.sections.find((s) => s.id === btn.dataset.secId);
        if (sec) selectExamTimer(sec);
      });
    });

    updateTimerUi();
  }

  function buildPromptText() {
    const mod = activeModule();
    const draft =
      document.getElementById("userDraftInput").value.trim() ||
      "[Встав сюди свій німецький текст, тему або уривок статті]";

    if (promptTaskType === "schreiben") {
      return `Ти — досвідчений екзаменатор ${mod.name}. Перевір мій текст рівня B2→C1 за 4 критеріями: 1) виконання завдання, 2) зв'язність та структура, 3) лексика й діловий/академічний регістр C1, 4) граматика. Поясни помилки українською, запропонуй 3 перефразування на рівень C1 та випиши 2–3 фрази для карток повторення.\n\nМій текст:\n${draft}`;
    }
    if (promptTaskType === "mining") {
      return `Виділи з цього німецького тексту 5 найцінніших C1-конструкцій (Nomen-Verb-Verbindungen, конектори, сталі звороти) для підготовки до ${mod.name}. Поверни ТІЛЬКИ валідний JSON-масив (без зайвих пояснень) з об'єктами, що мають поля:\n- "sentence_cloze": речення з пропуском у форматі {{цільова фраза}}\n- "answer": цільова фраза без дужок\n- "hint_uk": коротка підказка українською, що саме треба вставити в пропуск\n- "category": одне з "Konnektoren" | "Nomen-Verb-Verbindung" | "Grammatik" | "Argumentation" | "Beruf & E-Mail" | "Wortschatz"\n- "translation_uk": природний переклад речення українською\n- "note": коротка примітка про граматику або стиль C1\n\nТекст:\n${draft}`;
    }
    return `Проведи зі мною усну симуляцію частини Sprechen для екзамену ${mod.name}. Задай тему/ситуацію, дочекайся моєї відповіді й став уточнювальні запитання як екзаменатор/колега. Після діалогу дай зворотний зв'язок українською та 3 сильніші C1-формулювання.\n\nКонтекст або тема:\n${draft}`;
  }

  function renderPromptPreview() {
    const el = document.getElementById("promptPreview");
    if (el) el.textContent = buildPromptText();
    const goImportBtn = document.getElementById("goImportFromPromptBtn");
    if (goImportBtn) {
      goImportBtn.hidden = promptTaskType !== "mining";
    }
  }

  function renderTaskBank() {
    const mod = activeModule();
    if (!mod) return;

    const titleEl = document.getElementById("taskBankModuleName");
    if (titleEl) titleEl.textContent = moduleShortLabel(mod.id);

    const tasks = (mod.sample_tasks || []).filter((t) =>
      taskBankFilter === "all" ? true : t.prompt_mode === taskBankFilter
    );

    const grid = document.getElementById("taskBankGrid");
    if (!grid) return;

    if (tasks.length === 0) {
      grid.innerHTML = `<p class="muted">Для цього фільтра тем поки немає.</p>`;
      return;
    }

    grid.innerHTML = tasks
      .map((task) => {
        const isSprechen = task.prompt_mode === "sprechen";
        const pointsHtml = (task.points || [])
          .map((pt) => `<li>${escapeHtml(pt)}</li>`)
          .join("");
        const redemittelHtml = (task.redemittel || []).length
          ? `
            <div class="exam-task-redemittel">
              <strong>💡 C1-Redemittel:</strong>
              ${task.redemittel
                .map((r) => `<span>• ${escapeHtml(r)}</span>`)
                .join("")}
            </div>
          `
          : "";
        return `
          <div class="exam-task-card">
            <div style="display:flex;flex-direction:column;gap:8px;">
              <div class="exam-task-top">
                <span class="pill ${isSprechen ? "purple" : "blue"}">
                  ${isSprechen ? "🎙️" : "✍️"} ${escapeHtml(task.part_label)}
                </span>
                <span class="mini-tag">⏱ ${task.duration_min} хв</span>
              </div>
              <h3>${escapeHtml(task.title)}</h3>
              <p class="exam-task-situation">${escapeHtml(task.situation)}</p>
              ${pointsHtml ? `<ul class="exam-task-points">${pointsHtml}</ul>` : ""}
              ${redemittelHtml}
            </div>
            <div class="exam-task-actions">
              <button type="button" class="btn green sm" data-use-task="${escapeHtml(
                task.id
              )}">⚡ Вставити в ШІ-тренер</button>
              <button type="button" class="btn secondary sm" data-timer-task="${escapeHtml(
                task.id
              )}">⏱ Таймер (${task.duration_min} хв)</button>
            </div>
          </div>
        `;
      })
      .join("");

    grid.querySelectorAll("button[data-use-task]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const task = (mod.sample_tasks || []).find(
          (t) => t.id === btn.dataset.useTask
        );
        if (!task) return;
        promptTaskType = task.prompt_mode === "sprechen" ? "sprechen" : "schreiben";
        document.querySelectorAll("#promptModePills .mode-pill").forEach((p) => {
          p.classList.toggle("active", p.dataset.mode === promptTaskType);
        });
        const bulletText = (task.points || []).map((pt) => `- ${pt}`).join("\n");
        const draftTemplate =
          promptTaskType === "sprechen"
            ? `Тема (${task.part_label}): ${task.title}\nСитуація: ${task.situation}\nПункти:\n${bulletText}`
            : `Завдання (${task.part_label}): ${task.title}\nСитуація: ${task.situation}\nПункти:\n${bulletText}\n\n[Напиши тут свою відповідь німецькою...]`;
        const draftEl = document.getElementById("userDraftInput");
        draftEl.value = draftTemplate;
        renderPromptPreview();
        setExamSubtab("ai");
        draftEl.scrollIntoView({ behavior: "smooth", block: "center" });
        draftEl.focus();
        showToast("⚡ Тему підставлено в ШІ-тренер!", "green");
      });
    });

    grid.querySelectorAll("button[data-timer-task]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const task = (mod.sample_tasks || []).find(
          (t) => t.id === btn.dataset.timerTask
        );
        if (!task) return;
        selectExamTimer({
          id: `task_${task.id}`,
          title: task.title,
          duration_min: task.duration_min,
        });
        setExamSubtab("sim");
        document
          .getElementById("timerConsole")
          .scrollIntoView({ behavior: "smooth", block: "center" });
        showToast(`⏱️ Таймер запущено на ${task.duration_min} хв`, "blue");
      });
    });
  }

  function renderExamPanel() {
    const sbBtn = document.getElementById("openSprachbausteineBtn");
    if (sbBtn) {
      sbBtn.addEventListener("click", () => {
        if (typeof window.openSprachbausteineModal === "function") {
          window.openSprachbausteineModal();
        }
      });
    }

    const erBtn = document.getElementById("openExamReadingBtn");
    if (erBtn) {
      erBtn.addEventListener("click", () => {
        if (typeof window.openExamReadingModal === "function") {
          window.openExamReadingModal();
        }
      });
    }

    setExamSubtab(examSubtab);
    renderExamSections();
    renderTaskBank();
    renderPromptPreview();
  }

  function initExamPanel() {
    document.querySelectorAll("[data-exam-subtab]").forEach((btn) => {
      btn.addEventListener("click", () => setExamSubtab(btn.dataset.examSubtab));
    });

    document.getElementById("timerToggleBtn").addEventListener("click", () => {
      if (timerRunning) pauseExamTimer();
      else startExamTimer();
    });

    document.getElementById("timerResetBtn").addEventListener("click", () => {
      pauseExamTimer();
      timerRemainingSeconds = timerTotalSeconds;
      updateTimerUi();
    });

    document.getElementById("timerPlus5Btn").addEventListener("click", () => {
      timerTotalSeconds += 300;
      timerRemainingSeconds += 300;
      updateTimerUi();
    });

    document
      .querySelectorAll("#taskBankFilters .filter-pill")
      .forEach((pill) => {
        pill.addEventListener("click", () => {
          taskBankFilter = pill.dataset.taskFilter;
          document
            .querySelectorAll("#taskBankFilters .filter-pill")
            .forEach((p) => p.classList.toggle("active", p === pill));
          renderTaskBank();
        });
      });

    document.querySelectorAll("#promptModePills .mode-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        promptTaskType = pill.dataset.mode;
        document
          .querySelectorAll("#promptModePills .mode-pill")
          .forEach((p) => p.classList.toggle("active", p === pill));
        renderPromptPreview();
      });
    });

    document
      .getElementById("userDraftInput")
      .addEventListener("input", renderPromptPreview);

    document.getElementById("copyPromptBtn").addEventListener("click", async () => {
      await navigator.clipboard.writeText(buildPromptText());
      showToast("📋 Промпт скопійовано! Встав у Gemini Pro", "blue");
    });

    document
      .getElementById("goImportFromPromptBtn")
      .addEventListener("click", () => {
        setActiveTab("vault");
        const cardsTabBtn = document.querySelector('[data-vault-subtab="cards"]');
        if (cardsTabBtn) cardsTabBtn.click();
        document.getElementById("importDefaultModule").value =
          state.progress.active_module || "shared";
        if (typeof window.openCardAddModal === "function") {
          window.openCardAddModal("import");
        }
        const impInput = document.getElementById("geminiImportInput");
        if (impInput) impInput.focus();
      });
  }

  window.renderExamPanel = renderExamPanel;
  window.initExamPanel = initExamPanel;
  window.setExamSubtab = setExamSubtab;
})();
