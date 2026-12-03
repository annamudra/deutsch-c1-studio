let state = null;
let activeTab = localStorage.getItem("c1_active_tab") || "today";
let vaultMode = "single";
let revealAnswer = false;
let promptTaskType = "schreiben";
let taskBankFilter = "all";
let vaultFilter = "all";
let vaultQuery = "";
let parsedImportBatch = [];

// Timer state
let timerInterval = null;
let timerTotalSeconds = 0;
let timerRemainingSeconds = 0;
let timerRunning = false;
let timerSectionId = null;
let timerSectionTitle = "";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showToast(message, tone = "green") {
  const root = document.getElementById("toastRoot");
  if (!root) return;
  const el = document.createElement("div");
  el.className = `toast ${tone}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(-8px)";
    el.style.transition = "all 0.2s ease";
    setTimeout(() => el.remove(), 220);
  }, 2400);
}

let useStaticBackend = false;

async function apiGet(url) {
  if (!useStaticBackend) {
    try {
      const res = await fetch(url);
      const ct = res.headers.get("content-type") || "";
      if (res.ok && ct.includes("application/json")) {
        return await res.json();
      }
      useStaticBackend = true;
    } catch {
      useStaticBackend = true;
    }
  }
  return window.StaticBackend.handleGet(url);
}

async function apiPost(url, payload) {
  const prevXp = state ? state.profile.xp : 0;
  const prevGearCount = state ? (state.profile.unlocked_gear || []).length : 0;
  const prevAchCount = state ? (state.profile.unlocked_achievements || []).length : 0;

  let nextState;
  if (!useStaticBackend) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("application/json")) {
        nextState = await res.json();
      } else {
        useStaticBackend = true;
      }
    } catch {
      useStaticBackend = true;
    }
  }
  if (useStaticBackend) {
    nextState = await window.StaticBackend.handlePost(url, payload);
  }

  if (state && nextState.profile) {
    const xpDiff = (nextState.profile.xp || 0) - prevXp;
    const gearDiff = (nextState.profile.unlocked_gear || []).length - prevGearCount;
    const achDiff = (nextState.profile.unlocked_achievements || []).length - prevAchCount;
    if (xpDiff > 0) showToast(`+${xpDiff} XP за прогрес!`, "green");
    if (achDiff > 0) showToast("🏆 Нове досягнення відкрито!", "gold");
    if (gearDiff > 0) showToast("🎒 Новий предмет для аватара!", "blue");
  }
  return nextState;
}

function activeModule() {
  return (
    state.modules.find((m) => m.id === state.progress.active_module) ||
    state.modules[0]
  );
}

function pluralCardsUk(n) {
  const abs = Math.abs(Number(n) || 0);
  const mod100 = abs % 100;
  const mod10 = abs % 10;
  if (mod100 >= 11 && mod100 <= 14) return "карток";
  if (mod10 === 1) return "картка";
  if (mod10 >= 2 && mod10 <= 4) return "картки";
  return "карток";
}

function moduleShortLabel(modId) {
  if (modId === "goethe_c1") return "Goethe C1";
  if (modId === "dtb_c1_beruf") return "DTB C1 Beruf";
  return "Спільна база";
}

function formatCloze(sentence, show) {
  const safe = escapeHtml(sentence);
  return safe.replace(/\{\{(.*?)\}\}/g, (_, word) =>
    show
      ? `<span class="blank revealed">${word}</span>`
      : `<span class="blank">_____</span>`
  );
}

function formatVaultSentence(sentence) {
  const safe = escapeHtml(sentence);
  return safe.replace(
    /\{\{(.*?)\}\}/g,
    (_, word) => `<span class="vault-answer-highlight">${word}</span>`
  );
}

/* ---------- Modern Illustrated Vector Avatar ---------- */
function renderAvatarSvg(gearSet, compact = false) {
  const hasGoldBoots = gearSet.has("boots_gold");
  const hasTravelerBoots = gearSet.has("boots_traveler");
  const hasCloak = gearSet.has("cloak_scholar");
  const hasBook = gearSet.has("book_c1");
  const hasHeadphones = gearSet.has("headphones_pro");
  const hasGoetheBadge = gearSet.has("badge_goethe");
  const hasBriefcase = gearSet.has("briefcase_dtb");
  const hasCrown = gearSet.has("crown_c1");

  const viewBox = compact ? "38 14 104 104" : "0 0 180 220";
  const bootMain = hasGoldBoots
    ? "#f59e0b"
    : hasTravelerBoots
    ? "#9a3412"
    : "#38bdf8";
  const bootAccent = hasGoldBoots
    ? "#fef08a"
    : hasTravelerBoots
    ? "#fbbf24"
    : "#ffffff";

  return `
    <svg viewBox="${viewBox}" xmlns="http://www.w3.org/2000/svg" aria-label="Ілюстрований аватар героїні">
      <defs>
        <linearGradient id="haloGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#bae6fd" />
          <stop offset="100%" stop-color="#fde68a" />
        </linearGradient>
        <linearGradient id="tunicGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#1cb0f6" />
          <stop offset="100%" stop-color="#0284c7" />
        </linearGradient>
        <linearGradient id="cloakGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#7c3aed" />
          <stop offset="100%" stop-color="#4338ca" />
        </linearGradient>
      </defs>

      ${
        !compact
          ? `
            <circle cx="90" cy="112" r="76" fill="url(#haloGrad)" opacity="0.55" />
            <ellipse cx="90" cy="202" rx="44" ry="8" fill="#cbd5e1" opacity="0.6" />
          `
          : ""
      }

      <!-- Flowing Scholar Cloak (behind body) -->
      ${
        hasCloak
          ? `
            <path d="M56 96 Q34 140 42 184 L138 184 Q146 140 124 96 Z" fill="url(#cloakGrad)" />
            <path d="M56 96 Q44 136 50 180" stroke="#a78bfa" stroke-width="3" fill="none" opacity="0.65" />
          `
          : ""
      }

      <!-- Hair Back Layer -->
      <path d="M54 58 C50 30, 72 20, 90 22 C108 20, 130 30, 126 58 C128 84, 122 102, 114 108 L66 108 C58 102, 52 84, 54 58 Z" fill="#4a2518" />

      <!-- Legs & Pants -->
      <rect x="70" y="144" width="16" height="40" rx="7" fill="#334155" />
      <rect x="94" y="144" width="16" height="40" rx="7" fill="#334155" />

      <!-- Boots / Sneakers -->
      <path d="M67 176 H87 V194 Q87 199 81 199 H61 Q57 199 58 193 L67 184 Z" fill="${bootMain}" stroke="#1e293b" stroke-width="2" />
      <path d="M93 176 H113 L122 184 Q123 199 119 199 H99 Q93 199 93 194 Z" fill="${bootMain}" stroke="#1e293b" stroke-width="2" />
      <rect x="67" y="176" width="20" height="5" rx="2" fill="${bootAccent}" />
      <rect x="93" y="176" width="20" height="5" rx="2" fill="${bootAccent}" />
      ${
        hasGoldBoots
          ? `<path d="M56 186 L46 178 L54 192 Z M124 186 L134 178 L126 192 Z" fill="#fde047" stroke="#b45309" stroke-width="1.2" />`
          : ""
      }

      <!-- Torso / Cozy C1 Jacket -->
      <path d="M62 98 Q90 90 118 98 L124 150 Q90 156 56 150 Z" fill="url(#tunicGrad)" stroke="#0369a1" stroke-width="2" />
      <!-- Crisp White Collar V -->
      <path d="M77 96 L90 112 L103 96 Z" fill="#ffffff" />

      <!-- Scholar Scarf accent if cloak unlocked -->
      ${
        hasCloak
          ? `<path d="M64 98 Q90 114 116 98 L112 110 Q90 124 68 110 Z" fill="#ffc800" stroke="#d97706" stroke-width="1.5" />`
          : ""
      }

      <!-- Arms & Hands -->
      <path d="M63 102 L44 134 Q42 140 48 142 L55 140 L68 114 Z" fill="#1cb0f6" stroke="#0369a1" stroke-width="2" />
      <circle cx="48" cy="140" r="7" fill="#fbd3b6" />
      <path d="M117 102 L136 134 Q138 140 132 142 L125 140 L112 114 Z" fill="#1cb0f6" stroke="#0369a1" stroke-width="2" />
      <circle cx="132" cy="140" r="7" fill="#fbd3b6" />

      <!-- Neck -->
      <rect x="83" y="84" width="14" height="16" rx="6" fill="#f5c29b" />

      <!-- Head -->
      <circle cx="90" cy="64" r="26" fill="#fbd3b6" />
      <!-- Soft rosy cheeks -->
      <ellipse cx="73" cy="70" rx="4.5" ry="2.6" fill="#fda4af" opacity="0.65" />
      <ellipse cx="107" cy="70" rx="4.5" ry="2.6" fill="#fda4af" opacity="0.65" />

      <!-- Expressive Eyes -->
      <circle cx="80" cy="63" r="3.4" fill="#1e293b" />
      <circle cx="81.2" cy="61.8" r="1.2" fill="#ffffff" />
      <circle cx="100" cy="63" r="3.4" fill="#1e293b" />
      <circle cx="101.2" cy="61.8" r="1.2" fill="#ffffff" />
      <!-- Friendly Eyebrows -->
      <path d="M74 55 Q80 52 85 55" stroke="#4a2518" stroke-width="2" fill="none" stroke-linecap="round" />
      <path d="M95 55 Q100 52 106 55" stroke="#4a2518" stroke-width="2" fill="none" stroke-linecap="round" />
      <!-- Warm Confident Smile -->
      <path d="M82 74 Q90 81 98 74" stroke="#b45309" stroke-width="2.4" fill="none" stroke-linecap="round" />

      <!-- Front Stylized Hair Bangs + Highlight -->
      <path d="M62 60 C64 36, 86 30, 102 34 C114 37, 118 48, 118 60 C110 49, 98 46, 88 48 C77 50, 69 52, 62 60 Z" fill="#5c2f1e" />
      <path d="M74 42 Q88 36 102 42" stroke="#854d37" stroke-width="2.5" fill="none" stroke-linecap="round" opacity="0.7" />

      <!-- Headphones (Hören Pro) -->
      ${
        hasHeadphones
          ? `
            <path d="M61 62 A29 29 0 0 1 119 62" stroke="#1e293b" stroke-width="5" fill="none" stroke-linecap="round" />
            <rect x="55" y="54" width="9" height="19" rx="4.5" fill="#58cc02" stroke="#1e293b" stroke-width="2" />
            <rect x="116" y="54" width="9" height="19" rx="4.5" fill="#58cc02" stroke="#1e293b" stroke-width="2" />
          `
          : ""
      }

      <!-- Goethe Gold Medallion -->
      ${
        hasGoetheBadge
          ? `
            <circle cx="104" cy="116" r="8" fill="#ffc800" stroke="#b45309" stroke-width="2" />
            <text x="104" y="119" text-anchor="middle" font-size="8" font-weight="900" fill="#78350f">G</text>
          `
          : ""
      }

      <!-- Left Hand: Grimoire of C1 Collocations -->
      ${
        hasBook
          ? `
            <g transform="rotate(-8 38 142)">
              <rect x="24" y="124" width="24" height="31" rx="4" fill="#58cc02" stroke="#2b7a0b" stroke-width="2" />
              <rect x="28" y="128" width="16" height="4" rx="1.5" fill="#fef08a" />
              <text x="36" y="145" text-anchor="middle" font-size="9" font-weight="900" fill="#ffffff">C1</text>
            </g>
          `
          : ""
      }

      <!-- Right Hand: DTB C1 Beruf Briefcase -->
      ${
        hasBriefcase
          ? `
            <g>
              <rect x="122" y="136" width="30" height="22" rx="4" fill="#92400e" stroke="#451a03" stroke-width="2" />
              <path d="M132 136 V131 H142 V136" stroke="#451a03" stroke-width="2.5" fill="none" />
              <rect x="134" y="144" width="6" height="4" rx="1" fill="#ffc800" />
            </g>
          `
          : ""
      }

      <!-- C1 Mastery Crown -->
      ${
        hasCrown
          ? `
            <path d="M68 35 L74 17 L90 27 L106 17 L112 35 Z" fill="#ffc800" stroke="#b45309" stroke-width="2" stroke-linejoin="round" />
            <circle cx="90" cy="29" r="2.6" fill="#ff4b4b" />
          `
          : ""
      }
    </svg>
  `;
}

/* ---------- Navigation Tabs ---------- */
function setActiveTab(tabName) {
  const valid = ["today", "journey", "exam", "vault"];
  activeTab = valid.includes(tabName) ? tabName : "today";
  localStorage.setItem("c1_active_tab", activeTab);

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    const isCurrent = btn.dataset.tab === activeTab;
    btn.classList.toggle("active", isCurrent);
    btn.setAttribute("aria-selected", String(isCurrent));
  });

  document.querySelectorAll(".tab-panel").forEach((panel) => {
    const isCurrent = panel.id === `panel-${activeTab}`;
    panel.classList.toggle("active", isCurrent);
    panel.hidden = !isCurrent;
  });
}

/* ---------- Render: Header & Badges ---------- */
function renderHeader() {
  const p = state.profile;
  const current = state.level_info.current;
  const gearSet = new Set(p.unlocked_gear || ["boots_basic"]);

  document.getElementById("miniAvatarBox").innerHTML = renderAvatarSvg(gearSet, true);
  document.getElementById("topLevelChip").textContent = `L${current.level}`;
  document.getElementById("topXpSub").textContent = `${p.xp} XP · ${current.title_uk}`;

  const select = document.getElementById("moduleSelect");
  select.innerHTML = state.modules
    .map(
      (m) =>
        `<option value="${escapeHtml(m.id)}" ${
          m.id === state.progress.active_module ? "selected" : ""
        }>${escapeHtml(m.name)}</option>`
    )
    .join("");

  const todayEntry = (p.daily_activity || {})[state.today] || { xp: 0 };
  const dailyXp = todayEntry.xp || 0;
  const goal = p.daily_xp_goal || 60;

  document.getElementById(
    "streakPill"
  ).textContent = `🔥 ${p.streak_days || 0} дн. · 🛡️ ${p.streak_shields || 0}`;
  document.getElementById("todayXpPill").textContent = `⚡ ${dailyXp} / ${goal} XP`;

  // Tab badges
  const dueCount = (state.srs.cards || []).filter(
    (c) => (c.next_review || "") <= state.today
  ).length;
  const dueBadge = document.getElementById("tabBadgeDue");
  dueBadge.textContent = String(dueCount);
  dueBadge.hidden = dueCount === 0;

  document.getElementById("tabBadgeLevel").textContent = `L${current.level}`;
  document.getElementById("tabBadgeCards").textContent = String(
    (state.srs.cards || []).length
  );
}

/* ---------- Render: Tab 1 (Today) ---------- */
function renderTodayBanner() {
  const p = state.profile;
  const todayEntry = (p.daily_activity || {})[state.today] || { xp: 0 };
  const dailyXp = todayEntry.xp || 0;
  const goal = p.daily_xp_goal || 60;
  const pct = Math.max(0, Math.min(100, Math.round((dailyXp / goal) * 100)));

  const donePillars = new Set(
    (state.progress.completed_sessions || [])
      .filter((s) => s.date === state.today)
      .map((s) => s.pillar_id)
  );
  const dueCount = (state.srs.cards || []).filter(
    (c) => (c.next_review || "") <= state.today
  ).length;

  const banner = document.getElementById("dailyBanner");
  const goalMet = dailyXp >= goal;
  banner.classList.toggle("goal-done", goalMet);

  document.getElementById("dailyGreeting").textContent = goalMet
    ? "🎉 Денну місію виконано!"
    : "🎯 План на сьогодні · " + moduleShortLabel(state.progress.active_module);
  document.getElementById("dailyHeadline").textContent = goalMet
    ? `Чудова робота, ${p.name.split(" ")[0]}! Серію захищено.`
    : dailyXp > 0
    ? `Гарний темп! Ще ${goal - dailyXp} XP до денної норми`
    : "Почни 15-хвилинне тренування C1";
  document.getElementById("dailySubtext").textContent = goalMet
    ? "Можеш закріпити результат новим блоком або перейти до екзаменаційної практики."
    : dueCount > 0
    ? `На тебе чекають ${dueCount} ${pluralCardsUk(dueCount)} на повторення та 4 блоки дня.`
    : "Усі картки на сьогодні повторено! Закрий блок методики або додай нову фразу.";

  document.getElementById("dailyXpText").textContent = `${dailyXp} / ${goal} XP`;
  document.getElementById("dailyXpBar").style.width = `${pct}%`;
  document.getElementById("dailyPillarsKpi").textContent = `${donePillars.size}/4 блоків`;
  document.getElementById("dailyDueKpi").textContent =
    dueCount > 0 ? `${dueCount} ${pluralCardsUk(dueCount)} на сьогодні` : "Картки повторено ✓";
}

function renderSrs() {
  const cards = state.srs.cards || [];
  const due = cards.filter((c) => (c.next_review || "") <= state.today);

  const counter = document.getElementById("dueCounter");
  counter.textContent =
    due.length > 0 ? `${due.length} на повторення` : "Усе повторено ✓";
  counter.className = `pill ${due.length > 0 ? "blue" : "green"}`;

  const box = document.getElementById("srsBox");
  const hint = document.getElementById("srsShortcutsHint");

  if (due.length === 0) {
    hint.hidden = true;
    box.innerHTML = `
      <div class="srs-empty">
        <div class="srs-empty-icon">🌟</div>
        <h3>Усі картки на сьогодні повторено!</h3>
        <p class="muted">Твоя пам'ять C1 працює як годинник. Додай нову колокацію або потренуй Schreiben із ШІ-тренером.</p>
        <div class="srs-empty-actions">
          <button type="button" class="btn green sm" id="goAddCardBtn">➕ Додати картку (+15 XP)</button>
          <button type="button" class="btn blue sm" id="goExamBtn">🤖 До ШІ-тренера</button>
        </div>
      </div>
    `;
    document
      .getElementById("goAddCardBtn")
      .addEventListener("click", () => setActiveTab("vault"));
    document
      .getElementById("goExamBtn")
      .addEventListener("click", () => setActiveTab("exam"));
    return;
  }

  hint.hidden = false;
  const card = due[0];
  box.innerHTML = `
    <div class="srs-meta-row">
      <div class="srs-tags">
        <span class="pill purple">${escapeHtml(card.category || "C1")}</span>
        <span class="pill neutral">${escapeHtml(moduleShortLabel(card.module))}</span>
        <button type="button" class="speak-btn" data-speak="${escapeHtml(card.sentence_cloze || "")}" data-speak-mask="${!revealAnswer}" title="Озвучити речення німецькою (de-DE)">🔊 Озвучити</button>
      </div>
      <span class="muted">Залишилось у черзі: <strong>${due.length}</strong></span>
    </div>

    <div class="srs-sentence-card">${formatCloze(card.sentence_cloze, revealAnswer)}</div>

    ${
      revealAnswer
        ? `
          <div class="srs-explanation">
            <div><strong>Переклад:</strong> ${escapeHtml(card.translation_uk || "—")}</div>
            <div><strong>Примітка C1:</strong> ${escapeHtml(card.note || "—")}</div>
          </div>
        `
        : ""
    }

    <div class="srs-actions ${revealAnswer ? "" : "single"}">
      ${
        !revealAnswer
          ? `<button type="button" id="showAnswerBtn" class="btn blue">Показати відповідь</button>`
          : `
            <button type="button" class="btn red sm" data-q="again">1 · Ще раз</button>
            <button type="button" class="btn gold sm" data-q="hard">2 · Важко</button>
            <button type="button" class="btn blue sm" data-q="good">3 · Добре (+5)</button>
            <button type="button" class="btn green sm" data-q="easy">4 · Легко (+5)</button>
          `
      }
    </div>
  `;

  const showBtn = document.getElementById("showAnswerBtn");
  if (showBtn) {
    showBtn.addEventListener("click", () => {
      revealAnswer = true;
      renderSrs();
    });
  }

  box.querySelectorAll("button[data-q]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await submitSrsReview(card.id, btn.dataset.q);
    });
  });
}

async function submitSrsReview(cardId, quality) {
  revealAnswer = false;
  state = await apiPost("/api/srs/review", { card_id: cardId, quality });
  renderAll();
}

function renderPillars() {
  const xpRewards = state.gamification.xp_rewards || {};
  const doneToday = new Set(
    (state.progress.completed_sessions || [])
      .filter((s) => s.date === state.today)
      .map((s) => s.pillar_id)
  );

  const pillars = state.methodology.daily_pillars || [];
  document.getElementById(
    "pillarsDonePill"
  ).textContent = `${doneToday.size} / ${pillars.length}`;

  const grid = document.getElementById("pillarsGrid");
  grid.innerHTML = pillars
    .map((p) => {
      const isDone = doneToday.has(p.id);
      const xpVal = xpRewards[`pillar_${p.id}`] || 25;
      const examplesHtml = (p.examples || []).length
        ? `<div class="pillar-examples">${p.examples
            .map((ex) => `<span class="example-chip">${escapeHtml(ex)}</span>`)
            .join("")}</div>`
        : "";
      return `
        <div class="pillar-card ${isDone ? "done" : ""}">
          <div class="pillar-top">
            <h3>${escapeHtml(p.title)}</h3>
            <span class="pill ${isDone ? "green" : "neutral"}">${p.duration_min} хв</span>
          </div>
          <p class="pillar-desc">${escapeHtml(p.description)}</p>
          ${examplesHtml}
          <div class="pillar-footer">
            <span class="muted">Нагорода: <strong>+${xpVal} XP</strong></span>
            <button type="button" class="btn sm ${
              isDone ? "green" : "blue"
            }" data-pillar="${escapeHtml(p.id)}" ${isDone ? "disabled" : ""}>
              ${isDone ? "✓ Виконано сьогодні" : `Зарахувати (+${xpVal} XP)`}
            </button>
          </div>
        </div>
      `;
    })
    .join("");

  grid.querySelectorAll("button[data-pillar]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state = await apiPost("/api/session/complete", {
        pillar_id: btn.dataset.pillar,
      });
      renderAll();
    });
  });
}

/* ---------- Render: Tab 2 (Journey) ---------- */
function renderJourneyHero() {
  const p = state.profile;
  const levels = state.gamification.levels || [];
  const current = state.level_info.current;
  const next = state.level_info.next;
  const maxLvl = levels[levels.length - 1];
  const gearSet = new Set(p.unlocked_gear || ["boots_basic"]);

  document.getElementById("avatarSvgBox").innerHTML = renderAvatarSvg(gearSet, false);
  document.getElementById("avatarTitleDe").textContent = current.title_de;
  document.getElementById(
    "avatarCaption"
  ).textContent = `${current.title_uk} · Предметів: ${gearSet.size}/${(state.gamification.avatar_gear || []).length}`;

  document.getElementById("profileName").textContent = p.name;
  document.getElementById(
    "levelBadge"
  ).textContent = `Рівень ${current.level} / ${maxLvl.level}`;

  const pctToPointB = Math.max(
    0,
    Math.min(100, Math.round((p.xp / maxLvl.min_xp) * 100))
  );
  document.getElementById(
    "xpSummary"
  ).textContent = `${p.xp} / ${maxLvl.min_xp} XP до Точки Б (${maxLvl.title_uk})`;
  document.getElementById("pointBPercent").textContent = `${pctToPointB}%`;
  document.getElementById("pointBBar").style.width = `${pctToPointB}%`;

  const nextText = next
    ? `${Math.max(0, next.min_xp - p.xp)} XP до L${next.level}`
    : "Максимальний рівень! 👑";
  document.getElementById("nextLevelText").textContent = nextText;

  const measuredEl = document.getElementById("measuredCefrText");
  if (measuredEl) {
    const check = p.last_level_check;
    measuredEl.textContent = check
      ? `${check.cefr_label} (${check.score_pct}%)`
      : "Ще не пройдено";
  }

  const b2StatusEl = document.getElementById("b2AuditStatusText");
  if (b2StatusEl) {
    const audit = p.b2_audit;
    if (!audit) {
      b2StatusEl.textContent = "Не перевірено";
    } else if ((audit.gaps || []).length === 0) {
      b2StatusEl.textContent = `100% чисто (${audit.date})`;
    } else {
      b2StatusEl.textContent = `${audit.gaps.length} тем із прогалинами (${audit.overall_pct}%)`;
    }
  }

  document.getElementById("roadmapNodes").innerHTML = levels
    .map((lvl) => {
      const cls =
        lvl.level === current.level
          ? "current"
          : lvl.level < current.level
          ? "reached"
          : "";
      const pb = lvl.level === maxLvl.level ? "point-b" : "";
      return `<div class="road-node ${cls} ${pb}" title="${escapeHtml(
        `${lvl.title_uk} (${lvl.title_de}) — від ${lvl.min_xp} XP`
      )}">L${lvl.level}</div>`;
    })
    .join("");

  document.getElementById("gearList").innerHTML = (
    state.gamification.avatar_gear || []
  )
    .map((g) => {
      const ok = gearSet.has(g.id);
      return `<span class="gear-pill ${ok ? "unlocked" : ""}" title="${escapeHtml(
        g.description
      )}">${ok ? "✓ " : "🔒 "}${escapeHtml(g.name)}</span>`;
    })
    .join("");
}

