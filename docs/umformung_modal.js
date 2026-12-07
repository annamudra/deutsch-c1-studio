/* Interactive B2 → C1 Transformation Trainer (Umformung):
 * Nominalisierung ↔ Verbalisierung, Partizipialattribute ↔ Relativsätze, Passiversatzformen.
 */

(function () {
  let activeCategory = "all";
  let currentIdx = 0;
  let userInput = "";
  let checkedResult = null; // null | { ok, almostSs, expected }
  let showHint = false;
  let sessionSolvedCount = 0;
  let savedCardIds = {};

  function getBank() {
    return (state && state.umformung) || { categories: [], items: [] };
  }

  function getFilteredItems() {
    const items = getBank().items || [];
    if (activeCategory === "all") return items;
    return items.filter((it) => it.category === activeCategory);
  }

  function getCompletedSet() {
    return new Set(
      (state && state.profile && state.profile.completed_umformung) || []
    );
  }

  function normalizeGerman(s) {
    return String(s || "")
      .trim()
      .replace(/[.,!?;:]+$/g, "")
      .replace(/\s+/g, " ")
      .replace(/\s+,/g, ",")
      .toLowerCase();
  }

  function checkAnswer(item, rawInput) {
    const normIn = normalizeGerman(rawInput);
    if (!normIn) return { ok: false, almostSs: false, expected: item.answer };
    const candidates = [item.answer, ...(item.accepted || [])].filter(Boolean);
    for (const c of candidates) {
      if (normalizeGerman(c) === normIn) {
        return { ok: true, almostSs: false, expected: item.answer };
      }
    }
    const ssIn = normIn.replace(/ß/g, "ss");
    for (const c of candidates) {
      if (normalizeGerman(c).replace(/ß/g, "ss") === ssIn) {
        return { ok: true, almostSs: true, expected: item.answer };
      }
    }
    return { ok: false, almostSs: false, expected: item.answer };
  }

  function fullSentenceFor(item) {
    return `${item.template_before || ""}${item.answer || ""}${item.template_after || ""}`
      .replace(/\s+([.,!?;:])/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
  }

  function clozeSentenceFor(item) {
    return `${item.template_before || ""}{{${item.answer || ""}}}${item.template_after || ""}`
      .replace(/\s+([.,!?;:])/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
  }

  function ensureModal() {
    if (document.getElementById("umfModalOverlay")) return;
    const overlay = document.createElement("div");
    overlay.id = "umfModalOverlay";
    overlay.className = "modal-overlay";
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="modal-card modal-card-wide umf-modal" role="dialog" aria-modal="true" aria-labelledby="umfModalTitle">
        <div class="modal-header">
          <div class="modal-title-wrap">
            <h2 id="umfModalTitle">🔄 Перетворення B2 → C1 (Umformung)</h2>
            <p class="muted">Номіналізація, розширені означення (Partizipialattribute) та Passiversatzformen</p>
          </div>
          <button type="button" class="modal-close-btn" id="umfCloseBtn" aria-label="Закрити">✕</button>
        </div>
        <div id="umfModalBody" class="sb-modal-body"></div>
      </div>
    `;
    document.body.appendChild(overlay);

    const close = () => {
      if (typeof window.stopGermanSpeech === "function") window.stopGermanSpeech();
      overlay.hidden = true;
    };
    overlay.querySelector("#umfCloseBtn").addEventListener("click", close);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close();
    });
  }

  function pickInitialIndex() {
    const items = getFilteredItems();
    const done = getCompletedSet();
    const firstUndone = items.findIndex((it) => !done.has(it.id));
    currentIdx = firstUndone >= 0 ? firstUndone : 0;
  }

  function resetCurrentItemState() {
    userInput = "";
    checkedResult = null;
    showHint = false;
  }

  function renderModal() {
    const body = document.getElementById("umfModalBody");
    if (!body) return;

    const bank = getBank();
    const allItems = bank.items || [];
    const items = getFilteredItems();
    const doneSet = getCompletedSet();
    const doneTotal = allItems.filter((it) => doneSet.has(it.id)).length;

    if (!items.length) {
      body.innerHTML = `<p class="muted">Завдання Umformung поки не завантажені.</p>`;
      return;
    }
    if (currentIdx >= items.length) currentIdx = 0;
    const item = items[currentIdx];
    const isDone = doneSet.has(item.id);
    const fullC1 = fullSentenceFor(item);
    const cardSaved = Boolean(savedCardIds[item.id]);

    const catMap = {
      nominalisierung: "📦 Номіналізація",
      partizipial: "🧩 Партиципи",
      passiversatz: "🔄 Passiversatz",
    };

    const cats = [{ id: "all", label: `Усі (${allItems.length})` }].concat(
      (bank.categories || []).map((c) => {
        const cnt = allItems.filter((it) => it.category === c.id).length;
        return { id: c.id, label: `${c.label} (${cnt})` };
      })
    );

    body.innerHTML = `
      <div class="umf-top-bar">
        <div class="filter-pills">
          ${cats
            .map(
              (c) => `
            <button type="button" class="filter-pill ${activeCategory === c.id ? "active" : ""}" data-umf-cat="${escapeHtml(c.id)}">
              ${escapeHtml(c.label)}
            </button>
          `
            )
            .join("")}
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="pill green">✓ ${doneTotal} / ${allItems.length}</span>
          <button type="button" class="btn purple sm" id="umfAiGenBtn">✨ Ще 3 з ШІ</button>
        </div>
      </div>

      <div class="umf-card">
        <div class="umf-card-head">
          <div class="srs-tags">
            <span class="pill blue">${escapeHtml(catMap[item.category] || item.category)}</span>
            <span class="pill neutral">Завдання ${currentIdx + 1} / ${items.length}</span>
            ${isDone ? `<span class="pill green">✅ Засвоєно</span>` : ""}
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn secondary sm" id="umfPrevBtn" ${items.length <= 1 ? "disabled" : ""}>←</button>
            <button type="button" class="btn secondary sm" id="umfNextTopBtn" ${items.length <= 1 ? "disabled" : ""}>→</button>
          </div>
        </div>

        <div class="umf-source-box">
          <div class="muted" style="font-size:0.78rem;font-weight:700;margin-bottom:4px;">Вихідне речення (B2):</div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div class="umf-source-text">${escapeHtml(item.source_b2)}</div>
            <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(item.source_b2)}" title="Прослухати">🔊</button>
          </div>
        </div>

        <div class="umf-instruction">🎯 ${escapeHtml(item.direction_uk)}</div>

        <form id="umfForm" class="umf-workspace">
          <div class="umf-template-line">
            ${item.template_before ? `<span>${escapeHtml(item.template_before)}</span>` : ""}
            <input
              type="text"
              id="umfAnswerInput"
              class="umf-input ${checkedResult ? (checkedResult.ok ? "ok" : "err") : ""}"
              value="${escapeHtml(userInput)}"
              placeholder="Введи C1-конструкцію німецькою..."
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              ${checkedResult && checkedResult.ok ? "readonly" : ""}
            />
            ${item.template_after ? `<span>${escapeHtml(item.template_after)}</span>` : ""}
          </div>

          ${
            showHint && item.hint_uk
              ? `<div class="umf-hint-box">💡 Підказка: <strong>${escapeHtml(item.hint_uk)}</strong></div>`
              : ""
          }

          <div class="umf-actions-row">
            ${
              !checkedResult || !checkedResult.ok
                ? `<button type="submit" class="btn green">✓ Перевірити</button>
                   <button type="button" class="btn secondary sm" id="umfHintBtn">💡 Підказка</button>
                   <button type="button" class="btn secondary sm" id="umfRevealBtn">👁️ Показати відповідь</button>`
                : `<button type="button" class="btn blue" id="umfNextBtn">Наступне завдання →</button>`
            }
          </div>
        </form>

        ${
          checkedResult
            ? `
          <div class="umf-feedback ${checkedResult.ok ? "ok" : "err"}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
              <strong>
                ${
                  checkedResult.ok
                    ? checkedResult.almostSs
                      ? "✅ Правильно! (зверни увагу на написання «ß»)"
                      : "✅ Точно! Рівень C1 зараховано"
                    : "🔍 Порівняй із еталонним варіантом C1:"
                }
              </strong>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(fullC1)}" title="Озвучити C1-речення">🔊</button>
                <button type="button" class="btn secondary sm" id="umfSaveCardBtn" ${cardSaved ? "disabled" : ""}>
                  ${cardSaved ? "✓ У Картотеці" : "+ У картки"}
                </button>
              </div>
            </div>
            <div class="umf-expected-sentence">${escapeHtml(fullC1)}</div>
            ${item.card_translation_uk ? `<div class="muted" style="font-size:0.84rem;margin-top:4px;">🇺🇦 ${escapeHtml(item.card_translation_uk)}</div>` : ""}
            ${item.explanation_uk ? `<div class="umf-exp-text">💡 ${escapeHtml(item.explanation_uk)}</div>` : ""}
          </div>
        `
            : ""
        }
      </div>
    `;

    body.querySelectorAll("[data-umf-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCategory = btn.dataset.umfCat;
        resetCurrentItemState();
        pickInitialIndex();
        renderModal();
      });
    });

    const inputEl = document.getElementById("umfAnswerInput");
    if (inputEl) {
      inputEl.addEventListener("input", () => {
        userInput = inputEl.value;
      });
      if (!checkedResult) {
        setTimeout(() => inputEl.focus(), 30);
      }
    }

    const form = document.getElementById("umfForm");
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const res = checkAnswer(item, userInput);
        checkedResult = res;
        if (res.ok) {
          sessionSolvedCount += 1;
          state = await apiPost("/api/umformung/complete", { item_id: item.id });
          const earned = state.umformung_xp_earned || 0;
          if (earned > 0) {
            showToast(`🔄 Umformung C1 зараховано! +${earned} XP`, "green");
          }
          renderAll();
          if (sessionSolvedCount >= 3 && typeof window.autoCompletePillar === "function") {
            await window.autoCompletePillar("srs");
          }
        }
        renderModal();
      });
    }

    const hintBtn = document.getElementById("umfHintBtn");
    if (hintBtn) {
      hintBtn.addEventListener("click", () => {
        showHint = true;
        renderModal();
      });
    }

    const revealBtn = document.getElementById("umfRevealBtn");
    if (revealBtn) {
      revealBtn.addEventListener("click", () => {
        userInput = item.answer || "";
        checkedResult = { ok: false, almostSs: false, expected: item.answer };
        renderModal();
      });
    }

    const goNext = () => {
      currentIdx = (currentIdx + 1) % items.length;
      resetCurrentItemState();
      renderModal();
    };
    const goPrev = () => {
      currentIdx = (currentIdx - 1 + items.length) % items.length;
      resetCurrentItemState();
      renderModal();
    };
    const prevBtn = document.getElementById("umfPrevBtn");
    const nextTopBtn = document.getElementById("umfNextTopBtn");
    const nextBtn = document.getElementById("umfNextBtn");
    if (prevBtn) prevBtn.addEventListener("click", goPrev);
    if (nextTopBtn) nextTopBtn.addEventListener("click", goNext);
    if (nextBtn) nextBtn.addEventListener("click", goNext);

    const saveCardBtn = document.getElementById("umfSaveCardBtn");
    if (saveCardBtn && !cardSaved) {
      saveCardBtn.addEventListener("click", async () => {
        state = await apiPost("/api/srs/add", {
          module: (state.progress && state.progress.active_module) || "shared",
          category: "Grammatik",
          sentence_cloze: clozeSentenceFor(item),
          answer: item.answer,
          hint_uk: item.hint_uk || item.direction_uk,
          translation_uk: item.card_translation_uk || "",
          note: `Umformung: ${item.source_b2} → ${item.explanation_uk || ""}`,
        });
        savedCardIds[item.id] = true;
        showToast("💎 C1-конструкцію додано до Картотеки!", "green");
        renderAll();
        renderModal();
      });
    }

    const aiGenBtn = document.getElementById("umfAiGenBtn");
    if (aiGenBtn) {
      aiGenBtn.addEventListener("click", async () => {
        if (typeof window.generateAiUmformungItems !== "function") return;
        aiGenBtn.disabled = true;
        aiGenBtn.textContent = "⏳ Генерую...";
        try {
          const added = await window.generateAiUmformungItems(
            activeCategory === "all" ? "nominalisierung" : activeCategory
          );
          if (added && added.length) {
            currentIdx = 0;
            resetCurrentItemState();
            showToast(`✨ Додано ${added.length} нових завдань Umformung!`, "green");
          }
          renderModal();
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
  }

  function openUmformungModal(category = "all") {
    ensureModal();
    activeCategory = category || "all";
    resetCurrentItemState();
    pickInitialIndex();
    renderModal();
    document.getElementById("umfModalOverlay").hidden = false;
  }

  window.openUmformungModal = openUmformungModal;

  document.addEventListener("DOMContentLoaded", () => {
    ["openUmformungBtn", "openUmformungTodayBtn"].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener("click", () => openUmformungModal("all"));
    });
  });
})();
