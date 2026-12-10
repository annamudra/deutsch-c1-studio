/* ---------- SRS Focus Arena Module (Sprints, Filters, Intervals & Undo) ---------- */
(function () {
  let srsSessionLimit = localStorage.getItem("c1_srs_limit") || "10";
  let srsTypingMode = localStorage.getItem("c1_srs_typing") === "1";
  let srsCategoryFilter = "all";
  let srsSessionDone = 0;
  let srsLastSnapshot = null;
  let srsTypedResult = null;
  let srsShuffleRanks = new Map();
  let srsSettingsOpen = false;
  let srsMistakeMode = false;
  let srsCustomQueueIds = null;
  let srsCustomLabel = "";

  function getShuffleRank(id) {
    if (!srsShuffleRanks.has(id)) {
      srsShuffleRanks.set(id, Math.random());
    }
    return srsShuffleRanks.get(id);
  }

  function reshuffleSrsQueue() {
    srsShuffleRanks = new Map();
  }

  function getDueCards() {
    if (!state || !state.srs) return [];
    const due = (state.srs.cards || []).filter(
      (c) => (c.next_review || "") <= state.today
    );
    // Prioritize less-familiar cards first (smaller interval_days) with randomized order inside each tier
    return due.slice().sort((a, b) => {
      const ia = Number(a.interval_days || 1);
      const ib = Number(b.interval_days || 1);
      if (ia !== ib) return ia - ib;
      return getShuffleRank(a.id) - getShuffleRank(b.id);
    });
  }

  function getMistakeCards() {
    if (!state || !state.srs || !state.progress) return [];
    const mistakeIds = new Set(state.progress.mistake_log || []);
    if (mistakeIds.size === 0) return [];
    return (state.srs.cards || []).filter((c) => mistakeIds.has(c.id));
  }

  function getFilteredDueCards() {
    if (Array.isArray(srsCustomQueueIds)) {
      const byId = new Map(
        ((state && state.srs && state.srs.cards) || []).map((c) => [c.id, c])
      );
      return srsCustomQueueIds.map((id) => byId.get(id)).filter(Boolean);
    }
    if (srsMistakeMode) return getMistakeCards();
    const allDue = getDueCards();
    if (srsCategoryFilter === "all") return allDue;
    return allDue.filter((c) => (c.category || "C1") === srsCategoryFilter);
  }

  function previewSrsIntervals(card) {
    const cur = Math.max(1, Number((card && card.interval_days) || 1));
    let ef = Number(card && card.ease_factor != null ? card.ease_factor : 2.5);
    if (!Number.isFinite(ef)) ef = 2.5;
    ef = Math.max(1.3, Math.min(3.0, ef));
    const reps = Number(card && card.reps != null ? card.reps : cur <= 1 ? 0 : 1) || 0;
    const easyEf = Math.min(3.0, Math.round((ef + 0.15) * 100) / 100);
    return {
      again: 1,
      hard: Math.max(1, Math.min(120, Math.round(cur * 1.2))),
      good:
        reps === 0
          ? 2
          : reps === 1
          ? 5
          : Math.max(3, Math.min(180, Math.round(cur * ef))),
      easy:
        reps === 0
          ? 4
          : Math.max(4, Math.min(240, Math.round(cur * easyEf * 1.3))),
    };
  }

  function fmtDays(days) {
    return `${days} дн.`;
  }

  function renderControlsHtml(allDue) {
    const cats = Array.from(
      new Set(allDue.map((c) => c.category || "C1"))
    ).sort();
    if (srsCategoryFilter !== "all" && !cats.includes(srsCategoryFilter)) {
      srsCategoryFilter = "all";
    }
    const mistakeCount = getMistakeCards().length;

    const limitOptions = [
      { id: "10", label: "10 карток" },
      { id: "20", label: "20 карток" },
      { id: "all", label: `Усі (${allDue.length})` },
    ];

    return `
      <div class="srs-toolbar">
        <div class="srs-toolbar-left">
          ${
            Array.isArray(srsCustomQueueIds)
              ? `<div class="srs-custom-banner">
                  <span class="pill blue">🎯 Вибірка: ${escapeHtml(srsCustomLabel || "Картотека")} (${srsCustomQueueIds.length})</span>
                  <button type="button" id="srsExitCustomBtn" class="btn secondary sm">✕ Вийти</button>
                </div>`
              : !srsMistakeMode && cats.length > 1
              ? `
            <select id="srsCategorySelect" class="srs-cat-select" aria-label="Фільтр за категорією">
              <option value="all">Усі теми (${allDue.length})</option>
              ${cats
                .map((cat) => {
                  const cnt = allDue.filter(
                    (c) => (c.category || "C1") === cat
                  ).length;
                  return `<option value="${escapeHtml(cat)}" ${
                    srsCategoryFilter === cat ? "selected" : ""
                  }>${escapeHtml(cat)} (${cnt})</option>`;
                })
                .join("")}
            </select>
          `
              : !srsMistakeMode
              ? `<span class="muted">Усього карток: <strong>${allDue.length}</strong></span>`
              : ""
          }
          ${
            !Array.isArray(srsCustomQueueIds) && (mistakeCount > 0 || srsMistakeMode)
              ? `<button type="button" id="srsMistakeToggleBtn" class="filter-pill ${srsMistakeMode ? "active" : ""}" title="Повторити лише картки, де були помилки">🩹 Помилки (${mistakeCount})</button>`
              : ""
          }
        </div>
        <div class="srs-toolbar-right">
          ${
            srsLastSnapshot
              ? `<button type="button" id="srsUndoBtn" class="btn secondary sm" title="Повернути попередню картку (Z)">↩ Скасувати</button>`
              : ""
          }
          <button type="button" id="srsSettingsToggleBtn" class="btn secondary sm ${srsSettingsOpen ? "active" : ""}" aria-expanded="${srsSettingsOpen ? "true" : "false"}" title="Розмір спринту, режим вводу та перемішування">⚙️ Налаштування</button>
        </div>
      </div>
      ${
        srsSettingsOpen
          ? `
        <div class="srs-settings-drawer">
          <div class="srs-limit-pills" role="group" aria-label="Розмір спринту">
            ${limitOptions
              .map(
                (opt) => `
              <button type="button" class="filter-pill ${
                srsSessionLimit === opt.id ? "active" : ""
              }" data-srs-limit="${opt.id}">
                ${escapeHtml(opt.label)}
              </button>
            `
              )
              .join("")}
          </div>
          <div class="srs-settings-actions">
            <button type="button" id="srsTypingToggleBtn" class="btn secondary sm srs-mode-btn ${srsTypingMode ? "active" : ""}" title="Перемкнути введення відповіді з клавіатури">⌨️ Ввід: ${srsTypingMode ? "Увімк." : "Вимк."}</button>
            <button type="button" id="srsShuffleBtn" class="btn secondary sm" title="Перемішати картки у черзі">🔀 Перемішати</button>
          </div>
        </div>
      `
          : ""
      }
    `;
  }

  function bindToolbarEvents(box) {
    box.querySelectorAll("button[data-srs-limit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        srsSessionLimit = btn.dataset.srsLimit;
        localStorage.setItem("c1_srs_limit", srsSessionLimit);
        srsSessionDone = 0;
        revealAnswer = false;
        renderSrs();
      });
    });

    const catSelect = document.getElementById("srsCategorySelect");
    if (catSelect) {
      catSelect.addEventListener("change", () => {
        srsCategoryFilter = catSelect.value;
        srsSessionDone = 0;
        revealAnswer = false;
        renderSrs();
      });
    }

    const mistakeBtn = document.getElementById("srsMistakeToggleBtn");
    if (mistakeBtn) {
      mistakeBtn.addEventListener("click", () => {
        srsMistakeMode = !srsMistakeMode;
        srsSessionDone = 0;
        revealAnswer = false;
        srsTypedResult = null;
        renderSrs();
      });
    }

    const settingsBtn = document.getElementById("srsSettingsToggleBtn");
    if (settingsBtn) {
      settingsBtn.addEventListener("click", () => {
        srsSettingsOpen = !srsSettingsOpen;
        renderSrs();
      });
    }

    const undoBtn = document.getElementById("srsUndoBtn");
    if (undoBtn) {
      undoBtn.addEventListener("click", undoLastSrsReview);
    }

    const exitCustomBtn = document.getElementById("srsExitCustomBtn");
    if (exitCustomBtn) {
      exitCustomBtn.addEventListener("click", () => {
        srsCustomQueueIds = null;
        srsCustomLabel = "";
        srsSessionDone = 0;
        revealAnswer = false;
        srsTypedResult = null;
        renderSrs();
      });
    }

    const shuffleBtn = document.getElementById("srsShuffleBtn");
    if (shuffleBtn) {
      shuffleBtn.addEventListener("click", () => {
        reshuffleSrsQueue();
        if (Array.isArray(srsCustomQueueIds)) {
          srsCustomQueueIds = srsCustomQueueIds
            .slice()
            .sort(() => Math.random() - 0.5);
        }
        revealAnswer = false;
        srsTypedResult = null;
        renderSrs();
        showToast("🔀 Чергу карток перемішано!", "blue");
      });
    }

    const typingBtn = document.getElementById("srsTypingToggleBtn");
    if (typingBtn) {
      typingBtn.addEventListener("click", () => {
        srsTypingMode = !srsTypingMode;
        localStorage.setItem("c1_srs_typing", srsTypingMode ? "1" : "0");
        srsTypedResult = null;
        renderSrs();
      });
    }
  }

  async function submitSrsReview(cardId, quality) {
    const card = (state.srs.cards || []).find((c) => c.id === cardId);
    if (card) {
      srsLastSnapshot = {
        card_id: card.id,
        prev_interval_days: card.interval_days || 1,
        prev_next_review: card.next_review || state.today,
        prev_ease_factor: card.ease_factor != null ? card.ease_factor : 2.5,
        prev_reps: card.reps != null ? card.reps : (card.interval_days || 1) <= 1 ? 0 : 1,
        prev_lapses: card.lapses || 0,
        was_custom: Array.isArray(srsCustomQueueIds),
      };
    }
    if (Array.isArray(srsCustomQueueIds)) {
      srsCustomQueueIds = srsCustomQueueIds.filter((id) => id !== cardId);
    }
    revealAnswer = false;
    srsTypedResult = null;
    srsSessionDone += 1;
    state = await apiPost("/api/srs/review", { card_id: cardId, quality });
    if (srsLastSnapshot && state && state.srs_xp_earned != null) {
      srsLastSnapshot.xp_earned = state.srs_xp_earned;
    }
    renderAll();
    const limitNum = srsSessionLimit === "all" ? null : Number(srsSessionLimit);
    const remaining = getFilteredDueCards().length;
    if ((limitNum && srsSessionDone >= limitNum) || remaining === 0) {
      if (typeof window.autoCompletePillar === "function") {
        await window.autoCompletePillar("srs");
      }
    }
  }

  async function undoLastSrsReview() {
    if (!srsLastSnapshot) return;
    const snap = srsLastSnapshot;
    srsLastSnapshot = null;
    if (snap.was_custom) {
      if (!Array.isArray(srsCustomQueueIds)) srsCustomQueueIds = [];
      if (!srsCustomQueueIds.includes(snap.card_id)) {
        srsCustomQueueIds.unshift(snap.card_id);
      }
    }
    revealAnswer = false;
    srsTypedResult = null;
    srsSessionDone = Math.max(0, srsSessionDone - 1);
    state = await apiPost("/api/srs/undo", snap);
    showToast("↩ Останню оцінку скасовано", "blue");
    renderAll();
  }

  function buildTypingCloze(sentence, hintUk) {
    const rawSentence = String(sentence || "");
    const answers = Array.from(rawSentence.matchAll(/\{\{(.*?)\}\}/g)).map(
      (m) => m[1]
    );
    const safe = escapeHtml(rawSentence);
    const rawHint = String(hintUk || "").trim();
    const hintParts = rawHint
      ? rawHint
          .split("|")
          .map((p) => p.trim())
          .filter(Boolean)
      : [];
    let idx = 0;
    const html = safe.replace(/\{\{(.*?)\}\}/g, () => {
      const currentIdx = idx++;
      const rawAnswer = answers[currentIdx] || "";
      const part =
        hintParts.length > 1
          ? hintParts[currentIdx] || hintParts[hintParts.length - 1]
          : rawHint;
      const placeholder = part ? escapeHtml(part) : "впиши слово...";
      const widthCh = Math.max(
        12,
        Math.min(34, Math.max(rawAnswer.length, placeholder.length) + 3)
      );
      return `<input type="text" class="srs-cloze-input" data-cloze-idx="${currentIdx}" placeholder="${placeholder}" style="width:${widthCh}ch" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" />`;
    });
    return { html, answers };
  }

  function normalizeSrsInput(val) {
    return String(val || "")
      .trim()
      .replace(/\s+/g, " ");
  }

  function checkTypedInputs(box, expectedAnswers) {
    const inputs = Array.from(box.querySelectorAll("input.srs-cloze-input"));
    const items = expectedAnswers.map((expected, idx) => {
      const actual = normalizeSrsInput(inputs[idx] ? inputs[idx].value : "");
      const normExp = normalizeSrsInput(expected);
      const exact = actual === normExp;
      const caseOnly = !exact && actual.toLowerCase() === normExp.toLowerCase();
      return { expected: normExp, actual, exact, caseOnly };
    });
    const allExact = items.length > 0 && items.every((i) => i.exact);
    const anyCaseOnly = !allExact && items.every((i) => i.exact || i.caseOnly);
    srsTypedResult = { allExact, anyCaseOnly, items };
    revealAnswer = true;
    renderSrs();
  }

  function renderTypedFeedbackHtml() {
    if (!revealAnswer || !srsTypedResult) return "";
    if (srsTypedResult.allExact) {
      return `<div class="srs-typed-feedback ok">✅ Точно в ціль! Орфографія та регістр бездоганні.</div>`;
    }
    const details = srsTypedResult.items
      .filter((i) => !i.exact)
      .map((i) => {
        const got = i.actual ? `«${escapeHtml(i.actual)}»` : "<em>порожньо</em>";
        return `${got} → <strong>«${escapeHtml(i.expected)}»</strong>`;
      })
      .join(" · ");
    if (srsTypedResult.anyCaseOnly) {
      return `<div class="srs-typed-feedback warn">⚠️ Майже! Зверни увагу на велику/малу літеру: ${details}</div>`;
    }
    return `<div class="srs-typed-feedback err">❌ Є розбіжності: ${details}</div>`;
  }

  function renderSrs() {
    const allDue = getDueCards();
    const mistakeCards = getMistakeCards();
    if (srsMistakeMode && mistakeCards.length === 0) {
      srsMistakeMode = false;
      srsSessionDone = 0;
      showToast("🎉 Усі помилки опрацьовано!", "green");
    }

    const counter = document.getElementById("dueCounter");
    counter.textContent =
      allDue.length > 0 ? `${allDue.length} на повторення` : "Усе повторено ✓";
    counter.className = `pill ${allDue.length > 0 ? "blue" : "green"}`;

    const box = document.getElementById("srsBox");
    const hint = document.getElementById("srsShortcutsHint");
    if (!box) return;

    if (Array.isArray(srsCustomQueueIds) && srsCustomQueueIds.length === 0) {
      hint.hidden = true;
      const doneLabel = srsCustomLabel || "Картотека";
      box.innerHTML = `
        ${srsLastSnapshot ? `<div class="srs-toolbar"><div class="srs-toolbar-right"><button type="button" id="srsUndoBtn" class="btn secondary sm">↩ Скасувати останню</button></div></div>` : ""}
        <div class="srs-empty">
          <div class="srs-empty-icon">🎯</div>
          <h3>Вибірку «${escapeHtml(doneLabel)}» пройдено!</h3>
          <p class="muted">Ти повторила всі ${srsSessionDone} карток із цієї вибірки.</p>
          <div class="srs-empty-actions">
            <button type="button" class="btn blue sm" id="srsCustomDoneQueueBtn">▶ До черги на сьогодні</button>
            <button type="button" class="btn secondary sm" id="srsCustomDoneVaultBtn">🗂️ Назад до Картотеки</button>
          </div>
        </div>
      `;
      const undoBtn = document.getElementById("srsUndoBtn");
      if (undoBtn) undoBtn.addEventListener("click", undoLastSrsReview);
      document
        .getElementById("srsCustomDoneQueueBtn")
        .addEventListener("click", () => {
          srsCustomQueueIds = null;
          srsCustomLabel = "";
          srsSessionDone = 0;
          renderSrs();
        });
      document
        .getElementById("srsCustomDoneVaultBtn")
        .addEventListener("click", () => {
          srsCustomQueueIds = null;
          srsCustomLabel = "";
          srsSessionDone = 0;
          setActiveTab("vault");
        });
      return;
    }

    if (allDue.length === 0 && !srsMistakeMode && !Array.isArray(srsCustomQueueIds)) {
      hint.hidden = true;
      box.innerHTML = `
        ${srsLastSnapshot ? `<div class="srs-toolbar"><div class="srs-toolbar-right"><button type="button" id="srsUndoBtn" class="btn secondary sm">↩ Скасувати останню</button></div></div>` : ""}
        <div class="srs-empty">
          <div class="srs-empty-icon">🌟</div>
          <h3>Усі картки на сьогодні повторено!</h3>
          <p class="muted">Твоя пам'ять C1 працює як годинник. Додай нову фразу або опрацюй помилки.</p>
          <div class="srs-empty-actions">
            ${mistakeCards.length > 0 ? `<button type="button" class="btn gold sm" id="goMistakesBtn">🩹 Повторити помилки (${mistakeCards.length})</button>` : ""}
            <button type="button" class="btn green sm" id="goAddCardBtn">➕ Додати картку (+15 XP)</button>
            <button type="button" class="btn blue sm" id="goExamBtn">✍️ До екзамену і письма</button>
          </div>
        </div>
      `;
      const goMistakesBtn = document.getElementById("goMistakesBtn");
      if (goMistakesBtn) {
        goMistakesBtn.addEventListener("click", () => {
          srsMistakeMode = true;
          srsSessionDone = 0;
          revealAnswer = false;
          renderSrs();
        });
      }
      const mistakeBtn = document.getElementById("srsMistakeToggleBtn");
    if (mistakeBtn) {
      mistakeBtn.addEventListener("click", () => {
        srsMistakeMode = !srsMistakeMode;
        srsSessionDone = 0;
        revealAnswer = false;
        srsTypedResult = null;
        renderSrs();
      });
    }

    const settingsBtn = document.getElementById("srsSettingsToggleBtn");
    if (settingsBtn) {
      settingsBtn.addEventListener("click", () => {
        srsSettingsOpen = !srsSettingsOpen;
        renderSrs();
      });
    }

    const undoBtn = document.getElementById("srsUndoBtn");
      if (undoBtn) undoBtn.addEventListener("click", undoLastSrsReview);
      document
        .getElementById("goAddCardBtn")
        .addEventListener("click", () => setActiveTab("vault"));
      document
        .getElementById("goExamBtn")
        .addEventListener("click", () => setActiveTab("exam"));
      return;
    }

    const filteredDue = getFilteredDueCards();
    const toolbarHtml = renderControlsHtml(allDue);
    const limitNum = srsSessionLimit === "all" ? null : Number(srsSessionLimit);

    if (limitNum && srsSessionDone >= limitNum && filteredDue.length > 0) {
      hint.hidden = true;
      box.innerHTML = `
        ${toolbarHtml}
        <div class="srs-empty">
          <div class="srs-empty-icon">🎉</div>
          <h3>Спринт (${limitNum} карток) завершено!</h3>
          <p class="muted">Залишилось на сьогодні: ${filteredDue.length}. Можеш перепочити або взяти ще один спринт.</p>
          <div class="srs-empty-actions">
            <button type="button" class="btn green sm" id="srsNextSprintBtn">▶ Наступні ${Math.min(limitNum, filteredDue.length)} карток</button>
            <button type="button" class="btn blue sm" id="srsShowAllBtn">Усі (${filteredDue.length})</button>
          </div>
        </div>
      `;
      bindToolbarEvents(box);
      document
        .getElementById("srsNextSprintBtn")
        .addEventListener("click", () => {
          srsSessionDone = 0;
          renderSrs();
        });
      document
        .getElementById("srsShowAllBtn")
        .addEventListener("click", () => {
          srsSessionLimit = "all";
          localStorage.setItem("c1_srs_limit", "all");
          srsSessionDone = 0;
          renderSrs();
        });
      return;
    }

    hint.hidden = false;
    const card = filteredDue[0] || allDue[0];
    const intervals = previewSrsIntervals(card);
    const sprintTarget = limitNum
      ? Math.min(limitNum, srsSessionDone + filteredDue.length)
      : srsSessionDone + filteredDue.length;
    const sprintPct = sprintTarget
      ? Math.min(100, Math.round((srsSessionDone / sprintTarget) * 100))
      : 0;

    const cardCloze =
      typeof window.normalizeLegacyCloze === "function"
        ? window.normalizeLegacyCloze(card.sentence_cloze, card.answer)
        : card.sentence_cloze;
    const typingCloze =
      srsTypingMode && !revealAnswer
        ? buildTypingCloze(cardCloze, card.hint_uk)
        : null;
    const sentenceHtml = typingCloze
      ? typingCloze.html
      : formatCloze(cardCloze, revealAnswer, card.hint_uk);

    box.innerHTML = `
      ${toolbarHtml}

      <div class="srs-sprint-progress">
        <div class="srs-sprint-meta">
          <span>Спринт: <strong>${srsSessionDone} / ${sprintTarget}</strong></span>
          <span class="muted">Усього в черзі: ${filteredDue.length}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill blue" style="width: ${sprintPct}%"></div>
        </div>
      </div>

      <div class="srs-meta-row">
        <div class="srs-tags">
          <span class="pill purple">${escapeHtml(card.category || "C1")}</span>
          <span class="pill neutral">${escapeHtml(moduleShortLabel(card.module))}</span>
          ${
            Number(card.lapses || 0) >= 3
              ? `<span class="srs-leech-badge" title="Ти помилялась на цій картці ${Number(card.lapses)} разів — розбери її з ШІ">🔥 Уперте (${Number(card.lapses)})</span>`
              : ""
          }
          ${
            Number(card.reps || 0) > 0
              ? `<span class="srs-ef-pill" title="Коефіцієнт легкості SM-2 та кількість успішних повторень">×${Number(card.ease_factor || 2.5).toFixed(1)} · ${Number(card.reps)} повт.</span>`
              : ""
          }
          <button type="button" class="speak-btn" data-speak="${escapeHtml(card.sentence_cloze || "")}" data-speak-mask="${!revealAnswer}" title="Озвучити речення німецькою (de-DE)">🔊 Озвучити</button>
        </div>
        <div class="srs-card-tools">
          <button type="button" id="srsEditCardBtn" class="btn secondary xs" title="Редагувати цю картку">✏️ Правити</button>
          <button type="button" id="srsExplainAiBtn" class="btn purple xs" title="Запитати у ШІ нюанс вживання B2 → C1">🤖 Поясни</button>
        </div>
      </div>

      <div class="srs-sentence-card">${sentenceHtml}</div>

      ${renderTypedFeedbackHtml()}

      ${
        revealAnswer
          ? `
            <div class="srs-explanation">
              <div><strong>Переклад:</strong> ${escapeHtml(card.translation_uk || "—")}</div>
              <div><strong>Примітка C1:</strong> ${escapeHtml(card.note || "—")}</div>
            </div>
          `
          : ""
      }

      <div class="srs-thumb-dock">
        <div class="srs-mobile-quick-row">
          <button type="button" class="speak-btn srs-dock-speak" data-speak="${escapeHtml(card.sentence_cloze || "")}" data-speak-mask="${!revealAnswer}" title="Озвучити речення німецькою (de-DE)">🔊 Озвучити</button>
          <div class="srs-dock-right-tools">
            ${
              srsLastSnapshot
                ? `<button type="button" id="srsDockUndoBtn" class="btn secondary xs" title="Повернути попередню картку">↩ Скасувати</button>`
                : ""
            }
            <button type="button" id="srsDockExplainAiBtn" class="btn purple xs" title="Запитати у ШІ нюанс вживання B2 → C1">🤖 Поясни</button>
          </div>
        </div>
        <div class="srs-actions ${revealAnswer ? "" : srsTypingMode ? "" : "single"}">
          ${
            !revealAnswer
              ? srsTypingMode
                ? `<button type="button" id="checkTypedBtn" class="btn blue">✓ Перевірити (Enter)</button><button type="button" id="showAnswerBtn" class="btn secondary sm">👁 Показати</button>`
                : `<button type="button" id="showAnswerBtn" class="btn blue">Показати відповідь</button>`
              : `
                <button type="button" class="btn red sm" data-q="again">1 · Ще раз (${fmtDays(intervals.again)})</button>
                <button type="button" class="btn gold sm" data-q="hard">2 · Важко (${fmtDays(intervals.hard)})</button>
                <button type="button" class="btn blue sm" data-q="good">3 · Добре (${fmtDays(intervals.good)})</button>
                <button type="button" class="btn green sm" data-q="easy">4 · Легко (${fmtDays(intervals.easy)})</button>
              `
          }
        </div>
      </div>
      ${
        !revealAnswer && srsSessionDone === 0 && Number((state.profile && state.profile.xp) || 0) === 0
          ? `<p class="srs-first-hint muted">Підказка: згадай пропущене німецьке слово → відкрий відповідь → оціни, чи було легко</p>`
          : ""
      }
    `;

    bindToolbarEvents(box);

    if (typingCloze) {
      const inputs = Array.from(box.querySelectorAll("input.srs-cloze-input"));
      if (inputs.length > 0 && window.innerWidth > 768) {
        inputs[0].focus();
      }
      inputs.forEach((inp, idx) => {
        inp.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (idx < inputs.length - 1) {
              inputs[idx + 1].focus();
            } else {
              checkTypedInputs(box, typingCloze.answers);
            }
          }
        });
      });
      const checkBtn = document.getElementById("checkTypedBtn");
      if (checkBtn) {
        checkBtn.addEventListener("click", () => {
          checkTypedInputs(box, typingCloze.answers);
        });
      }
    }

    const showBtn = document.getElementById("showAnswerBtn");
    if (showBtn) {
      showBtn.addEventListener("click", () => {
        srsTypedResult = null;
        revealAnswer = true;
        renderSrs();
      });
    }

    const editCardBtn = document.getElementById("srsEditCardBtn");
    if (editCardBtn) {
      editCardBtn.addEventListener("click", () => {
        if (typeof window.openCardEditModal === "function") {
          window.openCardEditModal(card.id);
        }
      });
    }

    const openExplainAi = () => {
      const cleanSentence = String(card.sentence_cloze || "").replace(/\{\{(.*?)\}\}/g, "$1");
      const prompt = `Поясни коротко українською нюанс вживання цієї конструкції рівня C1 (різниця з B2, керування відмінком або стиль): «${cleanSentence}» (ключовий вираз: «${card.answer || ""}»). Наведи ще 1 короткий приклад рівня C1.`;
      if (typeof window.openAiChatWithPrompt === "function") {
        window.openAiChatWithPrompt("explain", prompt);
      } else if (typeof window.openAiChat === "function") {
        window.openAiChat("explain");
      }
    };

    const explainAiBtn = document.getElementById("srsExplainAiBtn");
    if (explainAiBtn) explainAiBtn.addEventListener("click", openExplainAi);

    const dockExplainAiBtn = document.getElementById("srsDockExplainAiBtn");
    if (dockExplainAiBtn) dockExplainAiBtn.addEventListener("click", openExplainAi);

    const dockUndoBtn = document.getElementById("srsDockUndoBtn");
    if (dockUndoBtn) dockUndoBtn.addEventListener("click", undoLastSrsReview);

    box.querySelectorAll("button[data-q]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await submitSrsReview(card.id, btn.dataset.q);
      });
    });
  }

  function initSrsPanel() {
    document.addEventListener("keydown", (e) => {
      if (activeTab !== "today") return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if ((e.key === "z" || e.key === "Z") && srsLastSnapshot) {
        e.preventDefault();
        undoLastSrsReview();
        return;
      }

      const filteredDue = getFilteredDueCards();
      if (filteredDue.length === 0) return;
      const limitNum = srsSessionLimit === "all" ? null : Number(srsSessionLimit);
      if (limitNum && srsSessionDone >= limitNum) return;

      if (e.code === "Space" && !revealAnswer) {
        e.preventDefault();
        revealAnswer = true;
        renderSrs();
      } else if (revealAnswer && ["1", "2", "3", "4"].includes(e.key)) {
        const map = { 1: "again", 2: "hard", 3: "good", 4: "easy" };
        submitSrsReview(filteredDue[0].id, map[e.key]);
      }
    });
  }

  window.renderSrs = renderSrs;
  window.submitSrsReview = submitSrsReview;
  window.initSrsPanel = initSrsPanel;
  window.focusSrsCategory = function (cat) {
    srsCustomQueueIds = null;
    srsCustomLabel = "";
    srsMistakeMode = false;
    srsCategoryFilter = cat || "all";
    srsSessionDone = 0;
    revealAnswer = false;
    srsTypedResult = null;
    if (typeof setActiveTab === "function") {
      setActiveTab("today");
    }
    renderSrs();
    const box = document.getElementById("srsBox");
    if (box) {
      box.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };
  window.focusSrsMistakes = function () {
    srsCustomQueueIds = null;
    srsCustomLabel = "";
    srsMistakeMode = true;
    srsSessionDone = 0;
    revealAnswer = false;
    srsTypedResult = null;
    if (typeof setActiveTab === "function") {
      setActiveTab("today");
    }
    renderSrs();
    const box = document.getElementById("srsBox");
    if (box) {
      box.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };
  window.startSrsCustomSession = function (cardIds, label) {
    const cleanIds = Array.isArray(cardIds) ? cardIds.filter(Boolean) : [];
    if (cleanIds.length === 0) return;
    srsCustomQueueIds = cleanIds;
    srsCustomLabel = label || "Картотека";
    srsMistakeMode = false;
    srsSessionDone = 0;
    revealAnswer = false;
    srsTypedResult = null;
    if (typeof setActiveTab === "function") {
      setActiveTab("today");
    }
    renderSrs();
    const box = document.getElementById("srsBox");
    if (box) {
      box.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };
})();