function renderSkillTree() {
  const completed = new Set(state.profile.completed_skills || []);
  const branches = (state.skill_tree && state.skill_tree.branches) || [];
  const activeModId = state.progress.active_module;

  const totalNodes = branches.reduce((acc, b) => acc + (b.nodes || []).length, 0);
  document.getElementById(
    "skillsCounterPill"
  ).textContent = `${completed.size} / ${totalNodes} навичок`;

  const grid = document.getElementById("skillTreeGrid");
  const nodeMap = new Map();
  grid.innerHTML = branches
    .map((branch) => {
      const isBranchActive = branch.id === activeModId;
      const doneInBranch = branch.nodes.filter((n) => completed.has(n.id)).length;
      const nodesHtml = branch.nodes
        .map((node) => {
          nodeMap.set(node.id, node);
          const isDone = completed.has(node.id);
          const bossCls = node.is_boss ? "boss" : "";
          const doneCls = isDone ? "completed" : "";
          const btnCls = isDone ? "green" : node.is_boss ? "gold" : "blue";
          const btnLabel = isDone
            ? "📖 Повторити урок ✓"
            : node.is_boss
            ? `⚔️ Виклик боса (+${node.xp} XP)`
            : `📘 Пройти урок (+${node.xp} XP)`;
          return `
            <div class="skill-node ${bossCls} ${doneCls}">
              <strong>${node.is_boss ? "⚔️ " : ""}${escapeHtml(node.title)}</strong>
              <p>${escapeHtml(node.description)}</p>
              ${
                node.reward_gear
                  ? `<span class="boss-reward-tag">🎁 ${escapeHtml(node.reward_gear)}</span>`
                  : ""
              }
              <button type="button" class="btn sm ${btnCls}" data-skill="${escapeHtml(
                node.id
              )}">${btnLabel}</button>
            </div>
          `;
        })
        .join("");

      return `
        <div class="skill-branch ${isBranchActive ? "active-branch" : ""}">
          <div class="skill-branch-head">
            <div class="skill-branch-title-row">
              <h3>${escapeHtml(branch.title)}</h3>
              <span class="pill ${isBranchActive ? "blue" : "neutral"}">${doneInBranch}/${
        branch.nodes.length
      }</span>
            </div>
            <div class="muted">${escapeHtml(branch.subtitle)}</div>
          </div>
          ${nodesHtml}
        </div>
      `;
    })
    .join("");

  grid.querySelectorAll("button[data-skill]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const node = nodeMap.get(btn.dataset.skill);
      if (!node) return;
      if (typeof window.openSkillLesson === "function") {
        window.openSkillLesson(node, completed.has(node.id));
      }
    });
  });
}

