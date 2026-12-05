/* Personal Unknown Vocabulary Panel (Separate B2 and C1 Lists) */

(function () {
  let vaultSubTab = localStorage.getItem("c1_vault_subtab") || "cards"; // "cards" | "vocab"
  let vocabLevelFilter = "all"; // "all" | "B2" | "C1"
  let vocabStatusFilter = "all"; // "all" | "learning" | "mastered"
  let vocabSourceFilter = "all"; // "all" | "Lesen" | "Hören" | "Вручну"
  let vocabSort = localStorage.getItem("c1_vocab_sort") || "newest"; // "newest" | "learning_first" | "alpha"
  let vocabHideTranslations = localStorage.getItem("c1_vocab_hide_tr") === "1";
  let vocabViewMode = localStorage.getItem("c1_vocab_view_mode") || "cards"; // "cards" | "compact"
  let vocabQuery = "";
  let editingVocabId = null;
  const revealedWordIds = new Set();

  function setVaultSubTab(subtab) {
    vaultSubTab = subtab === "vocab" ? "vocab" : "cards";
    localStorage.setItem("c1_vault_subtab", vaultSubTab);

    document.querySelectorAll("[data-vault-subtab]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.vaultSubtab === vaultSubTab);
    });

    const cardsLayout = document.getElementById("vaultCardsLayout");
    const vocabLayout = document.getElementById("vaultVocabLayout");
    if (cardsLayout) cardsLayout.hidden = vaultSubTab !== "cards";
    if (vocabLayout) vocabLayout.hidden = vaultSubTab !== "vocab";

    if (vaultSubTab === "vocab") {
      renderVocabPanel();
    }
  }

  function buildClozeFromWord(example, word) {
    const cleanWord = String(word || "").trim();
    const cleanEx = String(example || "").trim();
    if (!cleanWord) return cleanEx;
    if (!cleanEx) return `Wir verwenden im Kontext: {{${cleanWord}}}.`;
    if (cleanEx.includes("{{")) return cleanEx;

    // Try matching the full phrase or the noun without article (der/die/das)
    const stripped = cleanWord.replace(/^(der|die|das)\s+/i, "").trim();
    for (const candidate of [cleanWord, stripped]) {
      if (!candidate) continue;
      const idx = cleanEx.toLowerCase().indexOf(candidate.toLowerCase());
      if (idx !== -1) {
        const matched = cleanEx.slice(idx, idx + candidate.length);
        return `${cleanEx.slice(0, idx)}{{${matched}}}${cleanEx.slice(
          idx + candidate.length
        )}`;
      }
    }
    return `${cleanEx} ({{${cleanWord}}})`;
  }

  function formatGermanWordWithArticle(word) {
    const clean = String(word || "").trim();
    const match = clean.match(/^(der|die|das)\s+(.+)$/i);
    if (!match) return escapeHtml(clean);
    const article = match[1];
    const rest = match[2];
    const artKey = article.toLowerCase();
    return `<span class="vocab-art vocab-art-${artKey}">${escapeHtml(article)}</span> ${escapeHtml(rest)}`;
  }

  function highlightWordInExample(example, word) {
    const cleanEx = String(example || "").trim();
    const cleanWord = String(word || "").trim();
    if (!cleanEx) return "";
    if (!cleanWord) return escapeHtml(cleanEx);

    const stripped = cleanWord.replace(/^(der|die|das)\s+/i, "").trim();
    const candidates = [cleanWord, stripped].filter(Boolean);

    for (const candidate of candidates) {
      const idx = cleanEx.toLowerCase().indexOf(candidate.toLowerCase());
      if (idx !== -1) {
        const before = cleanEx.slice(0, idx);
        const matched = cleanEx.slice(idx, idx + candidate.length);
        const after = cleanEx.slice(idx + candidate.length);
        return `${escapeHtml(before)}<mark class="vocab-ex-highlight">${escapeHtml(matched)}</mark>${escapeHtml(after)}`;
      }
    }
    return escapeHtml(cleanEx);
  }

  function buildSrsAnswerSet() {
    const cards = (state && state.srs && state.srs.cards) || [];
    const set = new Set();
    for (const c of cards) {
      const ans = String(c.answer || "").trim().toLowerCase();
      if (!ans) continue;
      set.add(ans);
      set.add(ans.replace(/^(der|die|das)\s+/i, "").trim());
    }
    return set;
  }

  function isWordInSrs(word, srsAnswerSet) {
    const clean = String(word || "").trim().toLowerCase();
    if (!clean) return false;
    const stripped = clean.replace(/^(der|die|das)\s+/i, "").trim();
    return srsAnswerSet.has(clean) || (stripped && srsAnswerSet.has(stripped));
  }

  function updateLevelProgress(words, level, counterId, barId) {
    const levelWords = words.filter((w) => w.level === level);
    const masteredCount = levelWords.filter((w) => w.status === "mastered").length;
    const totalCount = levelWords.length;
    const pct = totalCount > 0 ? Math.round((masteredCount / totalCount) * 100) : 0;

    const counterEl = document.getElementById(counterId);
    if (counterEl) {
      counterEl.textContent = `${masteredCount} / ${totalCount} знаю`;
    }
    const barEl = document.getElementById(barId);
    if (barEl) {
      barEl.style.width = `${pct}%`;
    }
  }

  function buildSrsPayloadFromVocab(wordObj) {
    const cloze = buildClozeFromWord(wordObj.example, wordObj.word);
    const ansMatch = cloze.match(/\{\{(.*?)\}\}/);
    const answer = ansMatch ? ansMatch[1] : wordObj.word;
    return {
      module: "shared",
      category: "Wortschatz",
      sentence_cloze: cloze,
      answer,
      hint_uk: wordObj.translation_uk || "",
      translation_uk: wordObj.translation_uk,
      note: wordObj.note || `Зі словничка (${wordObj.level})`,
    };
  }

  function formatSourceBadge(source) {
    const clean = String(source || "").trim();
    if (!clean) return "";
    const icon = clean === "Lesen" ? "📚" : clean === "Hören" ? "🎧" : "✍️";
    return `<span class="vocab-source-pill">${icon} ${escapeHtml(clean)}</span>`;
  }

  function renderVocabPanel() {
    if (!state) return;
    const words = (state.vocab && state.vocab.words) || [];

    const subBadge = document.getElementById("vocabSubtabBadge");
    if (subBadge) subBadge.textContent = String(words.length);

    updateLevelProgress(words, "B2", "vocabB2Counter", "vocabB2ProgressBar");
    updateLevelProgress(words, "C1", "vocabC1Counter", "vocabC1ProgressBar");

    const srsAnswerSet = buildSrsAnswerSet();
    const pendingForSrs = words.filter(
      (w) => w.status !== "mastered" && !isWordInSrs(w.word, srsAnswerSet)
    );
    const bulkBtn = document.getElementById("vocabBulkSrsBtn");
    if (bulkBtn) {
      if (pendingForSrs.length > 0) {
        bulkBtn.hidden = false;
        bulkBtn.textContent = `⚡ Усі «Вчу» в картки (${pendingForSrs.length})`;
      } else {
        bulkBtn.hidden = true;
      }
    }

    const q = vocabQuery.trim().toLowerCase();
    const filtered = words.filter((w) => {
      if (vocabLevelFilter !== "all" && w.level !== vocabLevelFilter) return false;
      if (vocabStatusFilter === "learning" && w.status === "mastered") return false;
      if (vocabStatusFilter === "mastered" && w.status !== "mastered") return false;
      if (vocabSourceFilter !== "all" && (w.source || "") !== vocabSourceFilter) return false;
      if (!q) return true;
      const hay = `${w.word} ${w.translation_uk} ${w.example} ${w.note}`.toLowerCase();
      return hay.includes(q);
    });

    const subtitle = document.getElementById("vocabCountSubtitle");
    if (subtitle) {
      subtitle.textContent = `Показано ${filtered.length} із ${words.length} слів у словничку`;
    }

    const list = document.getElementById("vocabWordsList");
    if (!list) return;

    list.classList.toggle("vocab-cards-grid", vocabViewMode !== "compact");
    list.classList.toggle("vocab-compact-list", vocabViewMode === "compact");

    if (filtered.length === 0) {
      list.innerHTML = `<p class="muted">За цим фільтром слів поки немає. Спробуй змінити фільтр або додай нове слово.</p>`;
      return;
    }

    const sortKeyAlpha = (w) =>
      String(w.word || "")
        .replace(/^(der|die|das)\s+/i, "")
        .trim()
        .toLowerCase();

    let sorted = filtered.slice().reverse();
    if (vocabSort === "alpha") {
      sorted = filtered
        .slice()
        .sort((a, b) => sortKeyAlpha(a).localeCompare(sortKeyAlpha(b), "de"));
    } else if (vocabSort === "learning_first") {
      sorted = filtered.slice().reverse().sort((a, b) => {
        const aM = a.status === "mastered" ? 1 : 0;
        const bM = b.status === "mastered" ? 1 : 0;
        return aM - bM;
      });
    }

    list.innerHTML = sorted
      .map((w) => {
        const isMastered = w.status === "mastered";
        const isC1 = w.level === "C1";
        const inSrs = isWordInSrs(w.word, srsAnswerSet);
        const isHiddenTr = vocabHideTranslations && !revealedWordIds.has(w.id);
        const translationHtml = isHiddenTr
          ? `<button type="button" class="vocab-tr-hidden" data-vocab-reveal="${escapeHtml(
              w.id
            )}" title="Натисни, щоб побачити переклад">👁️ Перевірити себе</button>`
          : `<div class="vocab-translation">${escapeHtml(w.translation_uk)}</div>`;

        return `
          <div class="vocab-item ${isMastered ? "mastered" : ""}">
            <div class="vocab-item-head">
              <div class="vocab-word-main">
                <span class="vocab-word-title">${formatGermanWordWithArticle(w.word)}</span>
                <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(w.word)}" title="Озвучити слово німецькою">🔊</button>
              </div>
              <div class="srs-tags">
                ${formatSourceBadge(w.source)}
                <span class="pill ${isC1 ? "purple" : "blue"}">${escapeHtml(w.level)}</span>
                <span class="pill ${isMastered ? "green" : "gold"}">${isMastered ? "✓ Знаю" : "📖 Вчу"}</span>
              </div>
            </div>
            ${translationHtml}
            ${
              w.example
                ? `<div class="vocab-example">💬 ${highlightWordInExample(w.example, w.word)} <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(w.example)}" title="Озвучити приклад німецькою">🔊</button></div>`
                : ""
            }
            ${
              w.note
                ? `<div class="vault-meta vocab-note">💡 ${escapeHtml(w.note)}</div>`
                : ""
            }
            <div class="vocab-item-footer">
              <div class="vocab-item-actions">
                <button type="button" class="btn secondary xs" data-vocab-toggle="${escapeHtml(
                  w.id
                )}">${isMastered ? "↺ У «Вчу»" : "✓ Вже знаю"}</button>
                ${
                  inSrs
                    ? `<span class="vocab-in-srs-badge" title="Це слово вже є в тренажері карток">⚡ Уже в картках</span>`
                    : `<button type="button" class="btn green xs" data-vocab-srs="${escapeHtml(
                        w.id
                      )}" title="Створити картку з пропуском для тренажера">+ У картки</button>
                       <button type="button" class="btn purple xs" data-vocab-ai-srs="${escapeHtml(
                         w.id
                       )}" title="Оформити якісне C1-речення з пропуском через ШІ та додати в картки">✨ C1-картка</button>`
                }
              </div>
              <div class="vocab-item-secondary-actions">
                <button type="button" class="btn secondary xs vocab-icon-btn" data-vocab-edit="${escapeHtml(
                  w.id
                )}" title="Редагувати слово">✏️</button>
                <button type="button" class="btn secondary xs vocab-del-btn" data-vocab-del="${escapeHtml(
                  w.id
                )}" title="Видалити слово">🗑️</button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    list.querySelectorAll("button[data-vocab-reveal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        revealedWordIds.add(btn.dataset.vocabReveal);
        renderVocabPanel();
      });
    });

    list.querySelectorAll("button[data-vocab-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const wordObj = words.find((w) => w.id === btn.dataset.vocabEdit);
        if (wordObj) openVocabModal(wordObj);
      });
    });

    list.querySelectorAll("button[data-vocab-toggle]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        state = await apiPost("/api/vocab/toggle", {
          id: btn.dataset.vocabToggle,
        });
        renderAll();
      });
    });

    list.querySelectorAll("button[data-vocab-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const wordObj = words.find((w) => w.id === btn.dataset.vocabDel);
        const label = wordObj ? wordObj.word : "це слово";
        if (!confirm(`Видалити «${label}» зі словничка?`)) return;
        state = await apiPost("/api/vocab/delete", {
          id: btn.dataset.vocabDel,
        });
        showToast("Слово видалено зі словничка", "blue");
        renderAll();
      });
    });

    list.querySelectorAll("button[data-vocab-srs]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const wordObj = words.find((w) => w.id === btn.dataset.vocabSrs);
        if (!wordObj) return;
        state = await apiPost("/api/srs/add", buildSrsPayloadFromVocab(wordObj));
        showToast(`⚡ «${wordObj.word}» додано в тренажер карток!`, "green");
        renderAll();
        if (typeof window.autoCompletePillar === "function") {
          await window.autoCompletePillar("capture");
        }
      });
    });

    list.querySelectorAll("button[data-vocab-ai-srs]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const wordObj = words.find((w) => w.id === btn.dataset.vocabAiSrs);
        if (!wordObj) return;
        if (typeof window.hasGeminiKey === "function" && !window.hasGeminiKey()) {
          showToast("🔑 Додай безкоштовний ключ Gemini у ШІ-тренері, щоб генерувати C1-картки", "gold");
          if (typeof window.openAiChat === "function") window.openAiChat("explain");
          return;
        }
        if (typeof window.askGeminiJson !== "function") return;
        const origText = btn.textContent;
        btn.disabled = true;
        btn.textContent = "⏳ C1...";
        try {
          const activeMod = (state && state.active_module) || "shared";
          const prompt = `Створи 1 якісну навчальну картку рівня німецької мови C1 для виразу «${wordObj.word}» (переклад: «${wordObj.translation_uk || ""}»).
Поверни ЛИШЕ валідний JSON-об'єкт без пояснень:
{
  "sentence_cloze": "Природне ділове або академічне речення рівня C1 німецькою, де ключовий вираз взято в подвійні фігурні дужки {{...}}",
  "answer": "точний текст усередині {{...}}",
  "hint_uk": "коротка підказка українською (2-4 слова)",
  "translation_uk": "природний переклад усього речення українською",
  "note": "коротка примітка B2 -> C1 українською (керування/синонім/регістр)",
  "category": "Wortschatz"
}`;
          const raw = await window.askGeminiJson(prompt, {
            temperature: 0.4,
            maxOutputTokens: 1024,
          });
          const item = Array.isArray(raw) ? raw[0] : raw;
          const norm =
            window.GeminiJsonHelper &&
            window.GeminiJsonHelper.normalizeClientCard(item, activeMod);
          const payload = norm || buildSrsPayloadFromVocab(wordObj);
          state = await apiPost("/api/srs/add", payload);
          showToast(`✨ C1-картку для «${wordObj.word}» створено!`, "green");
          renderAll();
          if (typeof window.autoCompletePillar === "function") {
            await window.autoCompletePillar("capture");
          }
        } catch (err) {
          const msg =
            typeof window.friendlyGeminiError === "function"
              ? window.friendlyGeminiError(err)
              : err.message;
          showToast(`⚠️ ${msg}`, "red");
          btn.disabled = false;
          btn.textContent = origText;
        }
      });
    });
  }

  function openVocabModal(wordObj = null) {
    const overlay = document.getElementById("vocabAddModalOverlay");
    if (!overlay) return;

    editingVocabId = wordObj ? wordObj.id : null;
    const titleEl = document.getElementById("vocabAddModalTitle");
    const xpBadge = document.getElementById("vocabModalXpBadge");
    const submitBtn = document.getElementById("vocabModalSubmitBtn");

    if (wordObj) {
      if (titleEl) titleEl.textContent = "✏️ Редагувати слово";
      if (xpBadge) xpBadge.hidden = true;
      if (submitBtn) {
        submitBtn.textContent = "💾 Зберегти зміни";
        submitBtn.className = "btn blue";
      }
      document.getElementById("vocabWordInput").value = wordObj.word || "";
      document.getElementById("vocabLevelSelect").value = wordObj.level || "C1";
      document.getElementById("vocabTranslationInput").value = wordObj.translation_uk || "";
      document.getElementById("vocabExampleInput").value = wordObj.example || "";
      document.getElementById("vocabNoteInput").value = wordObj.note || "";
    } else {
      if (titleEl) titleEl.textContent = "📖 Додати невідоме слово";
      if (xpBadge) xpBadge.hidden = false;
      if (submitBtn) {
        submitBtn.textContent = "Зберегти в словничок (+10 XP)";
        submitBtn.className = "btn green";
      }
      const form = document.getElementById("addVocabForm");
      if (form) form.reset();
    }

    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    const input = document.getElementById("vocabWordInput");
    if (input) input.focus();
  }

  function closeVocabAddModal() {
    const overlay = document.getElementById("vocabAddModalOverlay");
    if (!overlay) return;
    overlay.hidden = true;
    editingVocabId = null;
    document.body.style.overflow = "";
  }

  function syncToolbarControls() {
    const sortSelect = document.getElementById("vocabSortSelect");
    if (sortSelect) sortSelect.value = vocabSort;

    const hideBtn = document.getElementById("vocabHideTranslationsBtn");
    if (hideBtn) {
      hideBtn.classList.toggle("active", vocabHideTranslations);
      hideBtn.textContent = vocabHideTranslations ? "👁️ Показати переклад" : "🙈 Сховати переклад";
    }

    const viewBtn = document.getElementById("vocabViewModeBtn");
    if (viewBtn) {
      viewBtn.classList.toggle("active", vocabViewMode === "compact");
      viewBtn.textContent = vocabViewMode === "compact" ? "🗂️ Картки" : "📋 Компактно";
    }
  }

  window.renderVocabPanel = renderVocabPanel;

  document.addEventListener("DOMContentLoaded", () => {
    setVaultSubTab(vaultSubTab);

    document.querySelectorAll("[data-vault-subtab]").forEach((btn) => {
      btn.addEventListener("click", () => setVaultSubTab(btn.dataset.vaultSubtab));
    });

    const openBtn = document.getElementById("openVocabAddBtn");
    const closeBtn = document.getElementById("vocabAddCloseBtn");
    const cancelBtn = document.getElementById("vocabAddCancelBtn");
    const overlay = document.getElementById("vocabAddModalOverlay");
    if (openBtn) openBtn.addEventListener("click", () => openVocabModal(null));
    if (closeBtn) closeBtn.addEventListener("click", closeVocabAddModal);
    if (cancelBtn) cancelBtn.addEventListener("click", closeVocabAddModal);
    if (overlay) {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) closeVocabAddModal();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && overlay && !overlay.hidden) {
        closeVocabAddModal();
      }
    });

    const form = document.getElementById("addVocabForm");
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const word = document.getElementById("vocabWordInput").value.trim();
        const level = document.getElementById("vocabLevelSelect").value;
        const translation_uk = document
          .getElementById("vocabTranslationInput")
          .value.trim();
        const example = document
          .getElementById("vocabExampleInput")
          .value.trim();
        const note = document.getElementById("vocabNoteInput").value.trim();

        const isEdit = Boolean(editingVocabId);
        const endpoint = isEdit ? "/api/vocab/update" : "/api/vocab/add";
        const payload = {
          word,
          level,
          translation_uk,
          example,
          note,
        };
        if (isEdit) {
          payload.id = editingVocabId;
        } else {
          payload.source = "Вручну";
        }

        const res = await apiPost(endpoint, payload);
        if (res.error) {
          showToast(res.error, "gold");
          return;
        }
        state = res;
        form.reset();
        document.getElementById("vocabLevelSelect").value = level;
        closeVocabAddModal();
        renderAll();
        if (isEdit) {
          showToast(`✏️ «${word}» оновлено`, "blue");
        } else if (typeof window.autoCompletePillar === "function") {
          await window.autoCompletePillar("capture");
        }
      });
    }

    const searchInput = document.getElementById("vocabSearchInput");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        vocabQuery = e.target.value;
        renderVocabPanel();
      });
    }

    document
      .querySelectorAll("#vocabLevelFilters .filter-pill")
      .forEach((pill) => {
        pill.addEventListener("click", () => {
          vocabLevelFilter = pill.dataset.vocabLevel;
          document
            .querySelectorAll("#vocabLevelFilters .filter-pill")
            .forEach((p) => p.classList.toggle("active", p === pill));
          renderVocabPanel();
        });
      });

    document
      .querySelectorAll("#vocabStatusFilters .filter-pill")
      .forEach((pill) => {
        pill.addEventListener("click", () => {
          vocabStatusFilter = pill.dataset.vocabStatus;
          document
            .querySelectorAll("#vocabStatusFilters .filter-pill")
            .forEach((p) => p.classList.toggle("active", p === pill));
          renderVocabPanel();
        });
      });
    syncToolbarControls();

    const sortSelect = document.getElementById("vocabSortSelect");
    if (sortSelect) {
      sortSelect.addEventListener("change", (e) => {
        vocabSort = e.target.value;
        localStorage.setItem("c1_vocab_sort", vocabSort);
        renderVocabPanel();
      });
    }

    const sourceSelect = document.getElementById("vocabSourceSelect");
    if (sourceSelect) {
      sourceSelect.addEventListener("change", (e) => {
        vocabSourceFilter = e.target.value;
        renderVocabPanel();
      });
    }

    const bulkSrsBtn = document.getElementById("vocabBulkSrsBtn");
    if (bulkSrsBtn) {
      bulkSrsBtn.addEventListener("click", async () => {
        const words = (state && state.vocab && state.vocab.words) || [];
        const srsSet = buildSrsAnswerSet();
        const pending = words.filter(
          (w) => w.status !== "mastered" && !isWordInSrs(w.word, srsSet)
        );
        if (pending.length === 0) return;
        if (
          pending.length > 1 &&
          !confirm(`Додати ${pending.length} слів зі статусом «Вчу» у тренажер карток?`)
        ) {
          return;
        }
        bulkSrsBtn.disabled = true;
        try {
          for (const w of pending) {
            state = await apiPost("/api/srs/add", buildSrsPayloadFromVocab(w));
          }
          showToast(`⚡ Додано ${pending.length} слів у тренажер карток!`, "green");
          renderAll();
          if (typeof window.autoCompletePillar === "function") {
            await window.autoCompletePillar("capture");
          }
        } finally {
          bulkSrsBtn.disabled = false;
        }
      });
    }

    const hideBtn = document.getElementById("vocabHideTranslationsBtn");
    if (hideBtn) {
      hideBtn.addEventListener("click", () => {
        vocabHideTranslations = !vocabHideTranslations;
        localStorage.setItem("c1_vocab_hide_tr", vocabHideTranslations ? "1" : "0");
        revealedWordIds.clear();
        syncToolbarControls();
        renderVocabPanel();
      });
    }

    const viewBtn = document.getElementById("vocabViewModeBtn");
    if (viewBtn) {
      viewBtn.addEventListener("click", () => {
        vocabViewMode = vocabViewMode === "compact" ? "cards" : "compact";
        localStorage.setItem("c1_vocab_view_mode", vocabViewMode);
        syncToolbarControls();
        renderVocabPanel();
      });
    }
  });

  window.openVocabQuickAdd = function (prefill = {}) {
    openVocabModal(null);
    const wordEl = document.getElementById("vocabWordInput");
    const levelEl = document.getElementById("vocabLevelSelect");
    const trEl = document.getElementById("vocabTranslationInput");
    const exEl = document.getElementById("vocabExampleInput");
    const noteEl = document.getElementById("vocabNoteInput");
    if (wordEl && prefill.word) wordEl.value = prefill.word;
    if (levelEl && prefill.level) levelEl.value = prefill.level;
    if (exEl && prefill.example) exEl.value = prefill.example;
    if (noteEl && prefill.note) noteEl.value = prefill.note;
    if (prefill.word && trEl) {
      trEl.focus();
    } else if (wordEl) {
      wordEl.focus();
    }
  };
})();
