/* Interactive Hören (Listening C1) modal:
 * - de-DE TTS player with sentence chunking, pause/resume, voice selector, transcript toggle
 * - Standard MCQ comprehension quiz (Goethe C1 / DTB C1)
 * - DTB C1 Beruf "Hören und Schreiben" (5-minute structured phone note with fact check & optional AI review)
 * - 1-click C1 vocabulary saving.
 */

(function () {
  let activeTrackId = null;
  let playbackRate = 0.95;
  let playCount = 0;
  let transcriptVisible = false;
  let checkedAnswers = false;
  let selectedAnswers = {};
  let phoneNoteInputs = {};
  let phoneNoteScore = null; // { matched, total, pct, fieldResults }
  let noteTimerSec = 300;
  let noteTimerRunning = false;
  let noteTimerHandle = null;
  let aiNoteFeedback = "";
  let aiNoteChecking = false;

  function stopNoteTimer() {
    noteTimerRunning = false;
    if (noteTimerHandle) {
      clearInterval(noteTimerHandle);
      noteTimerHandle = null;
    }
  }

  function fmtClock(sec) {
    const s = Math.max(0, Number(sec || 0));
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }

  function ensureModal() {
    if (document.getElementById("listeningModalOverlay")) return;
    const overlay = document.createElement("div");
    overlay.id = "listeningModalOverlay";
    overlay.className = "modal-overlay";
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="modal-card modal-card-wide listening-modal" role="dialog" aria-modal="true" aria-labelledby="listeningModalTitle">
        <div class="modal-header">
          <div class="modal-title-wrap">
            <h2 id="listeningModalTitle">🎧 Аудіювання (Hören C1)</h2>
            <p class="muted" id="listeningModalSubtitle">Слухай у темпі екзамену, відповідай на питання, тренуй телефонну нотатку DTB C1 та зберігай звороти</p>
          </div>
          <button type="button" class="modal-close-btn" id="listeningCloseBtn" aria-label="Закрити">✕</button>
        </div>
        <div id="listeningModalBody" class="listening-modal-body"></div>
      </div>
    `;
    document.body.appendChild(overlay);

    const close = () => {
      stopNoteTimer();
      if (typeof window.stopGermanSpeech === "function") {
        window.stopGermanSpeech();
      }
      overlay.hidden = true;
    };
    overlay.querySelector("#listeningCloseBtn").addEventListener("click", close);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close();
    });
  }

  function getTracks() {
    return (state && state.listening_tasks && state.listening_tasks.tracks) || [];
  }

  function getCompletedSet() {
    return new Set((state && state.profile && state.profile.completed_listenings) || []);
  }

  function selectTrack(trackId) {
    stopNoteTimer();
    if (typeof window.stopGermanSpeech === "function") {
      window.stopGermanSpeech();
    }
    activeTrackId = trackId;
    playCount = 0;
    transcriptVisible = false;
    checkedAnswers = false;
    selectedAnswers = {};
    phoneNoteInputs = {};
    phoneNoteScore = null;
    aiNoteFeedback = "";
    aiNoteChecking = false;
    const tr = getTracks().find((t) => t.id === trackId);
    noteTimerSec = ((tr && Number(tr.time_minutes)) || 5) * 60;
    renderBody();
  }

  function evaluatePhoneNote(track) {
    const fields = track.note_fields || [];
    let matched = 0;
    let total = 0;
    const fieldResults = {};

    for (const f of fields) {
      const val = String(phoneNoteInputs[f.id] || "").toLowerCase();
      const groups = f.keywords || [];
      let fMatched = 0;
      for (const grp of groups) {
        total += 1;
        const hit = grp.some((kw) => val.includes(String(kw).toLowerCase()));
        if (hit) {
          matched += 1;
          fMatched += 1;
        }
      }
      fieldResults[f.id] = {
        matched: fMatched,
        total: groups.length,
        ok: groups.length === 0 || fMatched >= Math.ceil(groups.length * 0.66),
      };
    }

    const pct = total ? Math.round((matched / total) * 100) : 0;
    return { matched, total, pct, fieldResults };
  }

  function renderPhoneNoteSection(track, isDone) {
    const fields = track.note_fields || [];
    const hasAi = typeof window.hasGeminiKey === "function" && window.hasGeminiKey();

    const fieldsHtml = fields
      .map((f) => {
        const val = phoneNoteInputs[f.id] || "";
        const res = phoneNoteScore && phoneNoteScore.fieldResults[f.id];
        const statusCls = res ? (res.ok ? "ok" : "err") : "";
        return `
          <div class="phone-note-field ${statusCls}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
              <label for="pn_${escapeHtml(f.id)}" style="font-weight:700;font-size:0.88rem;">${escapeHtml(f.label_uk)}</label>
              ${
                res
                  ? `<span class="pill ${res.ok ? "green" : "gold"}">${res.matched}/${res.total} фактів</span>`
                  : ""
              }
            </div>
            <textarea
              id="pn_${escapeHtml(f.id)}"
              data-pn-field="${escapeHtml(f.id)}"
              rows="2"
              class="speaking-transcript-area"
              placeholder="${escapeHtml(f.placeholder_de || "")}"
              ${checkedAnswers ? "readonly" : ""}
            >${escapeHtml(val)}</textarea>
            ${
              checkedAnswers
                ? `<div class="listening-exp" style="margin-top:6px;">
                     <strong>Зразок C1:</strong> ${escapeHtml(f.model_answer || "")}<br/>
                     <span class="muted">💡 ${escapeHtml(f.explanation_uk || "")}</span>
                   </div>`
                : ""
            }
          </div>
        `;
      })
      .join("");

    return `
      <div class="listening-section">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <h4 style="margin:0;">📝 Телефонна нотатка (DTB C1 · Hören und Schreiben)</h4>
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="pill ${noteTimerSec <= 60 ? "red" : "blue"}" id="pnTimerBadge">⏱️ ${fmtClock(noteTimerSec)}</span>
            <button type="button" class="btn secondary sm" id="pnTimerBtn">${noteTimerRunning ? "⏸ Пауза" : "▶ Таймер 5 хв"}</button>
          </div>
        </div>
        ${
          phoneNoteScore
            ? `<div class="pill ${phoneNoteScore.pct >= 70 ? "green" : "gold"}" style="margin-bottom:10px;">
                 Повнота фактів: ${phoneNoteScore.matched} / ${phoneNoteScore.total} (${phoneNoteScore.pct}%)
               </div>`
            : ""
        }
        <div class="phone-note-grid">${fieldsHtml}</div>
        ${
          aiNoteFeedback
            ? `<div class="listening-exp" style="margin-top:10px;">🤖 <strong>Оцінка стилю від ШІ:</strong> ${escapeHtml(aiNoteFeedback)}</div>`
            : ""
        }
        <div class="listening-quiz-actions" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;">
          ${
            !checkedAnswers
              ? `<button type="button" id="pnCheckBtn" class="btn blue">✅ Перевірити нотатку</button>`
              : `<button type="button" id="listeningCompleteBtn" class="btn green">${isDone ? "✓ Вже зараховано" : "🏆 Зарахувати завдання (+25 XP)"}</button>
                 <button type="button" id="pnRetryBtn" class="btn secondary sm">🔄 Спробувати ще раз</button>
                 ${
                   hasAi
                     ? `<button type="button" id="pnAiReviewBtn" class="btn purple sm" ${aiNoteChecking ? "disabled" : ""}>${aiNoteChecking ? "⏳ ШІ перевіряє..." : "🤖 Перевірити стиль C1 з ШІ"}</button>`
                     : ""
                 }`
          }
        </div>
      </div>
    `;
  }

  function renderBody() {
    const body = document.getElementById("listeningModalBody");
    if (!body || !state) return;

    const tracks = getTracks();
    if (tracks.length === 0) {
      body.innerHTML = `<p class="muted">Аудіо-завдання ще не завантажені.</p>`;
      return;
    }

    if (!activeTrackId || !tracks.some((t) => t.id === activeTrackId)) {
      activeTrackId = tracks[0].id;
    }
    const track = tracks.find((t) => t.id === activeTrackId);
    const completed = getCompletedSet();
    const isDone = completed.has(track.id);
    const isPhoneNote = track.task_type === "phone_note";
    const speakingNow = typeof window.isGermanSpeaking === "function" && window.isGermanSpeaking();
    const pausedNow = typeof window.isGermanPaused === "function" && window.isGermanPaused();

    const trackPills = tracks
      .map((t, idx) => {
        const doneMark = completed.has(t.id) ? "✅ " : "";
        const typeMark = t.task_type === "phone_note" ? "📝 " : "";
        const activeCls = t.id === track.id ? "active" : "";
        return `<button type="button" class="listening-track-pill ${activeCls}" data-track-id="${escapeHtml(t.id)}">${doneMark}${typeMark}${idx + 1}. ${escapeHtml(t.title)}</button>`;
      })
      .join("");

    const speedButtons = [
      { rate: 0.85, label: "0.85× Повільніше" },
      { rate: 0.95, label: "0.95× Норма" },
      { rate: 1.1, label: "1.10× Темп C1" },
    ]
      .map(
        (s) =>
          `<button type="button" class="filter-pill ${playbackRate === s.rate ? "active" : ""}" data-speed="${s.rate}">${s.label}</button>`
      )
      .join("");

    const questionsHtml = (track.questions || [])
      .map((q, qIdx) => {
        const chosen = selectedAnswers[qIdx];
        const optionsHtml = (q.options || [])
          .map((opt, oIdx) => {
            let cls = "listening-opt";
            if (checkedAnswers) {
              if (oIdx === q.correct_index) cls += " correct";
              else if (chosen === oIdx) cls += " wrong";
            }
            return `
              <label class="${cls}">
                <input type="radio" name="listen_q_${qIdx}" value="${oIdx}" ${chosen === oIdx ? "checked" : ""} ${checkedAnswers ? "disabled" : ""} />
                <span>${escapeHtml(opt)}</span>
              </label>
            `;
          })
          .join("");

        const expHtml =
          checkedAnswers && q.explanation_uk
            ? `<div class="listening-exp">💡 ${escapeHtml(q.explanation_uk)}</div>`
            : "";

        return `
          <div class="listening-q-card">
            <div class="listening-q-title">${qIdx + 1}. ${escapeHtml(q.question)}</div>
            <div class="listening-opts">${optionsHtml}</div>
            ${expHtml}
          </div>
        `;
      })
      .join("");

    const phrasesHtml = (track.key_phrases || [])
      .map(
        (p, idx) => `
          <div class="listening-phrase-row">
            <div>
              <strong>${escapeHtml(p.word)}</strong> — <span>${escapeHtml(p.translation_uk)}</span>
              ${p.note ? `<div class="muted" style="font-size:0.8rem;">${escapeHtml(p.note)}</div>` : ""}
            </div>
            <div class="vocab-item-actions">
              <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(p.word)}" title="Озвучити">🔊</button>
              <button type="button" class="btn secondary sm" data-add-phrase="${idx}">+ У словничок</button>
            </div>
          </div>
        `
      )
      .join("");

    let scoreBanner = "";
    if (checkedAnswers && !isPhoneNote) {
      const totalQ = (track.questions || []).length;
      const rightQ = (track.questions || []).filter((q, i) => selectedAnswers[i] === q.correct_index).length;
      scoreBanner = `<div class="pill ${rightQ === totalQ ? "green" : "gold"}" style="margin-bottom:10px;">Результат: ${rightQ} / ${totalQ} правильних</div>`;
    }

    body.innerHTML = `
      <div class="listening-track-strip">
        ${trackPills}
        <button type="button" class="listening-track-pill ai-gen-tab-btn" id="listeningAiGenBtn">✨ Нове аудіо з ШІ</button>
      </div>

      <div class="listening-player-card">
        <div class="srs-tags" style="margin-bottom:8px;">
          <span class="pill blue">${escapeHtml(track.format_label || "Hören C1")}</span>
          <span class="pill purple">${escapeHtml(track.level || "C1")}</span>
          ${isDone ? `<span class="pill green">✅ Пройдено</span>` : ""}
          <span class="muted" id="listeningPlayCount" style="font-size:0.82rem;">Прослухано: ${playCount}</span>
          <span class="muted" id="listeningAudioProgress" style="font-size:0.82rem;"></span>
        </div>
        <h3 style="margin:0 0 4px;">${escapeHtml(track.title)}</h3>
        <p class="muted" style="margin:0 0 12px; font-size:0.86rem;">${escapeHtml(track.speaker_hint || "")}</p>

        <div class="listening-controls">
          <button type="button" id="listeningPlayBtn" class="btn green">🔊 Прослухати аудіо</button>
          <button type="button" id="listeningPauseBtn" class="btn secondary sm" ${speakingNow ? "" : "disabled"}>${pausedNow ? "▶ Продовжити" : "⏸ Пауза"}</button>
          <button type="button" id="listeningStopBtn" class="btn secondary sm">⏹️ Зупинити</button>
          <div class="listening-speeds">${speedButtons}</div>
        </div>

        <div id="listeningVoicePrefsSlot" style="margin-top:10px;"></div>

        <div style="margin-top:10px;">
          <button type="button" id="listeningTranscriptToggle" class="btn secondary sm">
            ${transcriptVisible ? "🙈 Сховати транскрипт" : "👁️ Показати транскрипт"}
          </button>
          <div id="listeningTranscriptBox" class="listening-transcript" ${transcriptVisible ? "" : "hidden"}>
            ${escapeHtml(track.script || "")}
          </div>
        </div>
      </div>

      ${
        isPhoneNote
          ? renderPhoneNoteSection(track, isDone)
          : `
        <div class="listening-section">
          <h4>Питання на розуміння (Hörverstehen)</h4>
          ${scoreBanner}
          ${questionsHtml}
          <div class="listening-quiz-actions">
            ${
              !checkedAnswers
                ? `<button type="button" id="listeningCheckBtn" class="btn blue">✅ Перевірити відповіді</button>`
                : `<button type="button" id="listeningCompleteBtn" class="btn green">${isDone ? "✓ Вже зараховано" : "🏆 Зарахувати аудіювання (+25 XP)"}</button>`
            }
          </div>
        </div>
      `
      }

      ${
        phrasesHtml
          ? `<div class="listening-section">
               <h4>Ключові звороти C1 з аудіо</h4>
               <div class="listening-phrases-list">${phrasesHtml}</div>
             </div>`
          : ""
      }
    `;

    const voiceSlot = body.querySelector("#listeningVoicePrefsSlot");
    if (voiceSlot && typeof window.renderSpeechPrefsControl === "function") {
      window.renderSpeechPrefsControl(voiceSlot);
    }

    body.querySelectorAll("[data-track-id]").forEach((btn) => {
      btn.addEventListener("click", () => selectTrack(btn.dataset.trackId));
    });

    const aiGenBtn = body.querySelector("#listeningAiGenBtn");
    if (aiGenBtn) {
      aiGenBtn.addEventListener("click", async () => {
        if (typeof window.generateAiListeningTrack !== "function") return;
        aiGenBtn.disabled = true;
        aiGenBtn.textContent = "⏳ Генерую...";
        try {
          const item = await window.generateAiListeningTrack();
          if (item) {
            selectTrack(item.id);
            showToast("✨ Нове аудіо-завдання готове!", "green");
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

    body.querySelectorAll("[data-speed]").forEach((btn) => {
      btn.addEventListener("click", () => {
        playbackRate = Number(btn.dataset.speed) || 0.95;
        renderBody();
      });
    });

    const pauseBtn = body.querySelector("#listeningPauseBtn");
    const progEl = body.querySelector("#listeningAudioProgress");

    body.querySelector("#listeningPlayBtn").addEventListener("click", (e) => {
      if (typeof window.speakGerman === "function") {
        playCount += 1;
        const countEl = body.querySelector("#listeningPlayCount");
        if (countEl) countEl.textContent = `Прослухано: ${playCount}`;
        if (pauseBtn) {
          pauseBtn.disabled = false;
          pauseBtn.textContent = "⏸ Пауза";
        }
        window.speakGerman(track.script || "", e.currentTarget, {
          rate: playbackRate,
          onProgress: (idx, total) => {
            if (progEl) progEl.textContent = total > 1 ? `· Речення ${idx}/${total}` : "";
          },
          onEnd: () => {
            if (progEl) progEl.textContent = "· ✓ Готово";
            if (pauseBtn) {
              pauseBtn.disabled = true;
              pauseBtn.textContent = "⏸ Пауза";
            }
          },
        });
      }
    });

    if (pauseBtn) {
      pauseBtn.addEventListener("click", () => {
        if (typeof window.togglePauseGermanSpeech === "function") {
          window.togglePauseGermanSpeech();
          const isP = typeof window.isGermanPaused === "function" && window.isGermanPaused();
          pauseBtn.textContent = isP ? "▶ Продовжити" : "⏸ Пауза";
        }
      });
    }

    body.querySelector("#listeningStopBtn").addEventListener("click", () => {
      if (typeof window.stopGermanSpeech === "function") {
        window.stopGermanSpeech();
      }
      if (pauseBtn) {
        pauseBtn.disabled = true;
        pauseBtn.textContent = "⏸ Пауза";
      }
      if (progEl) progEl.textContent = "";
    });

    body.querySelector("#listeningTranscriptToggle").addEventListener("click", () => {
      transcriptVisible = !transcriptVisible;
      renderBody();
    });

    if (isPhoneNote) {
      body.querySelectorAll("[data-pn-field]").forEach((ta) => {
        ta.addEventListener("input", () => {
          phoneNoteInputs[ta.dataset.pnField] = ta.value;
        });
      });

      const pnTimerBtn = body.querySelector("#pnTimerBtn");
      if (pnTimerBtn) {
        pnTimerBtn.addEventListener("click", () => {
          if (noteTimerRunning) {
            stopNoteTimer();
            renderBody();
          } else {
            noteTimerRunning = true;
            pnTimerBtn.textContent = "⏸ Пауза";
            noteTimerHandle = setInterval(() => {
              if (noteTimerSec > 0) {
                noteTimerSec -= 1;
                const b = document.getElementById("pnTimerBadge");
                if (b) {
                  b.textContent = `⏱️ ${fmtClock(noteTimerSec)}`;
                  b.className = `pill ${noteTimerSec <= 60 ? "red" : "blue"}`;
                }
              } else {
                stopNoteTimer();
                showToast("⏰ 5 хвилин на телефонну нотатку вийшло!", "gold");
                renderBody();
              }
            }, 1000);
          }
        });
      }

      const pnCheckBtn = body.querySelector("#pnCheckBtn");
      if (pnCheckBtn) {
        pnCheckBtn.addEventListener("click", () => {
          const filledAny = Object.values(phoneNoteInputs).some((v) => String(v || "").trim());
          if (!filledAny) {
            showToast("Заповни хоча б кілька полів нотатки перед перевіркою.", "gold");
            return;
          }
          stopNoteTimer();
          phoneNoteScore = evaluatePhoneNote(track);
          checkedAnswers = true;
          renderBody();
        });
      }

      const pnRetryBtn = body.querySelector("#pnRetryBtn");
      if (pnRetryBtn) {
        pnRetryBtn.addEventListener("click", () => selectTrack(track.id));
      }

      const pnAiBtn = body.querySelector("#pnAiReviewBtn");
      if (pnAiBtn) {
        pnAiBtn.addEventListener("click", async () => {
          aiNoteChecking = true;
          renderBody();
          try {
            const noteSummary = (track.note_fields || [])
              .map((f) => `${f.label_uk}: ${phoneNoteInputs[f.id] || "(порожньо)"}`)
              .join("\n");
            const prompt =
              `Оціни коротку ділову телефонну нотатку формату DTB C1 «Hören und Schreiben».\n` +
              `Оригінал аудіо:\n${track.script}\n\nНотатка студентки:\n${noteSummary}\n\n` +
              `Поверни ТІЛЬКИ JSON: {"feedback":"2-3 речення українською: які ключові факти передано точно, чого не вистачає та 1 покращення формулювання на рівень C1"}`;
            const res = await window.askGeminiJson(prompt, { maxOutputTokens: 700 });
            aiNoteFeedback = String((res && res.feedback) || "").trim();
            showToast("🤖 ШІ перевірив твою телефонну нотатку!", "green");
          } catch (err) {
            showToast(
              typeof window.friendlyGeminiError === "function"
                ? window.friendlyGeminiError(err)
                : "Помилка ШІ-перевірки",
              "gold"
            );
          } finally {
            aiNoteChecking = false;
            renderBody();
          }
        });
      }
    } else {
      body.querySelectorAll("input[type='radio']").forEach((inp) => {
        inp.addEventListener("change", () => {
          const qIdx = Number(inp.name.replace("listen_q_", ""));
          selectedAnswers[qIdx] = Number(inp.value);
        });
      });

      const checkBtn = body.querySelector("#listeningCheckBtn");
      if (checkBtn) {
        checkBtn.addEventListener("click", () => {
          const total = (track.questions || []).length;
          if (Object.keys(selectedAnswers).length < total) {
            showToast("Обери відповідь на всі питання перед перевіркою.", "gold");
            return;
          }
          checkedAnswers = true;
          renderBody();
        });
      }
    }

    const completeBtn = body.querySelector("#listeningCompleteBtn");
    if (completeBtn && !isDone) {
      completeBtn.addEventListener("click", async () => {
        let accuracyPct = null;
        if (isPhoneNote && phoneNoteScore) {
          accuracyPct = phoneNoteScore.pct;
        } else {
          const totalQ = (track.questions || []).length;
          const rightQ = (track.questions || []).filter((q, i) => selectedAnswers[i] === q.correct_index).length;
          accuracyPct = checkedAnswers && totalQ ? Math.round((rightQ / totalQ) * 100) : null;
        }
        state = await apiPost("/api/listening/complete", {
          track_id: track.id,
          accuracy_pct: accuracyPct,
        });
        showToast("🎧 Аудіювання зараховано!", "green");
        renderAll();
        if (typeof window.autoCompletePillar === "function") {
          await window.autoCompletePillar("input");
        }
        renderBody();
      });
    }

    body.querySelectorAll("[data-add-phrase]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const p = (track.key_phrases || [])[Number(btn.dataset.addPhrase)];
        if (!p) return;
        state = await apiPost("/api/vocab/add", {
          level: track.level === "B2+" ? "B2" : "C1",
          word: p.word,
          translation_uk: p.translation_uk || "",
          example: "",
          note: p.note || "",
          source: "Hören",
        });
        btn.disabled = true;
        btn.textContent = "✓ У словничку";
        showToast(`Додано до словничка: ${p.word}`, "blue");
        renderAll();
        if (typeof window.autoCompletePillar === "function") {
          await window.autoCompletePillar("capture");
        }
      });
    });
  }

  function openListeningModal() {
    ensureModal();
    renderBody();
    document.getElementById("listeningModalOverlay").hidden = false;
  }

  window.openListeningModal = openListeningModal;
})();
