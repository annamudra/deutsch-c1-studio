/* Schreiben Essay Journal with 4 C1 Criteria */

(function () {
  const CRITERIA = [
    { key: "task_fulfillment", label: "Виконання завдання", de: "Aufgabenerfüllung" },
    { key: "coherence", label: "Зв'язність тексту", de: "Kohärenz & Aufbau" },
    { key: "lexis_register", label: "Словник і регістр C1", de: "Wortschatz & Register" },
    { key: "grammar_accuracy", label: "Граматична точність", de: "Grammatik & Korrektheit" },
  ];

  function updateWordCount() {
    const textEl = document.getElementById("essayTextInput");
    const countEl = document.getElementById("essayWordCount");
    if (!textEl || !countEl) return;
    const words = textEl.value.trim() ? textEl.value.trim().split(/\s+/).length : 0;
    countEl.textContent = `${words} слів`;
  }

  function updateTotalPreview() {
    let sum = 0;
    for (const c of CRITERIA) {
      const el = document.getElementById(`essayScore_${c.key}`);
      const valEl = document.getElementById(`essayScoreVal_${c.key}`);
      const val = el ? Number(el.value) || 3 : 3;
      sum += val;
      if (valEl) valEl.textContent = `${val}/5`;
    }
    const totalEl = document.getElementById("essayTotalPreview");
    if (totalEl) {
      const pct = Math.round((sum / 20) * 100);
      totalEl.textContent = `Разом: ${sum} / 20 (${pct}%)`;
    }
  }

  function renderEssaysPanel() {
    if (!state) return;
    const entries = (state.essays && state.essays.entries) || [];

    const statsBadge = document.getElementById("essayStatsBadge");
    if (statsBadge) {
      if (entries.length === 0) {
        statsBadge.textContent = "0 есеїв";
        statsBadge.className = "pill neutral";
      } else {
        const avg =
          entries.reduce((s, e) => s + (Number(e.total_score) || 0), 0) / entries.length;
        const avgPct = Math.round((avg / 20) * 100);
        let trend = "";
        if (entries.length >= 2) {
          const prev = Number(entries[entries.length - 2].total_score) || 0;
          const last = Number(entries[entries.length - 1].total_score) || 0;
          const diff = last - prev;
          if (diff > 0) trend = ` · ↗ +${diff}`;
          else if (diff < 0) trend = ` · ↘ ${diff}`;
        }
        statsBadge.textContent = `${entries.length} есеїв · сер. ${avg.toFixed(1)}/20 (${avgPct}%)${trend}`;
        statsBadge.className = `pill ${avgPct >= 75 ? "green" : "blue"}`;
      }
    }

    const list = document.getElementById("essayHistoryList");
    if (!list) return;

    if (entries.length === 0) {
      list.innerHTML = `<p class="muted">Тут зберігатимуться твої тексти Schreiben і бали за 4 критеріями C1, щоб ти бачила прогрес стилю.</p>`;
      return;
    }

    list.innerHTML = entries
      .slice()
      .reverse()
      .map((e) => {
        const total = Number(e.total_score) || 0;
        const pct = Math.round((total / 20) * 100);
        const scores = e.scores || {};
        const criteriaHtml = CRITERIA.map((c) => {
          const val = Number(scores[c.key]) || 0;
          return `<span class="essay-crit-pill">${escapeHtml(c.label)}: <strong>${val}/5</strong></span>`;
        }).join("");

        return `
          <div class="essay-entry">
            <div class="essay-entry-top">
              <div class="srs-tags">
                <span class="pill neutral">${escapeHtml(e.date || "")}</span>
                <span class="pill blue">${escapeHtml(moduleShortLabel(e.module))}</span>
                <span class="pill ${pct >= 75 ? "green" : pct >= 60 ? "gold" : "red"}">${total}/20 (${pct}%)</span>
                <span class="muted" style="font-size:0.8rem;">${Number(e.word_count) || 0} слів</span>
              </div>
              <div class="vocab-item-actions">
                <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(e.text || "")}" title="Прослухати есей німецькою">🔊</button>
                <button type="button" class="btn secondary sm" data-essay-del="${escapeHtml(e.id)}" title="Видалити есей">🗑️</button>
              </div>
            </div>
            <div class="essay-entry-title">${escapeHtml(e.topic_title || "Без теми")}</div>
            <div class="essay-criteria-row">${criteriaHtml}</div>
            <details class="essay-details">
              <summary>Переглянути текст і коментар</summary>
              <div class="essay-full-text">${escapeHtml(e.text || "")}</div>
              ${
                e.feedback
                  ? `<div class="essay-feedback-box"><strong>💡 Коментар / правки C1:</strong><br>${escapeHtml(e.feedback)}</div>`
                  : ""
              }
            </details>
          </div>
        `;
      })
      .join("");

    list.querySelectorAll("button[data-essay-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        state = await apiPost("/api/essays/delete", { id: btn.dataset.essayDel });
        showToast("Есей видалено з журналу", "blue");
        renderAll();
      });
    });
  }

  window.renderEssaysPanel = renderEssaysPanel;

  document.addEventListener("DOMContentLoaded", () => {
    const textInput = document.getElementById("essayTextInput");
    if (textInput) {
      textInput.addEventListener("input", updateWordCount);
    }

    for (const c of CRITERIA) {
      const slider = document.getElementById(`essayScore_${c.key}`);
      if (slider) {
        slider.addEventListener("input", updateTotalPreview);
      }
    }
    updateWordCount();
    updateTotalPreview();

    const pullBtn = document.getElementById("essayPullDraftBtn");
    if (pullBtn) {
      pullBtn.addEventListener("click", () => {
        const draft = document.getElementById("userDraftInput");
        if (!draft || !draft.value.trim()) {
          showToast("Спочатку встав текст у поле ШІ-тренера вище.", "gold");
          return;
        }
        if (textInput) {
          textInput.value = draft.value.trim();
          updateWordCount();
          showToast("Чернетку підтягнуто в журнал!", "blue");
        }
      });
    }

    const form = document.getElementById("essayAddForm");
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const topicEl = document.getElementById("essayTopicInput");
        const fbEl = document.getElementById("essayFeedbackInput");
        const topic = topicEl ? topicEl.value.trim() : "";
        const text = textInput ? textInput.value.trim() : "";
        if (!topic || !text) {
          showToast("Вкажи тему й текст есею.", "gold");
          return;
        }
        const scores = {};
        for (const c of CRITERIA) {
          const el = document.getElementById(`essayScore_${c.key}`);
          scores[c.key] = el ? Number(el.value) || 3 : 3;
        }
        state = await apiPost("/api/essays/add", {
          module: (state && state.progress && state.progress.active_module) || "goethe_c1",
          topic_title: topic,
          text,
          scores,
          feedback: fbEl ? fbEl.value.trim() : "",
        });
        form.reset();
        updateWordCount();
        updateTotalPreview();
        showToast("Есей збережено в журнал! +25 XP", "green");
        renderAll();
        if (typeof window.autoCompletePillar === "function") {
          await window.autoCompletePillar("output");
        }
      });
    }

    initEssayGeminiBridge(textInput);
  });

  function buildEssayEvaluationPrompt(topic, text, modId) {
    const examName = modId === "dtb_c1_beruf" ? "DTB C1 Beruf" : "Goethe-Zertifikat C1";
    return [
      `Ти — екзаменатор ${examName} і персональний C1-тренер для україномовної студентки (перехід B2 → C1).`,
      `Оціни есей за 4 критеріями C1 (від 1 до 5 балів кожен):`,
      `1. task_fulfillment (Aufgabenerfüllung — виконання завдання та розкриття теми)`,
      `2. coherence (Kohärenz & Aufbau — логіка, структура, конектори C1)`,
      `3. lexis_register (Wortschatz & Register — лексика C1, Nomen-Verb-Verbindungen, офіційний/нейтральний стиль)`,
      `4. grammar_accuracy (Grammatik & Korrektheit — складні конструкції, пасив, номіналізація, відсутність помилок)`,
      ``,
      `Тема: ${topic || "Вільна тема C1"}`,
      `Текст есею:`,
      `"""`,
      text,
      `"""`,
      ``,
      `Поверни ТІЛЬКИ один валідний JSON-об'єкт у блоці \`\`\`json ... \`\`\` без зайвого тексту:`,
      `{`,
      `  "scores": {`,
      `    "task_fulfillment": 4,`,
      `    "coherence": 4,`,
      `    "lexis_register": 3,`,
      `    "grammar_accuracy": 4`,
      `  },`,
      `  "feedback": "Стислий розбір українською (2-4 речення): сильні сторони + конкретні заміни рівня B2 → C1 на основі помилок у тексті.",`,
      `  "cards": [`,
      `    {`,
      `      "module": "${modId}",`,
      `      "category": "Konnektoren | Nomen-Verb-Verbindung | Grammatik | Argumentation | Beruf & E-Mail | Wortschatz",`,
      `      "sentence_cloze": "Повне речення C1 (виправлене або покращене з есею) з одним пропуском у {{подвійних фігурних дужках}}.",`,
      `      "answer": "точна фраза всередині {{...}}",`,
      `      "hint_uk": "коротка підказка українською, що саме треба вставити в пропуск",`,
      `      "translation_uk": "Переклад фрази/речення українською",`,
      `      "note": "Чому це краще на C1 (напр. заміна B2-конструкції з есею)"`,
      `    }`,
      `  ]`,
      `}`,
      `Створи 3–5 карток у полі "cards" саме з виправлень і B2→C1 апгрейдів до цього есею.`,
    ].join("\n");
  }

  function clampCriterion(val) {
    const n = Math.round(Number(val));
    if (!Number.isFinite(n)) return 3;
    return Math.max(1, Math.min(5, n));
  }

  function initEssayGeminiBridge(textInput) {
    const copyBtn = document.getElementById("essayCopyGeminiPromptBtn");
    const toggleBtn = document.getElementById("essayToggleGeminiBoxBtn");
    const box = document.getElementById("essayGeminiBox");
    const pasteBtn = document.getElementById("essayPasteGeminiBtn");
    const jsonInput = document.getElementById("essayGeminiJsonInput");
    const statusEl = document.getElementById("essayGeminiStatus");
    const applyBtn = document.getElementById("essayApplyGeminiBtn");

    if (!copyBtn || !box || !jsonInput || !applyBtn) return;

    const getModuleId = () =>
      (state && state.progress && state.progress.active_module) || "goethe_c1";

    copyBtn.addEventListener("click", async () => {
      const topicEl = document.getElementById("essayTopicInput");
      let text = textInput ? textInput.value.trim() : "";
      if (!text) {
        const draft = document.getElementById("userDraftInput");
        if (draft && draft.value.trim() && textInput) {
          text = draft.value.trim();
          textInput.value = text;
          updateWordCount();
        }
      }
      if (!text) {
        showToast("Спочатку встав німецький текст есею.", "gold");
        return;
      }

      const prompt = buildEssayEvaluationPrompt(
        topicEl ? topicEl.value.trim() : "",
        text,
        getModuleId()
      );
      try {
        await navigator.clipboard.writeText(prompt);
        showToast("Промпт скопійовано! Встав у Gemini й поверни JSON сюди.", "green");
      } catch {
        showToast("Не вдалося скопіювати автоматично — перевір доступ до буфера.", "gold");
      }
      box.hidden = false;
      jsonInput.focus();
    });

    if (toggleBtn) {
      toggleBtn.addEventListener("click", () => {
        box.hidden = !box.hidden;
        if (!box.hidden) jsonInput.focus();
      });
    }

    if (pasteBtn) {
      pasteBtn.addEventListener("click", async () => {
        try {
          const clip = await navigator.clipboard.readText();
          if (clip) {
            jsonInput.value = clip;
            showToast("Вставлено з буфера!", "blue");
          }
        } catch {
          showToast("Встав текст вручну (Cmd+V).", "gold");
        }
      });
    }

    const autoBtn = document.getElementById("essayAutoAiCheckBtn");

    async function applyEvaluationData(parsed, triggerBtn) {
      const helper = window.GeminiJsonHelper;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        if (statusEl) statusEl.textContent = "⚠️ Очікується JSON-об'єкт з полями scores, feedback, cards.";
        return false;
      }

      const scores = parsed.scores || {};
      let appliedScores = 0;
      for (const c of CRITERIA) {
        if (scores[c.key] !== undefined) {
          const el = document.getElementById(`essayScore_${c.key}`);
          if (el) {
            el.value = String(clampCriterion(scores[c.key]));
            appliedScores += 1;
          }
        }
      }
      updateTotalPreview();

      const fbEl = document.getElementById("essayFeedbackInput");
      if (fbEl && parsed.feedback) {
        fbEl.value = String(parsed.feedback).trim();
      }

      const modId = getModuleId();
      const rawCards = Array.isArray(parsed.cards) ? parsed.cards : [];
      const normalized = helper
        ? rawCards.map((c) => helper.normalizeClientCard(c, modId)).filter(Boolean)
        : rawCards;

      let addedCards = 0;
      if (normalized.length > 0) {
        if (triggerBtn) triggerBtn.disabled = true;
        try {
          const res = await apiPost("/api/srs/import", {
            cards: normalized,
            default_module: modId,
          });
          addedCards =
            (res.import_summary && (res.import_summary.added_count ?? res.import_summary.added)) || 0;
          state = res;
          renderAll();
        } finally {
          if (triggerBtn) triggerBtn.disabled = false;
        }
      }

      if (statusEl) {
        statusEl.textContent = `✅ Застосовано бали (${appliedScores}/4), коментар та імпортовано карток у тренажер: ${addedCards}. Тепер натисни «Зберегти есей у журнал».`;
      }
      showToast(
        addedCards > 0
          ? `Оцінку застосовано й додано ${addedCards} карток у тренажер!`
          : "Оцінку та коментар застосовано!",
        "green"
      );
      return true;
    }

    if (autoBtn) {
      autoBtn.addEventListener("click", async () => {
        if (typeof window.askGeminiJson !== "function") return;
        if (typeof window.hasGeminiKey === "function" && !window.hasGeminiKey()) {
          showToast("Спочатку встав безкоштовний ключ Gemini у «🤖 ШІ-тренер» → ⚙️", "gold");
          if (typeof window.openAiChat === "function") window.openAiChat();
          return;
        }

        const topicEl = document.getElementById("essayTopicInput");
        let text = textInput ? textInput.value.trim() : "";
        if (!text) {
          const draft = document.getElementById("userDraftInput");
          if (draft && draft.value.trim() && textInput) {
            text = draft.value.trim();
            textInput.value = text;
            updateWordCount();
          }
        }
        if (!text) {
          showToast("Спочатку встав німецький текст есею.", "gold");
          return;
        }

        const prompt = buildEssayEvaluationPrompt(
          topicEl ? topicEl.value.trim() : "",
          text,
          getModuleId()
        );
        autoBtn.disabled = true;
        const prevLabel = autoBtn.textContent;
        autoBtn.textContent = "⏳ Оцінюю...";
        box.hidden = false;
        if (statusEl) statusEl.textContent = "ШІ перевіряє твій есей за 4 критеріями C1...";

        try {
          const parsed = await window.askGeminiJson(prompt, {
            temperature: 0.4,
            maxOutputTokens: 2400,
          });
          await applyEvaluationData(parsed, autoBtn);
        } catch (err) {
          const msg =
            typeof window.friendlyGeminiError === "function"
              ? window.friendlyGeminiError(err)
              : String((err && err.message) || err);
          if (statusEl) statusEl.textContent = `⚠️ ${msg}`;
          showToast(msg, "gold");
        } finally {
          autoBtn.disabled = false;
          autoBtn.textContent = prevLabel;
        }
      });
    }

    applyBtn.addEventListener("click", async () => {
      const raw = jsonInput.value.trim();
      if (!raw) {
        showToast("Встав JSON-відповідь від Gemini.", "gold");
        return;
      }

      const helper = window.GeminiJsonHelper;
      if (!helper) return;

      let parsed;
      try {
        parsed = helper.extractJsonPayload(raw);
      } catch (err) {
        if (statusEl) statusEl.textContent = `⚠️ ${err.message}`;
        showToast("Не вдалося розпізнати JSON із відповіді Gemini.", "red");
        return;
      }

      const ok = await applyEvaluationData(parsed, applyBtn);
      if (ok) {
        jsonInput.value = "";
      }
    });
  }
})();
