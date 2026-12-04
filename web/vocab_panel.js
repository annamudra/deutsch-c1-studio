/* Personal Unknown Vocabulary Panel (Separate B2 and C1 Lists) */

(function () {
  let vaultSubTab = localStorage.getItem("c1_vault_subtab") || "cards"; // "cards" | "vocab"
  let vocabFilter = "all"; // "all" | "B2" | "C1" | "learning" | "mastered"
  let vocabQuery = "";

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

  function renderVocabPanel() {
    if (!state) return;
    const words = (state.vocab && state.vocab.words) || [];
    const b2Words = words.filter((w) => w.level === "B2");
    const c1Words = words.filter((w) => w.level === "C1");
    const b2Learning = b2Words.filter((w) => w.status !== "mastered").length;
    const c1Learning = c1Words.filter((w) => w.status !== "mastered").length;

    const subBadge = document.getElementById("vocabSubtabBadge");
    if (subBadge) subBadge.textContent = String(words.length);

    const b2Counter = document.getElementById("vocabB2Counter");
    const c1Counter = document.getElementById("vocabC1Counter");
    if (b2Counter) {
      b2Counter.textContent = `B2: ${b2Learning} вчу · ${b2Words.length} всього`;
    }
    if (c1Counter) {
      c1Counter.textContent = `C1: ${c1Learning} вчу · ${c1Words.length} всього`;
    }

    const q = vocabQuery.trim().toLowerCase();
    const filtered = words.filter((w) => {
      if (vocabFilter === "B2" && w.level !== "B2") return false;
      if (vocabFilter === "C1" && w.level !== "C1") return false;
      if (vocabFilter === "learning" && w.status === "mastered") return false;
      if (vocabFilter === "mastered" && w.status !== "mastered") return false;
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

    if (filtered.length === 0) {
      list.innerHTML = `<p class="muted">За цим фільтром слів поки немає. Додай невідоме слово рівня B2 або C1 зліва.</p>`;
      return;
    }

    list.innerHTML = filtered
      .slice()
      .reverse()
      .map((w) => {
        const isMastered = w.status === "mastered";
        const isC1 = w.level === "C1";
        return `
          <div class="vocab-item ${isMastered ? "mastered" : ""}">
            <div class="vocab-item-top">
              <div class="srs-tags">
                <span class="pill ${isC1 ? "purple" : "blue"}">${escapeHtml(
          w.level
        )}</span>
                <span class="pill ${isMastered ? "green" : "gold"}">${
          isMastered ? "✓ Вже знаю" : "📖 Вчу"
        }</span>
              </div>
              <div class="vocab-item-actions">
                <button type="button" class="btn secondary sm" data-vocab-toggle="${escapeHtml(
                  w.id
                )}">${isMastered ? "↺ У «Вчу»" : "✓ Вже знаю"}</button>
                <button type="button" class="btn green sm" data-vocab-srs="${escapeHtml(
                  w.id
                )}" title="Створити картку з пропуском для тренажера">+ У картки</button>
                <button type="button" class="btn secondary sm" data-vocab-del="${escapeHtml(
                  w.id
                )}" title="Видалити слово">🗑️</button>
              </div>
            </div>
            <div class="vocab-word-line">
              <strong>${escapeHtml(w.word)}</strong>
              <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(w.word)}" title="Озвучити слово німецькою">🔊</button>
              <span class="vocab-dash">—</span>
              <span>${escapeHtml(w.translation_uk)}</span>
            </div>
            ${
              w.example
                ? `<div class="vault-meta">💬 ${escapeHtml(w.example)} <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(w.example)}" title="Озвучити приклад німецькою">🔊</button></div>`
                : ""
            }
            ${
              w.note
                ? `<div class="vault-meta">💡 ${escapeHtml(w.note)}</div>`
                : ""
            }
          </div>
        `;
      })
      .join("");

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
        const cloze = buildClozeFromWord(wordObj.example, wordObj.word);
        const ansMatch = cloze.match(/\{\{(.*?)\}\}/);
        const answer = ansMatch ? ansMatch[1] : wordObj.word;
        state = await apiPost("/api/srs/add", {
          module: "shared",
          category: "Wortschatz",
          sentence_cloze: cloze,
          answer,
          hint_uk: wordObj.translation_uk || "",
          translation_uk: wordObj.translation_uk,
          note: wordObj.note || `Зі словничка (${wordObj.level})`,
        });
        showToast(`⚡ «${wordObj.word}» додано в тренажер карток!`, "green");
        renderAll();
        if (typeof window.autoCompletePillar === "function") {
          await window.autoCompletePillar("capture");
        }
      });
    });
  }

  function openVocabAddModal() {
    const overlay = document.getElementById("vocabAddModalOverlay");
    if (!overlay) return;
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    const input = document.getElementById("vocabWordInput");
    if (input) input.focus();
  }

  function closeVocabAddModal() {
    const overlay = document.getElementById("vocabAddModalOverlay");
    if (!overlay) return;
    overlay.hidden = true;
    document.body.style.overflow = "";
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
    if (openBtn) openBtn.addEventListener("click", openVocabAddModal);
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

        const res = await apiPost("/api/vocab/add", {
          word,
          level,
          translation_uk,
          example,
          note,
        });
        if (res.error) {
          showToast(res.error, "gold");
          return;
        }
        state = res;
        form.reset();
        document.getElementById("vocabLevelSelect").value = level;
        closeVocabAddModal();
        renderAll();
        if (typeof window.autoCompletePillar === "function") {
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
      .querySelectorAll("#vocabFilterPills .filter-pill")
      .forEach((pill) => {
        pill.addEventListener("click", () => {
          vocabFilter = pill.dataset.vocabFilter;
          document
            .querySelectorAll("#vocabFilterPills .filter-pill")
            .forEach((p) => p.classList.toggle("active", p === pill));
          renderVocabPanel();
        });
      });
  });
})();