function heatLevel(xp, goal) {
  if (!xp || xp <= 0) return 0;
  if (xp < goal * 0.5) return 1;
  if (xp < goal) return 2;
  if (xp < goal * 1.5) return 3;
  return 4;
}

function renderHeatmap() {
  const p = state.profile;
  const activity = p.daily_activity || {};
  const goal = p.daily_xp_goal || 60;
  const today = new Date(`${state.today}T00:00:00`);
  const weeks = 16;
  const totalDays = weeks * 7;

  const start = new Date(today);
  start.setDate(today.getDate() - (totalDays - 1));
  const shiftToMonday = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - shiftToMonday);

  let html = '<div class="heatmap-grid">';
  let cursor = new Date(start);
  while (cursor <= today) {
    html += '<div class="heat-col">';
    for (let row = 0; row < 7; row += 1) {
      const iso = cursor.toISOString().slice(0, 10);
      if (cursor > today) {
        html += '<span class="heat-cell lvl-0" style="opacity:0.2"></span>';
      } else {
        const entry = activity[iso];
        const xp = entry ? entry.xp || 0 : 0;
        const lvl = heatLevel(xp, goal);
        const isToday = iso === state.today ? "today" : "";
        const label =
          xp > 0
            ? `${iso}: ${xp} XP (${entry.actions || 0} дій)`
            : `${iso}: пропуск (0 XP)`;
        html += `<span class="heat-cell lvl-${lvl} ${isToday}" title="${escapeHtml(
          label
        )}"></span>`;
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    html += "</div>";
  }
  html += "</div>";
  document.getElementById("heatmapContainer").innerHTML = html;

  const todayXp = (activity[state.today] && activity[state.today].xp) || 0;
  const habitStatus = document.getElementById("habitStatusText");
  habitStatus.textContent =
    todayXp >= goal
      ? "✅ Денну звичку виконано! Серію на сьогодні захищено."
      : `Залишилось ${goal - todayXp} XP, щоб зафарбувати сьогоднішній квадратик на повну.`;

  document.getElementById("habitTimeInput").value = p.habit_reminder_time || "19:00";
}

function renderAchievements() {
  const allAch = state.gamification.achievements || [];
  const unlocked = new Set(state.profile.unlocked_achievements || []);
  document.getElementById(
    "achievementsCounter"
  ).textContent = `${unlocked.size} / ${allAch.length}`;

  document.getElementById("achievementsGrid").innerHTML = allAch
    .map((ach) => {
      const isUnlocked = unlocked.has(ach.id);
      return `
        <div class="ach-card ${isUnlocked ? "unlocked" : ""}">
          <div class="ach-top">
            <span class="ach-icon">${escapeHtml(ach.icon)}</span>
            <span class="ach-xp">+${ach.xp_bonus} XP</span>
          </div>
          <h3>${escapeHtml(ach.title)}</h3>
          <p>${escapeHtml(ach.description)}</p>
        </div>
      `;
    })
    .join("");
}

/* ---------- Render: Tab 3 (Exam & AI) ---------- */
function formatClock(totalSeconds) {
  const safe = Math.max(0, totalSeconds);
  const mins = String(Math.floor(safe / 60)).padStart(2, "0");
  const secs = String(safe % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

function updateTimerUi() {
  const display = document.getElementById("timerDisplay");
  const label = document.getElementById("timerSectionLabel");
  const badge = document.getElementById("timerStatusBadge");
  const bar = document.getElementById("timerProgressBar");
  const consoleEl = document.getElementById("timerConsole");
  const toggleBtn = document.getElementById("timerToggleBtn");
  const resetBtn = document.getElementById("timerResetBtn");
  const plusBtn = document.getElementById("timerPlus5Btn");

  display.textContent = formatClock(timerRemainingSeconds);
  label.textContent = timerSectionTitle || "Обери секцію екзамену нижче";

  const hasSection = timerTotalSeconds > 0;
  toggleBtn.disabled = !hasSection;
  resetBtn.disabled = !hasSection;
  plusBtn.disabled = !hasSection;

  const pct = hasSection
    ? Math.max(0, Math.min(100, Math.round((timerRemainingSeconds / timerTotalSeconds) * 100)))
    : 100;
  bar.style.width = `${pct}%`;

  const isFinished = hasSection && timerRemainingSeconds === 0;
  consoleEl.classList.toggle("running", timerRunning);
  consoleEl.classList.toggle("finished", isFinished);

  if (isFinished) {
    badge.textContent = "Час вийшов ✓";
    badge.className = "pill green";
    toggleBtn.textContent = "▶ Почати знову";
    toggleBtn.className = "btn green";
  } else if (timerRunning) {
    badge.textContent = "Йде відлік";
    badge.className = "pill blue";
    toggleBtn.textContent = "⏸ Пауза";
    toggleBtn.className = "btn gold";
  } else if (hasSection) {
    badge.textContent = "На паузі";
    badge.className = "pill neutral";
    toggleBtn.textContent = "▶ Старт";
    toggleBtn.className = "btn green";
  } else {
    badge.textContent = "Готовий";
    badge.className = "pill neutral";
    toggleBtn.textContent = "▶ Старт";
    toggleBtn.className = "btn green";
  }
}

function selectExamTimer(section) {
  clearInterval(timerInterval);
  timerRunning = false;
  timerSectionId = section.id;
  timerSectionTitle = `${section.title} (${section.duration_min} хв)`;
  timerTotalSeconds = section.duration_min * 60;
  timerRemainingSeconds = timerTotalSeconds;
  startExamTimer();
  renderExamSections();
}

function startExamTimer() {
  if (timerTotalSeconds <= 0) return;
  if (timerRemainingSeconds <= 0) {
    timerRemainingSeconds = timerTotalSeconds;
  }
  clearInterval(timerInterval);
  timerRunning = true;
  updateTimerUi();
  timerInterval = setInterval(() => {
    if (timerRemainingSeconds <= 1) {
      timerRemainingSeconds = 0;
      timerRunning = false;
      clearInterval(timerInterval);
      updateTimerUi();
      showToast(`⏱️ Час секції «${timerSectionTitle}» завершено!`, "gold");
      return;
    }
    timerRemainingSeconds -= 1;
    updateTimerUi();
  }, 1000);
}

function pauseExamTimer() {
  clearInterval(timerInterval);
  timerRunning = false;
  updateTimerUi();
}

function renderExamSections() {
  const mod = activeModule();
  if (!mod) return;

  document.getElementById("examProviderBadge").textContent = mod.provider || "C1";
  document.getElementById("examModuleTitle").textContent = mod.name;
  document.getElementById("examModuleNote").textContent = mod.format_note || "";

  const pillsBox = document.getElementById("examModulePills");
  pillsBox.innerHTML = state.modules
    .map(
      (m) => `
      <button type="button" class="btn sm ${
        m.id === mod.id ? "blue" : "secondary"
      }" data-switch-mod="${escapeHtml(m.id)}">
        ${escapeHtml(moduleShortLabel(m.id))}
      </button>
    `
    )
    .join("");

  pillsBox.querySelectorAll("button[data-switch-mod]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (btn.dataset.switchMod === state.progress.active_module) return;
      clearInterval(timerInterval);
      timerRunning = false;
      timerSectionId = null;
      timerSectionTitle = "";
      timerTotalSeconds = 0;
      timerRemainingSeconds = 0;
      state = await apiPost("/api/module/switch", {
        module_id: btn.dataset.switchMod,
      });
      renderAll();
    });
  });

  const list = document.getElementById("sectionsList");
  list.innerHTML = mod.sections
    .map((sec) => {
      const isSelected = timerSectionId === sec.id;
      return `
        <div class="section-item ${isSelected ? "selected" : ""}">
          <div>
            <strong>${escapeHtml(sec.title)}</strong>
            <div class="section-badges">
              <span class="mini-tag">⏱ ${sec.duration_min} хв</span>
              ${sec.parts ? `<span class="mini-tag">${sec.parts} част.</span>` : ""}
              ${
                sec.prep_min
                  ? `<span class="mini-tag">Підготовка: ${sec.prep_min} хв</span>`
                  : ""
              }
            </div>
            <span class="muted">${escapeHtml(sec.tasks_summary)}</span>
          </div>
          <button type="button" class="btn sm ${
            isSelected ? "blue" : "secondary"
          }" data-sec-id="${escapeHtml(sec.id)}">
            ${isSelected ? "Обрано" : "Старт"}
          </button>
        </div>
      `;
    })
    .join("");

  list.querySelectorAll("button[data-sec-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sec = mod.sections.find((s) => s.id === btn.dataset.secId);
      if (sec) selectExamTimer(sec);
    });
  });

  updateTimerUi();
}

