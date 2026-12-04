/* AI Content Generators for SRS Cards, Reading (i+1), Leseverstehen C1, and Sprachbausteine C1 */

(function () {
  const KEYS = {
    reading: "c1_ai_gen_reading",
    examReading: "c1_ai_gen_exam_reading",
    sprachbausteine: "c1_ai_gen_sprachbausteine",
    listening: "c1_ai_gen_listening",
    speaking: "c1_ai_gen_speaking",
  };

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

  window.mergeAiGeneratedContent = mergeAiGeneratedContent;
  window.generateAiReadingText = generateAiReadingText;
  window.generateAiExamReading = generateAiExamReading;
  window.generateAiSprachbausteine = generateAiSprachbausteine;
  window.generateAiListeningTrack = generateAiListeningTrack;
  window.generateAiSpeakingTask = generateAiSpeakingTask;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initVaultAiCardGenerator);
  } else {
    initVaultAiCardGenerator();
  }
})();
