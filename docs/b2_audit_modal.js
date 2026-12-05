/* B2 Level AI Audit Modal (single-button AI-generated test, no topic picking) */

(function () {
  const GAP_CARDS_KEY = "c1_b2_ai_gap_cards";
  const TOTAL_QUESTIONS = 12;

  let stepMode = "overview"; // "overview" | "quiz"
  let flatQuestions = [];
  let qIndex = 0;
  let answers = {};
  let selectedOpt = null;
  let isGenerating = false;
  let genError = "";

  function shuffleArr(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function loadGapCards() {
    try {
      const raw = localStorage.getItem(GAP_CARDS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveGapCards(cards) {
    try {
      localStorage.setItem(GAP_CARDS_KEY, JSON.stringify(cards || []));
    } catch {
      // Ignore storage quota issues
    }
  }

  function modalEl() {
    return document.getElementById("b2AuditModalOverlay");
  }

  function closeModal() {
    const overlay = modalEl();
    if (!overlay) return;
    overlay.hidden = true;
    document.body.style.overflow = "";
  }

  function ensureGeminiReady() {
    if (typeof window.askGeminiJson !== "function") {
      showToast("Модуль ШІ ще завантажується.", "gold");
      return false;
    }
    if (typeof window.hasGeminiKey === "function" && !window.hasGeminiKey()) {
      showToast(
        "Спочатку встав безкоштовний ключ Gemini у «🤖 ШІ-тренер» → ⚙️",
        "gold"
      );
      if (typeof window.openAiChat === "function") {
        window.openAiChat();
      }
      return false;
    }
    return true;
  }

  async function startAiB2Audit() {
    if (isGenerating || !ensureGeminiReady()) return;
    isGenerating = true;
    genError = "";
    renderModal();

    const prompt = `Згенеруй комплексний тест-аудит рівня німецької мови B2 із ${TOTAL_QUESTIONS} питань (по 2 питання на кожну з 6 тем):
1. id: "b2_passiv", title: "Passiv & Alternativen"
2. id: "b2_konjunktiv2", title: "Konjunktiv II"
3. id: "b2_relativ", title: "Relativsätze"
4. id: "b2_praep_verben", title: "Verben mit Präpositionen & Rektion"
5. id: "b2_konnektoren", title: "Nebensätze & Konnektoren"
6. id: "b2_nominalisierung", title: "Adjektivdeklination & Nominalisierung"

Вимоги:
- Рівень B2 (ділова й повсякденна німецька), без дублювання простих фраз рівня A2/B1.
- Кожне питання має ОДИН чіткий пропуск ___ у prompt_de та рівно 4 різні варіанти відповіді в options (лише один правильний).
- ЖОДНИХ спойлерів у полі question: не вказуй у завданні артиклі (der/die/das), рід, відмінок, закінчення, підказки в дужках або слова з варіантів відповіді. Поле question має бути коротким і нейтральним (наприклад: «Обери правильний варіант для пропуску:» або «Обери правильну граматичну форму:»).
- Єдина природна відповідь: правильний варіант має бути ідіоматичним і природним для сучасної німецької мови (зокрема для номіналізації обирай усталений іменник на кшталт 'die Einführung', а не штучний субстантивований інфінітив). Усі 3 інші варіанти мають бути однозначно граматично або лексично неправильними в цьому реченні — не допускай двох прийнятних варіантів.
- Граматична точність пояснень українською: правильно називай частини мови (der/die/das — це означений артикль, а не займенник).
- Сувора перевірка німецької граматики (Duden): перед тим як поставити correct_index, подумки підстав options[correct_index] у речення prompt_de і перевір узгодження, відмінок та керування дієслів (наприклад: "arbeiten an + Dat." → "das Projekt, an dem...", а НЕ "worauf"). Пам'ятай: відносні слова типу womit/worauf/wovon НЕ вживаються після конкретного іменника (лише після alles, etwas, nichts, das, was або цілого речення); після іменника завжди ставиться прийменник + відносний займенник (mit dem, an dem, über das тощо). Переконайся, що explanation пояснює саме варіант під індексом correct_index.
- Поверни JSON-об'єкт такого формату:
{
  "questions": [
    {
      "id": "ai_b2_1",
      "topic_id": "b2_passiv",
      "topic_title": "Passiv & Alternativen",
      "question": "Коротке завдання українською (наприклад: Обери правильну форму пасиву:)",
      "prompt_de": "Німецьке речення з пропуском ___.",
      "options": ["варіант A", "варіант B", "варіант C", "варіант D"],
      "correct_index": 0,
      "explanation": "Коротке зрозуміле пояснення правила українською (1–2 речення).",
      "srs_card": {
        "category": "Grammatik B2",
        "sentence_cloze": "Повне німецьке речення з {{правильною відповіддю}}.",
        "answer": "правильна відповідь",
        "translation_uk": "Переклад речення українською.",
        "note": "Коротка підказка правила."
      }
    }
  ]
}`;

    try {
      const raw = await window.askGeminiJson(prompt, {
        temperature: 0.75,
        maxOutputTokens: 8192,
      });
      const list = Array.isArray(raw)
        ? raw
        : raw && Array.isArray(raw.questions)
        ? raw.questions
        : [];

      const normalized = [];
      for (let i = 0; i < list.length; i += 1) {
        const item = list[i];
        if (!item || !Array.isArray(item.options) || item.options.length < 2) {
          continue;
        }
        const correctIdx = Number(item.correct_index);
        if (
          !Number.isInteger(correctIdx) ||
          correctIdx < 0 ||
          correctIdx >= item.options.length
        ) {
          continue;
        }
        const qId = String(item.id || `ai_b2_${Date.now()}_${i + 1}`);
        normalized.push({
          id: qId,
          topic_id: String(item.topic_id || `b2_topic_${(i % 6) + 1}`),
          topic_title: String(item.topic_title || "B2 Grammatik"),
          question: String(item.question || "Обери правильний варіант:"),
          prompt_de: String(item.prompt_de || ""),
          options: item.options.map((o) => String(o)),
          correct_index: correctIdx,
          explanation: String(item.explanation || ""),
          srs_card:
            item.srs_card &&
            item.srs_card.sentence_cloze &&
            item.srs_card.answer
              ? {
                  category: String(item.srs_card.category || "Grammatik B2"),
                  sentence_cloze: String(item.srs_card.sentence_cloze),
                  answer: String(item.srs_card.answer),
                  translation_uk: String(item.srs_card.translation_uk || ""),
                  note: String(item.srs_card.note || ""),
                }
              : null,
          shuffledOptions: shuffleArr(
            item.options.map((text, origIdx) => ({
              text: String(text),
              origIdx,
            }))
          ),
        });
      }

      if (normalized.length < 4) {
        throw new Error("ШІ згенерував замало коректних питань. Спробуй ще раз.");
      }

      flatQuestions = shuffleArr(normalized);
      stepMode = "quiz";
      qIndex = 0;
      answers = {};
      selectedOpt = null;
    } catch (err) {
      genError =
        typeof window.friendlyGeminiError === "function"
          ? window.friendlyGeminiError(err)
          : String((err && err.message) || err || "Помилка генерації");
    } finally {
      isGenerating = false;
      renderModal();
    }
  }

  async function importGapCardsToSrs() {
    const cards = loadGapCards();
    if (cards.length === 0) return;

    const res = await apiPost("/api/srs/import", {
      cards: cards.map((c) => ({ ...c, module: "shared" })),
      default_module: "shared",
    });
    state = res;
    const summary = res.import_summary || {};
    renderAll();
    if (summary.added > 0) {
      showToast(
        `⚡ Додано ${summary.added} карток із помилок B2 у тренажер!`,
        "green"
      );
    } else {
      showToast("Усі картки з цих помилок уже є у твоїй картотеці ✓", "blue");
    }
  }

  async function submitAiAudit() {
    const topicMap = new Map();
    const gapCards = [];

    for (const q of flatQuestions) {
      const chosen = answers[q.id];
      const isOk = chosen !== undefined && Number(chosen) === q.correct_index;

      if (!topicMap.has(q.topic_id)) {
        topicMap.set(q.topic_id, {
          id: q.topic_id,
          title: q.topic_title,
          correct: 0,
          total: 0,
        });
      }
      const entry = topicMap.get(q.topic_id);
      entry.total += 1;
      if (isOk) {
        entry.correct += 1;
      } else if (q.srs_card) {
        gapCards.push(q.srs_card);
      }
    }

    saveGapCards(gapCards);

    const res = await apiPost("/api/b2-audit/submit", {
      ai_topics: Array.from(topicMap.values()),
    });
    state = res;
    stepMode = "overview";
    renderAll();
    renderModal();
  }

  function renderModal() {
    const body = document.getElementById("b2AuditModalBody");
    const badge = document.getElementById("b2AuditBadge");
    if (!body || !state) return;

    const b2Data = state.b2_audit || {};
    const savedAudit = state.profile && state.profile.b2_audit;
    const xpReward = b2Data.xp_reward || 35;

    if (stepMode === "overview") {
      if (isGenerating) {
        badge.textContent = "Генерація ШІ...";
        badge.className = "pill blue";
        body.innerHTML = `
          <div class="lesson-progress-strip">
            <span class="pill blue">🤖 ШІ-аудит B2</span>
            <span class="muted">Готую ${TOTAL_QUESTIONS} свіжих питань по темах B2...</span>
          </div>
          <p class="lesson-summary">
            ⏳ Зачекай кілька секунд — ШІ формує індивідуальний тест рівня <strong>B2</strong>.
          </p>
          <div class="lesson-footer">
            <span class="muted">Це триває зазвичай 3–6 секунд</span>
            <button type="button" class="btn blue" disabled>⏳ ШІ генерує питання B2...</button>
          </div>
        `;
        return;
      }

      badge.textContent = savedAudit
        ? `B2: ${savedAudit.overall_pct}%`
        : `+${xpReward} XP`;
      badge.className = `pill ${
        savedAudit && savedAudit.overall_pct >= 85 ? "green" : "gold"
      }`;

      const savedTopics = (savedAudit && savedAudit.topics) || [];
      const gaps = (savedAudit && savedAudit.gaps) || [];
      const gapCards = loadGapCards();

      const topicsSummaryHtml = savedTopics.length
        ? `
          <div class="b2-topics-grid">
            ${savedTopics
              .map(
                (t) => `
                  <div class="b2-topic-card ${t.has_gap ? "has-gap" : "clean"}">
                    <div class="b2-topic-top">
                      <strong>${escapeHtml(t.title)}</strong>
                      ${
                        t.has_gap
                          ? `<span class="pill gold">Пробіл · ${t.correct}/${t.total} (${t.pct}%)</span>`
                          : `<span class="pill green">✓ ${t.correct}/${t.total} (100%)</span>`
                      }
                    </div>
                  </div>
                `
              )
              .join("")}
          </div>
        `
        : "";

      body.innerHTML = `
        ${
          savedAudit
            ? `
              <div class="b2-summary-banner ${gaps.length === 0 ? "clean" : ""}">
                <div>
                  <strong>${
                    gaps.length === 0
                      ? "🎉 Останній аудит B2 — без прогалин!"
                      : `🩹 Виявлено прогалин: ${gaps.length} із ${savedTopics.length} тем`
                  }</strong>
                  <div class="muted">Результат (${escapeHtml(
                    savedAudit.date
                  )}): ${savedAudit.correct} із ${savedAudit.total} (${
                savedAudit.overall_pct
              }%)</div>
                </div>
                ${
                  gapCards.length > 0
                    ? `<button type="button" id="b2ImportGapCardsBtn" class="btn green sm">⚡ Картки з помилок у тренажер (${gapCards.length})</button>`
                    : ""
                }
              </div>
            `
            : ""
        }

        ${topicsSummaryHtml}

        ${
          genError
            ? `<div class="quiz-feedback err"><p>${escapeHtml(genError)}</p></div>`
            : ""
        }

        <div class="lesson-footer">
          <button type="button" class="btn secondary" id="b2CloseBtn">Закрити</button>
          <button type="button" class="btn blue" id="b2StartAiBtn">🤖 ${
            genError ? "Спробувати ще раз" : "Пройти новий ШІ-аудит B2"
          }</button>
        </div>
      `;

      document
        .getElementById("b2CloseBtn")
        .addEventListener("click", closeModal);
      document
        .getElementById("b2StartAiBtn")
        .addEventListener("click", startAiB2Audit);

      const importBtn = document.getElementById("b2ImportGapCardsBtn");
      if (importBtn) {
        importBtn.addEventListener("click", importGapCardsToSrs);
      }
      return;
    }

    // stepMode === "quiz"
    const q = flatQuestions[qIndex];
    const pct = Math.round(
      ((qIndex + (selectedOpt !== null ? 1 : 0)) / flatQuestions.length) * 100
    );
    const answered = selectedOpt !== null;
    const isCorrect = selectedOpt === q.correct_index;

    badge.textContent = `Питання ${qIndex + 1} / ${flatQuestions.length}`;
    badge.className = "pill blue";

    const opts =
      q.shuffledOptions ||
      (q.options || []).map((text, origIdx) => ({ text, origIdx }));

    const optionsHtml = opts
      .map((optObj, displayIdx) => {
        let cls = "quiz-option";
        if (answered) {
          if (optObj.origIdx === q.correct_index) cls += " correct";
          else if (optObj.origIdx === selectedOpt) cls += " wrong";
        }
        return `
          <button type="button" class="${cls}" data-b2-opt="${optObj.origIdx}" ${
          answered ? "disabled" : ""
        }>
            <span class="quiz-opt-num">${displayIdx + 1}</span>
            <span>${escapeHtml(optObj.text)}</span>
          </button>
        `;
      })
      .join("");

    body.innerHTML = `
      <div class="lesson-progress-strip">
        <span class="pill gold">${escapeHtml(q.topic_title)}</span>
        <span class="muted">Питання ${qIndex + 1} із ${flatQuestions.length}</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill blue" style="width:${pct}%"></div>
      </div>
      <h3 class="quiz-question">${escapeHtml(q.question)}</h3>
      ${
        q.prompt_de
          ? `<div class="quiz-prompt-de">${escapeHtml(q.prompt_de)}</div>`
          : ""
      }
      <div class="quiz-options-list">${optionsHtml}</div>
      ${
        answered
          ? `
            <div class="quiz-feedback ${isCorrect ? "ok" : "err"}">
              <strong>${
                isCorrect ? "✅ Без прогалин!" : "❌ Тут є прогалина B2."
              }</strong>
              <p>${escapeHtml(q.explanation || "")}</p>
            </div>
          `
          : ""
      }
      <div class="lesson-footer">
        <button type="button" class="btn secondary sm" id="b2QuizBackBtn">← Завершити</button>
        ${
          answered
            ? `<button type="button" class="btn green" id="b2QuizNextBtn">${
                qIndex + 1 < flatQuestions.length
                  ? "Наступне питання →"
                  : "Зберегти результат аудиту →"
              }</button>`
            : `<span class="muted">Обери правильний варіант</span>`
        }
      </div>
    `;

    body.querySelectorAll("button[data-b2-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.b2Opt);
        selectedOpt = idx;
        answers[q.id] = idx;
        renderModal();
      });
    });

    document.getElementById("b2QuizBackBtn").addEventListener("click", () => {
      stepMode = "overview";
      renderModal();
    });

    const nextBtn = document.getElementById("b2QuizNextBtn");
    if (nextBtn) {
      nextBtn.addEventListener("click", async () => {
        if (qIndex + 1 < flatQuestions.length) {
          qIndex += 1;
          selectedOpt = null;
          renderModal();
        } else {
          nextBtn.disabled = true;
          nextBtn.textContent = "Зберігаю результат...";
          await submitAiAudit();
        }
      });
    }
  }

  window.openB2AuditModal = function () {
    if (!ensureGeminiReady()) return;
    stepMode = "overview";
    flatQuestions = [];
    qIndex = 0;
    answers = {};
    selectedOpt = null;
    genError = "";
    const overlay = modalEl();
    if (!overlay) return;
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    startAiB2Audit();
  };

  document.addEventListener("DOMContentLoaded", () => {
    const closeBtn = document.getElementById("b2AuditCloseBtn");
    const overlay = modalEl();
    if (closeBtn) closeBtn.addEventListener("click", closeModal);
    if (overlay) {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay && !isGenerating) closeModal();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && overlay && !overlay.hidden && !isGenerating) {
        closeModal();
      }
    });
  });
})();