function buildPromptText() {
  const mod = activeModule();
  const draft =
    document.getElementById("userDraftInput").value.trim() ||
    "[Встав сюди свій німецький текст, тему або уривок статті]";

  if (promptTaskType === "schreiben") {
    return `Ти — досвідчений екзаменатор ${mod.name}. Перевір мій текст рівня B2→C1 за 4 критеріями: 1) виконання завдання, 2) зв'язність та структура, 3) лексика й діловий/академічний регістр C1, 4) граматика. Поясни помилки українською, запропонуй 3 перефразування на рівень C1 та випиши 2–3 фрази для карток повторення.\n\nМій текст:\n${draft}`;
  }
  if (promptTaskType === "mining") {
    return `Виділи з цього німецького тексту 5 найцінніших C1-конструкцій (Nomen-Verb-Verbindungen, конектори, сталі звороти) для підготовки до ${mod.name}. Поверни ТІЛЬКИ валідний JSON-масив (без зайвих пояснень) з об'єктами, що мають поля:\n- "sentence_cloze": речення з пропуском у форматі {{цільова фраза}}\n- "answer": цільова фраза без дужок\n- "category": одне з "Konnektoren" | "Nomen-Verb-Verbindung" | "Argumentation" | "Beruf & E-Mail" | "Wortschatz"\n- "translation_uk": природний переклад речення українською\n- "note": коротка примітка про граматику або стиль C1\n\nТекст:\n${draft}`;
  }
  return `Проведи зі мною усну симуляцію частини Sprechen для екзамену ${mod.name}. Задай тему/ситуацію, дочекайся моєї відповіді й став уточнювальні запитання як екзаменатор/колега. Після діалогу дай зворотний зв'язок українською та 3 сильніші C1-формулювання.\n\nКонтекст або тема:\n${draft}`;
}

