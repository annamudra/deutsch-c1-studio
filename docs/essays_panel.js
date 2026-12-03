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
      });
    }
  });
})();
