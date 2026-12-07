/* Interactive Sprechen C1 Trainer: exam topics, Leitpunkte checklist,
 * Redemittel with de-DE audio & live usage detection, 2-phase timer (prep + speaking),
 * browser voice recording (MediaRecorder), live de-DE speech-to-text transcription,
 * 1-click AI C1 speaking evaluation, and per-topic completion tracking.
 */

(function () {
  let activeTaskId = null;
  let timerId = null;
  let timerPhase = "idle"; // "idle" | "prep" | "speak"
  let remainingSec = 180;

  let mediaRecorder = null;
  let audioChunks = [];
  let recordedUrl = null;
  let recordStartTs = 0;
  let recordTickId = null;
  let isRecording = false;

  let recognition = null;
  let isDictating = false;
  let transcriptText = "";
  let aiEval = null;
  let aiEvaluating = false;
  let savedUpgradeIdx = {};

  function stopTimer() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function stopDictation() {
    if (recognition) {
      try {
        recognition.onend = null;
        recognition.stop();
      } catch {
        // ignore
      }
      recognition = null;
    }
    isDictating = false;
  }

  function stopRecordingCleanup() {
    if (recordTickId) {
      clearInterval(recordTickId);
      recordTickId = null;
    }
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      try {
        mediaRecorder.stop();
      } catch {
        // ignore
      }
    }
    isRecording = false;
  }

  function ensureModal() {
    if (document.getElementById("speakingModalOverlay")) return;
    const overlay = document.createElement("div");
    overlay.id = "speakingModalOverlay";
    overlay.className = "modal-overlay";
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="modal-card modal-card-wide speaking-modal" role="dialog" aria-modal="true" aria-labelledby="speakingModalTitle">
        <div class="modal-header">
          <div class="modal-title-wrap">
            <h2 id="speakingModalTitle">🎙️ Тренажер Sprechen C1</h2>
            <p class="muted">Таймер, план відповіді, транскрипція de-DE, детектор Redemittel та ШІ-оцінка C1</p>
          </div>
          <button type="button" class="modal-close-btn" id="speakingCloseBtn" aria-label="Закрити">✕</button>
        </div>
        <div id="speakingModalBody" class="speaking-modal-body"></div>
      </div>
    `;
    document.body.appendChild(overlay);

    const close = () => {
      stopTimer();
      stopRecordingCleanup();
      stopDictation();
      if (typeof window.stopGermanSpeech === "function") {
        window.stopGermanSpeech();
      }
      overlay.hidden = true;
    };
    overlay.querySelector("#speakingCloseBtn").addEventListener("click", close);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close();
    });
  }

  function getSpeakingTasks() {
    if (!state || !Array.isArray(state.modules)) return [];
    const activeMod = (state.progress && state.progress.active_module) || "goethe_c1";
    const list = [];
    for (const mod of state.modules) {
      for (const t of mod.sample_tasks || []) {
        if (t.prompt_mode === "sprechen") {
          list.push({
            ...t,
            module_id: mod.id,
            module_short: mod.id === "dtb_c1_beruf" ? "DTB C1" : "Goethe C1",
          });
        }
      }
    }
    list.sort(
      (a, b) =>
        (a.module_id === activeMod ? -1 : 1) - (b.module_id === activeMod ? -1 : 1)
    );
    return list;
  }

  function getCompletedSet() {
    return new Set(
      (state && state.profile && state.profile.completed_speakings) || []
    );
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function normalizeForMatch(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[.,!?;:„“"'()[\]–—]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function isRedemittelUsed(rm, text) {
    const normText = normalizeForMatch(text);
    if (!normText) return false;
    const segments = String(rm || "")
      .split(/\.\.\.|…/)
      .map((seg) => normalizeForMatch(seg))
      .filter((seg) => seg.length >= 6);
    if (!segments.length) return false;
    for (const seg of segments) {
      if (normText.includes(seg)) return true;
      const words = seg.split(" ").filter((w) => w.length >= 3);
      if (words.length >= 3) {
        const hits = words.filter((w) => normText.includes(w)).length;
        if (hits / words.length >= 0.75) return true;
      }
    }
    return false;
  }

  function countWords(text) {
    const trimmed = String(text || "").trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }

  function selectTask(taskId) {
    stopTimer();
    stopRecordingCleanup();
    stopDictation();
    timerPhase = "idle";
    activeTaskId = taskId;
    transcriptText = "";
    aiEval = null;
    aiEvaluating = false;
    savedUpgradeIdx = {};
    const tasks = getSpeakingTasks();
    const task = tasks.find((t) => t.id === taskId) || tasks[0];
    remainingSec = 180;
    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
      recordedUrl = null;
    }
    if (task) renderBody();
  }

  function startPhase(phase, seconds) {
    stopTimer();
    timerPhase = phase;
    remainingSec = seconds;
    updateTimerDisplay();
    timerId = setInterval(() => {
      remainingSec -= 1;
      updateTimerDisplay();
      if (remainingSec <= 0) {
        stopTimer();
        showToast(
          phase === "prep"
            ? "⏱️ Час підготовки вичерпано! Переходь до відповіді."
            : "⏱️ Час відповіді завершено!",
          "gold"
        );
      }
    }, 1000);
  }

  function updateTimerDisplay() {
    const disp = document.getElementById("speakingTimerDisplay");
    const badge = document.getElementById("speakingPhaseBadge");
    if (disp) disp.textContent = fmtTime(remainingSec);
    if (badge) {
      if (timerPhase === "prep") {
        badge.textContent = "Підготовка";
        badge.className = "pill gold";
      } else if (timerPhase === "speak") {
        badge.textContent = "Відповідь";
        badge.className = "pill green";
      } else {
        badge.textContent = "Готово";
        badge.className = "pill neutral";
      }
    }
  }

  function updateRedemittelMatchesLive(task) {
    const rms = task.redemittel || [];
    let used = 0;
    rms.forEach((rm, idx) => {
      const hit = isRedemittelUsed(rm, transcriptText);
      if (hit) used += 1;
      const row = document.getElementById(`spRmRow_${idx}`);
      const tag = document.getElementById(`spRmTag_${idx}`);
      if (row) row.classList.toggle("used", hit);
      if (tag) tag.hidden = !hit;
    });
    const wc = countWords(transcriptText);
    const wcBadge = document.getElementById("speakingWordCountBadge");
    if (wcBadge) {
      wcBadge.textContent = `${wc} слів · Redemittel: ${used}/${rms.length}`;
      wcBadge.className = `pill ${wc >= 80 ? "green" : wc >= 35 ? "blue" : "neutral"}`;
    }
  }

  function toggleDictation(task) {
    if (isDictating) {
      stopDictation();
      renderBody();
      return;
    }
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast(
        "Цей браузер не підтримує розпізнавання мовлення — можеш ввести текст відповіді вручну.",
        "gold"
      );
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = "de-DE";
      rec.continuous = true;
      rec.interimResults = true;
      let baseText = transcriptText.trim();
      rec.onresult = (event) => {
        let finalSeg = "";
        let interimSeg = "";
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const chunk = event.results[i][0].transcript;
          if (event.results[i].isFinal) finalSeg += chunk + " ";
          else interimSeg += chunk;
        }
        if (finalSeg) {
          baseText = (baseText ? baseText + " " : "") + finalSeg.trim();
        }
        transcriptText = [baseText, interimSeg.trim()].filter(Boolean).join(" ");
        const ta = document.getElementById("speakingTranscriptArea");
        if (ta) ta.value = transcriptText;
        updateRedemittelMatchesLive(task);
      };
      rec.onerror = (e) => {
        if (e.error === "not-allowed") {
          showToast("Немає доступу до мікрофона для диктування.", "red");
        }
        stopDictation();
        renderBody();
      };
      rec.onend = () => {
        isDictating = false;
        recognition = null;
        renderBody();
      };
      recognition = rec;
      isDictating = true;
      rec.start();
      renderBody();
    } catch {
      showToast("Не вдалося запустити розпізнавання мовлення.", "gold");
      stopDictation();
      renderBody();
    }
  }

  async function toggleRecording() {
    if (isRecording) {
      stopRecordingCleanup();
      return;
    }
    if (
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      showToast("Цей браузер не підтримує запис голосу.", "gold");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunks = [];
      mediaRecorder = new MediaRecorder(stream);
      mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) audioChunks.push(e.data);
      };
      mediaRecorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (recordedUrl) URL.revokeObjectURL(recordedUrl);
        const blob = new Blob(audioChunks, {
          type: mediaRecorder.mimeType || "audio/webm",
        });
        recordedUrl = URL.createObjectURL(blob);
        isRecording = false;
        renderBody();
      };
      mediaRecorder.start();
      isRecording = true;
      recordStartTs = Date.now();
      renderBody();
      recordTickId = setInterval(() => {
        const el = document.getElementById("speakingRecElapsed");
        if (el) el.textContent = fmtTime((Date.now() - recordStartTs) / 1000);
      }, 500);
    } catch {
      showToast("Немає доступу до мікрофона — перевір дозвіл у браузері.", "red");
    }
  }

  function buildSpeakingEvalPrompt(task, text) {
    return [
      `Ти — екзаменатор усної частини Sprechen (${task.module_short || "C1"}) і персональний C1-тренер для україномовної студентки.`,
      `Тема (${task.part_label || "Sprechen C1"}): ${task.title}`,
      `Ситуація: ${task.situation || ""}`,
      `Пункти плану: ${(task.points || []).join(" | ")}`,
      ``,
      `Транскрипт усної відповіді студентки німецькою:`,
      `"""`,
      text,
      `"""`,
      ``,
      `Оціни відповідь за 4 критеріями C1 (цілі числа від 1 до 5):`,
      `1. argumentation (розкриття пунктів та переконливість)`,
      `2. coherence (структура монологу й логічні зв'язки)`,
      `3. lexis_register (словниковий запас C1 і Redemittel)`,
      `4. grammar_accuracy (граматична точність та різноманітність структур)`,
      ``,
      `Поверни ТІЛЬКИ валідний JSON:`,
      `{`,
      `  "scores": {"argumentation": 4, "coherence": 4, "lexis_register": 3, "grammar_accuracy": 4},`,
      `  "feedback_uk": "Стислий доброзичливий розбір українською (2–3 речення): що вдалося добре і що підтягнути до впевненого C1.",`,
      `  "upgrades": [`,
      `    {"b2": "простіша фраза з відповіді", "c1": "краще формулювання C1", "sentence_cloze": "Природне речення C1 з {{цільовою фразою}}", "answer": "цільова фраза", "hint_uk": "коротка підказка українською", "translation_uk": "переклад українською"}`,
      `  ]`,
      `}`,
      `Запропонуй 2–3 конкретних апгрейди у полі "upgrades".`,
    ].join("\n");
  }

  async function runAiSpeakingEvaluation(task) {
    const clean = transcriptText.trim();
    if (countWords(clean) < 15) {
      showToast("Надиктуй або напиши хоча б 15 слів відповіді для оцінки.", "gold");
      return;
    }
    const hasKey = typeof window.hasGeminiKey === "function" && window.hasGeminiKey();
    if (!hasKey) {
      const prompt = buildSpeakingEvalPrompt(task, clean);
      try {
        await navigator.clipboard.writeText(prompt);
        showToast("📋 Промпт скопійовано! Встав у Gemini або додай ключ у «🤖 ШІ-тренер».", "blue");
      } catch {
        showToast("Додай безкоштовний ключ Gemini у «🤖 ШІ-тренер» → ⚙️", "gold");
      }
      return;
    }

    aiEvaluating = true;
    renderBody();
    try {
      const prompt = buildSpeakingEvalPrompt(task, clean);
      const res = await window.askGeminiJson(prompt, {
        temperature: 0.4,
        maxOutputTokens: 1600,
      });
      const rawScores = (res && res.scores) || {};
      const clamp = (k) => Math.max(1, Math.min(5, Math.round(Number(rawScores[k]) || 3)));
      const scores = {
        argumentation: clamp("argumentation"),
        coherence: clamp("coherence"),
        lexis_register: clamp("lexis_register"),
        grammar_accuracy: clamp("grammar_accuracy"),
      };
      const total =
        scores.argumentation + scores.coherence + scores.lexis_register + scores.grammar_accuracy;
      aiEval = {
        scores,
        total,
        pct: Math.round((total / 20) * 100),
        feedback_uk: String((res && res.feedback_uk) || "").trim(),
        upgrades: Array.isArray(res && res.upgrades) ? res.upgrades.slice(0, 4) : [],
      };
      savedUpgradeIdx = {};
      showToast(`🤖 ШІ оцінив усну відповідь: ${total}/20 (${aiEval.pct}%)!`, "green");
    } catch (err) {
      showToast(
        typeof window.friendlyGeminiError === "function"
          ? window.friendlyGeminiError(err)
          : "Помилка ШІ-оцінки",
        "gold"
      );
    } finally {
      aiEvaluating = false;
      renderBody();
    }
  }

  function renderAiEvalBox(task) {
    if (!aiEval) return "";
    const labels = [
      ["argumentation", "Аргументація"],
      ["coherence", "Структура"],
      ["lexis_register", "Лексика C1"],
      ["grammar_accuracy", "Граматика"],
    ];
    const pills = labels
      .map(
        ([k, lbl]) =>
          `<span class="essay-crit-pill">${lbl}: <strong>${aiEval.scores[k]}/5</strong></span>`
      )
      .join("");
    const upgradesHtml = (aiEval.upgrades || [])
      .map((u, idx) => {
        const saved = Boolean(savedUpgradeIdx[idx]);
        return `
          <div class="speaking-upgrade-row">
            <div>
              <span class="muted">${escapeHtml(u.b2 || "")}</span> → <strong>${escapeHtml(u.c1 || u.answer || "")}</strong>
              ${u.translation_uk ? `<div class="muted" style="font-size:0.78rem;">${escapeHtml(u.translation_uk)}</div>` : ""}
            </div>
            <button type="button" class="btn secondary sm" data-sp-add-upg="${idx}" ${saved ? "disabled" : ""}>
              ${saved ? "✓ У картках" : "+ У картки"}
            </button>
          </div>
        `;
      })
      .join("");

    return `
      <div class="speaking-ai-eval-box">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
          <strong>🤖 Оцінка Sprechen C1</strong>
          <span class="pill ${aiEval.pct >= 75 ? "green" : aiEval.pct >= 60 ? "blue" : "gold"}">${aiEval.total} / 20 (${aiEval.pct}%)</span>
        </div>
        <div class="essay-criteria-row" style="margin-bottom:8px;">${pills}</div>
        ${aiEval.feedback_uk ? `<p style="margin:0 0 8px;font-size:0.88rem;">💡 ${escapeHtml(aiEval.feedback_uk)}</p>` : ""}
        ${upgradesHtml ? `<div class="speaking-upgrades-list">${upgradesHtml}</div>` : ""}
      </div>
    `;
  }

  function renderBody() {
    const body = document.getElementById("speakingModalBody");
    if (!body || !state) return;

    const tasks = getSpeakingTasks();
    if (tasks.length === 0) {
      body.innerHTML = `<p class="muted">Теми Sprechen ще не додані в модулі.</p>`;
      return;
    }
    if (!activeTaskId || !tasks.some((t) => t.id === activeTaskId)) {
      activeTaskId = tasks[0].id;
    }
    const task = tasks.find((t) => t.id === activeTaskId);
    const speakMinutes = Number(task.duration_min) || 4;
    const completedSet = getCompletedSet();
    const isTaskDone = completedSet.has(task.id);
    const hasAiKey = typeof window.hasGeminiKey === "function" && window.hasGeminiKey();

    const taskPills = tasks
      .map((t) => {
        const activeCls = t.id === task.id ? "active" : "";
        const doneMark = completedSet.has(t.id) ? "✅ " : "";
        return `<button type="button" class="listening-track-pill ${activeCls}" data-sp-task="${escapeHtml(t.id)}">${doneMark}${escapeHtml(t.module_short)} · ${escapeHtml(t.title)}</button>`;
      })
      .join("");

    const pointsHtml = (task.points || [])
      .map(
        (pt) => `
          <label class="speaking-point-item">
            <input type="checkbox" />
            <span>${escapeHtml(pt)}</span>
          </label>
        `
      )
      .join("");

    let usedRmCount = 0;
    const redemittelHtml = (task.redemittel || [])
      .map((rm, idx) => {
        const used = isRedemittelUsed(rm, transcriptText);
        if (used) usedRmCount += 1;
        return `
          <div class="speaking-rm-row ${used ? "used" : ""}" id="spRmRow_${idx}">
            <span>
              ${escapeHtml(rm)}
              <span class="pill green" id="spRmTag_${idx}" ${used ? "" : "hidden"} style="margin-left:6px;font-size:0.7rem;padding:2px 6px;">✓ Вжито</span>
            </span>
            <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(rm)}" title="Прослухати вимову">🔊</button>
          </div>
        `;
      })
      .join("");

    const wc = countWords(transcriptText);

    body.innerHTML = `
      <div class="listening-track-strip">
        ${taskPills}
        <button type="button" class="listening-track-pill ai-gen-tab-btn" id="speakingAiGenBtn">✨ Нова тема з ШІ</button>
      </div>

      <div class="speaking-topic-card">
        <div class="srs-tags" style="margin-bottom:6px;">
          <span class="pill blue">${escapeHtml(task.module_short)}</span>
          <span class="pill purple">${escapeHtml(task.part_label || "Sprechen")}</span>
          <span class="pill neutral">⏱️ ${speakMinutes} хв відповідь</span>
          ${isTaskDone ? `<span class="pill green">✅ Тему пройдено</span>` : ""}
        </div>
        <h3 style="margin:0 0 6px;">${escapeHtml(task.title)}</h3>
        <p style="margin:0; font-size:0.92rem; line-height:1.5;">${escapeHtml(task.situation || "")}</p>
      </div>

      <div class="speaking-grid">
        <div class="speaking-box">
          <h4>1. План відповіді (Leitpunkte)</h4>
          <div class="speaking-points-list">${pointsHtml}</div>
          <h4 style="margin-top:12px;">2. Корисні Redemittel C1</h4>
          <div class="speaking-rm-list">${redemittelHtml}</div>
        </div>

        <div class="speaking-box">
          <h4>3. Таймер іспиту</h4>
          <div class="speaking-timer-box">
            <span class="pill neutral" id="speakingPhaseBadge">Готово</span>
            <strong id="speakingTimerDisplay" class="speaking-timer-num">${fmtTime(remainingSec)}</strong>
          </div>
          <div class="speaking-timer-btns">
            <button type="button" id="speakingPrepBtn" class="btn gold sm">⏱️ Підготовка (3 хв)</button>
            <button type="button" id="speakingGoBtn" class="btn green sm">🎙️ Відповідь (${speakMinutes} хв)</button>
            <button type="button" id="speakingResetTimerBtn" class="btn secondary sm">↺</button>
          </div>

          <h4 style="margin-top:14px;">4. Голос і жива транскрипція (de-DE)</h4>
          <div class="speaking-rec-row">
            <button type="button" id="speakingDictateBtn" class="btn ${isDictating ? "red" : "purple"} sm">
              ${isDictating ? "⏹️ Зупинити диктування" : "🗣️ Диктувати текст (de-DE)"}
            </button>
            <button type="button" id="speakingRecBtn" class="btn ${isRecording ? "red" : "blue"} sm">
              ${isRecording ? "⏹️ Стоп аудіо" : "🔴 Записати аудіо"}
            </button>
            ${isRecording ? `<span class="pill red" id="speakingRecElapsed">00:00</span>` : ""}
          </div>
          ${
            recordedUrl
              ? `<div class="speaking-audio-wrap">
                   <audio controls src="${recordedUrl}" style="width:100%;"></audio>
                 </div>`
              : ""
          }

          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;gap:6px;flex-wrap:wrap;">
            <label for="speakingTranscriptArea" style="font-size:0.84rem;font-weight:700;">Транскрипт відповіді</label>
            <span class="pill ${wc >= 80 ? "green" : wc >= 35 ? "blue" : "neutral"}" id="speakingWordCountBadge">${wc} слів · Redemittel: ${usedRmCount}/${(task.redemittel || []).length}</span>
          </div>
          <textarea
            id="speakingTranscriptArea"
            rows="4"
            class="speaking-transcript-area"
            placeholder="Натисни «Диктувати текст (de-DE)» і говори німецькою — або введи план/тези відповіді вручну для ШІ-перевірки..."
          >${escapeHtml(transcriptText)}</textarea>

          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
            <button type="button" id="speakingAiEvalBtn" class="btn purple sm" ${aiEvaluating ? "disabled" : ""}>
              ${aiEvaluating ? "⏳ ШІ оцінює..." : hasAiKey ? "🤖 Оцінити відповідь з ШІ" : "📋 Промпт для ШІ-оцінки"}
            </button>
            ${
              transcriptText.trim()
                ? `<button type="button" id="speakingClearTrBtn" class="btn secondary sm">Очистити</button>`
                : ""
            }
          </div>

          ${renderAiEvalBox(task)}

          <button type="button" id="speakingCompleteBtn" class="btn green" style="margin-top:12px; width:100%;">
            ${isTaskDone ? "✓ Тему Sprechen вже зараховано" : "🏆 Зарахувати тему Sprechen (+XP)"}
          </button>
        </div>
      </div>
    `;

    updateTimerDisplay();

    body.querySelectorAll("[data-sp-task]").forEach((btn) => {
      btn.addEventListener("click", () => selectTask(btn.dataset.spTask));
    });

    const spAiGenBtn = body.querySelector("#speakingAiGenBtn");
    if (spAiGenBtn) {
      spAiGenBtn.addEventListener("click", async () => {
        if (typeof window.generateAiSpeakingTask !== "function") return;
        spAiGenBtn.disabled = true;
        spAiGenBtn.textContent = "⏳ Генерую...";
        try {
          const item = await window.generateAiSpeakingTask();
          if (item) {
            if (typeof window.renderExamPanel === "function") {
              window.renderExamPanel();
            }
            selectTask(item.id);
            showToast("✨ Нову тему Sprechen згенеровано!", "green");
          }
        } catch (err) {
          const msg =
            typeof window.friendlyGeminiError === "function"
              ? window.friendlyGeminiError(err)
              : String((err && err.message) || err);
          showToast(msg, "gold");
          renderBody();
        }
      });
    }

    body.querySelector("#speakingPrepBtn").addEventListener("click", () => startPhase("prep", 180));
    body
      .querySelector("#speakingGoBtn")
      .addEventListener("click", () => startPhase("speak", speakMinutes * 60));
    body.querySelector("#speakingResetTimerBtn").addEventListener("click", () => {
      stopTimer();
      timerPhase = "idle";
      remainingSec = 180;
      updateTimerDisplay();
    });
    body.querySelector("#speakingDictateBtn").addEventListener("click", () => toggleDictation(task));
    body.querySelector("#speakingRecBtn").addEventListener("click", toggleRecording);

    const ta = body.querySelector("#speakingTranscriptArea");
    if (ta) {
      ta.addEventListener("input", () => {
        transcriptText = ta.value;
        updateRedemittelMatchesLive(task);
      });
    }

    const clearTrBtn = body.querySelector("#speakingClearTrBtn");
    if (clearTrBtn) {
      clearTrBtn.addEventListener("click", () => {
        transcriptText = "";
        aiEval = null;
        renderBody();
      });
    }

    const evalBtn = body.querySelector("#speakingAiEvalBtn");
    if (evalBtn) {
      evalBtn.addEventListener("click", () => runAiSpeakingEvaluation(task));
    }

    body.querySelectorAll("[data-sp-add-upg]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const idx = Number(btn.dataset.spAddUpg);
        const u = (aiEval && aiEval.upgrades && aiEval.upgrades[idx]) || null;
        if (!u) return;
        const ans = String(u.answer || u.c1 || "").trim();
        const sentence =
          u.sentence_cloze && String(u.sentence_cloze).includes("{{")
            ? String(u.sentence_cloze)
            : `Im Gespräch kann man sagen: {{${ans}}}.`;
        state = await apiPost("/api/srs/add", {
          module: task.module_id || "shared",
          category: "Argumentation",
          sentence_cloze: sentence,
          answer: ans,
          hint_uk: u.hint_uk || u.translation_uk || "зворот C1",
          translation_uk: u.translation_uk || "",
          note: u.b2 ? `Sprechen апгрейд: ${u.b2} → ${u.c1 || ans}` : "З тренажера Sprechen C1",
        });
        savedUpgradeIdx[idx] = true;
        showToast("💎 Фразу C1 додано до Картотеки!", "green");
        renderAll();
        renderBody();
      });
    });

    const completeBtn = body.querySelector("#speakingCompleteBtn");
    if (completeBtn && !isTaskDone) {
      completeBtn.addEventListener("click", async () => {
        const usedNow = (task.redemittel || []).filter((rm) =>
          isRedemittelUsed(rm, transcriptText)
        ).length;
        state = await apiPost("/api/speaking/complete", {
          task_id: task.id,
          word_count: countWords(transcriptText),
          used_redemittel_count: usedNow,
          ai_score_pct: aiEval ? aiEval.pct : null,
        });
        const earned = state.speaking_xp_earned || 0;
        showToast(
          earned > 0
            ? `🎙️ Тему Sprechen зараховано! +${earned} XP`
            : "🎙️ Тему Sprechen зараховано!",
          "green"
        );
        renderAll();
        if (typeof window.autoCompletePillar === "function") {
          await window.autoCompletePillar("output");
        }
        renderBody();
      });
    }
  }

  function openSpeakingModal() {
    ensureModal();
    renderBody();
    document.getElementById("speakingModalOverlay").hidden = false;
  }

  window.openSpeakingModal = openSpeakingModal;

  document.addEventListener("DOMContentLoaded", () => {
    ["openSpeakingBtn", "openSpeakingExamsBtn"].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener("click", openSpeakingModal);
    });
  });
})();