function renderPromptPreview() {
  document.getElementById("promptPreview").textContent = buildPromptText();
  const goImportBtn = document.getElementById("goImportFromPromptBtn");
  if (goImportBtn) {
    goImportBtn.hidden = promptTaskType !== "mining";
  }
}

function renderTaskBank() {
  const mod = activeModule();
  if (!mod) return;

  const titleEl = document.getElementById("taskBankModuleName");
  if (titleEl) titleEl.textContent = moduleShortLabel(mod.id);

  const tasks = (mod.sample_tasks || []).filter((t) =>
    taskBankFilter === "all" ? true : t.prompt_mode === taskBankFilter
  );

  const grid = document.getElementById("taskBankGrid");
  if (!grid) return;

  if (tasks.length === 0) {
    grid.innerHTML = `<p class="muted">Для цього фільтра тем поки немає.</p>`;
    return;
  }

  grid.innerHTML = tasks
    .map((task) => {
      const isSprechen = task.prompt_mode === "sprechen";
      const pointsHtml = (task.points || [])
        .map((pt) => `<li>${escapeHtml(pt)}</li>`)
        .join("");
      const redemittelHtml = (task.redemittel || []).length
        ? `
          <div class="exam-task-redemittel">
            <strong>💡 C1-Redemittel:</strong>
            ${task.redemittel
              .map((r) => `<span>• ${escapeHtml(r)}</span>`)
              .join("")}
          </div>
        `
        : "";
      return `
        <div class="exam-task-card">
          <div style="display:flex;flex-direction:column;gap:8px;">
            <div class="exam-task-top">
              <span class="pill ${isSprechen ? "purple" : "blue"}">
                ${isSprechen ? "🎙️" : "✍️"} ${escapeHtml(task.part_label)}
              </span>
              <span class="mini-tag">⏱ ${task.duration_min} хв</span>
            </div>
            <h3>${escapeHtml(task.title)}</h3>
            <p class="exam-task-situation">${escapeHtml(task.situation)}</p>
            ${pointsHtml ? `<ul class="exam-task-points">${pointsHtml}</ul>` : ""}
            ${redemittelHtml}
          </div>
          <div class="exam-task-actions">
            <button type="button" class="btn green sm" data-use-task="${escapeHtml(
              task.id
            )}">⚡ Вставити в ШІ-тренер</button>
            <button type="button" class="btn secondary sm" data-timer-task="${escapeHtml(
              task.id
            )}">⏱ Таймер (${task.duration_min} хв)</button>
          </div>
        </div>
      `;
    })
    .join("");

  grid.querySelectorAll("button[data-use-task]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const task = (mod.sample_tasks || []).find(
        (t) => t.id === btn.dataset.useTask
      );
      if (!task) return;
      promptTaskType = task.prompt_mode === "sprechen" ? "sprechen" : "schreiben";
      document.querySelectorAll("#promptModePills .mode-pill").forEach((p) => {
        p.classList.toggle("active", p.dataset.mode === promptTaskType);
      });
      const bulletText = (task.points || []).map((pt) => `- ${pt}`).join("\n");
      const draftTemplate =
        promptTaskType === "sprechen"
          ? `Тема (${task.part_label}): ${task.title}\nСитуація: ${task.situation}\nПункти:\n${bulletText}`
          : `Завдання (${task.part_label}): ${task.title}\nСитуація: ${task.situation}\nПункти:\n${bulletText}\n\n[Напиши тут свою відповідь німецькою...]`;
      const draftEl = document.getElementById("userDraftInput");
      draftEl.value = draftTemplate;
      renderPromptPreview();
      draftEl.scrollIntoView({ behavior: "smooth", block: "center" });
      draftEl.focus();
      showToast("⚡ Тему підставлено в ШІ-тренер!", "green");
    });
  });

  grid.querySelectorAll("button[data-timer-task]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const task = (mod.sample_tasks || []).find(
        (t) => t.id === btn.dataset.timerTask
      );
      if (!task) return;
      selectExamTimer({
        id: `task_${task.id}`,
        title: task.title,
        duration_min: task.duration_min,
      });
      document
        .getElementById("timerConsole")
        .scrollIntoView({ behavior: "smooth", block: "center" });
      showToast(`⏱️ Таймер запущено на ${task.duration_min} хв`, "blue");
    });
  });
}

/* ---------- Prompt-Bridge v2: Gemini JSON Import ---------- */
function setVaultMode(mode) {
  vaultMode = mode === "import" ? "import" : "single";
  document.querySelectorAll("[data-vault-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.vaultMode === vaultMode);
  });
  document.getElementById("addCardForm").hidden = vaultMode !== "single";
  document.getElementById("geminiImportPanel").hidden = vaultMode !== "import";
  if (vaultMode === "import") {
    renderImportPreview();
  }
}

function normalizeSentenceKey(sentence) {
  return String(sentence || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function extractJsonPayload(rawText) {
  let text = String(rawText || "").trim();
  if (!text) return null;

  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }

  try {
    return JSON.parse(text);
  } catch {
    const objStart = text.indexOf("{");
    const objEnd = text.lastIndexOf("}");
    const arrStart = text.indexOf("[");
    const arrEnd = text.lastIndexOf("]");
    // Prefer whichever outer delimiter wraps the payload first
    if (objStart !== -1 && objEnd > objStart && (arrStart === -1 || objStart < arrStart)) {
      return JSON.parse(text.slice(objStart, objEnd + 1));
    }
    if (arrStart !== -1 && arrEnd > arrStart) {
      return JSON.parse(text.slice(arrStart, arrEnd + 1));
    }
    throw new Error("Не знайдено JSON у тексті");
  }
}

function extractRawJsonArray(rawText) {
  const parsed = extractJsonPayload(rawText);
  if (!parsed) return null;

  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object") {
    if (Array.isArray(parsed.cards)) return parsed.cards;
    return [parsed];
  }
  throw new Error("Очікується масив карток JSON");
}

