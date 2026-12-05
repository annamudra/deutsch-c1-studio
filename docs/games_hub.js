/* C1 Games Hub: central launcher for Story Quests, 60s Blitz Duel,
 * Style Upgrade (B2 -> C1), and Sentence Builder.
 */

(function () {
  let activeScreen = "hub"; // "hub" | "blitz" | "upgrade" | "builder"
  let blitzTimerId = null;

  // Blitz state
  let blitzQuestions = [];
  let blitzIdx = 0;
  let blitzScore = 0;
  let blitzCombo = 0;
  let blitzBestCombo = 0;
  let blitzLives = 3;
  let blitzSecLeft = 60;
  let blitzLocked = false;
  let blitzFeedback = null;

  // Style Upgrade state
  let upgradeRound = [];
  let upgradeIdx = 0;
  let upgradeCorrect = 0;
  let upgradeSelected = null;
  let upgradeSavedPhrases = new Set();

  // Sentence Builder state
  let builderRound = [];
  let builderIdx = 0;
  let builderCorrect = 0;
  let builderPool = [];
  let builderChosen = [];
  let builderChecked = null; // null | { ok: boolean, expected: string }

  let roundXpEarned = null;

  function stopBlitzTimer() {
    if (blitzTimerId) {
      clearInterval(blitzTimerId);
      blitzTimerId = null;
    }
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function ensureModal() {
    if (document.getElementById("gamesHubOverlay")) return;
    const overlay = document.createElement("div");
    overlay.id = "gamesHubOverlay";
    overlay.className = "modal-overlay";
    overlay.hidden = true;
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "gamesHubTitle");
    overlay.innerHTML = `
      <div class="modal-card modal-card-wide">
        <div class="modal-header">
          <div class="modal-title-wrap">
            <span class="pill purple" id="gamesHubBadge">Ігровий центр</span>
            <h2 id="gamesHubTitle">🎮 Ігри C1</h2>
          </div>
          <button type="button" id="gamesHubCloseBtn" class="modal-close-btn" aria-label="Закрити">✕</button>
        </div>
        <div id="gamesHubBody" class="modal-body"></div>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeModal();
    });
    document.getElementById("gamesHubCloseBtn").addEventListener("click", closeModal);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !overlay.hidden) closeModal();
    });
  }

  function closeModal() {
    stopBlitzTimer();
    if (arcadeInstances) {
      Object.values(arcadeInstances).forEach((g) => g && typeof g.cleanup === "function" && g.cleanup());
    }
    if (typeof stopGermanSpeech === "function") stopGermanSpeech();
    const overlay = document.getElementById("gamesHubOverlay");
    if (!overlay) return;
    overlay.hidden = true;
    document.body.style.overflow = "";
  }

  let arcadeInstances = null;

  function getArcadeInstances() {
    if (arcadeInstances) return arcadeInstances;
    if (!window.C1ArcadeGames) return null;
    const ctx = {
      getMiniGames,
      isClosed: () => {
        const el = document.getElementById("gamesHubOverlay");
        return !el || el.hidden;
      },
      rerender: renderModal,
      submitResult: submitGameResult,
      resultHtml: ({ scoreText, headline, againId, againLabel }) => `
        <div class="quest-result-card">
          <div class="quest-result-score">${escapeHtml(scoreText)}</div>
          <h3>${escapeHtml(headline)}</h3>
          <div class="quest-result-stats">
            ${
              roundXpEarned === null
                ? '<span class="pill neutral">⏳ Зберігаю XP...</span>'
                : `<span class="pill purple">⚡ +${roundXpEarned} XP</span>`
            }
          </div>
          <div class="quest-result-actions">
            <button type="button" id="${escapeHtml(againId)}" class="btn green">${escapeHtml(againLabel)}</button>
            <button type="button" id="gameBackHubBtn" class="btn secondary">🎮 Інші ігри</button>
          </div>
        </div>
      `,
      bindBackHub: (extraCleanup) => {
        const back = document.getElementById("gameBackHubBtn");
        if (back) {
          back.addEventListener("click", () => {
            if (typeof extraCleanup === "function") extraCleanup();
            activeScreen = "hub";
            renderModal();
          });
        }
      },
    };
    arcadeInstances = {
      swipe: window.C1ArcadeGames.createSwipeGame(ctx),
      bomb: window.C1ArcadeGames.createBombGame(ctx),
      runner: window.C1ArcadeGames.createRunnerGame(ctx),
      snake: window.C1ArcadeGames.createSnakeGame(ctx),
    };
    return arcadeInstances;
  }

  function getMiniGames() {
    return (state && state.mini_games) || {};
  }

  async function submitGameResult(gameType, score, maxScore) {
    roundXpEarned = null;
    try {
      const res = await apiPost("/api/game/complete", {
        game_type: gameType,
        score,
        max_score: maxScore,
      });
      if (res) {
        roundXpEarned = Number(res.game_xp_earned || 0);
        if (typeof applyServerState === "function") {
          state = applyServerState(res);
        } else {
          state = res;
        }
        if (typeof renderAll === "function") renderAll();
      }
    } catch {
      roundXpEarned = 0;
    }
  }

  /* ==================== HUB ==================== */
  function renderHub(body, titleEl, badgeEl) {
    stopBlitzTimer();
    if (arcadeInstances) {
      Object.values(arcadeInstances).forEach((g) => g && typeof g.cleanup === "function" && g.cleanup());
    }
    titleEl.textContent = "🎮 Ігровий центр C1";
    badgeEl.textContent = "8 ігор";

    const stats = (state && state.profile && state.profile.game_stats) || {};
    const blitzBest = Number(stats.blitz_best || 0);
    const gamesPlayed = Number(stats.games_played || 0);
    const completedQuests = ((state && state.profile && state.profile.completed_quests) || []).length;

    body.innerHTML = `
      <div class="games-hub-stats">
        <span class="pill blue">🕹️ Раундів зіграно: ${gamesPlayed}</span>
        <span class="pill gold">⚡ Рекорд бліцу: ${blitzBest}</span>
        <span class="pill green">🎭 Квестів пройдено: ${completedQuests}</span>
      </div>
      <div class="games-hub-grid">
        <div class="game-hub-card accent-purple">
          <div class="game-hub-icon">🔥</div>
          <h3>Свайп-дуель: Правда чи Фейк</h3>
          <p class="muted">Свайпай картку праворуч (C1) або ліворуч (пастка) мишкою, пальцем чи стрілками.</p>
          <button type="button" class="btn purple sm" id="hubStartSwipeBtn">🔥 Свайпати</button>
        </div>

        <div class="game-hub-card accent-gold">
          <div class="game-hub-icon">💣</div>
          <h3>Знешкодь бомбу</h3>
          <p class="muted">Перерізай кольорові дроти в точному порядку за 30 секунд до вибуху!</p>
          <button type="button" class="btn gold sm" id="hubStartBombBtn">💣 Розмінувати</button>
        </div>

        <div class="game-hub-card accent-green">
          <div class="game-hub-icon">🏃</div>
          <h3>Раннер B2 → C1</h3>
          <p class="muted">Canvas-аркада: стрибай пробілом чи тапом, збирай зелені звороти C1 і уникай пасток.</p>
          <button type="button" class="btn green sm" id="hubStartRunnerBtn">🏃 Бігти!</button>
        </div>

        <div class="game-hub-card accent-blue">
          <div class="game-hub-icon">🐍</div>
          <h3>Змійка-складач</h3>
          <p class="muted">Керуй змійкою на полі та «з'їдай» правильне німецьке слово за підказкою.</p>
          <button type="button" class="btn blue sm" id="hubStartSnakeBtn">🐍 Грати змійкою</button>
        </div>

        <div class="game-hub-card accent-purple">
          <div class="game-hub-icon">🎭</div>
          <h3>Сюжетний квест C1</h3>
          <p class="muted">Живі діалоги з вибором реплік, шкалою довіри та генерацією сюжетів через ШІ.</p>
          <button type="button" class="btn purple sm" id="hubStartQuestBtn">▶ Відкрити квести</button>
        </div>

        <div class="game-hub-card accent-gold">
          <div class="game-hub-icon">⚡</div>
          <h3>Бліц-дуель 60 сек</h3>
          <p class="muted">Швидкісна аркада: вгадуй артиклі der/die/das (зокрема з твого Словничка) та прийменники.</p>
          <button type="button" class="btn gold sm" id="hubStartBlitzBtn">⚡ Почати бліц</button>
        </div>

        <div class="game-hub-card accent-blue">
          <div class="game-hub-icon">🔧</div>
          <h3>Апгрейд: B2 → C1</h3>
          <p class="muted">Перетворюй прості B2-фрази на вишукані конструкції рівня C1 та забирай їх у картки.</p>
          <button type="button" class="btn blue sm" id="hubStartUpgradeBtn">🔧 Грати раунд</button>
        </div>

        <div class="game-hub-card accent-green">
          <div class="game-hub-icon">🧩</div>
          <h3>Конструктор речень</h3>
          <p class="muted">Складай складні C1-речення з блоків-пазлів, щоб довести порядок слів до автоматизму.</p>
          <button type="button" class="btn green sm" id="hubStartBuilderBtn">🧩 Скласти речення</button>
        </div>
      </div>
    `;

    const launchArcade = (key) => {
      const arc = getArcadeInstances();
      if (!arc || !arc[key]) {
        showToast("Модуль аркад ще завантажується.", "gold");
        return;
      }
      if (arc[key].start()) {
        activeScreen = key;
        renderModal();
      }
    };

    document.getElementById("hubStartSwipeBtn").addEventListener("click", () => launchArcade("swipe"));
    document.getElementById("hubStartBombBtn").addEventListener("click", () => launchArcade("bomb"));
    document.getElementById("hubStartRunnerBtn").addEventListener("click", () => launchArcade("runner"));
    document.getElementById("hubStartSnakeBtn").addEventListener("click", () => launchArcade("snake"));

    document.getElementById("hubStartQuestBtn").addEventListener("click", () => {
      closeModal();
      if (typeof window.openQuestModal === "function") {
        window.openQuestModal();
      }
    });
    document.getElementById("hubStartBlitzBtn").addEventListener("click", startBlitz);
    document.getElementById("hubStartUpgradeBtn").addEventListener("click", startUpgrade);
    document.getElementById("hubStartBuilderBtn").addEventListener("click", startBuilder);
  }

  /* ==================== 1. BLITZ DUEL ==================== */
  function buildBlitzPool() {
    const mg = getMiniGames();
    const items = [];
    const articles = Array.isArray(mg.blitz_articles) ? mg.blitz_articles : [];
    for (const a of articles) {
      items.push({
        kind: "article",
        prompt: a.word,
        uk: a.uk || "",
        answer: a.article,
        choices: ["der", "die", "das"],
      });
    }
    const vocabEntries = (state && state.vocab && Array.isArray(state.vocab.entries))
      ? state.vocab.entries
      : [];
    for (const v of vocabEntries) {
      const m = String(v.word || "").trim().match(/^(der|die|das)\s+(.+)$/i);
      if (m) {
        items.push({
          kind: "article",
          prompt: m[2].trim(),
          uk: v.translation_uk || "",
          answer: m[1].toLowerCase(),
          choices: ["der", "die", "das"],
          fromVocab: true,
        });
      }
    }
    const preps = Array.isArray(mg.blitz_prepositions) ? mg.blitz_prepositions : [];
    for (const p of preps) {
      items.push({
        kind: "prep",
        prompt: p.prompt,
        uk: p.uk || "",
        answer: p.answer,
        choices: shuffle(p.choices || [p.answer, "von", "auf", "mit"]),
      });
    }
    return shuffle(items);
  }

  function startBlitz() {
    stopBlitzTimer();
    blitzQuestions = buildBlitzPool();
    blitzIdx = 0;
    blitzScore = 0;
    blitzCombo = 0;
    blitzBestCombo = 0;
    blitzLives = 3;
    blitzSecLeft = 60;
    blitzLocked = false;
    blitzFeedback = null;
    roundXpEarned = null;
    activeScreen = "blitz";

    blitzTimerId = setInterval(async () => {
      blitzSecLeft -= 1;
      if (blitzSecLeft <= 0) {
        blitzSecLeft = 0;
        stopBlitzTimer();
        await submitGameResult("blitz", blitzScore, 25);
        renderModal();
        return;
      }
      const timerEl = document.getElementById("blitzTimerVal");
      if (timerEl) timerEl.textContent = `${blitzSecLeft}с`;
    }, 1000);

    renderModal();
  }

  function renderBlitz(body, titleEl, badgeEl) {
    titleEl.textContent = "⚡ Бліц-дуель 60 сек";
    badgeEl.textContent = "Реакція";

    if (blitzSecLeft <= 0 || blitzLives <= 0) {
      stopBlitzTimer();
      body.innerHTML = `
        <div class="quest-result-card">
          <div class="quest-result-score ${blitzScore >= 12 ? "" : "blue"}">${blitzScore} балів</div>
          <h3>${blitzLives <= 0 ? "💔 Життя закінчились!" : "⏱️ Час вийшов!"}</h3>
          <div class="quest-result-stats">
            <span class="pill gold">🔥 Макс. комбо: x${Math.max(1, blitzBestCombo)}</span>
            ${
              roundXpEarned === null
                ? '<span class="pill neutral">⏳ Зберігаю XP...</span>'
                : `<span class="pill purple">⚡ +${roundXpEarned} XP</span>`
            }
          </div>
          <div class="quest-result-actions">
            <button type="button" id="blitzAgainBtn" class="btn gold">⚡ Ще раз</button>
            <button type="button" id="gameBackHubBtn" class="btn secondary">🎮 Інші ігри</button>
          </div>
        </div>
      `;
      document.getElementById("blitzAgainBtn").addEventListener("click", startBlitz);
      document.getElementById("gameBackHubBtn").addEventListener("click", () => {
        activeScreen = "hub";
        renderModal();
      });
      return;
    }

    if (blitzIdx >= blitzQuestions.length) {
      blitzQuestions = buildBlitzPool();
      blitzIdx = 0;
    }
    const q = blitzQuestions[blitzIdx];
    const hearts = "❤️".repeat(blitzLives) + "🖤".repeat(Math.max(0, 3 - blitzLives));

    body.innerHTML = `
      <div class="game-hud">
        <button type="button" id="gameBackHubBtn" class="btn secondary sm">← Ігри</button>
        <div class="game-hud-metrics">
          <span class="pill blue">⏱️ <strong id="blitzTimerVal">${blitzSecLeft}с</strong></span>
          <span class="pill green">🏆 ${blitzScore}</span>
          <span class="pill gold">🔥 Комбо: ${blitzCombo}</span>
          <span class="pill neutral">${hearts}</span>
        </div>
      </div>

      <div class="blitz-card ${blitzFeedback ? (blitzFeedback.ok ? "ok" : "err") : ""}">
        <div class="blitz-kind-tag">
          ${q.kind === "article" ? "Обери артикль" : "Обери прийменник"}
          ${q.fromVocab ? ' · <span class="pill purple">З твого словничка</span>' : ""}
        </div>
        <div class="blitz-prompt">${escapeHtml(q.prompt)}</div>
        ${q.uk ? `<div class="muted blitz-uk">${escapeHtml(q.uk)}</div>` : ""}
        <div class="blitz-choices">
          ${q.choices
            .map(
              (ch) => `
            <button type="button" class="btn secondary blitz-choice-btn" data-choice="${escapeHtml(ch)}" ${blitzLocked ? "disabled" : ""}>
              ${escapeHtml(ch)}
            </button>
          `
            )
            .join("")}
        </div>
        ${
          blitzFeedback
            ? `<div class="blitz-fb-text">${blitzFeedback.ok ? "✅ Точно!" : `❌ Правильно: <strong>${escapeHtml(q.answer)}</strong>`}</div>`
            : ""
        }
      </div>
    `;

    document.getElementById("gameBackHubBtn").addEventListener("click", () => {
      stopBlitzTimer();
      activeScreen = "hub";
      renderModal();
    });

    body.querySelectorAll(".blitz-choice-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (blitzLocked) return;
        blitzLocked = true;
        const picked = btn.dataset.choice;
        const ok = picked === q.answer;
        if (ok) {
          blitzCombo += 1;
          blitzBestCombo = Math.max(blitzBestCombo, blitzCombo);
          const mult = blitzCombo >= 5 ? 2 : 1;
          blitzScore += mult;
        } else {
          blitzCombo = 0;
          blitzLives -= 1;
        }
        blitzFeedback = { ok };
        renderModal();

        setTimeout(async () => {
          blitzFeedback = null;
          blitzLocked = false;
          if (blitzLives <= 0) {
            stopBlitzTimer();
            await submitGameResult("blitz", blitzScore, 25);
          } else {
            blitzIdx += 1;
          }
          renderModal();
        }, 420);
      });
    });
  }

  /* ==================== 2. STYLE UPGRADE B2 -> C1 ==================== */
  function startUpgrade() {
    const mg = getMiniGames();
    const raw = Array.isArray(mg.style_upgrade) ? mg.style_upgrade : [];
    if (raw.length === 0) {
      showToast("Завдання ще не завантажились. Натисни Cmd + Shift + R!", "gold");
      return;
    }
    upgradeRound = shuffle(raw).slice(0, 5).map((item) => {
      const tagged = item.options.map((text, idx) => ({
        text,
        isCorrect: idx === item.correct_index,
      }));
      const mixed = shuffle(tagged);
      return {
        ...item,
        mixedOptions: mixed,
        mixedCorrectIdx: mixed.findIndex((x) => x.isCorrect),
      };
    });
    upgradeIdx = 0;
    upgradeCorrect = 0;
    upgradeSelected = null;
    roundXpEarned = null;
    activeScreen = "upgrade";
    renderModal();
  }

  function renderUpgrade(body, titleEl, badgeEl) {
    titleEl.textContent = "🔧 Апгрейд: B2 → C1";
    badgeEl.textContent = upgradeIdx < upgradeRound.length ? `Раунд ${upgradeIdx + 1} / ${upgradeRound.length}` : "Фінал";

    if (upgradeIdx >= upgradeRound.length) {
      body.innerHTML = `
        <div class="quest-result-card">
          <div class="quest-result-score">${upgradeCorrect} / ${upgradeRound.length}</div>
          <h3>${upgradeCorrect >= 4 ? "🏆 Бездоганне відчуття стилю C1!" : "👍 Хороше тренування стилю!"}</h3>
          <div class="quest-result-stats">
            ${
              roundXpEarned === null
                ? '<span class="pill neutral">⏳ Зберігаю XP...</span>'
                : `<span class="pill purple">⚡ +${roundXpEarned} XP у Schreiben</span>`
            }
          </div>
          <div class="quest-result-actions">
            <button type="button" id="upgradeAgainBtn" class="btn blue">🔄 Новий раунд</button>
            <button type="button" id="gameBackHubBtn" class="btn secondary">🎮 Інші ігри</button>
          </div>
        </div>
      `;
      document.getElementById("upgradeAgainBtn").addEventListener("click", startUpgrade);
      document.getElementById("gameBackHubBtn").addEventListener("click", () => {
        activeScreen = "hub";
        renderModal();
      });
      return;
    }

    const q = upgradeRound[upgradeIdx];
    const correctText = q.mixedOptions[q.mixedCorrectIdx].text;
    const isSaved = upgradeSavedPhrases.has(q.id);

    body.innerHTML = `
      <div class="game-hud">
        <button type="button" id="gameBackHubBtn" class="btn secondary sm">← Ігри</button>
        <span class="pill green">Правильно: ${upgradeCorrect} / ${upgradeRound.length}</span>
      </div>

      <div class="upgrade-b2-box">
        <div class="upgrade-tag">Рівень B2 (спрощено):</div>
        <div class="upgrade-b2-text">«${escapeHtml(q.b2)}»</div>
        <div class="muted">${escapeHtml(q.b2_uk || "")}</div>
      </div>

      <div class="quest-options-wrap" style="margin-top:12px;">
        <div class="quest-options-label">Обери найкращий апгрейд до рівня C1:</div>
        ${q.mixedOptions
          .map((opt, idx) => {
            let cls = "quest-option-btn";
            if (upgradeSelected !== null) {
              if (idx === q.mixedCorrectIdx) cls += " opt-correct";
              else if (idx === upgradeSelected) cls += " opt-wrong";
            }
            return `
              <button type="button" class="${cls}" data-up-idx="${idx}" ${upgradeSelected !== null ? "disabled" : ""}>
                <span class="quest-opt-letter">${String.fromCharCode(65 + idx)}</span>
                <span class="quest-opt-text">${escapeHtml(opt.text)}</span>
              </button>
            `;
          })
          .join("")}
      </div>

      ${
        upgradeSelected !== null
          ? `
        <div class="quest-feedback-box" style="margin-top:12px;border:1.5px solid #e2e8f0;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <strong>${upgradeSelected === q.mixedCorrectIdx ? "✅ Точно в ціль!" : "❌ Інший варіант кращий"}</strong>
            <button type="button" class="btn secondary sm" id="upgradeSpeakBtn">🔊 Прослухати C1</button>
          </div>
          <div>${escapeHtml(q.explanation_uk || "")}</div>
        </div>

        ${
          q.c1_phrase
            ? `
          <div class="quest-phrase-card" style="margin-top:10px;">
            <div>
              <strong>📌 ${escapeHtml(q.c1_phrase)}</strong>
              <span class="muted"> — ${escapeHtml(q.c1_translation_uk || "")}</span>
            </div>
            <button type="button" id="upgradeSaveBtn" class="btn ${isSaved ? "secondary" : "blue"} sm" ${isSaved ? "disabled" : ""}>
              ${isSaved ? "✓ У картках" : "⚡ У картки"}
            </button>
          </div>
        `
            : ""
        }

        <div class="quest-next-row" style="margin-top:12px;">
          <button type="button" id="upgradeNextBtn" class="btn green">
            ${upgradeIdx + 1 < upgradeRound.length ? "Далі →" : "Завершити раунд 🏆"}
          </button>
        </div>
      `
          : ""
      }
    `;

    document.getElementById("gameBackHubBtn").addEventListener("click", () => {
      activeScreen = "hub";
      renderModal();
    });

    body.querySelectorAll("[data-up-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (upgradeSelected !== null) return;
        upgradeSelected = Number(btn.dataset.upIdx);
        if (upgradeSelected === q.mixedCorrectIdx) upgradeCorrect += 1;
        renderModal();
      });
    });

    const speakBtn = document.getElementById("upgradeSpeakBtn");
    if (speakBtn) {
      speakBtn.addEventListener("click", () => {
        if (typeof speakGerman === "function") speakGerman(correctText);
      });
    }

    const saveBtn = document.getElementById("upgradeSaveBtn");
    if (saveBtn) {
      saveBtn.addEventListener("click", async () => {
        try {
          const esc = q.c1_phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const re = new RegExp(esc, "i");
          const cloze = re.test(correctText)
            ? correctText.replace(re, (m) => `{{${m}}}`)
            : `${correctText} ({{${q.c1_phrase}}})`;
          const res = await apiPost("/api/srs/add", {
            module: "shared",
            category: "Redemittel C1",
            sentence_cloze: cloze,
            answer: q.c1_phrase,
            hint_uk: q.c1_translation_uk || "",
            translation_uk: q.c1_translation_uk || "",
            note: "З гри «Апгрейд B2 → C1»",
          });
          upgradeSavedPhrases.add(q.id);
          if (typeof applyServerState === "function") state = applyServerState(res);
          else state = res;
          if (typeof renderAll === "function") renderAll();
          showToast(`⚡ «${q.c1_phrase}» додано в картки!`, "green");
          renderModal();
        } catch {
          showToast("Не вдалося додати фразу.", "red");
        }
      });
    }

    const nextBtn = document.getElementById("upgradeNextBtn");
    if (nextBtn) {
      nextBtn.addEventListener("click", async () => {
        upgradeIdx += 1;
        upgradeSelected = null;
        if (upgradeIdx >= upgradeRound.length) {
          await submitGameResult("style_upgrade", upgradeCorrect, upgradeRound.length);
        }
        renderModal();
      });
    }
  }

  /* ==================== 3. SENTENCE BUILDER ==================== */
  function loadBuilderQuestion(idx) {
    const q = builderRound[idx];
    if (!q) return;
    builderPool = shuffle(q.chunks.map((text, i) => ({ id: `${idx}-${i}`, text })));
    builderChosen = [];
    builderChecked = null;
  }

  function startBuilder() {
    const mg = getMiniGames();
    const raw = Array.isArray(mg.sentence_builder) ? mg.sentence_builder : [];
    if (raw.length === 0) {
      showToast("Завдання ще не завантажились. Натисни Cmd + Shift + R!", "gold");
      return;
    }
    builderRound = shuffle(raw).slice(0, 5);
    builderIdx = 0;
    builderCorrect = 0;
    roundXpEarned = null;
    loadBuilderQuestion(0);
    activeScreen = "builder";
    renderModal();
  }

  function renderBuilder(body, titleEl, badgeEl) {
    titleEl.textContent = "🧩 Конструктор речень C1";
    badgeEl.textContent = builderIdx < builderRound.length ? `Речення ${builderIdx + 1} / ${builderRound.length}` : "Фінал";

    if (builderIdx >= builderRound.length) {
      body.innerHTML = `
        <div class="quest-result-card">
          <div class="quest-result-score">${builderCorrect} / ${builderRound.length}</div>
          <h3>${builderCorrect >= 4 ? "🏆 Німецький порядок слів на рівні C1!" : "👍 Гарне тренування синтаксису!"}</h3>
          <div class="quest-result-stats">
            ${
              roundXpEarned === null
                ? '<span class="pill neutral">⏳ Зберігаю XP...</span>'
                : `<span class="pill purple">⚡ +${roundXpEarned} XP</span>`
            }
          </div>
          <div class="quest-result-actions">
            <button type="button" id="builderAgainBtn" class="btn green">🔄 Новий раунд</button>
            <button type="button" id="gameBackHubBtn" class="btn secondary">🎮 Інші ігри</button>
          </div>
        </div>
      `;
      document.getElementById("builderAgainBtn").addEventListener("click", startBuilder);
      document.getElementById("gameBackHubBtn").addEventListener("click", () => {
        activeScreen = "hub";
        renderModal();
      });
      return;
    }

    const q = builderRound[builderIdx];

    body.innerHTML = `
      <div class="game-hud">
        <button type="button" id="gameBackHubBtn" class="btn secondary sm">← Ігри</button>
        <div style="display:flex;gap:8px;align-items:center;">
          <span class="pill purple">${escapeHtml(q.grammar_tag || "Синтаксис C1")}</span>
          <span class="pill green">Вірно: ${builderCorrect} / ${builderRound.length}</span>
        </div>
      </div>

      <div class="upgrade-b2-box">
        <div class="upgrade-tag">Переклади та склади речення німецькою:</div>
        <div class="upgrade-b2-text">${escapeHtml(q.hint_uk)}</div>
      </div>

      <div class="builder-dropzone ${builderChecked ? (builderChecked.ok ? "ok" : "err") : ""}" id="builderDropzone">
        ${
          builderChosen.length === 0
            ? '<span class="muted">Натискай на блоки нижче, щоб зібрати речення...</span>'
            : builderChosen
                .map(
                  (c, idx) => `
              <button type="button" class="builder-chip chosen" data-chosen-idx="${idx}" ${builderChecked ? "disabled" : ""}>
                ${escapeHtml(c.text)}
              </button>
            `
                )
                .join("")
        }
      </div>

      <div class="builder-pool">
        ${builderPool
          .map(
            (c, idx) => `
          <button type="button" class="builder-chip" data-pool-idx="${idx}" ${builderChecked ? "disabled" : ""}>
            ${escapeHtml(c.text)}
          </button>
        `
          )
          .join("")}
      </div>

      ${
        builderChecked
          ? `
        <div class="quest-feedback-box" style="margin-top:12px;border:1.5px solid #e2e8f0;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
            <strong>${builderChecked.ok ? "✅ Бездоганно!" : "❌ Правильний порядок:"}</strong>
            <button type="button" class="btn secondary sm" id="builderSpeakBtn">🔊 Озвучити</button>
          </div>
          <div>${escapeHtml(builderChecked.expected)}</div>
        </div>
        <div class="quest-next-row" style="margin-top:12px;">
          <button type="button" id="builderNextBtn" class="btn green">
            ${builderIdx + 1 < builderRound.length ? "Наступне речення →" : "Завершити раунд 🏆"}
          </button>
        </div>
      `
          : `
        <div class="builder-actions">
          <button type="button" id="builderClearBtn" class="btn secondary sm" ${builderChosen.length === 0 ? "disabled" : ""}>↺ Очистити</button>
          <button type="button" id="builderCheckBtn" class="btn green" ${builderPool.length > 0 ? "disabled" : ""}>Перевірити ✓</button>
        </div>
      `
      }
    `;

    document.getElementById("gameBackHubBtn").addEventListener("click", () => {
      activeScreen = "hub";
      renderModal();
    });

    body.querySelectorAll("[data-pool-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.poolIdx);
        const [item] = builderPool.splice(idx, 1);
        if (item) builderChosen.push(item);
        renderModal();
      });
    });

    body.querySelectorAll("[data-chosen-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.chosenIdx);
        const [item] = builderChosen.splice(idx, 1);
        if (item) builderPool.push(item);
        renderModal();
      });
    });

    const clearBtn = document.getElementById("builderClearBtn");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        builderPool = builderPool.concat(builderChosen);
        builderChosen = [];
        renderModal();
      });
    }

    const checkBtn = document.getElementById("builderCheckBtn");
    if (checkBtn) {
      checkBtn.addEventListener("click", () => {
        const built = builderChosen.map((c) => c.text).join(" ");
        const expected = q.chunks.join(" ");
        const ok = built === expected;
        if (ok) builderCorrect += 1;
        builderChecked = { ok, expected };
        renderModal();
      });
    }

    const speakBtn = document.getElementById("builderSpeakBtn");
    if (speakBtn) {
      speakBtn.addEventListener("click", () => {
        if (typeof speakGerman === "function") speakGerman(builderChecked.expected);
      });
    }

    const nextBtn = document.getElementById("builderNextBtn");
    if (nextBtn) {
      nextBtn.addEventListener("click", async () => {
        builderIdx += 1;
        if (builderIdx < builderRound.length) {
          loadBuilderQuestion(builderIdx);
        } else {
          await submitGameResult("sentence_builder", builderCorrect, builderRound.length);
        }
        renderModal();
      });
    }
  }

  function renderModal() {
    const body = document.getElementById("gamesHubBody");
    const titleEl = document.getElementById("gamesHubTitle");
    const badgeEl = document.getElementById("gamesHubBadge");
    if (!body || !titleEl || !badgeEl) return;

    if (activeScreen === "blitz") renderBlitz(body, titleEl, badgeEl);
    else if (activeScreen === "upgrade") renderUpgrade(body, titleEl, badgeEl);
    else if (activeScreen === "builder") renderBuilder(body, titleEl, badgeEl);
    else if (["swipe", "bomb", "runner", "snake"].includes(activeScreen)) {
      const arc = getArcadeInstances();
      if (arc && arc[activeScreen]) {
        arc[activeScreen].render(body, titleEl, badgeEl);
      } else {
        renderHub(body, titleEl, badgeEl);
      }
    } else renderHub(body, titleEl, badgeEl);
  }

  window.openGamesHub = function openGamesHub() {
    ensureModal();
    activeScreen = "hub";
    const overlay = document.getElementById("gamesHubOverlay");
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    renderModal();
  };

  function bindHubTriggers() {
    ["openQuestTodayBtn", "openGamesNavBtn", "openGamesMobileBtn"].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn && !btn.dataset.gamesHubBound) {
        btn.dataset.gamesHubBound = "1";
        btn.addEventListener("click", (e) => {
          e.stopImmediatePropagation();
          window.openGamesHub();
        }, true);
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindHubTriggers);
  } else {
    bindHubTriggers();
  }
})();
