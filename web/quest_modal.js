/* Interactive C1 Story Quest Modal: branching-feeling dialogue choices,
 * trust/register meter, de-DE speech synthesis, 1-click SRS card capture,
 * and AI quest generation.
 */

(function () {
  let stepMode = "list"; // "list" | "play" | "result"
  let activeQuest = null;
  let sceneIndex = 0;
  let trust = 50;
  let c1Hits = 0;
  let currentChoice = null; // selected option object for current scene
  let showNpcTranslation = false;
  let earnedXp = null;
  let savedPhraseKeys = new Set();

  function ensureModal() {
    if (document.getElementById("questModalOverlay")) return;
    const overlay = document.createElement("div");
    overlay.id = "questModalOverlay";
    overlay.className = "modal-overlay";
    overlay.hidden = true;
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "questModalTitle");
    overlay.innerHTML = `
      <div class="modal-card modal-card-wide">
        <div class="modal-header">
          <div class="modal-title-wrap">
            <span class="pill purple" id="questModalBadge">Сюжетний квест C1</span>
            <h2 id="questModalTitle">🎭 Обери сценарій</h2>
          </div>
          <button type="button" id="questModalCloseBtn" class="modal-close-btn" aria-label="Закрити">✕</button>
        </div>
        <div id="questModalBody" class="modal-body"></div>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeModal();
    });
    document.getElementById("questModalCloseBtn").addEventListener("click", closeModal);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !overlay.hidden) closeModal();
    });
  }

  function closeModal() {
    if (typeof stopGermanSpeech === "function") stopGermanSpeech();
    const overlay = document.getElementById("questModalOverlay");
    if (!overlay) return;
    overlay.hidden = true;
    document.body.style.overflow = "";
  }

  function getQuests() {
    return (state && state.quests && Array.isArray(state.quests.quests))
      ? state.quests.quests
      : [];
  }

  function getCompletedSet() {
    const arr = (state && state.profile && Array.isArray(state.profile.completed_quests))
      ? state.profile.completed_quests
      : [];
    return new Set(arr);
  }

  function trustTone(val) {
    if (val >= 75) return "green";
    if (val >= 45) return "blue";
    return "red";
  }

  function buildClozeFromExample(example, phrase) {
    const ex = String(example || "").trim();
    const ph = String(phrase || "").trim();
    if (!ex) return `{{${ph}}}`;
    if (!ph) return ex;
    const escaped = ph.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(escaped, "i");
    if (re.test(ex)) return ex.replace(re, (m) => `{{${m}}}`);
    return `${ex} ({{${ph}}})`;
  }

  function startQuest(questId) {
    const found = getQuests().find((q) => q.id === questId);
    if (!found) return;
    activeQuest = found;
    sceneIndex = 0;
    trust = Number.isFinite(Number(found.start_trust)) ? Number(found.start_trust) : 50;
    c1Hits = 0;
    currentChoice = null;
    showNpcTranslation = false;
    earnedXp = null;
    stepMode = "play";
    renderModal();
  }

  async function finishQuest() {
    stepMode = "result";
    renderModal();
    if (!activeQuest) return;
    try {
      const res = await apiPost("/api/quest/complete", {
        quest_id: activeQuest.id,
        final_trust: trust,
      });
      if (res) {
        earnedXp = Number(res.quest_xp_earned || 0);
        if (typeof applyServerState === "function") {
          state = applyServerState(res);
        } else {
          state = res;
        }
        if (typeof renderAll === "function") renderAll();
        if (trust >= 50 && typeof window.autoCompletePillar === "function") {
          await window.autoCompletePillar("output");
        }
        renderModal();
      }
    } catch (err) {
      showToast("Не вдалося зберегти результат квесту.", "gold");
    }
  }

  function renderList(body, titleEl, badgeEl) {
    titleEl.textContent = "🎮 Ігри C1 · Сюжетні квести";
    badgeEl.textContent = "Живі діалоги";
    const quests = getQuests();
    const completed = getCompletedSet();

    body.innerHTML = `
      <div class="quest-ai-bar">
        <input type="text" id="questAiTopicInput" class="quest-ai-input" placeholder="Своя тема (напр.: Розмова з банком про кредит, або залиш порожнім)..." />
        <button type="button" id="questAiGenBtn" class="btn purple sm">✨ Новий квест через ШІ</button>
      </div>
      <div id="questAiErrorBox" class="auth-error" hidden></div>
      <div class="quest-list-grid">
        ${quests
          .map((q) => {
            const isDone = completed.has(q.id);
            const scenesCount = Array.isArray(q.scenes) ? q.scenes.length : 0;
            return `
              <div class="quest-card ${isDone ? "done" : ""}">
                <div class="quest-card-top">
                  <span class="quest-emoji">${escapeHtml(q.emoji || "🎭")}</span>
                  <div class="quest-badges">
                    ${q.ai_generated ? '<span class="pill purple">✨ ШІ</span>' : ""}
                    ${isDone ? '<span class="pill green">✓ Пройдено</span>' : `<span class="pill blue">${scenesCount} сцен</span>`}
                  </div>
                </div>
                <h3 class="quest-card-title">${escapeHtml(q.title)}</h3>
                <p class="muted quest-card-sub">${escapeHtml(q.subtitle || "")}</p>
                <button type="button" class="btn ${isDone ? "secondary" : "green"} sm quest-start-btn" data-quest-id="${escapeHtml(q.id)}">
                  ${isDone ? "🔄 Переграти" : "▶ Грати"}
                </button>
              </div>
            `;
          })
          .join("")}
      </div>
    `;

    body.querySelectorAll(".quest-start-btn").forEach((btn) => {
      btn.addEventListener("click", () => startQuest(btn.dataset.questId));
    });

    const genBtn = document.getElementById("questAiGenBtn");
    const topicInput = document.getElementById("questAiTopicInput");
    if (genBtn) {
      genBtn.addEventListener("click", async () => {
        if (typeof window.generateAiQuest !== "function") {
          showToast("Генератор ШІ ще завантажується.", "gold");
          return;
        }
        const origText = genBtn.textContent;
        const errBox = document.getElementById("questAiErrorBox");
        if (errBox) {
          errBox.hidden = true;
          errBox.textContent = "";
        }
        genBtn.disabled = true;
        genBtn.textContent = "⏳ Пишу сценарій...";
        try {
          const newQuest = await window.generateAiQuest(topicInput ? topicInput.value : "");
          if (newQuest) {
            showToast(`🎭 Створено квест «${newQuest.title}»!`, "green");
            startQuest(newQuest.id);
          }
        } catch (err) {
          const msg = typeof window.friendlyGeminiError === "function"
            ? window.friendlyGeminiError(err)
            : (err && err.message) || "Помилка генерації квесту";
          if (errBox) {
            errBox.textContent = msg;
            errBox.hidden = false;
          }
          showToast(msg, "red");
        } finally {
          genBtn.disabled = false;
          genBtn.textContent = origText;
        }
      });
    }
  }

  function renderPlay(body, titleEl, badgeEl) {
    if (!activeQuest || !Array.isArray(activeQuest.scenes)) {
      stepMode = "list";
      renderModal();
      return;
    }
    const scenes = activeQuest.scenes;
    const scene = scenes[sceneIndex];
    if (!scene) {
      finishQuest();
      return;
    }

    titleEl.textContent = `${activeQuest.emoji || "🎭"} ${activeQuest.title}`;
    badgeEl.textContent = `Сцена ${sceneIndex + 1} / ${scenes.length}`;

    const tone = trustTone(trust);
    const registerLabel = (reg) => {
      if (reg === "C1") return { cls: "green", text: "🏆 Рівень C1" };
      if (reg === "B2") return { cls: "blue", text: "👍 Рівень B2" };
      return { cls: "red", text: "⚠️ Промах тону" };
    };

    const phraseKey = currentChoice
      ? `${activeQuest.id}:${scene.id}:${currentChoice.c1_phrase}`
      : "";
    const isPhraseSaved = phraseKey && savedPhraseKeys.has(phraseKey);

    body.innerHTML = `
      <div class="quest-hud">
        <div class="quest-hud-top">
          <button type="button" id="questBackToListBtn" class="btn secondary sm">← Усі квести</button>
          <div class="quest-trust-wrap">
            <div class="quest-trust-labels">
              <span>Довіра співрозмовника</span>
              <strong>${trust}%</strong>
            </div>
            <div class="progress-track">
              <div class="progress-fill ${tone}" style="width: ${trust}%"></div>
            </div>
          </div>
        </div>
      </div>

      <div class="quest-stage">
        <div class="quest-bubble npc">
          <div class="quest-bubble-head">
            <strong>${escapeHtml(scene.speaker || "Співрозмовник")}</strong>
            <div class="quest-bubble-actions">
              <button type="button" class="btn secondary sm quest-speak-btn" data-speak-text="${escapeHtml(scene.npc_text)}" title="Озвучити репліку">🔊</button>
              <button type="button" class="btn secondary sm" id="questToggleUkBtn">${showNpcTranslation ? "🙈 Сховати" : "👁️ Переклад"}</button>
            </div>
          </div>
          <p class="quest-bubble-text">${escapeHtml(scene.npc_text)}</p>
          ${showNpcTranslation && scene.npc_uk ? `<p class="quest-bubble-uk">${escapeHtml(scene.npc_uk)}</p>` : ""}
        </div>

        ${
          !currentChoice
            ? `
          <div class="quest-options-wrap">
            <div class="quest-options-label">Обери свою відповідь:</div>
            ${(scene.options || [])
              .map(
                (opt, idx) => `
              <button type="button" class="quest-option-btn" data-opt-idx="${idx}">
                <span class="quest-opt-letter">${String.fromCharCode(65 + idx)}</span>
                <span class="quest-opt-text">${escapeHtml(opt.text)}</span>
              </button>
            `
              )
              .join("")}
          </div>
        `
            : `
          <div class="quest-bubble player">
            <div class="quest-bubble-head">
              <strong>Твоя відповідь</strong>
              <div class="quest-bubble-badges">
                <span class="pill ${registerLabel(currentChoice.register).cls}">${registerLabel(currentChoice.register).text}</span>
                <span class="pill ${currentChoice.trust_delta >= 0 ? "green" : "red"}">
                  ${currentChoice.trust_delta >= 0 ? `+${currentChoice.trust_delta}` : currentChoice.trust_delta}% довіри
                </span>
              </div>
            </div>
            <p class="quest-bubble-text">${escapeHtml(currentChoice.text)}</p>
          </div>

          <div class="quest-bubble npc reaction">
            <div class="quest-bubble-head">
              <strong>Реакція: ${escapeHtml(scene.speaker || "")}</strong>
              <button type="button" class="btn secondary sm quest-speak-btn" data-speak-text="${escapeHtml(currentChoice.npc_reaction)}" title="Озвучити реакцію">🔊</button>
            </div>
            <p class="quest-bubble-text">${escapeHtml(currentChoice.npc_reaction)}</p>
            <div class="quest-feedback-box">
              <strong>💡 Розбір C1:</strong> ${escapeHtml(currentChoice.feedback_uk || "")}
            </div>
          </div>

          ${
            currentChoice.c1_phrase
              ? `
            <div class="quest-phrase-card">
              <div>
                <div class="quest-phrase-head">
                  <strong>📌 Корисна фраза: ${escapeHtml(currentChoice.c1_phrase)}</strong>
                  <span class="muted">— ${escapeHtml(currentChoice.c1_translation_uk || "")}</span>
                </div>
                ${currentChoice.c1_example ? `<div class="quest-phrase-ex">${escapeHtml(currentChoice.c1_example)}</div>` : ""}
              </div>
              <button type="button" id="questSavePhraseBtn" class="btn ${isPhraseSaved ? "secondary" : "blue"} sm" ${isPhraseSaved ? "disabled" : ""}>
                ${isPhraseSaved ? "✓ У картках" : "⚡ У картки"}
              </button>
            </div>
          `
              : ""
          }

          <div class="quest-next-row">
            <button type="button" id="questNextSceneBtn" class="btn green">
              ${sceneIndex + 1 < scenes.length ? "Наступна сцена →" : "Завершити квест 🏆"}
            </button>
          </div>
        `
        }
      </div>
    `;

    document.getElementById("questBackToListBtn").addEventListener("click", () => {
      stepMode = "list";
      renderModal();
    });

    const toggleUk = document.getElementById("questToggleUkBtn");
    if (toggleUk) {
      toggleUk.addEventListener("click", () => {
        showNpcTranslation = !showNpcTranslation;
        renderModal();
      });
    }

    body.querySelectorAll(".quest-speak-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (typeof speakGerman === "function") {
          speakGerman(btn.dataset.speakText || "");
        }
      });
    });

    body.querySelectorAll(".quest-option-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.optIdx);
        const opt = (scene.options || [])[idx];
        if (!opt) return;
        currentChoice = opt;
        trust = Math.max(0, Math.min(100, trust + (Number(opt.trust_delta) || 0)));
        if (opt.register === "C1") c1Hits += 1;
        renderModal();
      });
    });

    const saveBtn = document.getElementById("questSavePhraseBtn");
    if (saveBtn && currentChoice && currentChoice.c1_phrase) {
      saveBtn.addEventListener("click", async () => {
        try {
          const cloze = buildClozeFromExample(currentChoice.c1_example, currentChoice.c1_phrase);
          const res = await apiPost("/api/srs/add", {
            module: activeQuest.module || "shared",
            category: "Redemittel C1",
            sentence_cloze: cloze,
            answer: currentChoice.c1_phrase,
            hint_uk: currentChoice.c1_translation_uk || "",
            translation_uk: currentChoice.c1_translation_uk || "",
            note: `Із квесту: ${activeQuest.title}`,
          });
          savedPhraseKeys.add(phraseKey);
          if (typeof applyServerState === "function") {
            state = applyServerState(res);
          } else {
            state = res;
          }
          if (typeof renderAll === "function") renderAll();
          showToast(`⚡ «${currentChoice.c1_phrase}» додано в картки!`, "green");
          renderModal();
        } catch {
          showToast("Не вдалося додати фразу в картки.", "red");
        }
      });
    }

    const nextBtn = document.getElementById("questNextSceneBtn");
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        if (sceneIndex + 1 < scenes.length) {
          sceneIndex += 1;
          currentChoice = null;
          showNpcTranslation = false;
          renderModal();
        } else {
          finishQuest();
        }
      });
    }
  }

  function renderResult(body, titleEl, badgeEl) {
    titleEl.textContent = activeQuest ? `${activeQuest.emoji || "🎭"} ${activeQuest.title}` : "Підсумок квесту";
    badgeEl.textContent = "Фінал";
    const total = activeQuest && Array.isArray(activeQuest.scenes) ? activeQuest.scenes.length : 0;

    let headline = "Хороша спроба!";
    let verdict = "Варто переграти квест і звернути увагу на більш ввічливі та точні звороти C1.";
    let tone = "gold";
    if (trust >= 80) {
      headline = "🏆 Блискучий результат рівня C1!";
      verdict = "Твоя аргументація, тон і ділові конструкції справили чудове враження на співрозмовника.";
      tone = "green";
    } else if (trust >= 50) {
      headline = "👍 Упевнена перемога (B2+ / C1)";
      verdict = "Ситуацію вирішено успішно! Кілька точніших C1-конекторів зроблять діалог бездоганним.";
      tone = "blue";
    }

    body.innerHTML = `
      <div class="quest-result-card">
        <div class="quest-result-score ${tone}">${trust}%</div>
        <h3>${headline}</h3>
        <p class="muted">${verdict}</p>
        <div class="quest-result-stats">
          <div class="pill green">🏆 Ідеальних C1-ходів: ${c1Hits} / ${total}</div>
          ${
            earnedXp === null
              ? '<div class="pill neutral">⏳ Зберігаю прогрес...</div>'
              : earnedXp > 0
              ? `<div class="pill purple">⚡ +${earnedXp} XP у Sprechen</div>`
              : '<div class="pill neutral">✓ Квест уже було зараховано раніше</div>'
          }
        </div>
        <div class="quest-result-actions">
          <button type="button" id="questReplayBtn" class="btn blue">🔄 Пройти ще раз</button>
          <button type="button" id="questAllBtn" class="btn secondary">🎭 Інші квести</button>
          <button type="button" id="questDoneCloseBtn" class="btn green">Готово</button>
        </div>
      </div>
    `;

    document.getElementById("questReplayBtn").addEventListener("click", () => {
      if (activeQuest) startQuest(activeQuest.id);
    });
    document.getElementById("questAllBtn").addEventListener("click", () => {
      stepMode = "list";
      renderModal();
    });
    document.getElementById("questDoneCloseBtn").addEventListener("click", closeModal);
  }

  function renderModal() {
    const body = document.getElementById("questModalBody");
    const titleEl = document.getElementById("questModalTitle");
    const badgeEl = document.getElementById("questModalBadge");
    if (!body || !titleEl || !badgeEl) return;

    if (stepMode === "play") {
      renderPlay(body, titleEl, badgeEl);
    } else if (stepMode === "result") {
      renderResult(body, titleEl, badgeEl);
    } else {
      renderList(body, titleEl, badgeEl);
    }
  }

  window.openQuestModal = function openQuestModal() {
    ensureModal();
    stepMode = "list";
    const overlay = document.getElementById("questModalOverlay");
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    renderModal();
  };

  function bindQuestTriggers() {
    ["openQuestTodayBtn", "openGamesNavBtn", "openGamesMobileBtn"].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn && !btn.dataset.questBound) {
        btn.dataset.questBound = "1";
        btn.addEventListener("click", () => window.openQuestModal());
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindQuestTriggers);
  } else {
    bindQuestTriggers();
  }
})();
