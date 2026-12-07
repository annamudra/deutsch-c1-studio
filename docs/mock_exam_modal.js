/* ---------- Full Timed Mock Exam C1 Modal (Lesen → Sprachbausteine → Hören → Schreiben) ---------- */
(function () {
  let mockState = null;
  let mockTimer = null;

  function pickRandom(list) {
    if (!Array.isArray(list) || list.length === 0) return null;
    return list[Math.floor(Math.random() * list.length)];
  }

  function pickForModule(list, modId, predicate) {
    if (!Array.isArray(list) || list.length === 0) return null;
    const eligible = typeof predicate === "function" ? list.filter(predicate) : list;
    const pool = eligible.length ? eligible : list;
    const matching = pool.filter((item) => item.module === modId);
    return pickRandom(matching.length ? matching : pool);
  }

  function fmtTime(sec) {
    const s = Math.max(0, sec);
    const m = String(Math.floor(s / 60)).padStart(2, "0");
    const r = String(s % 60).padStart(2, "0");
    return `${m}:${r}`;
  }

  function stopTimer() {
    if (mockTimer) {
      clearInterval(mockTimer);
      mockTimer = null;
    }
  }

  function ensureModal() {
    if (document.getElementById("mockExamOverlay")) return;
    const div = document.createElement("div");
    div.id = "mockExamOverlay";
    div.className = "modal-overlay";
    div.hidden = true;
    div.setAttribute("role", "dialog");
    div.setAttribute("aria-modal", "true");
    div.setAttribute("aria-labelledby", "mockExamTitle");
    div.innerHTML = `
      <div class="modal-card modal-card-wide">
        <div class="modal-head">
          <div>
            <span class="pill purple" id="mockExamBadge">🎓 Пробний іспит C1</span>
            <h2 id="mockExamTitle" style="margin:6px 0 0;">Повний пробний іспит</h2>
          </div>
          <button type="button" class="modal-close-btn" id="mockExamCloseBtn" aria-label="Закрити">✕</button>
        </div>
        <div id="mockExamBody" class="modal-body"></div>
      </div>
    `;
    document.body.appendChild(div);

    const closeModal = () => {
      stopTimer();
      if (typeof window.stopGermanSpeech === "function") window.stopGermanSpeech();
      div.hidden = true;
      document.body.style.overflow = "";
    };
    document.getElementById("mockExamCloseBtn").addEventListener("click", closeModal);
    div.addEventListener("click", (e) => {
      if (e.target === div) closeModal();
    });
  }

  function startTimer() {
    stopTimer();
    mockTimer = setInterval(() => {
      if (!mockState || mockState.step === "intro" || mockState.step === "result") {
        stopTimer();
        return;
      }
      if (mockState.remainingSec <= 1) {
        mockState.remainingSec = 0;
        stopTimer();
        showToast("⏱️ Час пробного іспиту вийшов! Підбиваємо підсумки...", "gold");
        finishMockExam();
        return;
      }
      mockState.remainingSec -= 1;
      const el = document.getElementById("mockTimerClock");
      if (el) el.textContent = fmtTime(mockState.remainingSec);
    }, 1000);
  }

  function buildNewMock(durationMin) {
    const mod = typeof activeModule === "function" ? activeModule() : (state.modules || [])[0];
    const modId = (mod && mod.id) || "goethe_c1";
    const lesenTask = pickForModule(
      (state.exam_reading && state.exam_reading.tasks) || [],
      modId,
      (t) => !t.task_type || t.task_type === "rf_nit"
    );
    const sbTask = pickForModule((state.sprachbausteine && state.sprachbausteine.tasks) || [], modId);
    const hoerenTrack = pickForModule(
      (state.listening_tasks && state.listening_tasks.tracks) || [],
      modId,
      (t) => !t.task_type || t.task_type === "mcq"
    );
    const schreibenTasks = ((mod && mod.sample_tasks) || []).filter(
      (t) => t.prompt_mode === "schreiben"
    );
    const schreibenTask = pickRandom(schreibenTasks) || ((mod && mod.sample_tasks) || [])[0] || null;

    mockState = {
      moduleId: modId,
      moduleName: (mod && mod.name) || "Goethe C1",
      durationMin,
      remainingSec: durationMin * 60,
      step: "lesen",
      lesenTask,
      sbTask,
      hoerenTrack,
      schreibenTask,
      lesenAnswers: {},
      sbAnswers: {},
      hoerenAnswers: {},
      hoerenPlays: 0,
      schreibenText: "",
      schreibenSelfScores: {
        task_fulfillment: 3,
        coherence: 3,
        lexis_register: 3,
        grammar_accuracy: 3,
      },
      aiSchreibenFeedback: "",
      aiChecking: false,
      essaySaved: false,
      savedCardKeys: {},
      reviewTab: "lesen",
      finalResult: null,
    };
    startTimer();
    renderBody();
  }

  function renderStepBar() {
    const steps = [
      { id: "lesen", label: "1. 📖 Lesen" },
      { id: "sprachbausteine", label: "2. 🧩 Sprachbausteine" },
      { id: "hoeren", label: "3. 🎧 Hören" },
      { id: "schreiben", label: "4. ✍️ Schreiben" },
    ];
    const order = steps.map((s) => s.id);
    const curIdx = order.indexOf(mockState.step);
    return `
      <div class="mock-step-bar">
        ${steps
          .map((s, idx) => {
            const cls =
              mockState.step === "result" || idx < curIdx
                ? "done"
                : idx === curIdx
                ? "active"
                : "";
            return `<div class="mock-step-chip ${cls}">${s.label}</div>`;
          })
          .join("")}
      </div>
      <div class="mock-timer-bar">
        <span>⏱️ Залишилось часу: <strong id="mockTimerClock">${fmtTime(mockState.remainingSec)}</strong></span>
        <span class="muted">${escapeHtml(mockState.moduleName)}</span>
      </div>
    `;
  }

  function renderIntroHistoryHtml() {
    const history = (state && state.profile && state.profile.mock_exam_history) || [];
    if (!history.length) return "";
    const recent = history.slice(-5).reverse();
    const rows = recent
      .map((item, idx) => {
        const prev = recent[idx + 1];
        const diff = prev ? Number(item.total_pct || 0) - Number(prev.total_pct || 0) : null;
        const diffHtml =
          diff !== null && diff !== 0
            ? `<span class="muted" style="font-size:0.78rem;">${diff > 0 ? `↗ +${diff}%` : `↘ ${diff}%`}</span>`
            : "";
        const secs = item.sections || {};
        return `
          <div class="mock-history-item">
            <div>
              <strong>${escapeHtml(item.date || "")}</strong> · ${escapeHtml(moduleShortLabel(item.module))}
              <div class="muted" style="font-size:0.78rem;">
                📖 ${Number(secs.lesen || 0)}% · 🧩 ${Number(secs.sprachbausteine || 0)}% · 🎧 ${Number(secs.hoeren || 0)}% · ✍️ ${Number(secs.schreiben || 0)}%
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              ${diffHtml}
              <span class="pill ${item.passed ? "green" : "gold"}">
                ${item.passed ? "✅ Bestanden" : "📈 Практика"} · ${Number(item.total_pct || 0)}%
              </span>
            </div>
          </div>
        `;
      })
      .join("");

    return `
      <div class="card" style="padding:14px 16px;margin-top:16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong>📊 Історія твоїх спроб (${history.length})</strong>
          <span class="muted" style="font-size:0.82rem;">Останні ${recent.length}</span>
        </div>
        <div class="mock-history-list">${rows}</div>
      </div>
    `;
  }

  function renderIntro(body) {
    const mod = typeof activeModule === "function" ? activeModule() : (state.modules || [])[0];
    const modName = (mod && mod.name) || "Goethe C1";
    document.getElementById("mockExamTitle").textContent = `Пробний іспит: ${modName}`;
    body.innerHTML = `
      <div class="mock-exam-hero">
        <div>
          <h3>Реалістична перевірка готовності до C1</h3>
          <p>4 частини поспіль під одним таймером: <strong>Leseverstehen</strong>, <strong>Sprachbausteine</strong>, <strong>Hörverstehen</strong> (до 2 прослуховувань) та <strong>Schreiben</strong>. Залік — від <strong>60%</strong> (стандарт Goethe / DTB).</p>
        </div>
      </div>

      <div class="mock-breakdown-grid">
        <div class="mock-breakdown-card">
          <div style="font-size:1.5rem;">📖</div>
          <strong>Lesen</strong>
          <div class="muted" style="font-size:0.82rem;">5 тверджень R/F/NiT</div>
        </div>
        <div class="mock-breakdown-card">
          <div style="font-size:1.5rem;">🧩</div>
          <strong>Sprachbausteine</strong>
          <div class="muted" style="font-size:0.82rem;">8 пропусків C1</div>
        </div>
        <div class="mock-breakdown-card">
          <div style="font-size:1.5rem;">🎧</div>
          <strong>Hören</strong>
          <div class="muted" style="font-size:0.82rem;">Аудіо + 3 питання</div>
        </div>
        <div class="mock-breakdown-card">
          <div style="font-size:1.5rem;">✍️</div>
          <strong>Schreiben</strong>
          <div class="muted" style="font-size:0.82rem;">Есей + оцінка C1</div>
        </div>
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:18px;">
        <button type="button" class="btn green" id="mockStartExpressBtn">⚡ Експрес-іспит (35 хв)</button>
        <button type="button" class="btn purple" id="mockStartFullBtn">🎓 Повний темп (60 хв)</button>
      </div>

      ${renderIntroHistoryHtml()}
    `;
    document.getElementById("mockStartExpressBtn").addEventListener("click", () => buildNewMock(35));
    document.getElementById("mockStartFullBtn").addEventListener("click", () => buildNewMock(60));
  }

  function renderLesenStep(body) {
    const task = mockState.lesenTask;
    if (!task) {
      mockState.step = "sprachbausteine";
      renderBody();
      return;
    }
    const qs = task.questions || [];
    body.innerHTML = `
      ${renderStepBar()}
      <div class="card" style="padding:16px;margin-bottom:14px;">
        <div class="pill blue" style="margin-bottom:8px;">${escapeHtml(task.format_label || "Leseverstehen C1")}</div>
        <h3 style="margin:0 0 8px;">${escapeHtml(task.title)}</h3>
        <div style="white-space:pre-line;line-height:1.65;">${escapeHtml(task.text)}</div>
      </div>
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${qs
          .map((q, qi) => {
            const picked = mockState.lesenAnswers[q.id];
            return `
              <div class="card" style="padding:12px 14px;">
                <div style="font-weight:700;margin-bottom:8px;">${qi + 1}. ${escapeHtml(q.statement)}</div>
                <div style="display:flex;flex-wrap:wrap;gap:8px;">
                  ${(q.options || [])
                    .map(
                      (opt, oi) => `
                    <button type="button" class="filter-pill ${picked === oi ? "active" : ""}" data-mock-lesen-q="${escapeHtml(q.id)}" data-mock-lesen-opt="${oi}">
                      ${escapeHtml(opt)}
                    </button>
                  `
                    )
                    .join("")}
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
      <div style="display:flex;justify-content:flex-end;margin-top:16px;">
        <button type="button" class="btn blue" id="mockNextToSbBtn">Далі: Sprachbausteine →</button>
      </div>
    `;
    body.querySelectorAll("[data-mock-lesen-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        mockState.lesenAnswers[btn.dataset.mockLesenQ] = Number(btn.dataset.mockLesenOpt);
        renderBody();
      });
    });
    document.getElementById("mockNextToSbBtn").addEventListener("click", () => {
      mockState.step = "sprachbausteine";
      renderBody();
    });
  }

  function renderSprachbausteineStep(body) {
    const task = mockState.sbTask;
    if (!task) {
      mockState.step = "hoeren";
      renderBody();
      return;
    }
    const gaps = task.gaps || [];
    const formattedText = escapeHtml(task.text || "").replace(/\[(\d+)\]/g, (_, n) => {
      const gap = gaps.find((g) => String(g.num) === String(n));
      const pickedIdx = mockState.sbAnswers[String(n)];
      const chosenWord =
        gap && pickedIdx !== undefined ? gap.options[pickedIdx] : `___ (${n}) ___`;
      return `<strong class="pill ${pickedIdx !== undefined ? "blue" : "neutral"}" style="margin:0 2px;">[${n}] ${escapeHtml(chosenWord)}</strong>`;
    });

    body.innerHTML = `
      ${renderStepBar()}
      <div class="card" style="padding:16px;margin-bottom:14px;">
        <h3 style="margin:0 0 8px;">${escapeHtml(task.title)}</h3>
        <div style="white-space:pre-line;line-height:1.75;">${formattedText}</div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px;">
        ${gaps
          .map((g) => {
            const picked = mockState.sbAnswers[String(g.num)];
            return `
              <div class="card" style="padding:10px 12px;">
                <div style="font-weight:800;margin-bottom:6px;">Пропуск [${g.num}]</div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;">
                  ${(g.options || [])
                    .map(
                      (opt, oi) => `
                    <button type="button" class="filter-pill ${picked === oi ? "active" : ""}" data-mock-sb-num="${g.num}" data-mock-sb-opt="${oi}">
                      ${escapeHtml(opt)}
                    </button>
                  `
                    )
                    .join("")}
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
      <div style="display:flex;justify-content:space-between;margin-top:16px;gap:8px;">
        <button type="button" class="btn secondary" id="mockBackToLesenBtn">← Назад</button>
        <button type="button" class="btn blue" id="mockNextToHoerenBtn">Далі: Hören →</button>
      </div>
    `;
    body.querySelectorAll("[data-mock-sb-num]").forEach((btn) => {
      btn.addEventListener("click", () => {
        mockState.sbAnswers[btn.dataset.mockSbNum] = Number(btn.dataset.mockSbOpt);
        renderBody();
      });
    });
    document.getElementById("mockBackToLesenBtn").addEventListener("click", () => {
      mockState.step = "lesen";
      renderBody();
    });
    document.getElementById("mockNextToHoerenBtn").addEventListener("click", () => {
      mockState.step = "hoeren";
      renderBody();
    });
  }

  function renderHoerenStep(body) {
    const track = mockState.hoerenTrack;
    if (!track) {
      mockState.step = "schreiben";
      renderBody();
      return;
    }
    const qs = track.questions || [];
    const speakingNow = typeof window.isGermanSpeaking === "function" && window.isGermanSpeaking();
    const pausedNow = typeof window.isGermanPaused === "function" && window.isGermanPaused();

    body.innerHTML = `
      ${renderStepBar()}
      <div class="card" style="padding:16px;margin-bottom:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
          <span class="pill purple">${escapeHtml(track.format_label || "Hören C1")}</span>
          <span class="muted">Прослуховувань: <strong id="mockPlaysCount">${mockState.hoerenPlays} / 2</strong></span>
        </div>
        <h3 style="margin:0 0 6px;">${escapeHtml(track.title)}</h3>
        <p class="muted" style="margin:0 0 12px;">${escapeHtml(track.speaker_hint || "Уважно прослухай аудіо та дай відповіді на запитання нижче.")}</p>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <button type="button" class="btn green sm" id="mockPlayAudioBtn" ${mockState.hoerenPlays >= 2 ? "disabled" : ""}>
            🔊 ${mockState.hoerenPlays === 0 ? "Увімкнути аудіо (1/2)" : mockState.hoerenPlays === 1 ? "Прослухати вдруге (2/2)" : "Ліміт 2 прослуховування вичерпано"}
          </button>
          <button type="button" class="btn secondary sm" id="mockPauseAudioBtn" ${speakingNow ? "" : "disabled"}>
            ${pausedNow ? "▶ Продовжити" : "⏸ Пауза"}
          </button>
          <button type="button" class="btn secondary sm" id="mockStopAudioBtn">⏹ Стоп</button>
          <span class="muted" id="mockAudioProgress" style="font-size:0.8rem;"></span>
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${qs
          .map((q, qi) => {
            const picked = mockState.hoerenAnswers[qi];
            return `
              <div class="card" style="padding:12px 14px;">
                <div style="font-weight:700;margin-bottom:8px;">${qi + 1}. ${escapeHtml(q.question)}</div>
                <div style="display:flex;flex-direction:column;gap:6px;">
                  ${(q.options || [])
                    .map(
                      (opt, oi) => `
                    <button type="button" class="filter-pill ${picked === oi ? "active" : ""}" style="text-align:left;justify-content:flex-start;" data-mock-h-q="${qi}" data-mock-h-opt="${oi}">
                      ${escapeHtml(opt)}
                    </button>
                  `
                    )
                    .join("")}
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
      <div style="display:flex;justify-content:space-between;margin-top:16px;gap:8px;">
        <button type="button" class="btn secondary" id="mockBackToSbBtn">← Назад</button>
        <button type="button" class="btn blue" id="mockNextToSchreibenBtn">Далі: Schreiben →</button>
      </div>
    `;

    const playBtn = document.getElementById("mockPlayAudioBtn");
    const pauseBtn = document.getElementById("mockPauseAudioBtn");
    const progEl = document.getElementById("mockAudioProgress");

    playBtn.addEventListener("click", () => {
      if (mockState.hoerenPlays >= 2) return;
      if (typeof window.speakGerman !== "function") {
        showToast("Озвучка недоступна у цьому браузері.", "gold");
        return;
      }
      mockState.hoerenPlays += 1;
      const countEl = document.getElementById("mockPlaysCount");
      if (countEl) countEl.textContent = `${mockState.hoerenPlays} / 2`;
      playBtn.disabled = mockState.hoerenPlays >= 2;
      playBtn.textContent =
        mockState.hoerenPlays === 1
          ? "🔊 Прослухати вдруге (2/2)"
          : "🔊 Ліміт 2 прослуховування вичерпано";
      if (pauseBtn) {
        pauseBtn.disabled = false;
        pauseBtn.textContent = "⏸ Пауза";
      }
      window.speakGerman(track.script || "", playBtn, {
        rate: 0.96,
        onProgress: (idx, total) => {
          if (progEl) progEl.textContent = total > 1 ? `Речення ${idx}/${total}` : "Відтворюється...";
        },
        onEnd: () => {
          if (progEl) progEl.textContent = "✓ Завершено";
          if (pauseBtn) {
            pauseBtn.disabled = true;
            pauseBtn.textContent = "⏸ Пауза";
          }
        },
      });
    });

    pauseBtn.addEventListener("click", () => {
      if (typeof window.togglePauseGermanSpeech === "function") {
        window.togglePauseGermanSpeech();
        const isP = typeof window.isGermanPaused === "function" && window.isGermanPaused();
        pauseBtn.textContent = isP ? "▶ Продовжити" : "⏸ Пауза";
      }
    });

    document.getElementById("mockStopAudioBtn").addEventListener("click", () => {
      if (typeof window.stopGermanSpeech === "function") window.stopGermanSpeech();
      if (pauseBtn) {
        pauseBtn.disabled = true;
        pauseBtn.textContent = "⏸ Пауза";
      }
      if (progEl) progEl.textContent = "";
    });

    body.querySelectorAll("[data-mock-h-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        mockState.hoerenAnswers[Number(btn.dataset.mockHQ)] = Number(btn.dataset.mockHOpt);
        renderBody();
      });
    });
    document.getElementById("mockBackToSbBtn").addEventListener("click", () => {
      if (typeof window.stopGermanSpeech === "function") window.stopGermanSpeech();
      mockState.step = "sprachbausteine";
      renderBody();
    });
    document.getElementById("mockNextToSchreibenBtn").addEventListener("click", () => {
      if (typeof window.stopGermanSpeech === "function") window.stopGermanSpeech();
      mockState.step = "schreiben";
      renderBody();
    });
  }

  function renderSchreibenStep(body) {
    const task = mockState.schreibenTask;
    const words = mockState.schreibenText.trim()
      ? mockState.schreibenText.trim().split(/\s+/).length
      : 0;
    const sc = mockState.schreibenSelfScores;
    const totalRubric =
      sc.task_fulfillment + sc.coherence + sc.lexis_register + sc.grammar_accuracy;
    const hasAi = typeof window.hasGeminiKey === "function" && window.hasGeminiKey();

    body.innerHTML = `
      ${renderStepBar()}
      <div class="card" style="padding:16px;margin-bottom:14px;">
        <div class="pill blue" style="margin-bottom:6px;">${escapeHtml((task && task.part_label) || "Schreiben C1")}</div>
        <h3 style="margin:0 0 6px;">${escapeHtml((task && task.title) || "Stellungnahme C1")}</h3>
        <p style="margin:0 0 8px;">${escapeHtml((task && task.situation) || "Напиши аргументовану позицію рівня C1.")}</p>
        ${
          task && (task.points || []).length
            ? `<ul style="margin:0;padding-left:18px;">${task.points.map((p) => `<li>${escapeHtml(p)}</li>`).join("")}</ul>`
            : ""
        }
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
        <label for="mockSchreibenTextarea" style="font-weight:800;">Твоя відповідь німецькою</label>
        <span class="pill ${words >= 150 ? "green" : words >= 80 ? "blue" : "neutral"}" id="mockWordCount">${words} слів (ціль: 150+)</span>
      </div>
      <textarea id="mockSchreibenTextarea" rows="8" style="width:100%;padding:12px;border-radius:12px;border:1px solid var(--border);font-family:inherit;font-size:0.95rem;" placeholder="Sehr geehrte Damen und Herren, / Meines Erachtens...">${escapeHtml(mockState.schreibenText)}</textarea>

      <div class="card" style="padding:12px 14px;margin-top:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <strong id="mockSchreibenScoreHead">Оцінка Schreiben (${totalRubric} / 20 · ${Math.round((totalRubric / 20) * 100)}%)</strong>
          ${
            hasAi
              ? `<button type="button" class="btn purple sm" id="mockAiGradeSchreibenBtn" ${mockState.aiChecking ? "disabled" : ""}>${mockState.aiChecking ? "⏳ ШІ оцінює..." : "🤖 Оцінити з ШІ"}</button>`
              : `<span class="muted" style="font-size:0.82rem;">Самооцінка (або додай ключ Gemini для ШІ-оцінки)</span>`
          }
        </div>
        ${
          mockState.aiSchreibenFeedback
            ? `<div style="padding:10px 12px;border-radius:10px;background:var(--purple-soft);margin-bottom:10px;font-size:0.88rem;">${escapeHtml(mockState.aiSchreibenFeedback)}</div>`
            : ""
        }
        <div class="essay-criteria-inputs">
          ${[
            ["task_fulfillment", "1. Виконання завдання"],
            ["coherence", "2. Зв'язність тексту"],
            ["lexis_register", "3. Словник і регістр C1"],
            ["grammar_accuracy", "4. Граматична точність"],
          ]
            .map(
              ([k, lbl]) => `
            <div class="essay-crit-input">
              <div class="essay-crit-head"><span>${lbl}</span><strong id="mockScVal_${k}">${sc[k]}/5</strong></div>
              <input type="range" min="1" max="5" value="${sc[k]}" data-mock-crit="${k}" />
            </div>
          `
            )
            .join("")}
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;margin-top:16px;gap:8px;">
        <button type="button" class="btn secondary" id="mockBackToHoerenBtn">← Назад</button>
        <button type="button" class="btn green" id="mockFinishExamBtn">🏁 Завершити іспит і отримати бал</button>
      </div>
    `;

    const ta = document.getElementById("mockSchreibenTextarea");
    ta.addEventListener("input", () => {
      mockState.schreibenText = ta.value;
      const wc = ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0;
      const badge = document.getElementById("mockWordCount");
      if (badge) {
        badge.textContent = `${wc} слів (ціль: 150+)`;
        badge.className = `pill ${wc >= 150 ? "green" : wc >= 80 ? "blue" : "neutral"}`;
      }
    });

    body.querySelectorAll("[data-mock-crit]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const k = inp.dataset.mockCrit;
        mockState.schreibenSelfScores[k] = Number(inp.value);
        const valEl = document.getElementById(`mockScVal_${k}`);
        if (valEl) valEl.textContent = `${inp.value}/5`;
        const sum =
          mockState.schreibenSelfScores.task_fulfillment +
          mockState.schreibenSelfScores.coherence +
          mockState.schreibenSelfScores.lexis_register +
          mockState.schreibenSelfScores.grammar_accuracy;
        const headEl = document.getElementById("mockSchreibenScoreHead");
        if (headEl) {
          headEl.textContent = `Оцінка Schreiben (${sum} / 20 · ${Math.round((sum / 20) * 100)}%)`;
        }
      });
    });

    const aiBtn = document.getElementById("mockAiGradeSchreibenBtn");
    if (aiBtn) {
      aiBtn.addEventListener("click", async () => {
        if (!mockState.schreibenText.trim() || mockState.schreibenText.trim().split(/\s+/).length < 25) {
          showToast("Напиши хоча б 25 слів для ШІ-перевірки", "gold");
          return;
        }
        mockState.aiChecking = true;
        renderBody();
        try {
          const prompt =
            `Оціни німецький екзаменаційний текст рівня C1 (${mockState.moduleName}) за 4 критеріями (цілі числа від 1 до 5). ` +
            `Тема: ${(task && task.title) || "Stellungnahme"}.\n` +
            `Поверни ТІЛЬКИ JSON: {"scores":{"task_fulfillment":4,"coherence":4,"lexis_register":4,"grammar_accuracy":4},"feedback":"Короткий розбір українською (2-3 речення) з головним покращенням B2->C1"}\n\n` +
            `Текст:\n${mockState.schreibenText}`;
          const res = await window.askGeminiJson(prompt, { maxOutputTokens: 1024 });
          if (res && res.scores) {
            for (const k of ["task_fulfillment", "coherence", "lexis_register", "grammar_accuracy"]) {
              const v = Number(res.scores[k]);
              if (v >= 1 && v <= 5) mockState.schreibenSelfScores[k] = Math.round(v);
            }
          }
          if (res && res.feedback) mockState.aiSchreibenFeedback = String(res.feedback);
          showToast("🤖 ШІ оцінив твоє письмо!", "green");
        } catch (err) {
          showToast(
            typeof window.friendlyGeminiError === "function"
              ? window.friendlyGeminiError(err)
              : "Помилка ШІ-оцінки",
            "gold"
          );
        } finally {
          mockState.aiChecking = false;
          renderBody();
        }
      });
    }

    document.getElementById("mockBackToHoerenBtn").addEventListener("click", () => {
      mockState.step = "hoeren";
      renderBody();
    });
    document.getElementById("mockFinishExamBtn").addEventListener("click", finishMockExam);
  }

  async function finishMockExam() {
    stopTimer();
    if (typeof window.stopGermanSpeech === "function") window.stopGermanSpeech();

    const lesenQs = (mockState.lesenTask && mockState.lesenTask.questions) || [];
    const lesenOk = lesenQs.filter((q) => mockState.lesenAnswers[q.id] === q.correct).length;
    const lesenPct = lesenQs.length ? Math.round((lesenOk / lesenQs.length) * 100) : 0;

    const sbGaps = (mockState.sbTask && mockState.sbTask.gaps) || [];
    const sbOk = sbGaps.filter((g) => mockState.sbAnswers[String(g.num)] === g.correct).length;
    const sbPct = sbGaps.length ? Math.round((sbOk / sbGaps.length) * 100) : 0;

    const hoerenQs = (mockState.hoerenTrack && mockState.hoerenTrack.questions) || [];
    const hoerenOk = hoerenQs.filter((q, i) => mockState.hoerenAnswers[i] === q.correct_index).length;
    const hoerenPct = hoerenQs.length ? Math.round((hoerenOk / hoerenQs.length) * 100) : 0;

    const words = mockState.schreibenText.trim()
      ? mockState.schreibenText.trim().split(/\s+/).length
      : 0;
    const sc = mockState.schreibenSelfScores;
    const rawSchreibenPct = Math.round(
      ((sc.task_fulfillment + sc.coherence + sc.lexis_register + sc.grammar_accuracy) / 20) * 100
    );
    const schreibenPct = words === 0 ? 0 : words < 40 ? Math.min(40, rawSchreibenPct) : rawSchreibenPct;

    const sections = {
      lesen: lesenPct,
      sprachbausteine: sbPct,
      hoeren: hoerenPct,
      schreiben: schreibenPct,
    };

    state = await apiPost("/api/mock-exam/complete", {
      module: mockState.moduleId,
      sections,
    });
    mockState.finalResult = state.mock_exam_result || {
      sections,
      total_pct: Math.round((lesenPct + sbPct + hoerenPct + schreibenPct) / 4),
      passed: Math.round((lesenPct + sbPct + hoerenPct + schreibenPct) / 4) >= 60,
      xp_earned: 60,
    };
    mockState.step = "result";
    renderAll();
    renderBody();
    showToast(
      mockState.finalResult.passed
        ? `🎓 Bestanden (${mockState.finalResult.total_pct}%)! +${mockState.finalResult.xp_earned || 0} XP`
        : `📊 Пробний іспит завершено (${mockState.finalResult.total_pct}%) · +${mockState.finalResult.xp_earned || 0} XP`,
      mockState.finalResult.passed ? "green" : "blue"
    );
  }

  function extractSentenceAroundGap(text, gapNum, correctWord) {
    const marker = `[${gapNum}]`;
    const idx = String(text || "").indexOf(marker);
    if (idx === -1) return `... {{${correctWord}}} ...`;
    const parts = String(text).split(/(?<=[.!?])\s+|\n+/);
    const hit = parts.find((p) => p.includes(marker));
    if (!hit) return `... {{${correctWord}}} ...`;
    const cleaned = hit
      .replace(marker, `{{${correctWord}}}`)
      .replace(/\[\d+\]/g, "...")
      .trim();
    return cleaned;
  }

  function renderReviewSectionHtml() {
    const tab = mockState.reviewTab || "lesen";

    const lesenQs = (mockState.lesenTask && mockState.lesenTask.questions) || [];
    const lesenErr = lesenQs.filter((q) => mockState.lesenAnswers[q.id] !== q.correct).length;
    const sbGaps = (mockState.sbTask && mockState.sbTask.gaps) || [];
    const sbErr = sbGaps.filter((g) => mockState.sbAnswers[String(g.num)] !== g.correct).length;
    const hoerenQs = (mockState.hoerenTrack && mockState.hoerenTrack.questions) || [];
    const hoerenErr = hoerenQs.filter((q, i) => mockState.hoerenAnswers[i] !== q.correct_index).length;

    let contentHtml = "";
    if (tab === "lesen") {
      contentHtml = lesenQs
        .map((q, qi) => {
          const picked = mockState.lesenAnswers[q.id];
          const ok = picked === q.correct;
          const userLbl = picked !== undefined ? (q.options || [])[picked] : "не обрано";
          const rightLbl = (q.options || [])[q.correct] || "";
          return `
            <div class="sb-exp-item ${ok ? "ok" : "err"}">
              <div class="sb-exp-head">
                <strong>${qi + 1}. ${escapeHtml(q.statement)}</strong>
                <span>${ok ? "✅ Правильно" : `❌ Твоя: ${escapeHtml(userLbl)} · Вірно: ${escapeHtml(rightLbl)}`}</span>
              </div>
              ${q.explanation_uk ? `<div class="sb-exp-note">💡 ${escapeHtml(q.explanation_uk)}</div>` : ""}
            </div>
          `;
        })
        .join("");
    } else if (tab === "sprachbausteine") {
      contentHtml = sbGaps
        .map((g) => {
          const picked = mockState.sbAnswers[String(g.num)];
          const ok = picked === g.correct;
          const userLbl = picked !== undefined ? (g.options || [])[picked] : "не обрано";
          const rightLbl = (g.options || [])[g.correct] || "";
          const key = `sb_${g.num}`;
          const alreadySaved = Boolean(mockState.savedCardKeys[key]);
          return `
            <div class="sb-exp-item ${ok ? "ok" : "err"}">
              <div class="sb-exp-head">
                <strong>[${g.num}] ${escapeHtml(rightLbl)}</strong>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <span>${ok ? "✅ Правильно" : `❌ Обрано: ${escapeHtml(userLbl)}`}</span>
                  <button type="button" class="btn secondary sm" data-mock-add-sb-card="${g.num}" ${alreadySaved ? "disabled" : ""}>
                    ${alreadySaved ? "✓ У картках" : "+ У картки"}
                  </button>
                </div>
              </div>
              ${g.explanation_uk ? `<div class="sb-exp-note">💡 ${escapeHtml(g.explanation_uk)}</div>` : ""}
            </div>
          `;
        })
        .join("");
    } else if (tab === "hoeren") {
      const track = mockState.hoerenTrack || {};
      const qRows = hoerenQs
        .map((q, qi) => {
          const picked = mockState.hoerenAnswers[qi];
          const ok = picked === q.correct_index;
          const userLbl = picked !== undefined ? (q.options || [])[picked] : "не обрано";
          const rightLbl = (q.options || [])[q.correct_index] || "";
          return `
            <div class="sb-exp-item ${ok ? "ok" : "err"}">
              <div class="sb-exp-head">
                <strong>${qi + 1}. ${escapeHtml(q.question)}</strong>
                <span>${ok ? "✅ Правильно" : `❌ Твоя: ${escapeHtml(userLbl)}`}</span>
              </div>
              ${!ok ? `<div class="sb-exp-note"><strong>Правильна відповідь:</strong> ${escapeHtml(rightLbl)}</div>` : ""}
              ${q.explanation_uk ? `<div class="sb-exp-note">💡 ${escapeHtml(q.explanation_uk)}</div>` : ""}
            </div>
          `;
        })
        .join("");

      const phrases = (track.key_phrases || [])
        .map((p, idx) => {
          const key = `hp_${idx}`;
          const saved = Boolean(mockState.savedCardKeys[key]);
          return `
            <div class="listening-phrase-row" style="margin-top:6px;">
              <div>
                <strong>${escapeHtml(p.word)}</strong> — <span>${escapeHtml(p.translation_uk || "")}</span>
              </div>
              <button type="button" class="btn secondary sm" data-mock-add-hp-card="${idx}" ${saved ? "disabled" : ""}>
                ${saved ? "✓ У картках" : "+ У картки"}
              </button>
            </div>
          `;
        })
        .join("");

      contentHtml = `
        ${qRows}
        ${
          phrases
            ? `<div style="margin-top:10px;"><strong>💎 Ключові фрази C1 з аудіо:</strong>${phrases}</div>`
            : ""
        }
        ${
          track.script
            ? `<details style="margin-top:10px;"><summary style="cursor:pointer;font-weight:700;">📜 Показати транскрипт аудіо</summary><div class="listening-transcript" style="margin-top:8px;">${escapeHtml(track.script)}</div></details>`
            : ""
        }
      `;
    }

    return `
      <div class="card" style="padding:14px 16px;margin:14px 0;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <strong>📋 Детальний розбір відповідей</strong>
          <div class="filter-pills">
            <button type="button" class="filter-pill ${tab === "lesen" ? "active" : ""}" data-mock-rev-tab="lesen">
              📖 Lesen ${lesenErr ? `(${lesenErr} пом.)` : "✓"}
            </button>
            <button type="button" class="filter-pill ${tab === "sprachbausteine" ? "active" : ""}" data-mock-rev-tab="sprachbausteine">
              🧩 Sprachbausteine ${sbErr ? `(${sbErr} пом.)` : "✓"}
            </button>
            <button type="button" class="filter-pill ${tab === "hoeren" ? "active" : ""}" data-mock-rev-tab="hoeren">
              🎧 Hören ${hoerenErr ? `(${hoerenErr} пом.)` : "✓"}
            </button>
          </div>
        </div>
        <div class="sb-exp-list">${contentHtml || `<p class="muted">Немає запитань у цій секції.</p>`}</div>
      </div>
    `;
  }

  function renderResultStep(body) {
    const res = mockState.finalResult;
    const secs = res.sections || {};
    const items = [
      { key: "lesen", icon: "📖", label: "Leseverstehen", pct: secs.lesen || 0 },
      { key: "sprachbausteine", icon: "🧩", label: "Sprachbausteine", pct: secs.sprachbausteine || 0 },
      { key: "hoeren", icon: "🎧", label: "Hörverstehen", pct: secs.hoeren || 0 },
      { key: "schreiben", icon: "✍️", label: "Schreiben", pct: secs.schreiben || 0 },
    ];
    const weakest = items.slice().sort((a, b) => a.pct - b.pct)[0];
    const hasEssayText = Boolean(mockState.schreibenText && mockState.schreibenText.trim());

    body.innerHTML = `
      <div class="mock-result-banner ${res.passed ? "passed" : "failed"}">
        <div style="font-weight:800;font-size:0.9rem;">
          ${res.passed ? "🏆 BESTANDEN · ІСПИТ СКЛАДЕНО" : "📈 ПОТРІБНА ДОДАТКОВА ПРАКТИКА (поріг: 60%)"}
        </div>
        <div class="mock-score-big">${res.total_pct}%</div>
        <div class="muted">+${res.xp_earned || 0} XP зараховано у профіль та 5 навичок C1</div>
      </div>

      <div class="mock-breakdown-grid">
        ${items
          .map(
            (it) => `
          <div class="mock-breakdown-card">
            <div style="font-size:1.4rem;">${it.icon}</div>
            <strong>${it.label}</strong>
            <div style="font-size:1.3rem;font-weight:900;color:${it.pct >= 60 ? "var(--green)" : "var(--gold)"};margin-top:4px;">${it.pct}%</div>
          </div>
        `
          )
          .join("")}
      </div>

      ${renderReviewSectionHtml()}

      <div class="card" style="padding:14px 16px;margin:14px 0;">
        <strong>💡 Рекомендація тренера C1:</strong>
        <p class="muted" style="margin:6px 0 10px;">
          Найслабша секція у цій спробі — <strong>${weakest.icon} ${weakest.label} (${weakest.pct}%)</strong>. Пройди 1–2 прицільних тренування в цьому розділі, щоб упевнено перекрити поріг 60%+.
        </p>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          ${
            hasEssayText
              ? `<button type="button" class="btn green sm" id="mockSaveEssayBtn" ${mockState.essaySaved ? "disabled" : ""}>${mockState.essaySaved ? "✓ Есей збережено в Журнал" : "💾 Зберегти есей у Журнал"}</button>`
              : ""
          }
          <button type="button" class="btn blue sm" id="mockPracticeWeakBtn">⚡ Потренувати ${weakest.label}</button>
          <button type="button" class="btn secondary sm" id="mockRetryBtn">🔄 Ще одна спроба</button>
        </div>
      </div>
    `;

    body.querySelectorAll("[data-mock-rev-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        mockState.reviewTab = btn.dataset.mockRevTab;
        renderBody();
      });
    });

    body.querySelectorAll("[data-mock-add-sb-card]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const num = Number(btn.dataset.mockAddSbCard);
        const gap = ((mockState.sbTask && mockState.sbTask.gaps) || []).find((g) => g.num === num);
        if (!gap) return;
        const rightWord = (gap.options || [])[gap.correct] || "";
        const sentenceCloze = extractSentenceAroundGap(mockState.sbTask.text, num, rightWord);
        state = await apiPost("/api/srs/add", {
          module: mockState.moduleId,
          category: "Grammatik",
          sentence_cloze: sentenceCloze,
          answer: rightWord,
          hint_uk: "встав потрібну C1-конструкцію",
          translation_uk: (gap.explanation_uk || "").slice(0, 140),
          note: `Із пробного іспиту (Sprachbausteine): ${gap.explanation_uk || ""}`,
        });
        mockState.savedCardKeys[`sb_${num}`] = true;
        showToast(`💎 Фразу «${rightWord}» додано в Картотеку!`, "green");
        renderAll();
        renderBody();
      });
    });

    body.querySelectorAll("[data-mock-add-hp-card]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const idx = Number(btn.dataset.mockAddHpCard);
        const p = ((mockState.hoerenTrack && mockState.hoerenTrack.key_phrases) || [])[idx];
        if (!p) return;
        state = await apiPost("/api/srs/add", {
          module: mockState.moduleId,
          category: "Wortschatz",
          sentence_cloze: `Im Hörtext: {{${p.word}}}.`,
          answer: p.word,
          hint_uk: p.translation_uk || "зворот C1",
          translation_uk: p.translation_uk || "",
          note: p.note || "Із пробного іспиту (Hören C1)",
        });
        mockState.savedCardKeys[`hp_${idx}`] = true;
        showToast(`💎 Фразу «${p.word}» додано в Картотеку!`, "green");
        renderAll();
        renderBody();
      });
    });

    const saveEssayBtn = document.getElementById("mockSaveEssayBtn");
    if (saveEssayBtn && !mockState.essaySaved) {
      saveEssayBtn.addEventListener("click", async () => {
        saveEssayBtn.disabled = true;
        const taskTitle = (mockState.schreibenTask && mockState.schreibenTask.title) || "Stellungnahme C1";
        state = await apiPost("/api/essays/add", {
          module: mockState.moduleId,
          topic_title: `[Пробний іспит] ${taskTitle}`,
          text: mockState.schreibenText.trim(),
          scores: { ...mockState.schreibenSelfScores },
          feedback:
            mockState.aiSchreibenFeedback ||
            `Написано під час пробного іспиту (${mockState.finalResult.total_pct}%).`,
        });
        mockState.essaySaved = true;
        showToast("💾 Есей збережено в Журнал Schreiben!", "green");
        renderAll();
        renderBody();
      });
    }

    document.getElementById("mockPracticeWeakBtn").addEventListener("click", () => {
      document.getElementById("mockExamCloseBtn").click();
      if (weakest.key === "lesen" && typeof window.openExamReadingModal === "function") {
        window.openExamReadingModal();
      } else if (weakest.key === "sprachbausteine" && typeof window.openSprachbausteineModal === "function") {
        window.openSprachbausteineModal();
      } else if (weakest.key === "hoeren" && typeof window.openListeningModal === "function") {
        window.openListeningModal();
      } else if (typeof window.setExamSubtab === "function") {
        setActiveTab("exam");
        window.setExamSubtab("schreiben");
      }
    });
    document.getElementById("mockRetryBtn").addEventListener("click", () => {
      mockState = null;
      renderBody();
    });
  }

  function renderBody() {
    const body = document.getElementById("mockExamBody");
    if (!body) return;
    if (!mockState) {
      renderIntro(body);
      return;
    }
    if (mockState.step === "lesen") renderLesenStep(body);
    else if (mockState.step === "sprachbausteine") renderSprachbausteineStep(body);
    else if (mockState.step === "hoeren") renderHoerenStep(body);
    else if (mockState.step === "schreiben") renderSchreibenStep(body);
    else renderResultStep(body);
  }

  function openMockExamModal() {
    ensureModal();
    stopTimer();
    mockState = null;
    renderBody();
    document.getElementById("mockExamOverlay").hidden = false;
    document.body.style.overflow = "hidden";
  }

  window.openMockExamModal = openMockExamModal;
})();
