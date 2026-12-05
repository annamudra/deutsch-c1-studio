/* Interactive Hören (Listening C1) modal with de-DE TTS player, transcript toggle,
 * comprehension quiz, and 1-click C1 vocabulary saving.
 */

(function () {
  let activeTrackId = null;
  let playbackRate = 0.95;
  let playCount = 0;
  let transcriptVisible = false;
  let checkedAnswers = false;
  let selectedAnswers = {};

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
            <p class="muted" id="listeningModalSubtitle">Слухай у темпі екзамену, відповідай на питання та зберігай C1-звороти</p>
          </div>
          <button type="button" class="modal-close-btn" id="listeningCloseBtn" aria-label="Закрити">✕</button>
        </div>
        <div id="listeningModalBody" class="listening-modal-body"></div>
      </div>
    `;
    document.body.appendChild(overlay);

    const close = () => {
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
    if (typeof window.stopGermanSpeech === "function") {
      window.stopGermanSpeech();
    }
    activeTrackId = trackId;
    playCount = 0;
    transcriptVisible = false;
    checkedAnswers = false;
    selectedAnswers = {};
    renderBody();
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

    const trackPills = tracks
      .map((t, idx) => {
        const doneMark = completed.has(t.id) ? "✅ " : "";
        const activeCls = t.id === track.id ? "active" : "";
        return `<button type="button" class="listening-track-pill ${activeCls}" data-track-id="${escapeHtml(t.id)}">${doneMark}${idx + 1}. ${escapeHtml(t.title)}</button>`;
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
    if (checkedAnswers) {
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
        </div>
        <h3 style="margin:0 0 4px;">${escapeHtml(track.title)}</h3>
        <p class="muted" style="margin:0 0 12px; font-size:0.86rem;">${escapeHtml(track.speaker_hint || "")}</p>

        <div class="listening-controls">
          <button type="button" id="listeningPlayBtn" class="btn green">🔊 Прослухати аудіо</button>
          <button type="button" id="listeningStopBtn" class="btn secondary sm">⏹️ Зупинити</button>
          <div class="listening-speeds">${speedButtons}</div>
        </div>

        <div style="margin-top:10px;">
          <button type="button" id="listeningTranscriptToggle" class="btn secondary sm">
            ${transcriptVisible ? "🙈 Сховати транскрипт" : "👁️ Показати транскрипт"}
          </button>
          <div id="listeningTranscriptBox" class="listening-transcript" ${transcriptVisible ? "" : "hidden"}>
            ${escapeHtml(track.script || "")}
          </div>
        </div>
      </div>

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

      ${
        phrasesHtml
          ? `<div class="listening-section">
               <h4>Ключові звороти C1 з аудіо</h4>
               <div class="listening-phrases-list">${phrasesHtml}</div>
             </div>`
          : ""
      }
    `;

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

    body.querySelector("#listeningPlayBtn").addEventListener("click", (e) => {
      if (typeof window.speakGerman === "function") {
        playCount += 1;
        const countEl = body.querySelector("#listeningPlayCount");
        if (countEl) countEl.textContent = `Прослухано: ${playCount}`;
        window.speakGerman(track.script || "", e.currentTarget, { rate: playbackRate });
      }
    });

    body.querySelector("#listeningStopBtn").addEventListener("click", () => {
      if (typeof window.stopGermanSpeech === "function") {
        window.stopGermanSpeech();
      }
    });

    body.querySelector("#listeningTranscriptToggle").addEventListener("click", () => {
      transcriptVisible = !transcriptVisible;
      renderBody();
    });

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

    const completeBtn = body.querySelector("#listeningCompleteBtn");
    if (completeBtn && !isDone) {
      completeBtn.addEventListener("click", async () => {
        const totalQ = (track.questions || []).length;
        const rightQ = (track.questions || []).filter((q, i) => selectedAnswers[i] === q.correct_index).length;
        const accuracyPct = checkedAnswers && totalQ ? Math.round((rightQ / totalQ) * 100) : null;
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

  document.addEventListener("DOMContentLoaded", () => {
    const openBtn = document.getElementById("openListeningBtn");
    if (!openBtn) return;
    openBtn.addEventListener("click", openListeningModal);
  });
})();