function normalizeClientCard(raw, defaultModule) {
  if (!raw || typeof raw !== "object") return null;
  let sentence = String(raw.sentence_cloze || raw.sentence || "").trim();
  let answer = String(raw.answer || "").trim();
  if (!sentence) return null;

  const clozeMatch = sentence.match(/\{\{(.*?)\}\}/);
  if (clozeMatch && !answer) {
    answer = clozeMatch[1].trim();
  } else if (!clozeMatch && answer) {
    const idx = sentence.toLowerCase().indexOf(answer.toLowerCase());
    if (idx !== -1) {
      const matched = sentence.slice(idx, idx + answer.length);
      sentence = `${sentence.slice(0, idx)}{{${matched}}}${sentence.slice(
        idx + answer.length
      )}`;
    } else {
      return null;
    }
  }

  if (!answer || !sentence.includes("{{") || !sentence.includes("}}")) {
    return null;
  }

  const allowedMods = new Set(["shared", "goethe_c1", "dtb_c1_beruf"]);
  const modRaw = String(raw.module || defaultModule || "shared").trim();
  const moduleVal = allowedMods.has(modRaw) ? modRaw : defaultModule;

  return {
    module: moduleVal,
    category: String(raw.category || "Wortschatz").trim() || "Wortschatz",
    sentence_cloze: sentence,
    answer,
    translation_uk: String(raw.translation_uk || "").trim(),
    note: String(raw.note || "").trim(),
  };
}

window.GeminiJsonHelper = {
  extractJsonPayload,
  normalizeClientCard,
};

function renderImportPreview() {
  const textarea = document.getElementById("geminiImportInput");
  const box = document.getElementById("importPreviewBox");
  const btn = document.getElementById("runImportBtn");
  if (!textarea || !box || !btn || !state) return;

  const rawText = textarea.value.trim();
  const defaultMod = document.getElementById("importDefaultModule").value || "shared";

  if (!rawText) {
    parsedImportBatch = [];
    box.hidden = true;
    box.classList.remove("error");
    btn.disabled = true;
    btn.textContent = "⚡ Імпортувати картки";
    return;
  }

  let items;
  try {
    items = extractRawJsonArray(rawText);
  } catch (err) {
    parsedImportBatch = [];
    box.hidden = false;
    box.classList.add("error");
    box.textContent = `⚠️ Не вдалося розпізнати JSON: ${err.message}. Перевір, чи скопійовано весь масив [ ... ] із відповіді Gemini.`;
    btn.disabled = true;
    btn.textContent = "⚡ Імпортувати картки";
    return;
  }

  const existingKeys = new Set(
    (state.srs.cards || []).map((c) => normalizeSentenceKey(c.sentence_cloze))
  );
  const batchKeys = new Set();
  const ready = [];
  const duplicates = [];
  let invalidCount = 0;

  for (const item of items) {
    const norm = normalizeClientCard(item, defaultMod);
    if (!norm) {
      invalidCount += 1;
      continue;
    }
    const key = normalizeSentenceKey(norm.sentence_cloze);
    if (existingKeys.has(key) || batchKeys.has(key)) {
      duplicates.push(norm);
    } else {
      batchKeys.add(key);
      ready.push(norm);
    }
  }

  parsedImportBatch = ready;
  box.hidden = false;
  box.classList.remove("error");

  const xpPerCard =
    (state.gamification &&
      state.gamification.xp_rewards &&
      state.gamification.xp_rewards.srs_add) ||
    15;
  const totalXp = ready.length * xpPerCard;

  const previewRows = [
    ...ready.map(
      (c) => `
        <div class="import-mini-item">
          <div class="import-mini-item-head">
            <span>${escapeHtml(c.category)} · ${escapeHtml(moduleShortLabel(c.module))}</span>
            <span style="color: var(--green-ink);">+15 XP</span>
          </div>
          <div>${formatVaultSentence(c.sentence_cloze)}</div>
          ${
            c.translation_uk
              ? `<div class="muted" style="font-size:0.78rem;margin-top:2px;">🇺🇦 ${escapeHtml(
                  c.translation_uk
                )}</div>`
              : ""
          }
        </div>
      `
    ),
    ...duplicates.map(
      (c) => `
        <div class="import-mini-item duplicate">
          <div class="import-mini-item-head">
            <span>🔁 Уже є в картотеці (буде пропущено)</span>
          </div>
          <div>${formatVaultSentence(c.sentence_cloze)}</div>
        </div>
      `
    ),
  ].join("");

  box.innerHTML = `
    <div class="import-summary-pills">
      <span class="pill ${ready.length > 0 ? "green" : "neutral"}">✓ Нових: ${
    ready.length
  }</span>
      ${
        duplicates.length > 0
          ? `<span class="pill gold">🔁 Дублів: ${duplicates.length}</span>`
          : ""
      }
      ${
        invalidCount > 0
          ? `<span class="pill red">⚠️ Пропущено: ${invalidCount}</span>`
          : ""
      }
    </div>
    ${
      previewRows
        ? `<div class="import-mini-list">${previewRows}</div>`
        : `<div class="muted">Немає валідних нових карток для додавання.</div>`
    }
  `;

  btn.disabled = ready.length === 0;
  btn.textContent =
    ready.length > 0
      ? `⚡ Імпортувати ${ready.length} ${
          ready.length === 1 ? "картку" : ready.length < 5 ? "картки" : "карток"
        } (+${totalXp} XP)`
      : "Немає нових карток для імпорту";
}

/* ---------- Render: Tab 4 (Vault) ---------- */
function renderVault() {
  const cards = state.srs.cards || [];
  const q = vaultQuery.trim().toLowerCase();

  const filtered = cards.filter((c) => {
    if (vaultFilter === "due" && (c.next_review || "") > state.today) return false;
    if (
      vaultFilter !== "all" &&
      vaultFilter !== "due" &&
      c.module !== vaultFilter
    ) {
      return false;
    }
    if (!q) return true;
    const hay = `${c.sentence_cloze} ${c.answer} ${c.translation_uk} ${c.note} ${c.category}`.toLowerCase();
    return hay.includes(q);
  });

  document.getElementById(
    "vaultCountSubtitle"
  ).textContent = `Показано ${filtered.length} із ${cards.length} карток у твоїй базі`;

  const list = document.getElementById("vaultCardsList");
  if (filtered.length === 0) {
    list.innerHTML = `<p class="muted">За цим фільтром карток поки немає. Спробуй інший запит або додай першу картку зліва.</p>`;
    return;
  }

  list.innerHTML = filtered
    .slice()
    .reverse()
    .map((c) => {
      const isDue = (c.next_review || "") <= state.today;
      return `
        <div class="vault-item">
          <div class="vault-item-top">
            <div class="srs-tags">
              <span class="pill purple">${escapeHtml(c.category || "Wortschatz")}</span>
              <span class="pill neutral">${escapeHtml(moduleShortLabel(c.module))}</span>
              <span class="pill ${isDue ? "gold" : "green"}">
                ${isDue ? "На сьогодні" : `Повтор: ${escapeHtml(c.next_review)}`}
              </span>
            </div>
            <div class="vocab-item-actions">
              <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(c.sentence_cloze || "")}" title="Озвучити речення німецькою">🔊</button>
              <button type="button" class="btn secondary sm" data-card-edit="${escapeHtml(c.id)}" title="Редагувати картку">✏️</button>
              <button type="button" class="btn secondary sm" data-card-del="${escapeHtml(c.id)}" title="Видалити картку">🗑️</button>
            </div>
          </div>
          <div class="vault-sentence">${formatVaultSentence(c.sentence_cloze)}</div>
          ${
            c.translation_uk
              ? `<div class="vault-meta">🇺🇦 ${escapeHtml(c.translation_uk)}</div>`
              : ""
          }
          ${
            c.note
              ? `<div class="vault-meta">💡 ${escapeHtml(c.note)}</div>`
              : ""
          }
        </div>
      `;
    })
    .join("");

  list.querySelectorAll("button[data-card-edit]").forEach((btn) => {
    btn.addEventListener("click", () => openCardEditModal(btn.dataset.cardEdit));
  });

  list.querySelectorAll("button[data-card-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Видалити цю картку з картотеки?")) return;
      state = await apiPost("/api/srs/delete", { id: btn.dataset.cardDel });
      showToast("Картку видалено", "blue");
      renderAll();
    });
  });
}

function openCardEditModal(cardId) {
  const card = ((state && state.srs && state.srs.cards) || []).find(
    (c) => c.id === cardId
  );
  if (!card) return;
  document.getElementById("editCardId").value = card.id;
  document.getElementById("editSentence").value = card.sentence_cloze || "";
  document.getElementById("editAnswer").value = card.answer || "";
  const catSel = document.getElementById("editCategory");
  if (catSel) {
    const val = card.category || "Wortschatz";
    if (![...catSel.options].some((o) => o.value === val)) {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = val;
      catSel.appendChild(opt);
    }
    catSel.value = val;
  }
  document.getElementById("editTranslation").value = card.translation_uk || "";
  document.getElementById("editCardModule").value = card.module || "shared";
  document.getElementById("editNote").value = card.note || "";

  const overlay = document.getElementById("cardEditModalOverlay");
  if (overlay) {
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
  }
}

