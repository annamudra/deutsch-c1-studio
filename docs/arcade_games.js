/* C1 Arcade Games:
 * 1. Swipe Duel (Tinder-style truth/trap cards)
 * 2. Bomb Defusal (cut 3 wires in exact order under 30s timer)
 * 3. C1 Runner (HTML5 Canvas side-scrolling jumper)
 * 4. Word Snake (HTML5 Canvas snake eating the matching C1 word)
 */

(function () {
  let audioCtx = null;
  let soundEnabled = true;

  function playSfx(type) {
    if (!soundEnabled) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      if (type === "good") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.12);
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.start(now);
        osc.stop(now + 0.19);
      } else if (type === "bad") {
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(210, now);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.22);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.start(now);
        osc.stop(now + 0.25);
      } else if (type === "jump") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(280, now);
        osc.frequency.exponentialRampToValueAtTime(520, now + 0.1);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.start(now);
        osc.stop(now + 0.13);
      } else if (type === "win") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.09);
        osc.frequency.setValueAtTime(783.99, now + 0.18);
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
        osc.start(now);
        osc.stop(now + 0.37);
      }
    } catch {
      // Ignore audio errors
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

  function soundToggleHtml() {
    return `<button type="button" class="btn secondary sm arcade-sound-btn" id="arcadeSoundBtn">${soundEnabled ? "🔊 Звук" : "🔇 Тихо"}</button>`;
  }

  function bindSoundToggle() {
    const btn = document.getElementById("arcadeSoundBtn");
    if (btn) {
      btn.addEventListener("click", () => {
        soundEnabled = !soundEnabled;
        btn.textContent = soundEnabled ? "🔊 Звук" : "🔇 Тихо";
      });
    }
  }

  /* ==================== 1. SWIPE DUEL ==================== */
  function createSwipeGame(ctx) {
    let cards = [];
    let idx = 0;
    let score = 0;
    let feedback = null; // null | { ok, explanation }
    let keyHandler = null;

    function cleanup() {
      if (keyHandler) {
        document.removeEventListener("keydown", keyHandler);
        keyHandler = null;
      }
    }

    function start() {
      cleanup();
      const raw = (ctx.getMiniGames().swipe_truth || []).slice();
      if (!raw.length) {
        showToast("Завдання ще не завантажились. Натисни Cmd + Shift + R!", "gold");
        return false;
      }
      cards = shuffle(raw).slice(0, 10);
      idx = 0;
      score = 0;
      feedback = null;
      keyHandler = (e) => {
        if (ctx.isClosed() || feedback) return;
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          choose(false);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          choose(true);
        }
      };
      document.addEventListener("keydown", keyHandler);
      return true;
    }

    async function choose(pickedValid) {
      if (feedback || idx >= cards.length) return;
      const card = cards[idx];
      const ok = Boolean(card.is_valid) === Boolean(pickedValid);
      if (ok) {
        score += 1;
        playSfx("good");
      } else {
        playSfx("bad");
      }
      feedback = { ok, explanation: card.explanation_uk || "" };
      ctx.rerender();
    }

    async function next() {
      feedback = null;
      idx += 1;
      if (idx >= cards.length) {
        cleanup();
        playSfx("win");
        await ctx.submitResult("swipe", score, cards.length);
      }
      ctx.rerender();
    }

    function render(body, titleEl, badgeEl) {
      titleEl.textContent = "🔥 Свайп-дуель: Правда чи Фейк";
      badgeEl.textContent = idx < cards.length ? `${idx + 1} / ${cards.length}` : "Фінал";

      if (idx >= cards.length) {
        cleanup();
        body.innerHTML = ctx.resultHtml({
          scoreText: `${score} / ${cards.length}`,
          headline: score >= 8 ? "🏆 Око-алмаз на помилки C1!" : "👍 Гарна розминка!",
          againId: "swipeAgainBtn",
          againLabel: "🔥 Ще раз",
        });
        document.getElementById("swipeAgainBtn").addEventListener("click", () => {
          if (start()) ctx.rerender();
        });
        ctx.bindBackHub();
        return;
      }

      const card = cards[idx];
      body.innerHTML = `
        <div class="game-hud">
          <button type="button" id="gameBackHubBtn" class="btn secondary sm">← Ігри</button>
          <div class="game-hud-metrics">
            <span class="pill green">🏆 ${score} / ${cards.length}</span>
            ${soundToggleHtml()}
          </div>
        </div>

        <div class="swipe-stage">
          <div class="swipe-hint-row">
            <span class="swipe-tag left">← ✕ Помилка</span>
            <span class="swipe-tag right">✓ Правильно C1 →</span>
          </div>

          <div class="swipe-card ${feedback ? (feedback.ok ? "ok" : "err") : ""}" id="swipeCardEl">
            <div class="swipe-stamp left" id="swipeStampLeft">ПОМИЛКА</div>
            <div class="swipe-stamp right" id="swipeStampRight">ВІРНО C1</div>
            <div class="swipe-card-text">«${escapeHtml(card.text)}»</div>
          </div>

          ${
            feedback
              ? `
            <div class="quest-feedback-box" style="margin-top:12px;border:1.5px solid #e2e8f0;">
              <strong>${feedback.ok ? "✅ Точно!" : "❌ Є нюанс:"}</strong> ${escapeHtml(feedback.explanation)}
            </div>
            <div class="quest-next-row" style="margin-top:10px;">
              <button type="button" id="swipeNextBtn" class="btn green">${idx + 1 < cards.length ? "Далі →" : "Фінал 🏆"}</button>
            </div>
          `
              : `
            <div class="swipe-btn-row">
              <button type="button" id="swipeLeftBtn" class="btn secondary swipe-action-btn bad">✕ Помилка</button>
              <button type="button" id="swipeRightBtn" class="btn green swipe-action-btn good">✓ Правильно C1</button>
            </div>
          `
          }
        </div>
      `;

      ctx.bindBackHub(cleanup);
      bindSoundToggle();

      if (feedback) {
        document.getElementById("swipeNextBtn").addEventListener("click", next);
      } else {
        document.getElementById("swipeLeftBtn").addEventListener("click", () => choose(false));
        document.getElementById("swipeRightBtn").addEventListener("click", () => choose(true));

        const cardEl = document.getElementById("swipeCardEl");
        const stampL = document.getElementById("swipeStampLeft");
        const stampR = document.getElementById("swipeStampRight");
        let startX = 0;
        let dx = 0;
        let dragging = false;

        cardEl.addEventListener("pointerdown", (e) => {
          dragging = true;
          startX = e.clientX;
          dx = 0;
          cardEl.setPointerCapture(e.pointerId);
          cardEl.style.transition = "none";
        });
        cardEl.addEventListener("pointermove", (e) => {
          if (!dragging) return;
          dx = e.clientX - startX;
          cardEl.style.transform = `translateX(${dx}px) rotate(${dx * 0.06}deg)`;
          if (stampR) stampR.style.opacity = dx > 25 ? Math.min(1, (dx - 25) / 80) : 0;
          if (stampL) stampL.style.opacity = dx < -25 ? Math.min(1, (-dx - 25) / 80) : 0;
        });
        const finishDrag = () => {
          if (!dragging) return;
          dragging = false;
          cardEl.style.transition = "transform 0.2s ease";
          if (dx > 85) {
            choose(true);
          } else if (dx < -85) {
            choose(false);
          } else {
            cardEl.style.transform = "";
            if (stampR) stampR.style.opacity = 0;
            if (stampL) stampL.style.opacity = 0;
          }
        };
        cardEl.addEventListener("pointerup", finishDrag);
        cardEl.addEventListener("pointercancel", finishDrag);
      }
    }

    return { start, render, cleanup };
  }

  /* ==================== 2. BOMB DEFUSAL ==================== */
  function createBombGame(ctx) {
    let missions = [];
    let mIdx = 0;
    let score = 0;
    let secLeft = 30;
    let timerId = null;
    let nextOrder = 1;
    let cutSet = new Set();
    let missionState = "active"; // "active" | "defused" | "boom"

    function stopTimer() {
      if (timerId) {
        clearInterval(timerId);
        timerId = null;
      }
    }

    function loadMission() {
      stopTimer();
      secLeft = 30;
      nextOrder = 1;
      cutSet = new Set();
      missionState = "active";
      timerId = setInterval(() => {
        if (ctx.isClosed() || missionState !== "active") {
          stopTimer();
          return;
        }
        secLeft -= 1;
        const el = document.getElementById("bombClockVal");
        if (el) el.textContent = `00:${String(Math.max(0, secLeft)).padStart(2, "0")}`;
        if (secLeft <= 0) {
          stopTimer();
          missionState = "boom";
          playSfx("bad");
          ctx.rerender();
        }
      }, 1000);
    }

    function start() {
      stopTimer();
      const raw = (ctx.getMiniGames().bomb_defusal || []).slice();
      if (!raw.length) {
        showToast("Завдання ще не завантажились. Натисни Cmd + Shift + R!", "gold");
        return false;
      }
      missions = shuffle(raw).slice(0, 4).map((m) => ({
        ...m,
        shuffledWires: shuffle(m.wires || []),
      }));
      mIdx = 0;
      score = 0;
      loadMission();
      return true;
    }

    function cutWire(wireIdx) {
      if (missionState !== "active") return;
      const m = missions[mIdx];
      const w = m.shuffledWires[wireIdx];
      if (!w || cutSet.has(wireIdx)) return;

      cutSet.add(wireIdx);
      if (Number(w.order) === nextOrder) {
        playSfx("good");
        nextOrder += 1;
        if (nextOrder > 3) {
          stopTimer();
          missionState = "defused";
          score += 1;
          playSfx("win");
        }
      } else {
        stopTimer();
        missionState = "boom";
        playSfx("bad");
      }
      ctx.rerender();
    }

    function render(body, titleEl, badgeEl) {
      titleEl.textContent = "💣 Знешкодь бомбу";
      badgeEl.textContent = mIdx < missions.length ? `Місія ${mIdx + 1} / ${missions.length}` : "Фінал";

      if (mIdx >= missions.length) {
        stopTimer();
        body.innerHTML = ctx.resultHtml({
          scoreText: `${score} / ${missions.length}`,
          headline: score >= 3 ? "🏆 Сапер-віртуоз C1!" : "💥 Тренуймося далі!",
          againId: "bombAgainBtn",
          againLabel: "💣 Нові місії",
        });
        document.getElementById("bombAgainBtn").addEventListener("click", () => {
          if (start()) ctx.rerender();
        });
        ctx.bindBackHub();
        return;
      }

      const m = missions[mIdx];
      body.innerHTML = `
        <div class="game-hud">
          <button type="button" id="gameBackHubBtn" class="btn secondary sm">← Ігри</button>
          <div class="game-hud-metrics">
            <span class="pill green">Знешкоджено: ${score} / ${missions.length}</span>
            ${soundToggleHtml()}
          </div>
        </div>

        <div class="bomb-panel ${missionState}">
          <div class="bomb-top-row">
            <div>
              <div class="bomb-title">${escapeHtml(m.title)}</div>
              <div class="muted">${escapeHtml(m.hint_uk)}</div>
            </div>
            <div class="bomb-clock" id="bombClockVal">00:${String(Math.max(0, secLeft)).padStart(2, "0")}</div>
          </div>

          <div class="bomb-wires-list">
            ${m.shuffledWires
              .map((w, i) => {
                const isCut = cutSet.has(i);
                return `
                <button type="button" class="bomb-wire-btn wire-${escapeHtml(w.color)} ${isCut ? "cut" : ""}" data-wire-idx="${i}" ${isCut || missionState !== "active" ? "disabled" : ""}>
                  <span class="wire-line"></span>
                  <span class="wire-label">${isCut ? "✂️ " : ""}${escapeHtml(w.label)}</span>
                </button>
              `;
              })
              .join("")}
          </div>

          ${
            missionState !== "active"
              ? `
            <div class="bomb-outcome ${missionState}">
              ${
                missionState === "defused"
                  ? "✅ Бомбу знешкоджено! Усі 3 дроти перерізано в точному порядку."
                  : "💥 Бах! Неправильний дріт або вийшов час."
              }
            </div>
            <div class="quest-next-row" style="margin-top:10px;">
              <button type="button" id="bombNextBtn" class="btn green">${mIdx + 1 < missions.length ? "Наступна місія →" : "Підсумок 🏆"}</button>
            </div>
          `
              : `<div class="muted" style="text-align:center;margin-top:8px;">Крок зараз: <strong>${nextOrder} із 3</strong></div>`
          }
        </div>
      `;

      ctx.bindBackHub(stopTimer);
      bindSoundToggle();

      body.querySelectorAll("[data-wire-idx]").forEach((btn) => {
        btn.addEventListener("click", () => cutWire(Number(btn.dataset.wireIdx)));
      });

      const nextBtn = document.getElementById("bombNextBtn");
      if (nextBtn) {
        nextBtn.addEventListener("click", async () => {
          mIdx += 1;
          if (mIdx >= missions.length) {
            await ctx.submitResult("bomb", score, missions.length);
          } else {
            loadMission();
          }
          ctx.rerender();
        });
      }
    }

    return { start, render, cleanup: stopTimer };
  }

  /* ==================== 3. C1 RUNNER (CANVAS) ==================== */
  function createRunnerGame(ctx) {
    let rafId = null;
    let keyHandler = null;
    let pool = [];
    let score = 0;
    let lives = 3;
    let spawned = 0;
    const MAX_SPAWN = 12;
    let gameOver = false;

    // Player physics
    let playerY = 178;
    let playerVy = 0;
    const GROUND_Y = 178;
    let legPhase = 0;

    // Obstacles / coins
    let items = [];
    let spawnTimer = 0;
    let flashMsg = "";
    let flashColor = "#16a34a";
    let flashTtl = 0;

    function cleanup() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (keyHandler) {
        document.removeEventListener("keydown", keyHandler);
        keyHandler = null;
      }
    }

    function jump() {
      if (gameOver) return;
      if (playerY >= GROUND_Y - 2) {
        playerVy = -11.5;
        playSfx("jump");
      }
    }

    function spawnPair() {
      if (spawned >= MAX_SPAWN) return;
      const pair = pool[spawned % pool.length];
      spawned += 1;
      const goodHigh = Math.random() > 0.45;
      items.push({
        x: 570,
        y: goodHigh ? 92 : 182,
        w: 150,
        h: 34,
        text: pair.good,
        isGood: true,
        hit: false,
      });
      items.push({
        x: 570,
        y: goodHigh ? 182 : 92,
        w: 150,
        h: 34,
        text: pair.bad,
        isGood: false,
        hit: false,
      });
    }

    function start() {
      cleanup();
      const raw = (ctx.getMiniGames().runner_items || []).slice();
      if (!raw.length) {
        showToast("Завдання ще не завантажились. Натисни Cmd + Shift + R!", "gold");
        return false;
      }
      pool = shuffle(raw);
      score = 0;
      lives = 3;
      spawned = 0;
      gameOver = false;
      playerY = GROUND_Y;
      playerVy = 0;
      items = [];
      spawnTimer = 45;
      flashMsg = "";
      flashTtl = 0;

      keyHandler = (e) => {
        if (ctx.isClosed() || gameOver) return;
        if (e.code === "Space" || e.key === "ArrowUp" || e.key === "w") {
          e.preventDefault();
          jump();
        }
      };
      document.addEventListener("keydown", keyHandler);
      return true;
    }

    async function finishRunner() {
      gameOver = true;
      cleanup();
      playSfx("win");
      await ctx.submitResult("runner", score, MAX_SPAWN);
      ctx.rerender();
    }

    function loop() {
      if (ctx.isClosed() || gameOver) return;
      const canvas = document.getElementById("runnerCanvas");
      if (!canvas) {
        cleanup();
        return;
      }
      const c = canvas.getContext("2d");

      // Physics
      playerVy += 0.56;
      playerY += playerVy;
      if (playerY > GROUND_Y) {
        playerY = GROUND_Y;
        playerVy = 0;
      }
      legPhase += 0.25;

      spawnTimer -= 1;
      if (spawnTimer <= 0 && spawned < MAX_SPAWN) {
        spawnPair();
        spawnTimer = 115;
      }

      const speed = 3.6;
      for (const it of items) {
        it.x -= speed;
        if (!it.hit && it.x < 96 && it.x + it.w > 54) {
          const pTop = playerY - 32;
          const pBot = playerY + 12;
          if (pBot > it.y && pTop < it.y + it.h) {
            it.hit = true;
            if (it.isGood) {
              score += 1;
              flashMsg = `+1 ✓ ${it.text}`;
              flashColor = "#15803d";
              flashTtl = 50;
              playSfx("good");
            } else {
              lives -= 1;
              flashMsg = `✕ Пастка: ${it.text}`;
              flashColor = "#dc2626";
              flashTtl = 55;
              playSfx("bad");
            }
          }
        }
      }
      items = items.filter((it) => it.x + it.w > -20 && !it.hit);

      if (lives <= 0 || (spawned >= MAX_SPAWN && items.length === 0)) {
        finishRunner();
        return;
      }

      // Draw sky & ground
      c.clearRect(0, 0, canvas.width, canvas.height);
      c.fillStyle = "#f0f9ff";
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.fillStyle = "#cbd5e1";
      c.fillRect(0, 220, canvas.width, 4);
      c.fillStyle = "#e2e8f0";
      c.fillRect(0, 224, canvas.width, 36);

      // Draw player (heroine)
      const px = 72;
      c.fillStyle = "#7c3aed";
      c.beginPath();
      c.roundRect(px - 14, playerY - 22, 28, 34, 8);
      c.fill();
      c.fillStyle = "#fde68a";
      c.beginPath();
      c.arc(px, playerY - 30, 11, 0, Math.PI * 2);
      c.fill();
      // Legs
      c.strokeStyle = "#4c1d95";
      c.lineWidth = 4;
      const swing = playerY < GROUND_Y ? 6 : Math.sin(legPhase) * 7;
      c.beginPath();
      c.moveTo(px - 5, playerY + 12);
      c.lineTo(px - 5 + swing, playerY + 28);
      c.moveTo(px + 5, playerY + 12);
      c.lineTo(px + 5 - swing, playerY + 28);
      c.stroke();

      // Draw items
      c.font = "bold 12px Nunito, sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      for (const it of items) {
        c.fillStyle = it.isGood ? "#dcfce7" : "#fee2e2";
        c.strokeStyle = it.isGood ? "#22c55e" : "#ef4444";
        c.lineWidth = 2;
        c.beginPath();
        c.roundRect(it.x, it.y, it.w, it.h, 10);
        c.fill();
        c.stroke();
        c.fillStyle = it.isGood ? "#166534" : "#991b1b";
        c.fillText(it.text, it.x + it.w / 2, it.y + it.h / 2);
      }

      if (flashTtl > 0) {
        flashTtl -= 1;
        c.fillStyle = flashColor;
        c.font = "bold 14px Nunito, sans-serif";
        c.fillText(flashMsg, canvas.width / 2, 28);
      }

      // HUD sync
      const scEl = document.getElementById("runnerScoreVal");
      const lvEl = document.getElementById("runnerLivesVal");
      if (scEl) scEl.textContent = `${score}`;
      if (lvEl) lvEl.textContent = "❤️".repeat(lives) + "🖤".repeat(Math.max(0, 3 - lives));

      rafId = requestAnimationFrame(loop);
    }

    function render(body, titleEl, badgeEl) {
      titleEl.textContent = "🏃 Раннер B2 → C1";
      badgeEl.textContent = "Canvas-аркада";

      if (gameOver) {
        body.innerHTML = ctx.resultHtml({
          scoreText: `${score} / ${MAX_SPAWN}`,
          headline: score >= 8 ? "🏆 Спринт рівня C1!" : "👍 Класний забіг!",
          againId: "runnerAgainBtn",
          againLabel: "🏃 Бігти ще раз",
        });
        document.getElementById("runnerAgainBtn").addEventListener("click", () => {
          if (start()) ctx.rerender();
        });
        ctx.bindBackHub();
        return;
      }

      body.innerHTML = `
        <div class="game-hud">
          <button type="button" id="gameBackHubBtn" class="btn secondary sm">← Ігри</button>
          <div class="game-hud-metrics">
            <span class="pill green">🏆 <strong id="runnerScoreVal">${score}</strong></span>
            <span class="pill neutral" id="runnerLivesVal">${"❤️".repeat(lives)}</span>
            ${soundToggleHtml()}
          </div>
        </div>
        <div class="arcade-canvas-wrap">
          <canvas id="runnerCanvas" width="560" height="260" class="arcade-canvas"></canvas>
        </div>
        <div class="arcade-controls-hint">
          <span class="muted">Збирай <strong>зелені C1-звороти</strong>, уникай червоних пасток!</span>
          <button type="button" id="runnerJumpBtn" class="btn purple sm">⬆️ Стрибок (Пробіл)</button>
        </div>
      `;

      ctx.bindBackHub(cleanup);
      bindSoundToggle();
      document.getElementById("runnerCanvas").addEventListener("pointerdown", jump);
      document.getElementById("runnerJumpBtn").addEventListener("click", jump);

      cleanup();
      keyHandler = (e) => {
        if (ctx.isClosed() || gameOver) return;
        if (e.code === "Space" || e.key === "ArrowUp" || e.key === "w") {
          e.preventDefault();
          jump();
        }
      };
      document.addEventListener("keydown", keyHandler);
      rafId = requestAnimationFrame(loop);
    }

    return { start, render, cleanup };
  }

  /* ==================== 4. WORD SNAKE (CANVAS) ==================== */
  function createSnakeGame(ctx) {
    const COLS = 20;
    const ROWS = 13;
    const CELL = 24;
    let tickId = null;
    let keyHandler = null;
    let tasks = [];
    let taskIdx = 0;
    let score = 0;
    let lives = 3;
    let gameOver = false;

    let snake = [];
    let dir = { x: 1, y: 0 };
    let nextDir = { x: 1, y: 0 };
    let foods = []; // { x, y, word, isAnswer, color }

    function cleanup() {
      if (tickId) {
        clearInterval(tickId);
        tickId = null;
      }
      if (keyHandler) {
        document.removeEventListener("keydown", keyHandler);
        keyHandler = null;
      }
    }

    function placeFoods() {
      const t = tasks[taskIdx % tasks.length];
      const words = shuffle([
        { word: t.answer, isAnswer: true },
        ...(t.decoys || []).slice(0, 2).map((d) => ({ word: d, isAnswer: false })),
      ]);
      const colors = ["#2563eb", "#16a34a", "#ea580c"];
      const occupied = new Set(snake.map((s) => `${s.x},${s.y}`));
      foods = [];
      for (let i = 0; i < words.length; i += 1) {
        let fx = 2;
        let fy = 2;
        let tries = 0;
        do {
          fx = 1 + Math.floor(Math.random() * (COLS - 2));
          fy = 1 + Math.floor(Math.random() * (ROWS - 2));
          tries += 1;
        } while (occupied.has(`${fx},${fy}`) && tries < 60);
        occupied.add(`${fx},${fy}`);
        foods.push({
          x: fx,
          y: fy,
          word: words[i].word,
          isAnswer: words[i].isAnswer,
          color: colors[i % colors.length],
        });
      }
    }

    function resetSnakePos() {
      snake = [
        { x: 6, y: 6 },
        { x: 5, y: 6 },
        { x: 4, y: 6 },
      ];
      dir = { x: 1, y: 0 };
      nextDir = { x: 1, y: 0 };
    }

    function setDirection(nx, ny) {
      if (dir.x + nx === 0 && dir.y + ny === 0) return;
      nextDir = { x: nx, y: ny };
    }

    function start() {
      cleanup();
      const raw = (ctx.getMiniGames().snake_tasks || []).slice();
      if (!raw.length) {
        showToast("Завдання ще не завантажились. Натисни Cmd + Shift + R!", "gold");
        return false;
      }
      tasks = shuffle(raw);
      taskIdx = 0;
      score = 0;
      lives = 3;
      gameOver = false;
      resetSnakePos();
      placeFoods();
      return true;
    }

    async function finishSnake() {
      gameOver = true;
      cleanup();
      playSfx("win");
      await ctx.submitResult("snake", score, 10);
      ctx.rerender();
    }

    function step() {
      if (ctx.isClosed() || gameOver) {
        cleanup();
        return;
      }
      dir = nextDir;
      const head = { x: snake[0].x + dir.x, y: snake[0].y + dir.y };

      // Wrap around walls for friendly gameplay
      if (head.x < 0) head.x = COLS - 1;
      if (head.x >= COLS) head.x = 0;
      if (head.y < 0) head.y = ROWS - 1;
      if (head.y >= ROWS) head.y = 0;

      // Self collision
      if (snake.some((s) => s.x === head.x && s.y === head.y)) {
        lives -= 1;
        playSfx("bad");
        if (lives <= 0) {
          finishSnake();
          return;
        }
        resetSnakePos();
        drawSnake();
        return;
      }

      snake.unshift(head);
      const eatenIdx = foods.findIndex((f) => f.x === head.x && f.y === head.y);
      if (eatenIdx >= 0) {
        const eaten = foods[eatenIdx];
        if (eaten.isAnswer) {
          score += 1;
          playSfx("good");
          taskIdx += 1;
          if (taskIdx >= tasks.length) {
            finishSnake();
            return;
          }
          placeFoods();
          updateSnakePromptDom();
        } else {
          snake.pop();
          lives -= 1;
          playSfx("bad");
          if (lives <= 0) {
            finishSnake();
            return;
          }
          placeFoods();
        }
      } else {
        snake.pop();
      }

      drawSnake();
    }

    function updateSnakePromptDom() {
      const t = tasks[taskIdx % tasks.length];
      const pr = document.getElementById("snakePromptText");
      const leg = document.getElementById("snakeLegendRow");
      const sc = document.getElementById("snakeScoreVal");
      const lv = document.getElementById("snakeLivesVal");
      if (pr && t) pr.textContent = t.prompt_uk;
      if (sc) sc.textContent = `${score}`;
      if (lv) lv.textContent = "❤️".repeat(lives) + "🖤".repeat(Math.max(0, 3 - lives));
      if (leg) {
        leg.innerHTML = foods
          .map(
            (f) => `<span class="snake-legend-pill" style="border-color:${f.color};color:${f.color};">● ${escapeHtml(f.word)}</span>`
          )
          .join("");
      }
    }

    function drawSnake() {
      const canvas = document.getElementById("snakeCanvas");
      if (!canvas) return;
      const c = canvas.getContext("2d");
      c.clearRect(0, 0, canvas.width, canvas.height);

      // Subtle grid
      c.fillStyle = "#f8fafc";
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.strokeStyle = "#e2e8f0";
      c.lineWidth = 1;
      for (let x = 0; x <= COLS; x += 1) {
        c.beginPath();
        c.moveTo(x * CELL, 0);
        c.lineTo(x * CELL, ROWS * CELL);
        c.stroke();
      }
      for (let y = 0; y <= ROWS; y += 1) {
        c.beginPath();
        c.moveTo(0, y * CELL);
        c.lineTo(COLS * CELL, y * CELL);
        c.stroke();
      }

      // Draw foods with labels
      c.font = "bold 11px Nunito, sans-serif";
      c.textAlign = "center";
      for (const f of foods) {
        const cx = f.x * CELL + CELL / 2;
        const cy = f.y * CELL + CELL / 2;
        c.fillStyle = f.color;
        c.beginPath();
        c.arc(cx, cy, 9, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#0f172a";
        c.fillText(f.word, cx, cy - 13);
      }

      // Draw snake
      snake.forEach((seg, i) => {
        c.fillStyle = i === 0 ? "#7c3aed" : "#a78bfa";
        c.beginPath();
        c.roundRect(seg.x * CELL + 2, seg.y * CELL + 2, CELL - 4, CELL - 4, 6);
        c.fill();
      });
    }

    function render(body, titleEl, badgeEl) {
      titleEl.textContent = "🐍 Змійка-складач C1";
      badgeEl.textContent = "Ретро-аркада";

      if (gameOver) {
        cleanup();
        body.innerHTML = ctx.resultHtml({
          scoreText: `${score} слів`,
          headline: score >= 6 ? "🏆 Королева змійки C1!" : "👍 Веселий забіг!",
          againId: "snakeAgainBtn",
          againLabel: "🐍 Грати ще раз",
        });
        document.getElementById("snakeAgainBtn").addEventListener("click", () => {
          if (start()) ctx.rerender();
        });
        ctx.bindBackHub();
        return;
      }

      const t = tasks[taskIdx % tasks.length];
      body.innerHTML = `
        <div class="game-hud">
          <button type="button" id="gameBackHubBtn" class="btn secondary sm">← Ігри</button>
          <div class="game-hud-metrics">
            <span class="pill green">🏆 <strong id="snakeScoreVal">${score}</strong></span>
            <span class="pill neutral" id="snakeLivesVal">${"❤️".repeat(lives)}</span>
            ${soundToggleHtml()}
          </div>
        </div>

        <div class="snake-prompt-bar">
          <strong id="snakePromptText">${escapeHtml(t ? t.prompt_uk : "")}</strong>
          <div class="snake-legend-row" id="snakeLegendRow"></div>
        </div>

        <div class="arcade-canvas-wrap">
          <canvas id="snakeCanvas" width="${COLS * CELL}" height="${ROWS * CELL}" class="arcade-canvas"></canvas>
        </div>

        <div class="snake-dpad">
          <button type="button" class="btn secondary sm" data-dir="0,-1">⬆️</button>
          <div class="snake-dpad-mid">
            <button type="button" class="btn secondary sm" data-dir="-1,0">⬅️</button>
            <button type="button" class="btn secondary sm" data-dir="0,1">⬇️</button>
            <button type="button" class="btn secondary sm" data-dir="1,0">➡️</button>
          </div>
        </div>
      `;

      ctx.bindBackHub(cleanup);
      bindSoundToggle();
      updateSnakePromptDom();
      drawSnake();

      body.querySelectorAll("[data-dir]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const [dx, dy] = btn.dataset.dir.split(",").map(Number);
          setDirection(dx, dy);
        });
      });

      cleanup();
      keyHandler = (e) => {
        if (ctx.isClosed() || gameOver) return;
        if (e.key === "ArrowUp") { e.preventDefault(); setDirection(0, -1); }
        else if (e.key === "ArrowDown") { e.preventDefault(); setDirection(0, 1); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); setDirection(-1, 0); }
        else if (e.key === "ArrowRight") { e.preventDefault(); setDirection(1, 0); }
      };
      document.addEventListener("keydown", keyHandler);
      tickId = setInterval(step, 185);
    }

    return { start, render, cleanup };
  }

  window.C1ArcadeGames = {
    createSwipeGame,
    createBombGame,
    createRunnerGame,
    createSnakeGame,
  };
})();
