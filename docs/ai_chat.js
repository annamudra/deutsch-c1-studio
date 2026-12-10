/* Live Gemini AI C1 Tutor Chat (client-side via user's free Google AI Studio key) */

(function () {
  const STORAGE_KEY = "c1_gemini_api_key";
  const MODEL_STORAGE_KEY = "c1_gemini_model";
  const HISTORY_STORAGE_KEY = "c1_ai_chat_history";
  const MODE_STORAGE_KEY = "c1_ai_chat_mode";
  const AUTO_SPEAK_KEY = "c1_ai_auto_speak";
  const MAX_HISTORY = 30;
  const DEFAULT_MODEL = "gemini-3.5-flash";
  const MODEL_MIGRATED_KEY = "c1_gemini_model_migrated_flash_v1";
  const DEPRECATED_MODELS = new Set([
    "gemini-2.5-flash",
    "gemini-2.0-flash",
    "gemini-2.5-pro",
  ]);

  const MODE_CONFIG = {
    dialog: {
      label: "💬 Розмова",
      placeholder: "Напиши щось німецькою (або привітайся: Hallo!)...",
      welcome:
        "Привіт! Я твій C1-тренер. Пиши мені німецькою на будь-яку тему — я відповім природною німецькою рівня C1 і м'яко підкажу, як зробити твої фрази ще вишуканішими (B2 → C1).",
    },
    sprechen: {
      label: "🎙️ Sprechen",
      placeholder: "Введи тему або скажи «Почнемо» для тренування усного іспиту...",
      welcome:
        "Готуємось до усного екзамену! Напиши «Почнемо» або обери тему — я буду твоїм екзаменатором, ставитиму уточнювальні запитання й допоможу відшліфувати аргументацію на C1.",
    },
    explain: {
      label: "📚 Пояснення",
      placeholder: "Запитай про слово, граматику чи різницю між виразами...",
      welcome:
        "Запитай про будь-яке німецьке слово, конструкцію (наприклад, Nomen-Verb-Verbindungen або Konjunktiv II) чи різницю між синонімами — поясню просто українською з прикладами C1.",
    },
    schreiben: {
      label: "✍️ Перевірка тексту",
      placeholder: "Встав сюди свій німецький текст або абзац для перевірки...",
      welcome:
        "Встав свій текст або есей (Forumbeitrag / Stellungnahme). Я оціню його за 4 критеріями C1, виправлю помилки та покажу конкретні покращення B2 → C1.",
    },
  };

  let chatHistory = loadHistory();
  let currentMode = localStorage.getItem(MODE_STORAGE_KEY) || "dialog";
  if (!MODE_CONFIG[currentMode]) currentMode = "dialog";
  let isSending = false;
  let isExpanded = false;
  let initialized = false;
  let autoSpeak = localStorage.getItem(AUTO_SPEAK_KEY) === "1";
  let recognition = null;
  let isRecordingVoice = false;

  function getApiKey() {
    return (localStorage.getItem(STORAGE_KEY) || "").trim();
  }

  function saveApiKey(key) {
    const clean = String(key || "").trim();
    if (clean) {
      localStorage.setItem(STORAGE_KEY, clean);
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }

  function getModel() {
    const saved = localStorage.getItem(MODEL_STORAGE_KEY);
    if (!saved || DEPRECATED_MODELS.has(saved)) {
      if (saved) localStorage.setItem(MODEL_STORAGE_KEY, DEFAULT_MODEL);
      return DEFAULT_MODEL;
    }
    if (saved === "gemini-3.5-flash-lite" && !localStorage.getItem(MODEL_MIGRATED_KEY)) {
      localStorage.setItem(MODEL_STORAGE_KEY, DEFAULT_MODEL);
      localStorage.setItem(MODEL_MIGRATED_KEY, "1");
      return DEFAULT_MODEL;
    }
    return saved;
  }

  function saveModel(model) {
    localStorage.setItem(MODEL_STORAGE_KEY, model || DEFAULT_MODEL);
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.slice(-MAX_HISTORY) : [];
    } catch {
      return [];
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(
        HISTORY_STORAGE_KEY,
        JSON.stringify(chatHistory.slice(-MAX_HISTORY))
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  function getModuleTitle() {
    try {
      const mod = typeof activeModule === "function" ? activeModule() : null;
      return (mod && mod.title) || "Goethe C1 / DTB C1 Beruf";
    } catch {
      return "Goethe C1";
    }
  }

  function buildSystemPrompt(mode) {
    const examName = getModuleTitle();
    const base =
      `Ти — персональний тренер із німецької мови рівня C1 (допомагаєш українській студентці перейти з B2 Beruf на ${examName}). ` +
      `Відповідай структуровано, доброзичливо й по суті. Надавай перевагу живим колокаціям, Nomen-Verb-Verbindungen та конекторам рівня C1.`;

    if (mode === "dialog") {
      return (
        `${base} Режим: вільний діалог німецькою. ` +
        `Відповідай природною німецькою рівня C1 (2–4 речення + одне зустрічне запитання для підтримки розмови). ` +
        `Якщо в репліці користувачки є помилки або формулювання рівня B1/B2, наприкінці додай короткий блок українською «💡 B2 → C1:» з 1–2 кращими варіантами.`
      );
    }
    if (mode === "sprechen") {
      return (
        `${base} Режим: екзаменатор усної частини Sprechen (${examName}). ` +
        `Спілкуйся німецькою як доброзичливий екзаменатор: якщо користувачка тільки починає, запропонуй актуальну тему іспиту й попроси висловити позицію. ` +
        `Після її відповіді дай коротку реакцію німецькою + наступне уточнююче запитання (Rückfrage), а в кінці коротко підкажи 1–2 C1-Redemittel.`
      );
    }
    if (mode === "explain") {
      return (
        `${base} Режим: пояснення граматики, лексики та нюансів уживання. ` +
        `Пояснюй простою українською мовою без зайвого академічного жаргону. Завжди наводь 2–3 живі приклади речень німецькою рівня C1 із коротким перекладом.`
      );
    }
    return (
      `${base} Режим: перевірка письмового тексту (Schreiben ${examName}). ` +
      `Оціни текст українською за 4 критеріями C1 (1–5 балів за кожен): 1) Виконання завдання, 2) Зв'язність тексту, 3) Словниковий запас і регістр, 4) Граматична точність. ` +
      `Потім перелічи головні виправлення та запропонуй 2–3 готові C1-покращення у форматі «Було (B2) → Краще (C1)».`
    );
  }

  function formatAiText(raw) {
    let html = escapeHtml(raw || "");
    html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
    html = html.replace(/\n/g, "<br />");
    return html;
  }

  function cleanTextForSpeech(raw) {
    return String(raw || "")
      .replace(/[*_`#>]/g, "")
      .replace(/💡\s*B2\s*→\s*C1:[\s\S]*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  async function requestGemini(payload) {
    const apiKey = getApiKey();
    if (!apiKey) {
      throw new Error("NO_KEY");
    }

    const model = getModel();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = (data && data.error && data.error.message) || `HTTP ${res.status}`;
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        throw new Error(`AUTH_ERROR:${msg}`);
      }
      if (res.status === 429) {
        throw new Error("RATE_LIMIT");
      }
      throw new Error(msg);
    }

    const candidate = data && data.candidates && data.candidates[0];
    const parts = candidate && candidate.content && candidate.content.parts;
    const text = Array.isArray(parts)
      ? parts.map((p) => p.text || "").join("").trim()
      : "";

    if (!text) {
      throw new Error("Модель повернула порожню відповідь. Спробуй ще раз.");
    }
    return text;
  }

  function friendlyGeminiError(err) {
    const msg = String((err && err.message) || err || "");
    if (msg === "NO_KEY") {
      return "Не вказано API-ключ Gemini. Натисни «🤖 ШІ-тренер» → ⚙️ та встав свій безкоштовний ключ.";
    }
    if (msg.startsWith("AUTH_ERROR:")) {
      return "Ключ Gemini не підійшов або заблокований. Перевір ключ у налаштуваннях ⚙️ ШІ-тренера.";
    }
    if (msg === "RATE_LIMIT") {
      return "Перевищено ліміт безкоштовних запитів. Зачекай 15–20 секунд і спробуй ще раз.";
    }
    if (msg.includes("Failed to fetch")) {
      return "Немає інтернет-з'єднання або браузер заблокував запит.";
    }
    return `Помилка Gemini: ${msg}`;
  }

  async function callGeminiApi(history, mode) {
    const contents = history.slice(-16).map((msg) => ({
      role: msg.role === "assistant" ? "model" : "user",
      parts: [{ text: msg.text }],
    }));

    return requestGemini({
      systemInstruction: {
        parts: [{ text: buildSystemPrompt(mode) }],
      },
      contents,
      generationConfig: {
        temperature: mode === "schreiben" ? 0.4 : 0.7,
        maxOutputTokens: 1200,
      },
    });
  }

  function parseJsonSafely(text) {
    const cleaned = String(text || "")
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();

    const tryParse = (candidate) => {
      try {
        return JSON.parse(candidate);
      } catch {
        const noTrailingCommas = candidate.replace(/,\s*([\]}])/g, "$1");
        try {
          return JSON.parse(noTrailingCommas);
        } catch {
          return null;
        }
      }
    };

    const direct = tryParse(cleaned);
    if (direct !== null) return direct;

    const match = cleaned.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
    if (match) {
      const extracted = tryParse(match[1]);
      if (extracted !== null) return extracted;
    }

    // Fallback: recover truncated JSON array (e.g., if maxOutputTokens cut off the last item)
    const qMatch = cleaned.match(/"questions"\s*:\s*\[/);
    const arrStart = qMatch ? qMatch.index + qMatch[0].length - 1 : cleaned.indexOf("[");
    if (arrStart >= 0) {
      let depth = 0;
      let inStr = false;
      let escaped = false;
      let lastItemEnd = -1;
      for (let i = arrStart + 1; i < cleaned.length; i += 1) {
        const ch = cleaned[i];
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === "\\") {
          escaped = true;
          continue;
        }
        if (ch === '"') {
          inStr = !inStr;
          continue;
        }
        if (inStr) continue;
        if (ch === "{") depth += 1;
        else if (ch === "}") {
          depth -= 1;
          if (depth === 0) lastItemEnd = i;
        }
      }
      if (lastItemEnd > arrStart) {
        const prefix = cleaned.slice(arrStart, lastItemEnd + 1);
        const recovered = qMatch
          ? tryParse(`{"questions":${prefix}]}`)
          : tryParse(`${prefix}]`);
        if (recovered !== null) return recovered;
      }
    }

    throw new Error("ШІ повернув пошкоджений JSON (відповідь обірвалася). Спробуй ще раз.");
  }

  async function askGeminiJson(prompt, options = {}) {
    const payload = {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: options.temperature ?? 0.65,
        maxOutputTokens: options.maxOutputTokens ?? 4096,
        responseMimeType: "application/json",
      },
    };
    if (options.systemInstruction) {
      payload.systemInstruction = { parts: [{ text: options.systemInstruction }] };
    }

    const raw = await requestGemini(payload);
    return parseJsonSafely(raw);
  }

  function updateKeyStatusUI() {
    const hasKey = Boolean(getApiKey());
    const statusBadge = document.getElementById("aiKeyStatusBadge");
    const setupBanner = document.getElementById("aiSetupBanner");
    const settingsBox = document.getElementById("aiSettingsPanel");
    const keyInput = document.getElementById("aiApiKeyInput");
    const modelSelect = document.getElementById("aiModelSelect");

    if (statusBadge) {
      statusBadge.textContent = hasKey ? "🔑 Ключ активний" : "⚙️ Потрібен ключ";
      statusBadge.className = `ai-key-pill ${hasKey ? "ok" : "warn"}`;
    }
    if (setupBanner) {
      setupBanner.hidden = hasKey;
    }
    if (keyInput && document.activeElement !== keyInput) {
      keyInput.value = getApiKey();
    }
    if (modelSelect) {
      modelSelect.value = getModel();
    }
    if (settingsBox && !hasKey && settingsBox.dataset.userToggled !== "1") {
      settingsBox.hidden = false;
    }
  }

  function renderModePills() {
    document.querySelectorAll("[data-ai-mode]").forEach((btn) => {
      const active = btn.dataset.aiMode === currentMode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });

    const input = document.getElementById("aiChatInput");
    if (input) {
      input.placeholder = MODE_CONFIG[currentMode].placeholder;
    }
  }

  function renderMessages() {
    const box = document.getElementById("aiChatMessages");
    if (!box) return;

    const welcomeHtml = `
      <div class="ai-msg assistant welcome">
        <div class="ai-msg-avatar">🤖</div>
        <div class="ai-msg-body">
          <div class="ai-msg-text">${formatAiText(MODE_CONFIG[currentMode].welcome)}</div>
        </div>
      </div>
    `;

    const msgsHtml = chatHistory
      .map((msg, idx) => {
        if (msg.role === "user") {
          return `
            <div class="ai-msg user">
              <div class="ai-msg-body">
                <div class="ai-msg-text">${formatAiText(msg.text)}</div>
              </div>
            </div>
          `;
        }
        const speechText = escapeHtml(cleanTextForSpeech(msg.text));
        return `
          <div class="ai-msg assistant" data-msg-idx="${idx}">
            <div class="ai-msg-avatar">🤖</div>
            <div class="ai-msg-body">
              <div class="ai-msg-text">${formatAiText(msg.text)}</div>
              <div class="ai-msg-actions">
                <button type="button" class="ai-mini-btn" data-speak="${speechText}" title="Прослухати німецькою">🔊 Озвучити</button>
                <button type="button" class="ai-mini-btn" data-ai-copy="${idx}" title="Скопіювати відповідь">📋 Копіювати</button>
                <button type="button" class="ai-mini-btn" data-ai-save-vocab="${idx}" title="Зберегти слово (можна попередньо виділити мишкою)">➕ У словничок</button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    const typingHtml = isSending
      ? `
        <div class="ai-msg assistant typing">
          <div class="ai-msg-avatar">🤖</div>
          <div class="ai-msg-body">
            <div class="ai-typing-dots"><span></span><span></span><span></span></div>
          </div>
        </div>
      `
      : "";

    box.innerHTML = welcomeHtml + msgsHtml + typingHtml;
    box.scrollTop = box.scrollHeight;
  }

  async function handleSend() {
    if (isSending) return;
    const input = document.getElementById("aiChatInput");
    const sendBtn = document.getElementById("aiChatSendBtn");
    if (!input) return;

    const text = input.value.trim();
    if (!text) return;

    if (!getApiKey()) {
      const settingsBox = document.getElementById("aiSettingsPanel");
      if (settingsBox) settingsBox.hidden = false;
      showToast("Спочатку встав безкоштовний ключ Gemini у налаштуваннях ⚙️", "gold");
      return;
    }

    chatHistory.push({ role: "user", text });
    saveHistory();
    input.value = "";
    input.style.height = "auto";

    isSending = true;
    if (sendBtn) sendBtn.disabled = true;
    renderMessages();

    try {
      const reply = await callGeminiApi(chatHistory, currentMode);
      chatHistory.push({ role: "assistant", text: reply });
      saveHistory();
      if (
        autoSpeak &&
        (currentMode === "dialog" || currentMode === "sprechen") &&
        typeof window.speakGerman === "function"
      ) {
        const spoken = cleanTextForSpeech(reply);
        if (spoken) window.speakGerman(spoken);
      }
    } catch (err) {
      chatHistory.push({ role: "assistant", text: `⚠️ ${friendlyGeminiError(err)}` });
      saveHistory();
    } finally {
      isSending = false;
      if (sendBtn) sendBtn.disabled = false;
      renderMessages();
      input.focus();
    }
  }

  function openAiChat(mode) {
    const drawer = document.getElementById("aiChatDrawer");
    if (!drawer) return;
    if (mode && MODE_CONFIG[mode]) {
      currentMode = mode;
      localStorage.setItem(MODE_STORAGE_KEY, currentMode);
      renderModePills();
    }
    drawer.hidden = false;
    document.body.classList.add("ai-chat-open");
    updateKeyStatusUI();
    renderMessages();
    const input = document.getElementById("aiChatInput");
    if (input && window.innerWidth > 768) setTimeout(() => input.focus(), 60);
  }

  function openAiChatWithPrompt(mode, promptText) {
    openAiChat(mode);
    const input = document.getElementById("aiChatInput");
    if (!input) return;
    input.value = String(promptText || "").trim();
    if (getApiKey() && input.value) {
      handleSend();
    }
  }

  function updateAutoSpeakUI() {
    const btn = document.getElementById("aiAutoSpeakBtn");
    if (btn) {
      btn.textContent = autoSpeak ? "🔊" : "🔇";
      btn.classList.toggle("active", autoSpeak);
      btn.title = autoSpeak
        ? "Автоозвучка увімкнена (натисни, щоб вимкнути)"
        : "Автоозвучка вимкнена (натисни, щоб увімкнути для діалогу та Sprechen)";
    }
    const mobileBtn = document.getElementById("aiMobileAutoSpeakBtn");
    if (mobileBtn) {
      mobileBtn.textContent = autoSpeak ? "🔊 Озвучка: увімк." : "🔇 Озвучка: вимк.";
      mobileBtn.classList.toggle("active", autoSpeak);
    }
  }

  function stopVoiceInput() {
    if (recognition && isRecordingVoice) {
      try {
        recognition.stop();
      } catch {
        // ignore
      }
    }
    isRecordingVoice = false;
    const voiceBtn = document.getElementById("aiVoiceBtn");
    if (voiceBtn) {
      voiceBtn.classList.remove("recording");
      voiceBtn.textContent = "🎤";
    }
  }

  function toggleVoiceInput() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast(
        "Твій браузер не підтримує розпізнавання голосу. Спробуй Chrome або Safari.",
        "gold"
      );
      return;
    }

    if (isRecordingVoice) {
      stopVoiceInput();
      return;
    }

    if (typeof window.stopGermanSpeech === "function") {
      window.stopGermanSpeech();
    }

    const input = document.getElementById("aiChatInput");
    const voiceBtn = document.getElementById("aiVoiceBtn");
    const baseText = input ? input.value.trim() : "";

    recognition = new SpeechRec();
    recognition.lang = "de-DE";
    recognition.interimResults = true;
    recognition.continuous = false;

    recognition.onstart = () => {
      isRecordingVoice = true;
      if (voiceBtn) {
        voiceBtn.classList.add("recording");
        voiceBtn.textContent = "⏹️";
      }
    };

    recognition.onresult = (event) => {
      let transcript = "";
      for (let i = 0; i < event.results.length; i += 1) {
        transcript += event.results[i][0].transcript;
      }
      if (input) {
        input.value = baseText ? `${baseText} ${transcript.trim()}` : transcript.trim();
        input.style.height = "auto";
        input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
      }
    };

    recognition.onerror = (event) => {
      stopVoiceInput();
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        showToast("Доступ до мікрофона заборонено. Дозволь його в налаштуваннях браузера.", "gold");
      } else if (event.error !== "aborted" && event.error !== "no-speech") {
        showToast("Не вдалося розпізнати мовлення. Спробуй ще раз.", "gold");
      }
    };

    recognition.onend = () => {
      stopVoiceInput();
      if (input) input.focus();
    };

    try {
      recognition.start();
    } catch {
      stopVoiceInput();
    }
  }

  function closeAiChat() {
    stopVoiceInput();
    if (typeof window.stopGermanSpeech === "function") {
      window.stopGermanSpeech();
    }
    const drawer = document.getElementById("aiChatDrawer");
    if (drawer) drawer.hidden = true;
    document.body.classList.remove("ai-chat-open");
  }

  function initAiChat() {
    if (initialized) return;
    initialized = true;

    const fab = document.getElementById("aiChatFab");
    const drawer = document.getElementById("aiChatDrawer");
    const closeBtn = document.getElementById("aiChatCloseBtn");
    const mobileCloseBtn = document.getElementById("aiChatMobileCloseBtn");
    const mobileAutoSpeakBtn = document.getElementById("aiMobileAutoSpeakBtn");
    const expandBtn = document.getElementById("aiChatExpandBtn");
    const clearBtn = document.getElementById("aiChatClearBtn");
    const autoSpeakBtn = document.getElementById("aiAutoSpeakBtn");
    const voiceBtn = document.getElementById("aiVoiceBtn");
    const settingsToggleBtn = document.getElementById("aiSettingsToggleBtn");
    const settingsPanel = document.getElementById("aiSettingsPanel");
    const saveKeyBtn = document.getElementById("aiSaveKeyBtn");
    const clearKeyBtn = document.getElementById("aiClearKeyBtn");
    const modelSelect = document.getElementById("aiModelSelect");
    const form = document.getElementById("aiChatForm");
    const input = document.getElementById("aiChatInput");
    const openFromExamBtn = document.getElementById("openAiChatFromExamBtn");
    const openFromMobileNavBtn = document.getElementById("openAiMobileBtn");
    const openSettingsFromBannerBtn = document.getElementById("aiOpenSettingsBannerBtn");

    if (fab) {
      fab.addEventListener("click", () => {
        if (drawer && !drawer.hidden) {
          closeAiChat();
        } else {
          openAiChat();
        }
      });
    }

    if (openFromExamBtn) {
      openFromExamBtn.addEventListener("click", () => openAiChat("schreiben"));
    }

    if (openFromMobileNavBtn) {
      openFromMobileNavBtn.addEventListener("click", () => {
        if (drawer && !drawer.hidden) {
          closeAiChat();
        } else {
          openAiChat();
        }
      });
    }

    if (closeBtn) closeBtn.addEventListener("click", closeAiChat);
    if (mobileCloseBtn) mobileCloseBtn.addEventListener("click", closeAiChat);

    if (expandBtn && drawer) {
      expandBtn.addEventListener("click", () => {
        isExpanded = !isExpanded;
        drawer.classList.toggle("expanded", isExpanded);
        expandBtn.textContent = isExpanded ? "🗗" : "⛶";
        expandBtn.title = isExpanded ? "Зменшити вікно" : "Розгорнути на весь екран";
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        chatHistory = [];
        saveHistory();
        renderMessages();
        showToast("Діалог очищено", "blue");
      });
    }

    if (autoSpeakBtn) {
      updateAutoSpeakUI();
      const handleToggleAutoSpeak = () => {
        autoSpeak = !autoSpeak;
        localStorage.setItem(AUTO_SPEAK_KEY, autoSpeak ? "1" : "0");
        updateAutoSpeakUI();
        if (!autoSpeak && typeof window.stopGermanSpeech === "function") {
          window.stopGermanSpeech();
        }
        showToast(
          autoSpeak ? "🔊 Автоозвучка відповідей увімкнена" : "🔇 Автоозвучка вимкнена",
          "blue"
        );
      };
      autoSpeakBtn.addEventListener("click", handleToggleAutoSpeak);
      if (mobileAutoSpeakBtn) {
        mobileAutoSpeakBtn.addEventListener("click", handleToggleAutoSpeak);
      }
    }

    if (voiceBtn) {
      voiceBtn.addEventListener("click", toggleVoiceInput);
    }

    const toggleSettings = () => {
      if (!settingsPanel) return;
      settingsPanel.dataset.userToggled = "1";
      settingsPanel.hidden = !settingsPanel.hidden;
    };

    if (settingsToggleBtn) settingsToggleBtn.addEventListener("click", toggleSettings);
    if (openSettingsFromBannerBtn) {
      openSettingsFromBannerBtn.addEventListener("click", () => {
        if (settingsPanel) {
          settingsPanel.dataset.userToggled = "1";
          settingsPanel.hidden = false;
        }
      });
    }

    if (saveKeyBtn) {
      saveKeyBtn.addEventListener("click", () => {
        const keyInput = document.getElementById("aiApiKeyInput");
        const val = keyInput ? keyInput.value.trim() : "";
        if (!val) {
          showToast("Встав ключ перед збереженням", "gold");
          return;
        }
        saveApiKey(val);
        if (settingsPanel) settingsPanel.hidden = true;
        updateKeyStatusUI();
        showToast("Ключ Gemini збережено в браузері!", "green");
      });
    }

    if (clearKeyBtn) {
      clearKeyBtn.addEventListener("click", () => {
        saveApiKey("");
        const keyInput = document.getElementById("aiApiKeyInput");
        if (keyInput) keyInput.value = "";
        updateKeyStatusUI();
        showToast("Ключ видалено", "blue");
      });
    }

    if (modelSelect) {
      modelSelect.addEventListener("change", () => {
        saveModel(modelSelect.value);
        showToast(`Обрано модель: ${modelSelect.value}`, "blue");
      });
    }

    document.querySelectorAll("[data-ai-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentMode = btn.dataset.aiMode;
        localStorage.setItem(MODE_STORAGE_KEY, currentMode);
        renderModePills();
        renderMessages();
      });
    });

    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        handleSend();
      });
    }

    if (input) {
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          handleSend();
        }
      });
      input.addEventListener("input", () => {
        input.style.height = "auto";
        input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
      });
    }

    document.addEventListener("click", async (e) => {
      const copyBtn = e.target.closest("[data-ai-copy]");
      if (copyBtn) {
        const idx = Number(copyBtn.dataset.aiCopy);
        const item = chatHistory[idx];
        if (!item) return;
        try {
          await navigator.clipboard.writeText(item.text);
          showToast("Відповідь скопійовано!", "green");
        } catch {
          showToast("Не вдалося скопіювати автоматично", "gold");
        }
        return;
      }

      const vocabBtn = e.target.closest("[data-ai-save-vocab]");
      if (vocabBtn) {
        const idx = Number(vocabBtn.dataset.aiSaveVocab);
        const item = chatHistory[idx];
        if (!item || typeof window.openVocabQuickAdd !== "function") return;
        const selected = (window.getSelection ? window.getSelection().toString() : "").trim();
        const firstSentence = cleanTextForSpeech(item.text).split(/[.!?]/)[0] || "";
        window.openVocabQuickAdd({
          word: selected && selected.length <= 80 ? selected : "",
          level: "C1",
          example: firstSentence.slice(0, 220),
          note: "З діалогу з ШІ-тренером",
        });
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && drawer && !drawer.hidden) {
        closeAiChat();
      }
    });

    renderModePills();
    updateKeyStatusUI();
    renderMessages();
  }

  window.openAiChat = openAiChat;
  window.openAiChatWithPrompt = openAiChatWithPrompt;
  window.initAiChat = initAiChat;
  window.askGeminiJson = askGeminiJson;
  window.friendlyGeminiError = friendlyGeminiError;
  window.hasGeminiKey = () => Boolean(getApiKey());

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAiChat);
  } else {
    initAiChat();
  }
})();