function closeCardEditModal() {
  const overlay = document.getElementById("cardEditModalOverlay");
  if (!overlay) return;
  overlay.hidden = true;
  document.body.style.overflow = "";
}

function updateLiveClozePreview() {
  const input = document.getElementById("newSentence").value.trim();
  const box = document.getElementById("liveClozePreview");
  if (!input) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.innerHTML = `<div class="muted" style="margin-bottom:4px;">Так виглядатиме картка в тренажері:</div><div>${formatCloze(
    input,
    false
  )}</div>`;
}

/* ---------- Notifications ---------- */
function checkHabitReminderTick() {
  if (!state || !state.profile.habit_reminder_enabled) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(
    now.getMinutes()
  ).padStart(2, "0")}`;
  const key = `notified_${state.today}`;
  if (
    hhmm === state.profile.habit_reminder_time &&
    !localStorage.getItem(key)
  ) {
    localStorage.setItem(key, "1");
    new Notification("Deutsch C1 Studio — Час звички!", {
      body: "15 хвилин німецької сьогодні збережуть твою серію та наблизять до C1.",
    });
  }
}

/* ---------- Master Render & Init ---------- */
function renderAll() {
  renderHeader();
  updateAuthPill();
  renderTodayBanner();
  renderSrs();
  renderPillars();
  renderJourneyHero();
  renderSkillTree();
  renderHeatmap();
  renderAchievements();
  renderExamSections();
  renderTaskBank();
  renderPromptPreview();
  renderVault();
  if (typeof window.renderVocabPanel === "function") {
    window.renderVocabPanel();
  }
  if (typeof window.renderEssaysPanel === "function") {
    window.renderEssaysPanel();
  }
}

async function init() {
  if (window.SupabaseSync) {
    await window.SupabaseSync.refreshSession();
  }
  state = await apiGet("/api/state");
  setActiveTab(activeTab);
  renderAll();
  initAuthUi();
  setInterval(checkHabitReminderTick, 30000);

  // Tabs
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => setActiveTab(btn.dataset.tab));
  });
  document
    .getElementById("brandAvatarBtn")
    .addEventListener("click", () => setActiveTab("journey"));

  const openLevelTestBtn = document.getElementById("openLevelTestBtn");
  if (openLevelTestBtn) {
    openLevelTestBtn.addEventListener("click", () => {
      if (typeof window.openLevelTestModal === "function") {
        window.openLevelTestModal();
      }
    });
  }

  const openB2AuditBtn = document.getElementById("openB2AuditBtn");
  if (openB2AuditBtn) {
    openB2AuditBtn.addEventListener("click", () => {
      if (typeof window.openB2AuditModal === "function") {
        window.openB2AuditModal();
      }
    });
  }

  const openReadingBtn = document.getElementById("openReadingBtn");
  if (openReadingBtn) {
    openReadingBtn.addEventListener("click", () => {
      if (typeof window.openReadingModal === "function") {
        window.openReadingModal();
      }
    });
  }

  // Topbar module switcher
  document
    .getElementById("moduleSelect")
    .addEventListener("change", async (e) => {
      state = await apiPost("/api/module/switch", {
        module_id: e.target.value,
      });
      renderAll();
    });

  // SRS keyboard shortcuts on Today tab
  document.addEventListener("keydown", (e) => {
    if (activeTab !== "today") return;
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const due = (state.srs.cards || []).filter(
      (c) => (c.next_review || "") <= state.today
    );
    if (due.length === 0) return;

    if (e.code === "Space" && !revealAnswer) {
      e.preventDefault();
      revealAnswer = true;
      renderSrs();
    } else if (revealAnswer && ["1", "2", "3", "4"].includes(e.key)) {
      const map = { 1: "again", 2: "hard", 3: "good", 4: "easy" };
      submitSrsReview(due[0].id, map[e.key]);
    }
  });

  // Habit settings
  document.getElementById("saveHabitBtn").addEventListener("click", async () => {
    const timeVal = document.getElementById("habitTimeInput").value;
    state = await apiPost("/api/profile/update", {
      habit_reminder_time: timeVal,
      habit_reminder_enabled: true,
    });
    showToast(`⏰ Нагадування збережено на ${timeVal}`, "blue");
    renderAll();
  });

  document
    .getElementById("enableNotifyBtn")
    .addEventListener("click", async () => {
      if (!("Notification" in window)) {
        showToast("Цей браузер не підтримує сповіщення", "gold");
        return;
      }
      const perm = await Notification.requestPermission();
      const btn = document.getElementById("enableNotifyBtn");
      btn.textContent =
        perm === "granted" ? "✓ Сповіщення активні" : "Заблоковано в браузері";
      showToast(
        perm === "granted"
          ? "🔔 Браузерні сповіщення увімкнено!"
          : "Доступ до сповіщень заблоковано",
        perm === "granted" ? "green" : "gold"
      );
    });

  // Exam timer controls
  document.getElementById("timerToggleBtn").addEventListener("click", () => {
    if (timerRunning) pauseExamTimer();
    else startExamTimer();
  });

  document.getElementById("timerResetBtn").addEventListener("click", () => {
    pauseExamTimer();
    timerRemainingSeconds = timerTotalSeconds;
    updateTimerUi();
  });

  document.getElementById("timerPlus5Btn").addEventListener("click", () => {
    timerTotalSeconds += 300;
    timerRemainingSeconds += 300;
    updateTimerUi();
  });

  // Exam task bank filters
  document
    .querySelectorAll("#taskBankFilters .filter-pill")
    .forEach((pill) => {
      pill.addEventListener("click", () => {
        taskBankFilter = pill.dataset.taskFilter;
        document
          .querySelectorAll("#taskBankFilters .filter-pill")
          .forEach((p) => p.classList.toggle("active", p === pill));
        renderTaskBank();
      });
    });

  // Prompt bridge controls
  document.querySelectorAll("#promptModePills .mode-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      promptTaskType = pill.dataset.mode;
      document
        .querySelectorAll("#promptModePills .mode-pill")
        .forEach((p) => p.classList.toggle("active", p === pill));
      renderPromptPreview();
    });
  });

  document
    .getElementById("userDraftInput")
    .addEventListener("input", renderPromptPreview);

  document.getElementById("copyPromptBtn").addEventListener("click", async () => {
    await navigator.clipboard.writeText(buildPromptText());
    showToast("📋 Промпт скопійовано! Встав у Gemini Pro", "blue");
  });

  document
    .getElementById("goImportFromPromptBtn")
    .addEventListener("click", () => {
      setActiveTab("vault");
      const cardsTabBtn = document.querySelector('[data-vault-subtab="cards"]');
      if (cardsTabBtn) cardsTabBtn.click();
      document.getElementById("importDefaultModule").value =
        state.progress.active_module || "shared";
      openCardAddModal("import");
      document.getElementById("geminiImportInput").focus();
    });

  function openCardAddModal(mode = "single") {
    const overlay = document.getElementById("cardAddModalOverlay");
    if (!overlay) return;
    setVaultMode(mode);
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    const target =
      mode === "import"
        ? document.getElementById("geminiImportInput")
        : document.getElementById("newSentence");
    if (target) target.focus();
  }

  function closeCardAddModal() {
    const overlay = document.getElementById("cardAddModalOverlay");
    if (!overlay) return;
    overlay.hidden = true;
    document.body.style.overflow = "";
  }

  const openCardAddBtn = document.getElementById("openCardAddBtn");
  const openCardImportBtn = document.getElementById("openCardImportBtn");
  const cardAddCloseBtn = document.getElementById("cardAddCloseBtn");
  const cardAddCancelBtn = document.getElementById("cardAddCancelBtn");
  const cardImportCancelBtn = document.getElementById("cardImportCancelBtn");
  const cardOverlay = document.getElementById("cardAddModalOverlay");

  if (openCardAddBtn) {
    openCardAddBtn.addEventListener("click", () => openCardAddModal("single"));
  }
  if (openCardImportBtn) {
    openCardImportBtn.addEventListener("click", () => openCardAddModal("import"));
  }
  if (cardAddCloseBtn) cardAddCloseBtn.addEventListener("click", closeCardAddModal);
  if (cardAddCancelBtn) cardAddCancelBtn.addEventListener("click", closeCardAddModal);
  if (cardImportCancelBtn) cardImportCancelBtn.addEventListener("click", closeCardAddModal);
  if (cardOverlay) {
    cardOverlay.addEventListener("click", (e) => {
      if (e.target === cardOverlay) closeCardAddModal();
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && cardOverlay && !cardOverlay.hidden) {
      closeCardAddModal();
    }
  });

  // Vault mode switcher (Single vs Gemini JSON Import)
  document.querySelectorAll("[data-vault-mode]").forEach((btn) => {
    btn.addEventListener("click", () => setVaultMode(btn.dataset.vaultMode));
  });

  document
    .getElementById("openMiningPromptBtn")
    .addEventListener("click", () => {
      closeCardAddModal();
      promptTaskType = "mining";
      document.querySelectorAll("#promptModePills .mode-pill").forEach((p) => {
        p.classList.toggle("active", p.dataset.mode === "mining");
      });
      renderPromptPreview();
      setActiveTab("exam");
      document.getElementById("userDraftInput").focus();
    });

  document
    .getElementById("geminiImportInput")
    .addEventListener("input", renderImportPreview);
  document
    .getElementById("importDefaultModule")
    .addEventListener("change", renderImportPreview);

  document
    .getElementById("pasteClipboardBtn")
    .addEventListener("click", async () => {
      try {
        const clip = await navigator.clipboard.readText();
        if (!clip.trim()) {
          showToast("Буфер обміну порожній", "gold");
          return;
        }
        document.getElementById("geminiImportInput").value = clip;
        renderImportPreview();
      } catch {
        showToast("Встав текст вручну через Cmd+V у поле нижче", "gold");
        document.getElementById("geminiImportInput").focus();
      }
    });

  document.getElementById("clearImportBtn").addEventListener("click", () => {
    document.getElementById("geminiImportInput").value = "";
    renderImportPreview();
  });

  document.getElementById("runImportBtn").addEventListener("click", async () => {
    if (parsedImportBatch.length === 0) return;
    const defaultMod =
      document.getElementById("importDefaultModule").value || "shared";
    const result = await apiPost("/api/srs/import", {
      cards: parsedImportBatch,
      default_module: defaultMod,
    });
    if (result.error) {
      showToast(result.error, "gold");
      return;
    }
    state = result;
    const summary = result.import_summary || {};
    document.getElementById("geminiImportInput").value = "";
    closeCardAddModal();
    renderAll();
    renderImportPreview();
    if (summary.added > 0) {
      showToast(
        `✅ Імпортовано карток: ${summary.added}${
          summary.skipped_duplicates
            ? ` (пропущено дублів: ${summary.skipped_duplicates})`
            : ""
        }`,
        "blue"
      );
    }
  });

  // Vault add card form + live preview
  document
    .getElementById("newSentence")
    .addEventListener("input", updateLiveClozePreview);

  document
    .getElementById("addCardForm")
    .addEventListener("submit", async (e) => {
      e.preventDefault();
      state = await apiPost("/api/srs/add", {
        module: document.getElementById("newCardModule").value,
        category: document.getElementById("newCategory").value,
        sentence_cloze: document.getElementById("newSentence").value,
        answer: document.getElementById("newAnswer").value,
        translation_uk: document.getElementById("newTranslation").value,
        note: document.getElementById("newNote").value,
      });
      e.target.reset();
      updateLiveClozePreview();
      closeCardAddModal();
      renderAll();
    });

  // Vault edit card modal
  const editCardForm = document.getElementById("editCardForm");
  if (editCardForm) {
    editCardForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      state = await apiPost("/api/srs/update", {
        id: document.getElementById("editCardId").value,
        module: document.getElementById("editCardModule").value,
        category: document.getElementById("editCategory").value,
        sentence_cloze: document.getElementById("editSentence").value,
        answer: document.getElementById("editAnswer").value,
        translation_uk: document.getElementById("editTranslation").value,
        note: document.getElementById("editNote").value,
      });
      closeCardEditModal();
      showToast("Картку оновлено!", "green");
      renderAll();
    });
  }
  const editCloseBtn = document.getElementById("cardEditCloseBtn");
  const editCancelBtn = document.getElementById("cardEditCancelBtn");
  const editOverlay = document.getElementById("cardEditModalOverlay");
  if (editCloseBtn) editCloseBtn.addEventListener("click", closeCardEditModal);
  if (editCancelBtn) editCancelBtn.addEventListener("click", closeCardEditModal);
  if (editOverlay) {
    editOverlay.addEventListener("click", (e) => {
      if (e.target === editOverlay) closeCardEditModal();
    });
  }

  // Vault search & filters
  document.getElementById("vaultSearchInput").addEventListener("input", (e) => {
    vaultQuery = e.target.value;
    renderVault();
  });

  document.querySelectorAll("#vaultFilterPills .filter-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      vaultFilter = pill.dataset.filter;
      document
        .querySelectorAll("#vaultFilterPills .filter-pill")
        .forEach((p) => p.classList.toggle("active", p === pill));
      renderVault();
    });
  });
}

init();

/* ---------- Cloud Auth UI ---------- */
function updateAuthPill() {
  const btn = document.getElementById("authStatusBtn");
  if (!btn) return;
  const user = window.SupabaseSync && window.SupabaseSync.getUser();
  if (user) {
    const loginName =
      (state && state.profile && state.profile.name) ||
      (user.user_metadata && user.user_metadata.display_name) ||
      user.email.split("@")[0];
    btn.classList.add("is-signed-in");
    btn.textContent = `☁️ ${loginName}`;
  } else {
    btn.classList.remove("is-signed-in");
    btn.textContent = "☁️ Увійти";
  }
}

function initAuthUi() {
  updateAuthPill();
  const modal = document.getElementById("authModal");
  const openBtn = document.getElementById("authStatusBtn");
  const closeBtn = document.getElementById("authCloseBtn");
  const signedOutView = document.getElementById("authSignedOutView");
  const signedInView = document.getElementById("authSignedInView");
  const userEmailEl = document.getElementById("authUserEmail");
  const nameWrap = document.getElementById("authNameWrap");
  const submitBtn = document.getElementById("authSubmitBtn");
  const errEl = document.getElementById("authErrorMsg");
  const form = document.getElementById("authForm");
  let authMode = "login";

  if (!modal || !openBtn) return;

  function syncModalView() {
    const user = window.SupabaseSync && window.SupabaseSync.getUser();
    if (errEl) errEl.hidden = true;
    if (user) {
      signedOutView.hidden = true;
      signedInView.hidden = false;
      userEmailEl.textContent = user.email;
    } else {
      signedOutView.hidden = false;
      signedInView.hidden = true;
    }
  }

  openBtn.addEventListener("click", () => {
    syncModalView();
    modal.hidden = false;
  });
  closeBtn.addEventListener("click", () => {
    modal.hidden = true;
  });
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.hidden = true;
  });

  document.querySelectorAll(".auth-tab-btn").forEach((tab) => {
    tab.addEventListener("click", () => {
      authMode = tab.dataset.authMode;
      document.querySelectorAll(".auth-tab-btn").forEach((t) =>
        t.classList.toggle("active", t === tab)
      );
      nameWrap.hidden = authMode !== "signup";
      submitBtn.textContent = authMode === "signup" ? "Створити акаунт" : "Увійти";
      errEl.hidden = true;
    });
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errEl.hidden = true;
    const email = document.getElementById("authEmailInput").value.trim();
    const password = document.getElementById("authPasswordInput").value;
    const displayName = document.getElementById("authNameInput").value.trim();
    submitBtn.disabled = true;

    try {
      if (authMode === "signup") {
        const res = await window.SupabaseSync.signUp(email, password, displayName);
        if (!res.session) {
          showToast("Перевірте пошту для підтвердження реєстрації!", "blue");
          modal.hidden = true;
          submitBtn.disabled = false;
          return;
        }
        showToast("Акаунт створено та підключено до хмари!", "green");
      } else {
        await window.SupabaseSync.signIn(email, password);
        showToast("Вхід виконано! Завантажуємо ваш прогрес...", "green");
      }
      updateAuthPill();
      state = await apiGet("/api/state");
      renderAll();
      modal.hidden = true;
    } catch (err) {
      errEl.textContent = (err && err.message) || "Помилка входу. Перевірте дані.";
      errEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById("authSignOutBtn").addEventListener("click", async () => {
    await window.SupabaseSync.signOut();
    updateAuthPill();
    state = await apiGet("/api/state");
    renderAll();
    modal.hidden = true;
    showToast("Ви вийшли з акаунта", "blue");
  });

  document.getElementById("authSyncNowBtn").addEventListener("click", async () => {
    state = await apiGet("/api/state");
    renderAll();
    showToast("☁️ Дані оновлено з хмари!", "green");
  });

  window.addEventListener("c1-cloud-synced", (e) => {
    const btn = document.getElementById("authStatusBtn");
    if (!btn) return;
    const user = window.SupabaseSync && window.SupabaseSync.getUser();
    if (!user || !e.detail) return;
    btn.title = e.detail.ok
      ? "Синхронізовано з хмарою"
      : "Збережено локально (офлайн або помилка синхронізації)";
  });

  window.addEventListener("c1-cloud-merged", (e) => {
    if (e.detail && e.detail.state) {
      state = e.detail.state;
      renderAll();
      showToast("☁️ Прогрес об'єднано з іншим пристроєм", "blue");
    }
  });
}
