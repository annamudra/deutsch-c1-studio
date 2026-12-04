/* ---------- SRS Focus Arena Module (Sprints, Filters, Intervals & Undo) ---------- */
(function () {
  let srsSessionLimit = localStorage.getItem("c1_srs_limit") || "10";
  let srsCategoryFilter = "all";
  let srsSessionDone = 0;
  let srsLastSnapshot = null;
  let srsShuffleRanks = new Map();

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

  function getFilteredDueCards() {
    const allDue = getDueCards();
    if (srsCategoryFilter === "all") return allDue;
    return allDue.filter((c) => (c.category || "C1") === srsCategoryFilter);
  }

  function previewSrsIntervals(card) {
    const cur = Math.max(1, Number((card && card.interval_days) || 1));
    return {
      again: 1,
      hard: Math.max(1, Math.round(cur * 1.2)),
      good: Math.max(2, Math.round(cur * 1.8)),
      easy: Math.max(3, Math.round(cur * 2.5)),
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

    const limitOptions = [
      { id: "10", label: "10 карток" },
      { id: "20", label: "20 карток" },
      { id: "all", label: `Усі (${allDue.length})` },
    ];

    return `
      <div class="srs-toolbar">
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
        <div class="srs-toolbar-right">
          ${
            cats.length > 1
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
              : ""
          }
          ${
            srsLastSnapshot
              ? `<button type="button" id="srsUndoBtn" class="btn secondary sm" title="Повернути попередню картку (Z)">↩ Скасувати</button>`
              : ""
          }
          <button type="button" id="srsShuffleBtn" class="btn secondary sm" title="Перемішати картки у черзі">🔀 Перемішати</button>
        </div>
      </div>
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

    const undoBtn = document.getElementById("srsUndoBtn");
    if (undoBtn) {
      undoBtn.addEventListener("click", undoLastSrsReview);
    }

    const shuffleBtn = document.getElementById("srsShuffleBtn");
    if (shuffleBtn) {
      shuffleBtn.addEventListener("click", () => {
        reshuffleSrsQueue();
        revealAnswer = false;
        renderSrs();
        showToast("🔀 Чергу карток перемішано!", "blue");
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
      };
    }
    revealAnswer = false;
    srsSessionDone += 1;
    state = await apiPost("/api/srs/review", { card_id: cardId, quality });
    renderAll();
  }

  async function undoLastSrsReview() {
    if (!srsLastSnapshot) return;
    const snap = srsLastSnapshot;
    srsLastSnapshot = null;
    revealAnswer = false;
    srsSessionDone = Math.max(0, srsSessionDone - 1);
    state = await apiPost("/api/srs/undo", snap);
    showToast("↩ Останню оцінку скасовано", "blue");
    renderAll();
  }

  function renderSrs() {
    const allDue = getDueCards();
    const counter = document.getElementById("dueCounter");
    counter.textContent =
      allDue.length > 0 ? `${allDue.length} на повторення` : "Усе повторено ✓";
    counter.className = `pill ${allDue.length > 0 ? "blue" : "green"}`;

    const box = document.getElementById("srsBox");
    const hint = document.getElementById("srsShortcutsHint");
    if (!box) return;

    if (allDue.length === 0) {
      hint.hidden = true;
      box.innerHTML = `
        ${srsLastSnapshot ? `<div class="srs-toolbar"><div class="srs-toolbar-right"><button type="button" id="srsUndoBtn" class="btn secondary sm">↩ Скасувати останню</button></div></div>` : ""}
        <div class="srs-empty">
          <div class="srs-empty-icon">🌟</div>
          <h3>Усі картки на сьогодні повторено!</h3>
          <p class="muted">Твоя пам'ять C1 працює як годинник. Додай нову колокацію або потренуй Schreiben із ШІ-тренером.</p>
          <div class="srs-empty-actions">
            <button type="button" class="btn green sm" id="goAddCardBtn">➕ Додати картку (+15 XP)</button>
            <button type="button" class="btn blue sm" id="goExamBtn">🤖 До ШІ-тренера</button>
          </div>
        </div>
      `;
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
          <button type="button" class="speak-btn" data-speak="${escapeHtml(card.sentence_cloze || "")}" data-speak-mask="${!revealAnswer}" title="Озвучити речення німецькою (de-DE)">🔊 Озвучити</button>
        </div>
      </div>

      <div class="srs-sentence-card">${formatCloze(card.sentence_cloze, revealAnswer, card.hint_uk)}</div>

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

      <div class="srs-actions ${revealAnswer ? "" : "single"}">
        ${
          !revealAnswer
            ? `<button type="button" id="showAnswerBtn" class="btn blue">Показати відповідь</button>`
            : `
              <button type="button" class="btn red sm" data-q="again">1 · Ще раз (${fmtDays(intervals.again)})</button>
              <button type="button" class="btn gold sm" data-q="hard">2 · Важко (${fmtDays(intervals.hard)})</button>
              <button type="button" class="btn blue sm" data-q="good">3 · Добре (${fmtDays(intervals.good)})</button>
              <button type="button" class="btn green sm" data-q="easy">4 · Легко (${fmtDays(intervals.easy)})</button>
            `
        }
      </div>
    `;

    bindToolbarEvents(box);

    const showBtn = document.getElementById("showAnswerBtn");
    if (showBtn) {
      showBtn.addEventListener("click", () => {
        revealAnswer = true;
        renderSrs();
      });
    }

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
})();
