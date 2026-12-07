/* AI Content Generators for SRS Cards, Reading (i+1), Leseverstehen C1, and Sprachbausteine C1 */

(function () {
  const KEYS = {
    reading: "c1_ai_gen_reading",
    examReading: "c1_ai_gen_exam_reading",
    sprachbausteine: "c1_ai_gen_sprachbausteine",
    listening: "c1_ai_gen_listening",
    speaking: "c1_ai_gen_speaking",
    quests: "c1_ai_gen_quests",
    umformung: "c1_ai_gen_umformung",
  };

  function exportAiGeneratedContent() {
    const bundle = {};
    for (const [k, storageKey] of Object.entries(KEYS)) {
      const list = loadStoredList(storageKey).slice(0, 12);
      if (list.length > 0) bundle[k] = list;
    }
    return bundle;
  }

  function importAiGeneratedContent(bundle, { merge = true } = {}) {
    if (!bundle || typeof bundle !== "object") return;
    for (const [k, storageKey] of Object.entries(KEYS)) {
      const incoming = Array.isArray(bundle[k]) ? bundle[k] : [];
      if (!merge && incoming.length === 0) {
        try {
          localStorage.removeItem(storageKey);
        } catch {
          // ignore
        }
        continue;
      }
      const existing = merge ? loadStoredList(storageKey) : [];
      const byId = new Map();
      for (const item of existing) {
        if (item && item.id) byId.set(item.id, item);
      }
      for (const item of incoming) {
        if (item && item.id) byId.set(item.id, item);
      }
      const combined = [...byId.values()].slice(0, 12);
      try {
        if (combined.length > 0) {
          localStorage.setItem(storageKey, JSON.stringify(combined));
        }
      } catch {
        // ignore quota errors
      }
    }
    mergeAiGeneratedContent();
  }

  function loadStoredList(storageKey) {
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveStoredItem(storageKey, item, maxItems = 12) {
    const list = loadStoredList(storageKey).filter((x) => x && x.id !== item.id);
    list.unshift(item);
    try {
      localStorage.setItem(storageKey, JSON.stringify(list.slice(0, maxItems)));
    } catch {
      // Ignore storage quota errors
    }
    window.dispatchEvent(new CustomEvent("c1-ai-content-updated"));
  }

  function mergeUnique(targetArr, storedArr) {
    if (!Array.isArray(targetArr) || !Array.isArray(storedArr) || storedArr.length === 0) {
      return;
    }
    const existingIds = new Set(targetArr.map((x) => x && x.id));
    for (let i = storedArr.length - 1; i >= 0; i -= 1) {
      const item = storedArr[i];
      if (item && item.id && !existingIds.has(item.id)) {
        targetArr.unshift(item);
        existingIds.add(item.id);
      }
    }
  }

  function mergeAiGeneratedContent() {
    if (!state) return;
    if (state.reading_texts && Array.isArray(state.reading_texts.texts)) {
      mergeUnique(state.reading_texts.texts, loadStoredList(KEYS.reading));
    }
    if (state.exam_reading && Array.isArray(state.exam_reading.tasks)) {
      mergeUnique(state.exam_reading.tasks, loadStoredList(KEYS.examReading));
    }
    if (state.sprachbausteine && Array.isArray(state.sprachbausteine.tasks)) {
      mergeUnique(state.sprachbausteine.tasks, loadStoredList(KEYS.sprachbausteine));
    }
    if (state.listening_tasks && Array.isArray(state.listening_tasks.tracks)) {
      mergeUnique(state.listening_tasks.tracks, loadStoredList(KEYS.listening));
    }
    if (state.quests && Array.isArray(state.quests.quests)) {
      mergeUnique(state.quests.quests, loadStoredList(KEYS.quests));
    }
    if (state.umformung && Array.isArray(state.umformung.items)) {
      mergeUnique(state.umformung.items, loadStoredList(KEYS.umformung));
    }
    if (Array.isArray(state.modules)) {
      const spList = loadStoredList(KEYS.speaking);
      for (const item of spList) {
        const mod = state.modules.find((m) => m.id === item.target_module) || state.modules[0];
        if (mod && Array.isArray(mod.sample_tasks)) {
          mergeUnique(mod.sample_tasks, [item]);
        }
      }
    }
  }

  function getActiveModuleId() {
    try {
      const mod = typeof activeModule === "function" ? activeModule() : null;
      return (mod && mod.id) || "shared";
    } catch {
      return "shared";
    }
  }

  function requireGeminiReady() {
    if (typeof window.askGeminiJson !== "function") {
      showToast("Модуль ШІ ще завантажується.", "gold");
      return false;
    }
    if (typeof window.hasGeminiKey === "function" && !window.hasGeminiKey()) {
      showToast("Спочатку встав безкоштовний ключ Gemini у «🤖 ШІ-тренер» → ⚙️", "gold");
      if (typeof window.openAiChat === "function") {
        window.openAiChat();
      }
      return false;
    }
    return true;
  }

  async function generateAiCardsForVault(topic, count) {
    if (!requireGeminiReady()) return null;
    const modId = getActiveModuleId();
    const cleanTopic = String(topic || "").trim() || "Alltag und Beruf auf Niveau C1";
    const safeCount = Math.min(10, Math.max(3, Number(count) || 5));

    const prompt = `Створи ${safeCount} навчальних карток для вивчення німецької мови рівня C1 (перехід з B2 на C1) за темою: "${cleanTopic}".
Надавай перевагу живим колокаціям, Nomen-Verb-Verbindungen та конекторам C1.
Поверни JSON-об'єкт такого точного формату:
{
  "cards": [
    {
      "module": "${modId === "shared" ? "shared" : modId}",
      "category": "Konnektoren | Nomen-Verb-Verbindung | Argumentation | Beruf | Redemittel",
      "sentence_cloze": "Німецьке речення рівня C1, де ключовий вираз обгорнуто у {{подвійні фігурні дужки}}.",
      "answer": "точний текст усередині {{...}}",
      "hint_uk": "коротка українська підказка до пропуску (2-5 слів)",
      "translation_uk": "повний природний переклад речення українською",
      "note": "коротке пояснення граматики або стилю українською"
    }
  ]
}
Важливо: у sentence_cloze має бути РІВНО один блок {{...}}, і текст у answer має збігатися з ним буква в букву.`;

    const data = await window.askGeminiJson(prompt, { temperature: 0.7, maxOutputTokens: 2400 });
    const cards = Array.isArray(data && data.cards) ? data.cards : Array.isArray(data) ? data : [];
    if (!cards.length) {
      throw new Error("ШІ не повернув жодної картки. Спробуй іншу тему.");
    }
    return cards;
  }

  async function generateAiReadingText(topic) {
    if (!requireGeminiReady()) return null;
    const modId = getActiveModuleId();
    const cleanTopic = String(topic || "").trim() || "Aktuelle Gesellschaft oder Arbeitswelt (C1)";

    const prompt = `Створи один короткий текст рівня C1 німецькою мовою (110–150 слів) для тренажера читання i+1 на тему: "${cleanTopic}".
Поверни JSON-об'єкт такого точного формату:
{
  "level": "C1",
  "module": "${modId === "shared" ? "goethe_c1" : modId}",
  "title": "Заголовок німецькою",
  "read_time_min": 3,
  "body": "Текст німецькою мовою (1-2 абзаци, без розмітки).",
  "vocab_items": [
    {
      "match": "точне слово або фраза з тексту",
      "word": "словникова форма з артиклем (напр. die Herausforderung)",
      "level": "C1",
      "translation_uk": "переклад українською",
      "example": "речення-приклад із тексту",
      "note": "коротка підказка українською"
    }
  ],
  "questions": [
    {
      "q": "Запитання німецькою щодо змісту тексту?",
      "options": ["Варіант А", "Варіант Б", "Варіант В"],
      "correct": 0,
      "explanation_uk": "Коротке пояснення українською, чому ця відповідь правильна."
    }
  ]
}
Створи 4–5 vocab_items (кожен match має точно траплятися у body) і 2–3 questions.`;

    const raw = await window.askGeminiJson(prompt, { temperature: 0.7, maxOutputTokens: 2400 });
    if (!raw || !raw.title || !raw.body) {
      throw new Error("Не вдалося згенерувати текст. Спробуй ще раз.");
    }
    const item = {
      id: `rt-ai-${Date.now()}`,
      level: raw.level || "C1",
      module: raw.module || "goethe_c1",
      title: `✨ ${raw.title}`,
      read_time_min: Number(raw.read_time_min) || 3,
      body: String(raw.body),
      vocab_items: Array.isArray(raw.vocab_items) ? raw.vocab_items : [],
      questions: Array.isArray(raw.questions) ? raw.questions : [],
      ai_generated: true,
    };
    saveStoredItem(KEYS.reading, item);
    mergeAiGeneratedContent();
    return item;
  }

  async function generateAiExamReading(topic) {
    if (!requireGeminiReady()) return null;
    const modId = getActiveModuleId();
    const isDtb = modId === "dtb_c1_beruf";
    const cleanTopic = String(topic || "").trim() || (isDtb ? "Betriebliche Regelung / Arbeitsrecht" : "Wissenschaft und Gesellschaft");

    const prompt = `Створи екзаменаційне завдання Leseverstehen C1 (${isDtb ? "формат DTB C1 Beruf" : "формат Goethe C1"}) на тему: "${cleanTopic}".
Поверни JSON-об'єкт такого точного формату:
{
  "module": "${isDtb ? "dtb_c1_beruf" : "goethe_c1"}",
  "title": "Заголовок тексту німецькою",
  "format_label": "Richtig / Falsch / Nicht im Text",
  "time_minutes": 10,
  "intro_uk": "Коротка інструкція українською (1-2 речення).",
  "text": "Стаття або регламент німецькою мовою рівня C1 (3 абзаци, ~220-280 слів, абзаци розділені \\n\\n).",
  "questions": [
    {
      "id": "q1",
      "statement": "Твердження німецькою для перевірки.",
      "options": ["Richtig", "Falsch", "Nicht im Text"],
      "correct": 0,
      "explanation_uk": "Чітке пояснення українською з посиланням на текст (або чому Nicht im Text)."
    }
  ]
}
Зроби рівно 4 різноманітних questions (щоб були і Richtig, і Falsch, і Nicht im Text).`;

    const raw = await window.askGeminiJson(prompt, { temperature: 0.65, maxOutputTokens: 2800 });
    if (!raw || !raw.title || !raw.text || !Array.isArray(raw.questions)) {
      throw new Error("Не вдалося згенерувати Leseverstehen. Спробуй ще раз.");
    }
    const item = {
      id: `er-ai-${Date.now()}`,
      module: raw.module || (isDtb ? "dtb_c1_beruf" : "goethe_c1"),
      title: `✨ ${raw.title}`,
      format_label: raw.format_label || "Richtig / Falsch / Nicht im Text",
      time_minutes: Number(raw.time_minutes) || 10,
      intro_uk: raw.intro_uk || "Згенероване ШІ тренувальне завдання формату C1.",
      text: String(raw.text),
      questions: raw.questions,
      ai_generated: true,
    };
    saveStoredItem(KEYS.examReading, item);
    mergeAiGeneratedContent();
    return item;
  }

  async function generateAiSprachbausteine(topic) {
    if (!requireGeminiReady()) return null;
    const modId = getActiveModuleId();
    const isDtb = modId === "dtb_c1_beruf";
    const cleanTopic = String(topic || "").trim() || (isDtb ? "Geschäftskorrespondenz / Projektbericht" : "Akademischer Kommentar / Digitalisierung");

    const prompt = `Створи екзаменаційне завдання Sprachbausteine C1 (Lückentext) на тему: "${cleanTopic}".
У тексті мають бути пронумеровані пропуски [1], [2], [3], [4], [5], [6] (рівно 6 пропусків, перевіряють C1-конектори, прийменники з Genitiv, Nomen-Verb-Verbindungen, пасив/дієприкметники).
Поверни JSON-об'єкт такого точного формату:
{
  "module": "${isDtb ? "dtb_c1_beruf" : "goethe_c1"}",
  "title": "Назва тексту німецькою",
  "category": "Короткий опис формату українською",
  "time_minutes": 8,
  "intro_uk": "Коротка порада українською, на що звернути увагу.",
  "text": "Німецький текст рівня C1 (~160-220 слів) із пропусками [1] ... [6].",
  "gaps": [
    {
      "num": 1,
      "options": ["Варіант1", "Варіант2", "Варіант3", "Варіант4"],
      "correct": 0,
      "explanation_uk": "Пояснення українською, чому саме цей варіант правильний."
    }
  ]
}
Переконайся, що в text є всі [1]..[6], а в gaps рівно 6 елементів із num від 1 до 6.`;

    const raw = await window.askGeminiJson(prompt, { temperature: 0.6, maxOutputTokens: 2800 });
    if (!raw || !raw.title || !raw.text || !Array.isArray(raw.gaps)) {
      throw new Error("Не вдалося згенерувати Sprachbausteine. Спробуй ще раз.");
    }
    const item = {
      id: `sb-ai-${Date.now()}`,
      module: raw.module || (isDtb ? "dtb_c1_beruf" : "goethe_c1"),
      title: `✨ ${raw.title}`,
      category: raw.category || "ШІ-генерація C1",
      time_minutes: Number(raw.time_minutes) || 8,
      intro_uk: raw.intro_uk || "Згенерований текст із пропусками рівня C1.",
      text: String(raw.text),
      gaps: raw.gaps,
      ai_generated: true,
    };
    saveStoredItem(KEYS.sprachbausteine, item);
    mergeAiGeneratedContent();
    return item;
  }

  function initVaultAiCardGenerator() {
    const openBtn = document.getElementById("openAiCardsGenBtn");
    const box = document.getElementById("aiCardsGenBox");
    const closeBtn = document.getElementById("closeAiCardsGenBtn");
    const runBtn = document.getElementById("runAiCardsGenBtn");
    const topicInput = document.getElementById("aiCardsTopicInput");
    const countSelect = document.getElementById("aiCardsCountSelect");
    const statusEl = document.getElementById("aiCardsGenStatus");

    if (!openBtn || !box || !runBtn) return;

    openBtn.addEventListener("click", () => {
      if (!requireGeminiReady()) return;
      box.hidden = !box.hidden;
      if (!box.hidden && topicInput) {
        topicInput.focus();
      }
    });

    if (closeBtn) {
      closeBtn.addEventListener("click", () => {
        box.hidden = true;
      });
    }

    runBtn.addEventListener("click", async () => {
      const topic = topicInput ? topicInput.value.trim() : "";
      const count = countSelect ? Number(countSelect.value) : 5;
      runBtn.disabled = true;
      const prevText = runBtn.textContent;
      runBtn.textContent = "⏳ Генерую...";
      if (statusEl) statusEl.textContent = "ШІ підбирає колокації та приклади C1...";

      try {
        const cards = await generateAiCardsForVault(topic, count);
        if (!cards) return;
        const modId = getActiveModuleId();
        const res = await apiPost("/api/srs/import", {
          cards,
          default_module: modId,
        });
        if (res && res.error) {
          throw new Error(res.error);
        }
        state = res;
        mergeAiGeneratedContent();
        if (typeof renderAll === "function") renderAll();
        const added = (res.import_summary && res.import_summary.added) || cards.length;
        showToast(`✨ Додано ${added} нових C1-карток у картотеку!`, "green");
        if (topicInput) topicInput.value = "";
        if (statusEl) {
          statusEl.textContent = `Готово! Додано ${added} карток. Можеш ввести ще тему або закрити панель.`;
        }
      } catch (err) {
        const msg =
          typeof window.friendlyGeminiError === "function"
            ? window.friendlyGeminiError(err)
            : String((err && err.message) || err);
        showToast(msg, "gold");
        if (statusEl) statusEl.textContent = `⚠️ ${msg}`;
      } finally {
        runBtn.disabled = false;
        runBtn.textContent = prevText;
      }
    });
  }

  async function generateAiListeningTrack(topic) {
    if (!requireGeminiReady()) return null;
    const modId = getActiveModuleId();
    const isDtb = modId === "dtb_c1_beruf";
    const cleanTopic =
      String(topic || "").trim() ||
      (isDtb ? "Teammeeting / Projekt-Update im Unternehmen" : "Wissenschaftlicher Podcast / Gesellschaft");

    const prompt = `Створи одне аудіо-завдання (Hören C1, ${isDtb ? "DTB C1 Beruf" : "Goethe C1"}) на тему: "${cleanTopic}".
Поверни JSON-об'єкт такого точного формату:
{
  "module": "${isDtb ? "dtb_c1_beruf" : "goethe_c1"}",
  "level": "C1",
  "format_label": "${isDtb ? "DTB C1 · Sprachnachricht / Vortrag" : "Goethe C1 · Radiobeitrag"}",
  "title": "Коротка назва німецькою",
  "speaker_hint": "Короткий опис мовця українською (напр. Подкаст про інновації)",
  "script": "Живий природний усний текст/повідомлення німецькою рівня C1 (130-180 слів, без сценічних ремарок).",
  "key_phrases": [
    {
      "word": "корисна фраза або колокація з тексту",
      "translation_uk": "переклад українською",
      "note": "коротка підказка"
    }
  ],
  "questions": [
    {
      "question": "Питання німецькою на розуміння почутого?",
      "options": ["Варіант А", "Варіант Б", "Варіант В"],
      "correct_index": 0,
      "explanation_uk": "Коротке пояснення українською."
    }
  ]
}
Створи 3 key_phrases та 3 questions.`;

    const raw = await window.askGeminiJson(prompt, { temperature: 0.7, maxOutputTokens: 2600 });
    if (!raw || !raw.title || !raw.script || !Array.isArray(raw.questions)) {
      throw new Error("Не вдалося згенерувати аудіо-трек. Спробуй ще раз.");
    }
    const item = {
      id: `ht-ai-${Date.now()}`,
      module: raw.module || (isDtb ? "dtb_c1_beruf" : "goethe_c1"),
      level: raw.level || "C1",
      format_label: raw.format_label || "Hören C1",
      title: `✨ ${raw.title}`,
      speaker_hint: raw.speaker_hint || "Згенероване ШІ аудіо-завдання",
      script: String(raw.script),
      key_phrases: Array.isArray(raw.key_phrases) ? raw.key_phrases : [],
      questions: raw.questions,
      ai_generated: true,
    };
    saveStoredItem(KEYS.listening, item);
    mergeAiGeneratedContent();
    return item;
  }

  async function generateAiSpeakingTask(topic) {
    if (!requireGeminiReady()) return null;
    const modId = getActiveModuleId();
    const isDtb = modId === "dtb_c1_beruf";
    const targetMod = isDtb ? "dtb_c1_beruf" : "goethe_c1";
    const cleanTopic =
      String(topic || "").trim() ||
      (isDtb ? "Mitarbeitergespräch / Prozessoptimierung" : "Gesellschaftliche Debatte (C1)");

    const prompt = `Створи нову екзаменаційну тему для усної частини Sprechen C1 (${isDtb ? "DTB C1 Beruf" : "Goethe C1"}) на тему: "${cleanTopic}".
Поверни JSON-об'єкт такого точного формату:
{
  "part_label": "${isDtb ? "Sprechen · Präsentation & Gespräch" : "Sprechen Teil 1 · Vortrag"}",
  "duration_min": 4,
  "title": "Тема німецькою",
  "situation": "Детальний опис ситуації/завдання німецькою (2-3 речення).",
  "points": [
    "Перший пункт плану (Leitpunkt) німецькою",
    "Другий пункт плану німецькою",
    "Третій пункт плану німецькою",
    "Четвертий пункт плану німецькою"
  ],
  "redemittel": [
    "Готовий вираз C1 для вступу або аргументації...",
    "Другий вираз C1...",
    "Третій вираз C1..."
  ]
}`;

    const raw = await window.askGeminiJson(prompt, { temperature: 0.7, maxOutputTokens: 2000 });
    if (!raw || !raw.title || !raw.situation) {
      throw new Error("Не вдалося згенерувати тему Sprechen. Спробуй ще раз.");
    }
    const item = {
      id: `sp-ai-${Date.now()}`,
      target_module: targetMod,
      prompt_mode: "sprechen",
      part_label: raw.part_label || "Sprechen C1",
      duration_min: Number(raw.duration_min) || 4,
      title: `✨ ${raw.title}`,
      situation: String(raw.situation),
      points: Array.isArray(raw.points) ? raw.points : [],
      redemittel: Array.isArray(raw.redemittel) ? raw.redemittel : [],
      ai_generated: true,
    };
    saveStoredItem(KEYS.speaking, item);
    mergeAiGeneratedContent();
    return item;
  }

  const AI_LT_HISTORY_KEY = "c1_ai_lt_history";
  const AI_LT_CONTEXTS = [
    "Arbeitswelt, Teamführung und Meetings",
    "Digitalisierung, KI und Medienkompetenz",
    "Umwelt, Energie und Nachhaltigkeit",
    "Gesellschaft, Bildung und soziale Debatten",
    "Wirtschaft, Kundenservice und Verhandlungen",
    "Wissenschaft, Forschung und Alltagskommunikation",
  ];

  function loadAiLevelHistory() {
    try {
      const raw = localStorage.getItem(AI_LT_HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveAiLevelHistory(prompts) {
    try {
      const merged = [...prompts, ...loadAiLevelHistory()].slice(0, 42);
      localStorage.setItem(AI_LT_HISTORY_KEY, JSON.stringify(merged));
    } catch {
      // Ignore storage quota issues
    }
  }

  async function generateAiLevelTest() {
    if (!requireGeminiReady()) return null;

    const modId = getActiveModuleId();
    const isDtb = modId === "dtb_c1_beruf";
    const contextHint =
      AI_LT_CONTEXTS[Math.floor(Math.random() * AI_LT_CONTEXTS.length)];
    const recentPrompts = loadAiLevelHistory().slice(0, 14);
    const avoidBlock = recentPrompts.length
      ? `\nНЕ повторюй і не перефразовуй ці попередні речення:\n- ${recentPrompts.join("\n- ")}`
      : "";

    const prompt = `Створи унікальний діагностичний тест із німецької мови (14 питань) за зростанням складності (B1 → B2 → B2+ → C1).
Тематичний фокус для свіжих контекстів: ${contextHint}${isDtb ? " (з акцентом на ділову німецьку DTB C1 Beruf)" : ""}.
Точний розподіл 14 питань:
- 3 питання рівня "B1" (weight: 1): базова граматика, сполучники, керування дієслів, ввічливі прохання.
- 3 питання рівня "B2" (weight: 2): складні підрядні речення, Passiv, Konjunktiv II, діловий стиль.
- 2 питання рівня "B2+" (weight: 2): перехідні конструкції, партиципи, точні конектори.
- 6 питань рівня "C1" (weight: 3): Nomen-Verb-Verbindungen, двоелементні або рідкісні конектори, суб'єктивна модальність, номіналізація, стиль C1.${avoidBlock}

Поверни JSON-об'єкт такого точного формату:
{
  "questions": [
    {
      "cefr": "B1 | B2 | B2+ | C1",
      "weight": 1,
      "topic": "Граматика | Конектори | Nomen-Verb-Verbindungen | Діловий стиль",
      "recommended_skill": "core_grammar | core_konnektoren | core_nvv | dtb_lesen_schreiben | dtb_stellungnahme | goethe_forum",
      "question": "Коротке формулювання завдання українською",
      "prompt_de": "Німецьке речення з одним пропуском ___.",
      "options": ["варіант 1", "варіант 2", "варіант 3", "варіант 4"],
      "correct_index": 0,
      "explanation": "Коротке й зрозуміле пояснення українською (1-2 речення), чому саме цей варіант правильний."
    }
  ]
}
Важливо:
- У кожному питанні має бути рівно 4 різні варіанти в options, лише один правильний (correct_index від 0 до 3), а prompt_de обов'язково містить ___.
- ЖОДНИХ спойлерів у полі question: не вказуй артиклі (der/die/das), рід, відмінок, закінчення чи підказки в дужках, які видають правильний варіант. Формулюй question нейтрально (наприклад: «Обери правильний варіант для пропуску:»).
- Правильний варіант має бути єдиним природним і граматично бездоганним у сучасній німецькій мові (без штучних номіналізацій, коли є усталений іменник), а решта 3 варіанти — однозначно помилковими в цьому контексті.
- У поясненнях українською правильно називай частини мови (der/die/das — це означений артикль, а не займенник).
- Суворо перевіряй німецьку граматику (Duden): підстав options[correct_index] у prompt_de і перевір керування дієслів, рід та відмінок (наприклад, після конкретного іменника не вживається wo(r)- — треба прийменник + відносний займенник: "das Projekt, an dem...", а не "worauf"). Переконайся, що explanation відповідає саме options[correct_index].`;

    const raw = await window.askGeminiJson(prompt, {
      temperature: 0.85,
      maxOutputTokens: 6144,
    });
    const list = Array.isArray(raw && raw.questions)
      ? raw.questions
      : Array.isArray(raw)
        ? raw
        : [];

    const weightMap = { B1: 1, B2: 2, "B2+": 2, C1: 3 };
    const tierOrder = { B1: 0, B2: 1, "B2+": 2, C1: 3 };
    const stamp = Date.now();

    const valid = list
      .filter(
        (q) =>
          q &&
          q.prompt_de &&
          Array.isArray(q.options) &&
          q.options.length === 4 &&
          Number.isInteger(Number(q.correct_index)) &&
          Number(q.correct_index) >= 0 &&
          Number(q.correct_index) <= 3
      )
      .slice(0, 14)
      .map((q, idx) => {
        const cefr = weightMap[q.cefr] ? q.cefr : "B2";
        return {
          id: `ai-lt-${stamp}-${idx + 1}`,
          cefr,
          weight: Number(q.weight) || weightMap[cefr] || 2,
          topic: String(q.topic || "Граматика"),
          recommended_skill: String(q.recommended_skill || "core_grammar"),
          question: String(q.question || "Обери правильний варіант:"),
          prompt_de: String(q.prompt_de),
          options: q.options.map((opt) => String(opt)),
          correct_index: Number(q.correct_index),
          explanation: String(q.explanation || ""),
          ai_generated: true,
        };
      });

    if (valid.length < 8) {
      throw new Error("ШІ повернув замало валідних питань. Спробуй ще раз.");
    }

    valid.sort((a, b) => (tierOrder[a.cefr] ?? 1) - (tierOrder[b.cefr] ?? 1));
    saveAiLevelHistory(valid.map((q) => q.prompt_de));
    return valid;
  }

  async function generateAiQuest(topic) {
    if (!requireGeminiReady()) return null;
    const modId = getActiveModuleId();
    const cleanTopic = String(topic || "").trim();
    const topicHint = cleanTopic
      ? `Тема квесту: «${cleanTopic}».`
      : "Обери цікаву життєву або професійну ситуацію в Німеччині рівня C1 (наприклад: складні переговори з банком, суперечка в офісі, співбесіда, захист проєкту, розмова з лікарем/страховою).";

    const prompt = `Ти методист німецької мови рівня C1. Створи інтерактивний сюжетний діалог-квест (4 сцени) для україномовної студентки (перехід B2 -> C1).
${topicHint}

Поверни ЛИШЕ валідний JSON-об'єкт такої структури:
{
  "title": "Коротка назва українською (до 5 слів)",
  "subtitle": "Короткий опис мети квесту українською",
  "emoji": "один доречний емодзі",
  "scenes": [
    {
      "id": "s1",
      "speaker": "Ім'я та роль німецькою, напр. Frau Weber (Teamleiterin)",
      "npc_text": "Репліка співрозмовника природною німецькою (1-2 речення)",
      "npc_uk": "Короткий переклад репліки українською",
      "options": [
        {
          "id": "a",
          "text": "Відповідь гравця німецькою",
          "register": "C1",
          "trust_delta": 20,
          "npc_reaction": "Жива реакція співрозмовника німецькою",
          "feedback_uk": "Коротке пояснення українською, чому цей варіант вдалий або ні",
          "c1_phrase": "Ключова фраза/колокація C1 німецькою",
          "c1_translation_uk": "Переклад українською",
          "c1_example": "Приклад речення з цією фразою німецькою"
        },
        {
          "id": "b",
          "text": "Простіша, але коректна відповідь рівня B2",
          "register": "B2",
          "trust_delta": 5,
          "npc_reaction": "...",
          "feedback_uk": "...",
          "c1_phrase": "...",
          "c1_translation_uk": "...",
          "c1_example": "..."
        },
        {
          "id": "c",
          "text": "Занадто різка, розмовна або невдала відповідь",
          "register": "Fauxpas",
          "trust_delta": -15,
          "npc_reaction": "...",
          "feedback_uk": "...",
          "c1_phrase": "...",
          "c1_translation_uk": "...",
          "c1_example": "..."
        }
      ]
    }
  ]
}

ВАЖЛИВО:
- Перемішуй порядок варіантів (C1 не має завжди бути першим!).
- Рівно 4 сцени, у кожній рівно 3 варіанти (один C1 з +20, один B2 з +5, один Fauxpas з -15).
- Усі поля заповнені, німецька мова жива та природна.`;

    const data = await window.askGeminiJson(prompt, {
      maxOutputTokens: 8192,
      temperature: 0.7,
    });
    if (!data || !data.title || !Array.isArray(data.scenes) || data.scenes.length < 3) {
      throw new Error("ШІ повернув неповний сценарій квесту. Спробуй ще раз.");
    }

    const quest = {
      id: `ai-quest-${Date.now()}`,
      module: modId,
      level: "C1",
      title: String(data.title).trim(),
      subtitle: String(data.subtitle || "Згенерований ШІ-сценарій C1").trim(),
      emoji: String(data.emoji || "🎭").trim(),
      start_trust: 50,
      ai_generated: true,
      scenes: data.scenes.slice(0, 5).map((sc, sIdx) => ({
        id: String(sc.id || `s${sIdx + 1}`),
        speaker: String(sc.speaker || "Gesprächspartner/in"),
        npc_text: String(sc.npc_text || ""),
        npc_uk: String(sc.npc_uk || ""),
        options: (Array.isArray(sc.options) ? sc.options : []).slice(0, 3).map((opt, oIdx) => ({
          id: String(opt.id || ["a", "b", "c"][oIdx] || "a"),
          text: String(opt.text || ""),
          register: ["C1", "B2", "Fauxpas"].includes(opt.register) ? opt.register : "B2",
          trust_delta: Number.isFinite(Number(opt.trust_delta)) ? Number(opt.trust_delta) : 5,
          npc_reaction: String(opt.npc_reaction || ""),
          feedback_uk: String(opt.feedback_uk || ""),
          c1_phrase: String(opt.c1_phrase || ""),
          c1_translation_uk: String(opt.c1_translation_uk || ""),
          c1_example: String(opt.c1_example || ""),
        })),
      })),
    };

    saveStoredItem(KEYS.quests, quest, 10);
    mergeAiGeneratedContent();
    return quest;
  }

  async function generateAiUmformungItems(category = "nominalisierung") {
    if (!requireGeminiReady()) return [];
    const catLabels = {
      nominalisierung: "Nominalisierung ↔ Verbalisierung (Obwohl/Weil/Wenn/Nachdem ↔ Trotz/Aufgrund/Bei/Nach + Genitiv/Dativ)",
      partizipial: "Partizipialattribute ↔ Relativsätze (Partizip I, Partizip II, Gerundiv zu + Partizip I)",
      passiversatz: "Passiversatzformen (sich lassen + Infinitiv, sein + zu + Infinitiv, Adjektive auf -bar)",
    };
    const catDesc = catLabels[category] || catLabels.nominalisierung;
    const prompt = `Створи 3 свіжі, бездоганні за Duden вправи на перетворення B2 → C1 (Umformung) у категорії: ${catDesc}.
Поверни ТІЛЬКИ валідний JSON-масив з 3 об'єктів:
[
  {
    "direction_uk": "Конкретна інструкція українською (яку конструкцію/іменник використати)",
    "source_b2": "Вихідне німецьке речення рівня B2.",
    "template_before": "початок речення перед пропуском (може бути порожнім рядком)",
    "template_after": "продовження речення після пропуску з пробілом на початку або розділовим знаком",
    "answer": "точна C1-конструкція, яку треба вставити",
    "accepted": ["точна C1-конструкція", "альтернативний коректний варіант якщо існує"],
    "hint_uk": "коротка граматична підказка українською",
    "explanation_uk": "пояснення правила українською (1-2 речення)",
    "card_translation_uk": "природний переклад готового C1-речення українською"
  }
]
ВАЖЛИВО: template_before + answer + template_after має утворювати граматично бездоганне німецьке речення C1.`;

    const raw = await window.askGeminiJson(prompt, {
      temperature: 0.65,
      maxOutputTokens: 2800,
    });
    const list = Array.isArray(raw) ? raw : [];
    const ts = Date.now();
    const created = [];
    list.slice(0, 3).forEach((it, idx) => {
      if (!it || !it.source_b2 || !it.answer) return;
      const item = {
        id: `ai-umf-${ts}-${idx + 1}`,
        category: ["nominalisierung", "partizipial", "passiversatz"].includes(category)
          ? category
          : "nominalisierung",
        direction_uk: String(it.direction_uk || "Перефразуй на рівень C1").trim(),
        source_b2: String(it.source_b2).trim(),
        template_before: String(it.template_before || ""),
        template_after: String(it.template_after || ""),
        answer: String(it.answer).trim(),
        accepted: Array.isArray(it.accepted) && it.accepted.length
          ? it.accepted.map((a) => String(a).trim()).filter(Boolean)
          : [String(it.answer).trim()],
        hint_uk: String(it.hint_uk || "").trim(),
        explanation_uk: String(it.explanation_uk || "").trim(),
        card_translation_uk: String(it.card_translation_uk || "").trim(),
        ai_generated: true,
      };
      saveStoredItem(KEYS.umformung, item, 12);
      created.push(item);
    });
    mergeAiGeneratedContent();
    return created;
  }

  window.mergeAiGeneratedContent = mergeAiGeneratedContent;
  window.exportAiGeneratedContent = exportAiGeneratedContent;
  window.importAiGeneratedContent = importAiGeneratedContent;
  window.generateAiReadingText = generateAiReadingText;
  window.generateAiExamReading = generateAiExamReading;
  window.generateAiSprachbausteine = generateAiSprachbausteine;
  window.generateAiListeningTrack = generateAiListeningTrack;
  window.generateAiSpeakingTask = generateAiSpeakingTask;
  window.generateAiLevelTest = generateAiLevelTest;
  window.generateAiQuest = generateAiQuest;
  window.generateAiUmformungItems = generateAiUmformungItems;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initVaultAiCardGenerator);
  } else {
    initVaultAiCardGenerator();
  }
})();
