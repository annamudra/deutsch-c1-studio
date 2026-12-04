/* Interactive Sprechen C1 Trainer: exam topics, Leitpunkte checklist,
 * Redemittel with de-DE audio, 2-phase timer (prep + speaking),
 * and browser voice recording (MediaRecorder) for self-review.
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

  function stopTimer() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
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
            <p class="muted">Підготовка за таймером, чекліст пунктів, Redemittel та запис власної відповіді</p>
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
          list.push({ ...t, module_id: mod.id, module_short: mod.id === "dtb_c1_beruf" ? "DTB C1" : "Goethe C1" });
        }
      }
    }
    // Put active module tasks first
    list.sort((a, b) => (a.module_id === activeMod ? -1 : 1) - (b.module_id === activeMod ? -1 : 1));
    return list;
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function selectTask(taskId) {
    stopTimer();
    stopRecordingCleanup();
    timerPhase = "idle";
    activeTaskId = taskId;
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
          phase === "prep" ? "⏱️ Час підготовки вичерпано! Переходь до відповіді." : "⏱️ Час відповіді завершено!",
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

  async function toggleRecording() {
    if (isRecording) {
      stopRecordingCleanup();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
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
        const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || "audio/webm" });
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

    const taskPills = tasks
      .map((t) => {
        const activeCls = t.id === task.id ? "active" : "";
        return `<button type="button" class="listening-track-pill ${activeCls}" data-sp-task="${escapeHtml(t.id)}">${escapeHtml(t.module_short)} · ${escapeHtml(t.title)}</button>`;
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

    const redemittelHtml = (task.redemittel || [])
      .map(
        (rm) => `
          <div class="speaking-rm-row">
            <span>${escapeHtml(rm)}</span>
            <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(rm)}" title="Прослухати вимову">🔊</button>
          </div>
        `
      )
      .join("");

    const completedSessions = (state.progress && state.progress.completed_sessions) || [];
    const todayDone = completedSessions.some(
      (s) => s.date === state.today && s.pillar_id === "output"
    );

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

          <h4 style="margin-top:14px;">4. Запис власного голосу</h4>
          <div class="speaking-rec-row">
            <button type="button" id="speakingRecBtn" class="btn ${isRecording ? "red" : "blue"} sm">
              ${isRecording ? "⏹️ Зупинити запис" : "🔴 Записати відповідь"}
            </button>
            ${
              isRecording
                ? `<span class="pill red" id="speakingRecElapsed">00:00</span>`
                : `<span class="muted" style="font-size:0.82rem;">Запис лишається локально у браузері</span>`
            }
          </div>
          ${
            recordedUrl
              ? `<div class="speaking-audio-wrap">
                   <audio controls src="${recordedUrl}" style="width:100%;"></audio>
                 </div>`
              : ""
          }

          <button type="button" id="speakingCompleteBtn" class="btn green" style="margin-top:14px; width:100%;">
            ${todayDone ? "✓ Сьогоднішній Output вже зараховано" : "🏆 Зарахувати тренування Sprechen (+XP)"}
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
    body.querySelector("#speakingGoBtn").addEventListener("click", () => startPhase("speak", speakMinutes * 60));
    body.querySelector("#speakingResetTimerBtn").addEventListener("click", () => {
      stopTimer();
      timerPhase = "idle";
      remainingSec = 180;
      updateTimerDisplay();
    });
    body.querySelector("#speakingRecBtn").addEventListener("click", toggleRecording);

    const completeBtn = body.querySelector("#speakingCompleteBtn");
    if (completeBtn && !todayDone) {
      completeBtn.addEventListener("click", async () => {
        state = await apiPost("/api/session/complete", { pillar_id: "output" });
        showToast("🎙️ Тренування Sprechen зараховано!", "green");
        renderAll();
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
