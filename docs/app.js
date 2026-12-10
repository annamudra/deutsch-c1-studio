let state = null;
let activeTab = localStorage.getItem("c1_active_tab") || "today";
let vaultMode = "single";
let revealAnswer = false;
let vaultFilter = "all";
let vaultCategory = "all";
let vaultModule = "all";
let vaultSort = "newest";
let vaultQuery = "";
let vaultVisibleLimit = 20;
let vaultLastFilteredIds = [];
let vaultHideAnswers = localStorage.getItem("c1_vault_hide_answers") === "1";
let vaultViewMode = localStorage.getItem("c1_vault_view_mode") || "cards";
const vaultRevealedIds = new Set();
let parsedImportBatch = [];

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

function formatCloze(sentence, show, hintUk = "") {
  const safe = escapeHtml(sentence);
  const rawHint = String(hintUk || "").trim();
  const hintParts = rawHint
    ? rawHint
        .split("|")
        .map((p) => p.trim())
        .filter(Boolean)
    : [];
  let idx = 0;
  return safe.replace(/\{\{(.*?)\}\}/g, (_, word) => {
    const currentIdx = idx++;
    if (show) {
      return `<span class="blank revealed">${word}</span>`;
    }
    const part =
      hintParts.length > 1
        ? hintParts[currentIdx] || hintParts[hintParts.length - 1]
        : rawHint;
    const label = part ? escapeHtml(part) : "_____";
    return `<span class="blank">${label}</span>`;
  });
}

function normalizeLegacyCloze(sentence, answer = "") {
  const s = String(sentence || "");
  const a = String(answer || "").trim();
  if (!s.includes("{{") && s.includes("___") && a) {
    return s.replace("___", `{{${a}}}`);
  }
  return s;
}
window.normalizeLegacyCloze = normalizeLegacyCloze;

function formatVaultSentence(sentence, answer = "") {
  const safe = escapeHtml(normalizeLegacyCloze(sentence, answer));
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
  const mobileDueBadge = document.getElementById("mobileTabBadgeDue");
  if (mobileDueBadge) {
    mobileDueBadge.textContent = dueCount > 99 ? "99+" : String(dueCount);
    mobileDueBadge.hidden = dueCount === 0;
  }

  document.getElementById("tabBadgeLevel").textContent = `L${current.level}`;
  document.getElementById("tabBadgeCards").textContent = String(
    (state.srs.cards || []).length
  );
}

/* ---------- Render: Tab 1 (Today) ---------- */
function renderWelcomeStart() {
  const card = document.getElementById("welcomeStartCard");
  if (!card || !state || !state.profile) return;
  const p = state.profile;
  const dismissed = localStorage.getItem("c1_welcome_dismissed") === "1";
  const isFirstRun =
    Number(p.xp || 0) === 0 && !p.last_level_check && !p.b2_audit;
  card.hidden = dismissed || !isFirstRun;

  const modLabel = document.getElementById("welcomeModuleLabel");
  if (modLabel && state.progress) {
    modLabel.textContent = moduleShortLabel(state.progress.active_module);
  }
}

function renderTodayBanner() {
  renderWelcomeStart();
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

  const comboEl = document.getElementById("dailyComboBadge");
  if (comboEl) {
    const skillsToday = Array.isArray(todayEntry.skills) ? todayEntry.skills.length : 0;
    const isCombo = Boolean(todayEntry.combo_active) || skillsToday >= 3;
    comboEl.classList.toggle("active", isCombo);
    comboEl.textContent = isCombo
      ? `🔥 Комбо x1.25 XP (${skillsToday} навички)`
      : skillsToday === 2
      ? `⚖️ +10 XP баланс · ще 1 до x1.25`
      : `⚖️ ${skillsToday}/3 навичок дня`;
  }

  document.querySelectorAll("#dailyGoalPresets .goal-preset-btn").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.goal) === Number(goal));
  });
}

function renderPillarQuickActions(pillarId) {
  if (pillarId === "input") {
    return `
      <div class="pillar-quick-actions">
        <button type="button" class="btn blue sm" data-pillar-action="reading">📖 Короткі тексти</button>
        <button type="button" class="btn purple sm" data-pillar-action="listening">🎧 Hören</button>
        <button type="button" class="btn secondary sm" data-pillar-action="exam-reading">📰 Leseverstehen</button>
      </div>
    `;
  }
  if (pillarId === "capture") {
    return `
      <div class="pillar-quick-actions">
        <button type="button" class="btn blue sm" data-pillar-action="add-card">➕ Додати картку</button>
        <button type="button" class="btn secondary sm" data-pillar-action="vocab">📖 Словничок</button>
      </div>
    `;
  }
  if (pillarId === "srs") {
    return `
      <div class="pillar-quick-actions">
        <button type="button" class="btn blue sm" data-pillar-action="focus-srs">⚡ До тренажера</button>
        <button type="button" class="btn secondary sm" data-pillar-action="sprachbausteine">🧩 Sprachbausteine</button>
      </div>
    `;
  }
  if (pillarId === "output") {
    return `
      <div class="pillar-quick-actions">
        <button type="button" class="btn gold sm" data-pillar-action="speaking">🎙️ Sprechen</button>
        <button type="button" class="btn green sm" data-pillar-action="schreiben">✍️ Schreiben</button>
      </div>
    `;
  }
  return "";
}

function handlePillarQuickAction(action) {
  if (action === "reading" && typeof window.openReadingModal === "function") {
    window.openReadingModal();
    return;
  }
  if (action === "listening" && typeof window.openListeningModal === "function") {
    window.openListeningModal();
    return;
  }
  if (action === "speaking" && typeof window.openSpeakingModal === "function") {
    window.openSpeakingModal();
    return;
  }
  if (action === "sprachbausteine" && typeof window.openSprachbausteineModal === "function") {
    window.openSprachbausteineModal();
    return;
  }
  if (action === "exam-reading" && typeof window.openExamReadingModal === "function") {
    window.openExamReadingModal();
    return;
  }
  if (action === "add-card" && typeof window.openCardAddModal === "function") {
    window.openCardAddModal("single");
    return;
  }
  if (action === "vocab") {
    setActiveTab("vault");
    const vocabBtn = document.querySelector('[data-vault-subtab="vocab"]');
    if (vocabBtn) vocabBtn.click();
    return;
  }
  if (action === "focus-srs") {
    const srsEl = document.getElementById("srsBox");
    if (srsEl) srsEl.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  if (action === "schreiben") {
    setActiveTab("exam");
    if (typeof window.setExamSubtab === "function") {
      window.setExamSubtab("ai");
    }
    const topicEl = document.getElementById("essayTopicInput");
    if (topicEl) topicEl.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

async function autoCompletePillar(pillarId) {
  if (!state || !state.progress || !pillarId) return false;
  const alreadyDone = (state.progress.completed_sessions || []).some(
    (s) => s.date === state.today && s.pillar_id === pillarId
  );
  if (alreadyDone) return false;

  const pillar = (state.methodology?.daily_pillars || []).find(
    (p) => p.id === pillarId
  );
  const xpRewards = (state.gamification && state.gamification.xp_rewards) || {};
  const xpVal = xpRewards[`pillar_${pillarId}`] || 25;

  state = await apiPost("/api/session/complete", { pillar_id: pillarId });
  const label = pillar ? `«${pillar.title}»` : pillarId;
  showToast(`✅ Блок ${label} зараховано автоматично (+${xpVal} XP)`, "green");
  renderAll();
  return true;
}

window.autoCompletePillar = autoCompletePillar;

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
      const hasDetails = Boolean(p.description || examplesHtml);
      const detailsHtml = hasDetails
        ? `<details class="pillar-details">
            <summary>Детальніше</summary>
            <div class="pillar-details-body">
              ${p.description ? `<p class="pillar-desc">${escapeHtml(p.description)}</p>` : ""}
              ${examplesHtml}
            </div>
          </details>`
        : "";
      return `
        <div class="pillar-card ${isDone ? "done" : ""}">
          <div class="pillar-top">
            <h3>${escapeHtml(p.title)}</h3>
            <span class="pill ${isDone ? "green" : "neutral"}">${p.duration_min} хв</span>
          </div>
          ${renderPillarQuickActions(p.id)}
          ${detailsHtml}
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

  grid.querySelectorAll("button[data-pillar-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      handlePillarQuickAction(btn.dataset.pillarAction);
    });
  });

  grid.querySelectorAll("button[data-pillar]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state = await apiPost("/api/session/complete", {
        pillar_id: btn.dataset.pillar,
      });
      renderAll();
    });
  });
}

function renderSkillTracks() {
  const grid = document.getElementById("skillTracksGrid");
  const pill = document.getElementById("c1ReadinessPill");
  if (!grid) return;

  const tracks = (state.gamification && state.gamification.skill_tracks) || [
    { id: "srs", label: "Лексика і картки", icon: "🧠", c1_threshold: 250 },
    { id: "lesen", label: "Lesen", icon: "📖", c1_threshold: 250 },
    { id: "hoeren", label: "Hören", icon: "🎧", c1_threshold: 250 },
    { id: "schreiben", label: "Schreiben", icon: "✍️", c1_threshold: 250 },
    { id: "sprechen", label: "Sprechen", icon: "🎙️", c1_threshold: 250 },
  ];
  const skillXp = (state.profile && state.profile.skill_xp) || {};
  let readyCount = 0;

  grid.innerHTML = tracks
    .map((t) => {
      const val = Number(skillXp[t.id] || 0);
      const thr = Number(t.c1_threshold || 250);
      const pct = Math.max(0, Math.min(100, Math.round((val / thr) * 100)));
      const ready = val >= thr;
      if (ready) readyCount += 1;
      return `
        <div class="skill-track-card ${ready ? "ready" : ""}">
          <div class="skill-track-head">
            <span>${t.icon} ${escapeHtml(t.label)}</span>
            <span>${ready ? "✅" : `${pct}%`}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${ready ? "green" : "blue"}" style="width: ${pct}%"></div>
          </div>
          <div class="skill-track-xp">${val} / ${thr} XP</div>
        </div>
      `;
    })
    .join("");

  if (pill) {
    pill.textContent = `${readyCount} / ${tracks.length} готово`;
    pill.className = `pill ${readyCount === tracks.length ? "green" : "blue"}`;
  }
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
  document.getElementById("levelBadge").textContent =
    current.level > maxLvl.level
      ? `Рівень ${current.level} · C1+`
      : `Рівень ${current.level} / ${maxLvl.level}`;

  const pctToPointB = Math.max(
    0,
    Math.min(100, Math.round((p.xp / maxLvl.min_xp) * 100))
  );
  document.getElementById("xpSummary").textContent =
    p.xp >= maxLvl.min_xp
      ? `${p.xp} XP · Точка Б досягнута! (${current.title_uk})`
      : `${p.xp} / ${maxLvl.min_xp} XP до Точки Б (${maxLvl.title_uk})`;
  document.getElementById("pointBPercent").textContent = `${pctToPointB}%`;
  document.getElementById("pointBBar").style.width = `${pctToPointB}%`;

  const nextText = next
    ? `${Math.max(0, next.min_xp - p.xp)} XP до ${next.level > maxLvl.level ? next.title_uk : `L${next.level}`}`
    : "Максимальний рівень! 👑";
  document.getElementById("nextLevelText").textContent = nextText;

  renderSkillTracks();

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

  const resetTestsBtn = document.getElementById("resetTestsBtn");
  if (resetTestsBtn) {
    const hasTests = Boolean(
      p.last_level_check ||
        p.b2_audit ||
        (Array.isArray(p.level_history) && p.level_history.length > 0)
    );
    resetTestsBtn.hidden = !hasTests;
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

function renderAnalytics() {
  const container = document.getElementById("analyticsContainer");
  const badge = document.getElementById("analyticsSummaryBadge");
  if (!container) return;

  const cards = (state.srs && state.srs.cards) || [];
  const catMap = new Map();
  for (const c of cards) {
    const cat = c.category || "Wortschatz";
    if (!catMap.has(cat)) {
      catMap.set(cat, { cat, total: 0, mastered: 0, due: 0 });
    }
    const item = catMap.get(cat);
    item.total += 1;
    if (Number(c.interval_days || 1) >= 3) item.mastered += 1;
    if ((c.next_review || "") <= state.today) item.due += 1;
  }

  const catStats = Array.from(catMap.values())
    .map((item) => ({
      ...item,
      pct: item.total ? Math.round((item.mastered / item.total) * 100) : 0,
    }))
    .sort((a, b) => a.pct - b.pct || b.due - a.due);

  const weakestCat = catStats.find((c) => c.due > 0) || catStats[0] || null;
  const totalMastered = catStats.reduce((s, c) => s + c.mastered, 0);
  const overallPct = cards.length ? Math.round((totalMastered / cards.length) * 100) : 0;
  if (badge) {
    badge.textContent = `Освоєно ${overallPct}% карток`;
    badge.className = `pill ${overallPct >= 60 ? "green" : "purple"}`;
  }

  const srsRowsHtml = catStats
    .map(
      (c) => `
      <div class="analytics-row">
        <div class="analytics-row-head">
          <span>${escapeHtml(c.cat)}</span>
          <span class="muted">${c.mastered}/${c.total} (${c.pct}%) · на черзі: ${c.due}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill ${c.pct >= 60 ? "green" : c.pct >= 30 ? "blue" : "gold"}" style="width: ${c.pct}%"></div>
        </div>
      </div>
    `
    )
    .join("");

  const entries = (state.essays && state.essays.entries) || [];
  let writingHtml = "";
  if (entries.length === 0) {
    writingHtml = `
      <p class="muted" style="margin:0;">Ще немає збережених есеїв. Додай перший текст із розбором Gemini, щоб бачити профіль по 4 критеріях C1.</p>
      <button type="button" class="btn blue sm" id="analyticsGoEssaysBtn">✍️ Перейти до журналу есеїв</button>
    `;
  } else {
    const criteria = [
      { key: "task_fulfillment", label: "Виконання завдання" },
      { key: "coherence", label: "Зв’язність тексту" },
      { key: "lexis_register", label: "Лексика і регістр C1" },
      { key: "grammar_accuracy", label: "Граматична точність" },
    ];
    const critStats = criteria.map((cr) => {
      const sum = entries.reduce(
        (acc, e) => acc + Number((e.scores && e.scores[cr.key]) || 0),
        0
      );
      const avg = sum / entries.length;
      const pct = Math.round((avg / 5) * 100);
      return { ...cr, avg, pct };
    });
    const weakestCrit = critStats.slice().sort((a, b) => a.avg - b.avg)[0];
    writingHtml =
      critStats
        .map(
          (cr) => `
        <div class="analytics-row">
          <div class="analytics-row-head">
            <span>${escapeHtml(cr.label)}</span>
            <span class="muted">${cr.avg.toFixed(1)} / 5.0</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${cr.avg >= 4 ? "green" : cr.avg >= 3 ? "blue" : "red"}" style="width: ${cr.pct}%"></div>
          </div>
        </div>
      `
        )
        .join("") +
      `<div class="analytics-weak-callout"><span>💡 Найбільший резерв росту: <strong>${escapeHtml(weakestCrit.label)}</strong> (${weakestCrit.avg.toFixed(1)}/5)</span></div>`;
  }

  const p = state.profile || {};
  const modulesProgress = [
    {
      label: "📖 Читання B2+/C1",
      done: (p.completed_readings || []).length,
      total: ((state.reading_texts && state.reading_texts.texts) || []).length,
    },
    {
      label: "🎧 Аудіювання Hören",
      done: (p.completed_listenings || []).length,
      total: ((state.listening_tasks && state.listening_tasks.tracks) || []).length,
    },
    {
      label: "🧩 Sprachbausteine",
      done: (p.completed_sprachbausteine || []).length,
      total: ((state.sprachbausteine && state.sprachbausteine.tasks) || []).length,
    },
    {
      label: "📰 Leseverstehen C1",
      done: (p.completed_exam_readings || []).length,
      total: ((state.exam_reading && state.exam_reading.tasks) || []).length,
    },
    {
      label: "🌳 Дерево скілів",
      done: (p.completed_skills || []).length,
      total: ((state.skill_tree && state.skill_tree.nodes) || []).length,
    },
  ];

  const modulesHtml = modulesProgress
    .map((m) => {
      const pct = m.total ? Math.round((m.done / m.total) * 100) : 0;
      return `
        <div class="analytics-row">
          <div class="analytics-row-head">
            <span>${escapeHtml(m.label)}</span>
            <span class="muted">${m.done} / ${m.total}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${pct >= 75 ? "green" : "purple"}" style="width: ${pct}%"></div>
          </div>
        </div>
      `;
    })
    .join("");

  container.innerHTML = `
    <div class="analytics-panel">
      <h3>🧠 Категорії карток</h3>
      ${srsRowsHtml}
      ${
        weakestCat
          ? `
        <div class="analytics-weak-callout">
          <span>Фокус: <strong>${escapeHtml(weakestCat.cat)}</strong> (${weakestCat.pct}%)</span>
          <button type="button" class="btn gold sm" id="analyticsTrainWeakBtn" data-cat="${escapeHtml(weakestCat.cat)}">⚡ Потренувати</button>
        </div>
      `
          : ""
      }
    </div>

    <div class="analytics-panel">
      <h3>✍️ Профіль Schreiben</h3>
      ${writingHtml}
    </div>

    <div class="analytics-panel">
      <h3>📚 Баланс тренажерів C1</h3>
      ${modulesHtml}
    </div>
  `;

  const trainWeakBtn = document.getElementById("analyticsTrainWeakBtn");
  if (trainWeakBtn) {
    trainWeakBtn.addEventListener("click", () => {
      if (typeof window.focusSrsCategory === "function") {
        window.focusSrsCategory(trainWeakBtn.dataset.cat);
      }
    });
  }

  const goEssaysBtn = document.getElementById("analyticsGoEssaysBtn");
  if (goEssaysBtn) {
    goEssaysBtn.addEventListener("click", () => {
      setActiveTab("exam");
      const schTabBtn = document.querySelector('[data-exam-subtab="schreiben"]');
      if (schTabBtn) schTabBtn.click();
    });
  }
}

/* ---------- Render: Tab 3 (Exam & AI -> delegated to exam_panel.js) ---------- */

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
    hint_uk: String(raw.hint_uk || "").trim(),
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
function getCardStage(card) {
  const interval = Number((card && card.interval_days) || 1);
  if (interval >= 7) return "mastered";
  if (interval >= 2) return "learning";
  return "new";
}

function setVaultStatusFilter(nextFilter) {
  vaultFilter = nextFilter || "all";
  vaultVisibleLimit = 20;
  document.querySelectorAll("#vaultFilterPills .filter-pill").forEach((p) => {
    p.classList.toggle("active", p.dataset.filter === vaultFilter);
  });
  renderVault();
}

function renderVaultStats(cards, mistakeSet) {
  const statsBar = document.getElementById("vaultStatsBar");
  if (!statsBar) return;
  let newCnt = 0;
  let learnCnt = 0;
  let masteredCnt = 0;
  let mistakeCnt = 0;
  for (const c of cards) {
    const st = getCardStage(c);
    if (st === "mastered") masteredCnt += 1;
    else if (st === "learning") learnCnt += 1;
    else newCnt += 1;
    if (mistakeSet.has(c.id)) mistakeCnt += 1;
  }
  const total = cards.length;
  const pct = total > 0 ? Math.round((masteredCnt / total) * 100) : 0;
  statsBar.innerHTML = `
    <div class="vault-stats-pills">
      <button type="button" class="vault-stat-chip ${vaultFilter === "new" ? "active" : ""}" data-stat-filter="new">🌱 Нові: ${newCnt}</button>
      <button type="button" class="vault-stat-chip ${vaultFilter === "learning" ? "active" : ""}" data-stat-filter="learning">📖 Вчу: ${learnCnt}</button>
      <button type="button" class="vault-stat-chip ${vaultFilter === "mastered" ? "active" : ""}" data-stat-filter="mastered">💎 Закріплені: ${masteredCnt}</button>
      ${
        mistakeCnt > 0
          ? `<button type="button" class="vault-stat-chip ${vaultFilter === "mistakes" ? "active" : ""}" data-stat-filter="mistakes">🩹 Помилки: ${mistakeCnt}</button>`
          : ""
      }
    </div>
    <div class="vault-mastery-wrap">
      <div class="vocab-progress-head">
        <span class="vocab-progress-text">Готовність бази C1</span>
        <span class="vocab-progress-text">${masteredCnt} / ${total} (${pct}%)</span>
      </div>
      <div class="vocab-progress-track">
        <div class="vocab-progress-fill green" style="width: ${pct}%"></div>
      </div>
    </div>
  `;
  statsBar.querySelectorAll("[data-stat-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.statFilter;
      setVaultStatusFilter(vaultFilter === target ? "all" : target);
    });
  });
}

function populateVaultCategorySelect(cards) {
  const catSel = document.getElementById("vaultCategorySelect");
  if (!catSel) return;
  const counts = new Map();
  for (const c of cards) {
    const cat = c.category || "Wortschatz";
    counts.set(cat, (counts.get(cat) || 0) + 1);
  }
  const cats = Array.from(counts.keys()).sort((a, b) => a.localeCompare(b));
  if (vaultCategory !== "all" && !counts.has(vaultCategory)) {
    vaultCategory = "all";
  }
  catSel.innerHTML = [
    `<option value="all">Усі теми (${cards.length})</option>`,
    ...cats.map(
      (cat) =>
        `<option value="${escapeHtml(cat)}" ${
          vaultCategory === cat ? "selected" : ""
        }>${escapeHtml(cat)} (${counts.get(cat)})</option>`
    ),
  ].join("");
}

function buildVaultSelectionLabel() {
  const parts = [];
  if (vaultCategory !== "all") parts.push(vaultCategory);
  if (vaultModule !== "all") parts.push(moduleShortLabel(vaultModule));
  const statusMap = {
    due: "На сьогодні",
    new: "Нові",
    learning: "Вчу",
    mastered: "Закріплені",
    mistakes: "Помилки",
  };
  if (vaultFilter !== "all" && statusMap[vaultFilter]) {
    parts.push(statusMap[vaultFilter]);
  }
  if (vaultQuery.trim()) parts.push(`«${vaultQuery.trim()}»`);
  return parts.length > 0 ? parts.join(" · ") : "Усі картки";
}

function renderVault() {
  const cards = state.srs.cards || [];
  const mistakeSet = new Set((state.progress && state.progress.mistake_log) || []);
  const q = vaultQuery.trim().toLowerCase();

  renderVaultStats(cards, mistakeSet);
  populateVaultCategorySelect(cards);

  const filtered = cards.filter((c) => {
    const isDue = (c.next_review || "") <= state.today;
    const stage = getCardStage(c);
    if (vaultFilter === "due" && !isDue) return false;
    if (vaultFilter === "new" && stage !== "new") return false;
    if (vaultFilter === "learning" && stage !== "learning") return false;
    if (vaultFilter === "mastered" && stage !== "mastered") return false;
    if (vaultFilter === "mistakes" && !mistakeSet.has(c.id)) return false;
    if (vaultCategory !== "all" && (c.category || "Wortschatz") !== vaultCategory) {
      return false;
    }
    if (vaultModule !== "all" && c.module !== vaultModule) {
      return false;
    }
    if (!q) return true;
    const hay = `${c.sentence_cloze} ${c.answer} ${c.translation_uk} ${c.note} ${c.category}`.toLowerCase();
    return hay.includes(q);
  });

  let ordered;
  if (vaultSort === "due_first") {
    ordered = filtered.slice().sort((a, b) => {
      const da = (a.next_review || "") <= state.today ? 0 : 1;
      const db = (b.next_review || "") <= state.today ? 0 : 1;
      if (da !== db) return da - db;
      return (a.next_review || "").localeCompare(b.next_review || "");
    });
  } else if (vaultSort === "interval_asc") {
    ordered = filtered
      .slice()
      .sort((a, b) => Number(a.interval_days || 1) - Number(b.interval_days || 1));
  } else if (vaultSort === "alpha") {
    ordered = filtered
      .slice()
      .sort((a, b) => String(a.answer || "").localeCompare(String(b.answer || ""), "de"));
  } else {
    ordered = filtered.slice().reverse();
  }

  vaultLastFilteredIds = ordered.map((c) => c.id);
  const trainBtn = document.getElementById("vaultTrainFilteredBtn");
  if (trainBtn) {
    trainBtn.disabled = ordered.length === 0;
    trainBtn.textContent = `▶ Тренувати вибірку (${ordered.length})`;
  }

  const visible = ordered.slice(0, vaultVisibleLimit);

  document.getElementById(
    "vaultCountSubtitle"
  ).textContent = `Показано ${visible.length} із ${filtered.length} знайдених (усього ${cards.length})`;

  const hideBtn = document.getElementById("vaultHideAnswersBtn");
  if (hideBtn) {
    hideBtn.classList.toggle("active", vaultHideAnswers);
    hideBtn.textContent = vaultHideAnswers ? "👁️ Показати відповіді" : "🙈 Сховати відповіді";
  }
  const viewBtn = document.getElementById("vaultViewModeBtn");
  if (viewBtn) {
    viewBtn.classList.toggle("active", vaultViewMode === "compact");
    viewBtn.textContent = vaultViewMode === "compact" ? "🗂️ Картки" : "📋 Компактно";
  }

  const list = document.getElementById("vaultCardsList");
  list.classList.toggle("vocab-cards-grid", vaultViewMode !== "compact");
  list.classList.toggle("vocab-compact-list", vaultViewMode === "compact");
  if (filtered.length === 0) {
    list.innerHTML = `<p class="muted">За цим фільтром карток поки немає. Спробуй інший запит або додай нову картку.</p>`;
    return;
  }

  const cardsHtml = visible
    .map((c) => {
      const isDue = (c.next_review || "") <= state.today;
      const interval = Number(c.interval_days || 1);
      const stage = getCardStage(c);
      const isMistake = mistakeSet.has(c.id);
      const isHidden = vaultHideAnswers && !vaultRevealedIds.has(c.id);
      const isCompact = vaultViewMode === "compact";

      const stageBadge =
        stage === "mastered"
          ? `<span class="pill green">💎 Закріплена (${interval} дн.)</span>`
          : stage === "learning"
          ? `<span class="pill blue">📖 Вчу (${interval} дн.)</span>`
          : `<span class="pill neutral">🌱 Нова</span>`;
      const leechBadge =
        Number(c.lapses || 0) >= 3
          ? `<span class="srs-leech-badge">🔥 Уперте (${Number(c.lapses)})</span>`
          : "";

      const normalizedCloze = normalizeLegacyCloze(c.sentence_cloze, c.answer);
      const sentenceHtml = isHidden
        ? formatCloze(normalizedCloze, false, c.hint_uk)
        : formatVaultSentence(normalizedCloze, c.answer);

      return `
        <div class="vault-item">
          <div class="vault-item-top">
            <div class="srs-tags">
              <span class="pill purple">${escapeHtml(c.category || "Wortschatz")}</span>
              <span class="pill neutral">${escapeHtml(moduleShortLabel(c.module))}</span>
              ${stageBadge}
              ${leechBadge}
              ${isDue ? `<span class="pill gold">На сьогодні</span>` : ""}
              ${isMistake ? `<span class="pill red">🩹 Помилка</span>` : ""}
            </div>
            <div class="vocab-item-actions">
              <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(c.sentence_cloze || "")}" data-speak-mask="${isHidden}" title="Озвучити речення німецькою">🔊</button>
              <button type="button" class="btn secondary sm" data-card-edit="${escapeHtml(c.id)}" title="Редагувати картку">✏️</button>
              <button type="button" class="btn secondary sm" data-card-del="${escapeHtml(c.id)}" title="Видалити картку">🗑️</button>
            </div>
          </div>
          <div class="vault-sentence">${sentenceHtml}</div>
          ${
            !isHidden && c.translation_uk
              ? `<div class="vault-meta">🇺🇦 ${escapeHtml(c.translation_uk)}</div>`
              : ""
          }
          ${
            !isHidden && !isCompact && c.note
              ? `<div class="vault-meta">💡 ${escapeHtml(c.note)}</div>`
              : ""
          }
          <div class="vault-item-footer">
            <div class="vault-quick-actions">
              ${
                isHidden
                  ? `<button type="button" class="btn blue xs" data-card-reveal="${escapeHtml(c.id)}">👁️ Перевірити себе</button>`
                  : ""
              }
              ${
                !isDue
                  ? `<button type="button" class="btn secondary xs" data-card-status="due_today" data-card-id="${escapeHtml(c.id)}" title="Повернути в чергу на сьогодні">🔁 Повторити сьогодні</button>`
                  : ""
              }
              ${
                stage !== "mastered" || isDue || isMistake
                  ? `<button type="button" class="btn secondary xs" data-card-status="master" data-card-id="${escapeHtml(c.id)}" title="Позначити як закріплену (14 дн.)">✅ Закріпити</button>`
                  : ""
              }
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  const remaining = ordered.length - visible.length;
  const moreHtml =
    remaining > 0
      ? `
      <div class="vault-load-more">
        <button type="button" id="vaultLoadMoreBtn" class="btn blue sm">Показати ще ${Math.min(20, remaining)} (залишилось ${remaining})</button>
        <button type="button" id="vaultShowAllBtn" class="btn secondary sm">Усі (${ordered.length})</button>
      </div>
    `
      : "";

  list.innerHTML = cardsHtml + moreHtml;

  const moreBtn = document.getElementById("vaultLoadMoreBtn");
  if (moreBtn) {
    moreBtn.addEventListener("click", () => {
      vaultVisibleLimit += 20;
      renderVault();
    });
  }
  const allBtn = document.getElementById("vaultShowAllBtn");
  if (allBtn) {
    allBtn.addEventListener("click", () => {
      vaultVisibleLimit = ordered.length;
      renderVault();
    });
  }

  list.querySelectorAll("button[data-card-reveal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      vaultRevealedIds.add(btn.dataset.cardReveal);
      renderVault();
    });
  });

  list.querySelectorAll("button[data-card-status]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const action = btn.dataset.cardStatus;
      const id = btn.dataset.cardId;
      state = await apiPost("/api/srs/status", { id, action });
      showToast(
        action === "due_today"
          ? "🔁 Картку додано в чергу на сьогодні"
          : "✅ Картку позначено як закріплену (14 дн.)",
        action === "due_today" ? "blue" : "green"
      );
      renderAll();
    });
  });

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
  document.getElementById("editHintUk").value = card.hint_uk || "";
  document.getElementById("editTranslation").value = card.translation_uk || "";
  document.getElementById("editCardModule").value = card.module || "shared";
  document.getElementById("editNote").value = card.note || "";

  const overlay = document.getElementById("cardEditModalOverlay");
  if (overlay) {
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
  }
}
window.openCardEditModal = openCardEditModal;

function closeCardEditModal() {
  const overlay = document.getElementById("cardEditModalOverlay");
  if (!overlay) return;
  overlay.hidden = true;
  document.body.style.overflow = "";
}

function updateLiveClozePreview() {
  const input = document.getElementById("newSentence").value.trim();
  const hintUkEl = document.getElementById("newHintUk");
  const hintUk = hintUkEl ? hintUkEl.value.trim() : "";
  const box = document.getElementById("liveClozePreview");
  if (!input) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.innerHTML = `<div class="muted" style="margin-bottom:4px;">Так виглядатиме картка в тренажері:</div><div>${formatCloze(
    input,
    false,
    hintUk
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

function renderSmartNextStep() {
  const box = document.getElementById("smartNextStepCard");
  if (!box || !state) return;
  const welcomeCard = document.getElementById("welcomeStartCard");
  if (welcomeCard && !welcomeCard.hidden) {
    box.hidden = true;
    return;
  }

  const profile = state.profile || {};
  const mistakes = (state.progress && state.progress.mistake_log) || [];
  const dueCards = ((state.srs && state.srs.cards) || []).filter(
    (c) => (c.next_review || "") <= state.today
  );
  const b2Gaps = (profile.b2_audit && profile.b2_audit.gaps) || [];
  const skillXp = profile.skill_xp || {};
  const trackMeta = [
    { id: "lesen", icon: "📖", label: "Lesen", desc: "Пройди 1 тест Leseverstehen або Sprachbausteine, щоб підтягнути читання.", cta: "До Lesen →", run: () => typeof window.openExamReadingModal === "function" && window.openExamReadingModal() },
    { id: "hoeren", icon: "🎧", label: "Hören", desc: "Аудіювання відстає від інших навичок — прослухай 1 короткий трек C1.", cta: "До Hören →", run: () => typeof window.openListeningModal === "function" && window.openListeningModal() },
    { id: "schreiben", icon: "✍️", label: "Schreiben", desc: "Час закріпити письмову аргументацію — напиши короткий абзац і перевір із ШІ.", cta: "До Schreiben →", run: () => { setActiveTab("exam"); if (typeof window.setExamSubtab === "function") window.setExamSubtab("schreiben"); } },
    { id: "sprechen", icon: "🎙️", label: "Sprechen", desc: "Потренуй живе мовлення у сюжетному квесті або усному тренажері C1.", cta: "До квесту C1 →", run: () => typeof window.openQuestModal === "function" && window.openQuestModal() },
    { id: "srs", icon: "🧠", label: "Лексика і картки", desc: "Повтори 10 карток C1 — розумний алгоритм SM-2 уже підібрав найважливіші.", cta: "Почати спринт", run: () => { const el = document.querySelector(".srs-arena"); if (el) el.scrollIntoView({ behavior: "smooth", block: "center" }); } },
  ];

  let rec = null;
  if (mistakes.length >= 3) {
    rec = {
      icon: "🩹",
      title: `Наступний розумний крок: закрий ${mistakes.length} складних карток`,
      desc: "У тебе накопичились помилки в повторенні — швидкий розбір дасть +8 XP за кожне виправлення.",
      cta: "Опрацювати помилки",
      run: () => typeof window.focusSrsMistakes === "function" && window.focusSrsMistakes(),
    };
  } else if (b2Gaps.length > 0) {
    rec = {
      icon: "🩹",
      title: `Наступний розумний крок: закрий пробіли B2 (${b2Gaps.length})`,
      desc: "Аудит показав незакриті теми рівня B2 — закрий їх, щоб граматика C1 лягала легше.",
      cta: "До аудиту B2",
      run: () => typeof window.openB2AuditModal === "function" && window.openB2AuditModal(),
    };
  } else {
    const sorted = trackMeta
      .map((t) => ({ ...t, val: Number(skillXp[t.id] || 0) }))
      .sort((a, b) => a.val - b.val);
    const weakest = sorted[0];
    const strongest = sorted[sorted.length - 1];
    if (weakest && (strongest.val - weakest.val >= 25 || (weakest.val === 0 && Number(profile.xp || 0) >= 30))) {
      rec = {
        icon: weakest.icon,
        title: `Наступний розумний крок: підтягни ${weakest.label} (${weakest.val} XP)`,
        desc: weakest.desc,
        cta: weakest.cta,
        run: weakest.run,
      };
    } else if (dueCards.length > 0) {
      rec = {
        icon: "⚡",
        title: `Наступний розумний крок: спринт із ${Math.min(10, dueCards.length)} карток`,
        desc: `Сьогодні на повторення чекають ${dueCards.length} карток. 5 хвилин збережуть серію й комбо!`,
        cta: "До тренажера",
        run: () => {
          const el = document.querySelector(".srs-arena");
          if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
        },
      };
    } else {
      rec = {
        icon: "🎓",
        title: "Наступний розумний крок: Пробний іспит C1",
        desc: "Усі картки повторено! Перевір готовність на реальному 4-частинному пробному іспиті.",
        cta: "Пройти іспит",
        run: () => typeof window.openMockExamModal === "function" && window.openMockExamModal(),
      };
    }
  }

  box.hidden = false;
  box.innerHTML = `
    <div class="smart-next-main">
      <div class="smart-next-icon">${rec.icon}</div>
      <div>
        <div class="smart-next-title">${escapeHtml(rec.title)}</div>
        <p class="smart-next-desc">${escapeHtml(rec.desc)}</p>
      </div>
    </div>
    <button type="button" class="btn blue sm" id="smartNextActionBtn">${escapeHtml(rec.cta)}</button>
  `;
  const btn = document.getElementById("smartNextActionBtn");
  if (btn) btn.addEventListener("click", rec.run);
}

/* ---------- Exam Countdown, Readiness Index & Weekly Summary ---------- */
function renderExamCountdown() {
  const body = document.getElementById("examCountdownBody");
  const pill = document.getElementById("readinessIndexPill");
  const dateInp = document.getElementById("examDateInput");
  const clearBtn = document.getElementById("clearExamDateBtn");
  if (!body || !state) return;

  const p = state.profile || {};
  const examDateStr = String(p.exam_date || "").trim();
  if (dateInp && document.activeElement !== dateInp) {
    dateInp.value = examDateStr;
  }
  if (clearBtn) clearBtn.hidden = !examDateStr;

  const skillXp = p.skill_xp || {};
  const skillKeys = ["srs", "lesen", "hoeren", "schreiben", "sprechen"];
  const skillAvgPct = Math.round(
    (skillKeys.reduce((s, k) => s + Math.min(250, Number(skillXp[k] || 0)) / 250, 0) /
      skillKeys.length) *
      100
  );
  const mocks = Array.isArray(p.mock_exam_history) ? p.mock_exam_history : [];
  const recentMocks = mocks.slice(-3);
  const mockAvgPct = recentMocks.length
    ? Math.round(
        recentMocks.reduce((s, m) => s + Number(m.total_pct || 0), 0) / recentMocks.length
      )
    : null;
  const readiness =
    mockAvgPct !== null
      ? Math.round(skillAvgPct * 0.65 + mockAvgPct * 0.35)
      : skillAvgPct;

  if (pill) {
    pill.textContent = `Готовність: ${readiness}%`;
    pill.className = `pill ${readiness >= 75 ? "green" : readiness >= 40 ? "blue" : "gold"}`;
  }

  let countdownHtml = "";
  if (examDateStr) {
    const todayMs = Date.parse(`${state.today || new Date().toISOString().slice(0, 10)}T00:00:00Z`);
    const targetMs = Date.parse(`${examDateStr}T00:00:00Z`);
    const daysLeft = Number.isFinite(targetMs)
      ? Math.round((targetMs - todayMs) / 86400000)
      : null;

    if (daysLeft === null) {
      countdownHtml = `<p class="muted">Некоректний формат дати.</p>`;
    } else if (daysLeft < 0) {
      countdownHtml = `
        <div class="countdown-callout">
          <strong>🎉 Дата іспиту (${escapeHtml(examDateStr)}) вже минула!</strong>
          <div class="muted">Сподіваюся, усе пройшло чудово — можеш задати нову ціль або очистити дату.</div>
        </div>
      `;
    } else if (daysLeft === 0) {
      countdownHtml = `
        <div class="countdown-callout">
          <strong>🌟 Сьогодні день іспиту!</strong>
          <div class="muted">Спокійне дихання, чітка структура й твої C1-Redemittel — ти готова!</div>
        </div>
      `;
    } else {
      const weeksLeft = Math.max(1, Math.ceil(daysLeft / 7));
      const remainingSkillXp = skillKeys.reduce(
        (s, k) => s + Math.max(0, 250 - Number(skillXp[k] || 0)),
        0
      );
      const recXpPerDay = Math.max(30, Math.min(120, Math.ceil(remainingSkillXp / daysLeft)));
      const recEssaysPerWeek = daysLeft <= 21 ? 2 : 1;
      const recMocksPerWeek = daysLeft <= 28 ? 1 : 0.5;
      countdownHtml = `
        <div class="countdown-kpi-grid">
          <div class="countdown-kpi">
            <span class="muted">Залишилось</span>
            <strong>${daysLeft} дн.</strong>
            <span class="muted" style="font-size:0.78rem;">~${weeksLeft} тиж.</span>
          </div>
          <div class="countdown-kpi">
            <span class="muted">Рекомендований темп</span>
            <strong>${recXpPerDay} XP/день</strong>
            <span class="muted" style="font-size:0.78rem;">${recEssaysPerWeek} есей + ${recMocksPerWeek >= 1 ? "1 пробний/тиж" : "1 пробний/2 тиж"}</span>
          </div>
        </div>
      `;
    }
  } else {
    countdownHtml = `
      <div class="countdown-callout">
        <strong>Задай орієнтовну дату іспиту</strong>
        <div class="muted">Студія розрахує зворотний відлік і комфортний тижневий темп до 100% готовності.</div>
      </div>
    `;
  }

  body.innerHTML = `
    <div style="margin-bottom:10px;">
      <div style="display:flex;justify-content:space-between;font-size:0.84rem;margin-bottom:4px;">
        <span>Індекс готовності до C1</span>
        <strong>${readiness}% ${mockAvgPct !== null ? `(5 навичок: ${skillAvgPct}% · іспити: ${mockAvgPct}%)` : `(5 навичок: ${skillAvgPct}%)`}</strong>
      </div>
      <div class="progress-track">
        <div class="progress-fill ${readiness >= 75 ? "green" : "blue"}" style="width:${readiness}%"></div>
      </div>
    </div>
    ${countdownHtml}
    ${
      mockAvgPct === null
        ? `<div class="muted" style="font-size:0.8rem;margin-top:8px;">💡 Пройди хоча б один Повний пробний іспит C1, щоб індекс враховував реальні бали.</div>`
        : ""
    }
  `;
}

function renderWeeklySummary() {
  const body = document.getElementById("weeklySummaryBody");
  const badge = document.getElementById("weeklySummaryBadge");
  if (!body || !state) return;

  const p = state.profile || {};
  const activity = p.daily_activity || {};
  const todayStr = state.today || new Date().toISOString().slice(0, 10);
  const baseDate = new Date(`${todayStr}T00:00:00Z`);

  let activeDays = 0;
  let weekXp = 0;
  let weekReviews = 0;
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(baseDate);
    d.setUTCDate(baseDate.getUTCDate() - i);
    const iso = d.toISOString().slice(0, 10);
    const entry = activity[iso];
    if (entry && Number(entry.xp || 0) > 0) {
      activeDays += 1;
      weekXp += Number(entry.xp || 0);
      weekReviews += Number(entry.srs_reviews || 0);
    }
  }

  if (badge) {
    badge.textContent = `${activeDays} / 7 дн.`;
    badge.className = `pill ${activeDays >= 5 ? "green" : activeDays >= 3 ? "blue" : "neutral"}`;
  }

  const cards = (state.srs && state.srs.cards) || [];
  let stubborn = cards
    .filter((c) => Number(c.lapses || 0) > 0)
    .sort((a, b) => Number(b.lapses || 0) - Number(a.lapses || 0))
    .slice(0, 3);
  if (stubborn.length === 0) {
    const mIds = new Set((state.progress && state.progress.mistake_log) || []);
    stubborn = cards.filter((c) => mIds.has(c.id)).slice(0, 3);
  }

  const essays = (state.essays && state.essays.entries) || [];
  const essayAvg = essays.length
    ? (
        essays.reduce((s, e) => s + Number(e.total_score || 0), 0) / essays.length
      ).toFixed(1)
    : null;
  const mocks = Array.isArray(p.mock_exam_history) ? p.mock_exam_history : [];
  const lastMock = mocks.length ? mocks[mocks.length - 1] : null;

  const stubbornHtml = stubborn.length
    ? `
      <div class="weekly-stubborn-box">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
          <strong style="font-size:0.86rem;">🔥 Топ «упертих» фраз:</strong>
          <button type="button" class="btn gold sm" id="trainWeeklyStubbornBtn">⚡ Потренувати (${stubborn.length})</button>
        </div>
        <div class="weekly-stubborn-list">
          ${stubborn
            .map(
              (c) => `
            <div class="weekly-stubborn-item">
              <span><strong>${escapeHtml(c.answer || "")}</strong> — <span class="muted">${escapeHtml((c.translation_uk || "").slice(0, 60))}</span></span>
              <span class="pill gold">${Number(c.lapses || 0) > 0 ? `🔥 ${c.lapses}` : "🩹"}</span>
            </div>
          `
            )
            .join("")}
        </div>
      </div>
    `
    : `<div class="muted" style="font-size:0.84rem;">✨ Поки немає «упертих» карток — гарний старт!</div>`;

  body.innerHTML = `
    <div class="weekly-kpis-row">
      <div class="weekly-kpi">
        <span class="muted">XP за 7 днів</span>
        <strong>+${weekXp}</strong>
      </div>
      <div class="weekly-kpi">
        <span class="muted">Повторень</span>
        <strong>${weekReviews}</strong>
      </div>
      <div class="weekly-kpi">
        <span class="muted">Schreiben / Іспит</span>
        <strong>${essayAvg ? `${essayAvg}/20` : "—"}${lastMock ? ` · ${lastMock.total_pct}%` : ""}</strong>
      </div>
    </div>
    ${stubbornHtml}
  `;

  const trainBtn = document.getElementById("trainWeeklyStubbornBtn");
  if (trainBtn && stubborn.length) {
    trainBtn.addEventListener("click", () => {
      if (typeof window.startSrsCustomSession === "function") {
        window.startSrsCustomSession(
          stubborn.map((c) => c.id),
          "Уперті фрази тижня"
        );
      }
    });
  }
}

/* ---------- Master Render & Init ---------- */
function renderAll() {
  if (typeof window.mergeAiGeneratedContent === "function") {
    window.mergeAiGeneratedContent();
  }
  renderHeader();
  updateAuthPill();
  renderTodayBanner();
  renderSmartNextStep();
  if (typeof window.renderSrs === "function") {
    window.renderSrs();
  }
  renderPillars();
  renderJourneyHero();
  renderExamCountdown();
  renderWeeklySummary();
  renderSkillTree();
  renderHeatmap();
  renderAnalytics();
  renderAchievements();
  if (typeof window.renderExamPanel === "function") {
    window.renderExamPanel();
  }
  renderVault();
  if (typeof window.renderVocabPanel === "function") {
    window.renderVocabPanel();
  }
  if (typeof window.renderEssaysPanel === "function") {
    window.renderEssaysPanel();
  }
}

async function init() {
  // Bind navigation tabs immediately so UI navigation never breaks on render errors
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.tab) setActiveTab(btn.dataset.tab);
    });
  });
  const brandAvatarBtn = document.getElementById("brandAvatarBtn");
  if (brandAvatarBtn) {
    brandAvatarBtn.addEventListener("click", () => setActiveTab("journey"));
  }

  if (window.SupabaseSync) {
    await window.SupabaseSync.refreshSession();
  }
  state = await apiGet("/api/state");
  setActiveTab(activeTab);
  renderAll();
  initAuthUi();
  setInterval(checkHabitReminderTick, 30000);

  const openLevelTestBtn = document.getElementById("openLevelTestBtn");
  if (openLevelTestBtn) {
    openLevelTestBtn.addEventListener("click", () => {
      if (typeof window.openLevelTestModal === "function") {
        window.openLevelTestModal();
      }
    });
  }

  const dismissWelcomeBtn = document.getElementById("dismissWelcomeBtn");
  if (dismissWelcomeBtn) {
    dismissWelcomeBtn.addEventListener("click", () => {
      localStorage.setItem("c1_welcome_dismissed", "1");
      renderWelcomeStart();
    });
  }

  const welcomeSwitchModuleBtn = document.getElementById("welcomeSwitchModuleBtn");
  if (welcomeSwitchModuleBtn) {
    welcomeSwitchModuleBtn.addEventListener("click", async () => {
      const mods = state.modules || [];
      if (mods.length < 2) return;
      const curIdx = mods.findIndex((m) => m.id === state.progress.active_module);
      const nextMod = mods[(curIdx + 1) % mods.length];
      state = await apiPost("/api/module/switch", { module_id: nextMod.id });
      renderAll();
      showToast(`📘 Обрано іспит: ${moduleShortLabel(nextMod.id)}`, "blue");
    });
  }

  const welcomeLevelTestBtn = document.getElementById("welcomeLevelTestBtn");
  if (welcomeLevelTestBtn) {
    welcomeLevelTestBtn.addEventListener("click", () => {
      if (typeof window.openLevelTestModal === "function") {
        window.openLevelTestModal();
      }
    });
  }

  const welcomeStartSrsBtn = document.getElementById("welcomeStartSrsBtn");
  if (welcomeStartSrsBtn) {
    welcomeStartSrsBtn.addEventListener("click", () => {
      const srsEl = document.getElementById("srsBox");
      if (srsEl) srsEl.scrollIntoView({ behavior: "smooth", block: "center" });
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

  const resetTestsBtn = document.getElementById("resetTestsBtn");
  if (resetTestsBtn) {
    resetTestsBtn.addEventListener("click", async () => {
      if (
        !window.confirm(
          "Видалити результати тесту на рівень та аудиту B2? (XP, картки та інші досягнення залишаться)"
        )
      ) {
        return;
      }
      state = await apiPost("/api/reset-tests", {});
      renderAll();
      showToast("🗑️ Результати тестів видалено", "blue");
    });
  }

  const exportBackupBtn = document.getElementById("exportBackupBtn");
  if (exportBackupBtn) {
    exportBackupBtn.addEventListener("click", () => {
      if (!state) return;
      const aiGen =
        typeof window.exportAiGeneratedContent === "function"
          ? window.exportAiGeneratedContent()
          : {};
      const backupPayload = {
        format: "deutsch-c1-backup-v2",
        exported_at: new Date().toISOString(),
        profile: state.profile || {},
        progress: state.progress || {},
        srs: state.srs || { cards: [] },
        vocab: state.vocab || { words: [] },
        essays: state.essays || { entries: [] },
        ai_generated: aiGen,
      };
      const blob = new Blob([JSON.stringify(backupPayload, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const todayTag = (state.today || new Date().toISOString().slice(0, 10)).replace(/[^0-9-]/g, "");
      a.href = url;
      a.download = `deutsch-c1-backup-${todayTag}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast("💾 Резервну копію прогресу та ШІ-матеріалів збережено!", "green");
    });
  }

  const importBackupBtn = document.getElementById("importBackupBtn");
  const importBackupInput = document.getElementById("importBackupInput");
  if (importBackupBtn && importBackupInput) {
    importBackupBtn.addEventListener("click", () => {
      importBackupInput.value = "";
      importBackupInput.click();
    });
    importBackupInput.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (
          !parsed ||
          typeof parsed.profile !== "object" ||
          !parsed.profile ||
          !parsed.srs ||
          !Array.isArray(parsed.srs.cards) ||
          !parsed.vocab ||
          !Array.isArray(parsed.vocab.words)
        ) {
          showToast("Невірний формат файлу бекапу", "gold");
          return;
        }
        const xpVal = Number(parsed.profile.xp || 0);
        const cardsCount = parsed.srs.cards.length;
        const wordsCount = parsed.vocab.words.length;
        const essaysCount = (parsed.essays && Array.isArray(parsed.essays.entries)) ? parsed.essays.entries.length : 0;
        const aiItemsCount =
          parsed.ai_generated && typeof parsed.ai_generated === "object"
            ? Object.values(parsed.ai_generated).reduce(
                (s, arr) => s + (Array.isArray(arr) ? arr.length : 0),
                0
              )
            : 0;
        const aiLine = aiItemsCount > 0 ? `\n• ШІ-матеріалів: ${aiItemsCount}` : "";
        const ok = window.confirm(
          `Відновити прогрес із файлу «${file.name}»?\n\n• Досвід: ${xpVal} XP\n• Карток: ${cardsCount}\n• Слів у словничку: ${wordsCount}\n• Есеїв: ${essaysCount}${aiLine}\n\nПоточний прогрес буде замінено цими даними.`
        );
        if (!ok) return;
        const nextState = await apiPost("/api/backup/restore", parsed);
        if (nextState && nextState.error) {
          showToast(nextState.error, "gold");
          return;
        }
        state = nextState;
        if (
          parsed.ai_generated &&
          typeof window.importAiGeneratedContent === "function"
        ) {
          window.importAiGeneratedContent(parsed.ai_generated, { merge: false });
        }
        if (typeof window.mergeAiGeneratedContent === "function") {
          window.mergeAiGeneratedContent(state);
        }
        renderAll();
        showToast("📥 Прогрес успішно відновлено з резервної копії!", "green");
      } catch (err) {
        showToast("Не вдалося прочитати JSON-файл бекапу", "gold");
      }
    });
  }

  const resetProgressBtn = document.getElementById("resetProgressBtn");
  if (resetProgressBtn) {
    resetProgressBtn.addEventListener("click", async () => {
      if (
        !window.confirm(
          "Точно скинути ВЕСЬ прогрес? Це обнулить XP, рівень, серії, результати тестів, пройдені навички, читання, аудіювання та збережені есе. Цю дію неможливо скасувати."
        )
      ) {
        return;
      }
      state = await apiPost("/api/reset-progress", {});
      renderAll();
      showToast("🔄 Весь прогрес скинуто до початкового стану", "blue");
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

  if (typeof window.initSrsPanel === "function") {
    window.initSrsPanel();
  }
  if (typeof window.initExamPanel === "function") {
    window.initExamPanel();
  }

  // Habit settings & daily XP goal presets
  document.querySelectorAll("#dailyGoalPresets .goal-preset-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const nextGoal = Number(btn.dataset.goal || 60);
      state = await apiPost("/api/profile/update", { daily_xp_goal: nextGoal });
      const labels = { 30: "Лайт (30 XP)", 60: "Стандарт (60 XP)", 100: "Інтенсив (100 XP)" };
      showToast(`🎯 Денну ціль змінено: ${labels[nextGoal] || `${nextGoal} XP`}`, "blue");
      renderAll();
    });
  });

  document.getElementById("saveHabitBtn").addEventListener("click", async () => {
    const timeVal = document.getElementById("habitTimeInput").value;
    state = await apiPost("/api/profile/update", {
      habit_reminder_time: timeVal,
      habit_reminder_enabled: true,
    });
    showToast(`⏰ Нагадування збережено на ${timeVal}`, "blue");
    renderAll();
  });

  const saveExamDateBtn = document.getElementById("saveExamDateBtn");
  const clearExamDateBtn = document.getElementById("clearExamDateBtn");
  if (saveExamDateBtn) {
    saveExamDateBtn.addEventListener("click", async () => {
      const inp = document.getElementById("examDateInput");
      const val = inp ? inp.value.trim() : "";
      if (!val) {
        showToast("Обери дату іспиту в календарі.", "gold");
        return;
      }
      state = await apiPost("/api/profile/update", { exam_date: val });
      showToast(`📅 Дату іспиту збережено: ${val}`, "green");
      renderAll();
    });
  }
  if (clearExamDateBtn) {
    clearExamDateBtn.addEventListener("click", async () => {
      state = await apiPost("/api/profile/update", { exam_date: "" });
      showToast("Дату іспиту очищено", "blue");
      renderAll();
    });
  }

  const mountJourneySpeechPrefs = () => {
    const slot = document.getElementById("journeySpeechPrefsSlot");
    if (slot && typeof window.renderSpeechPrefsControl === "function") {
      window.renderSpeechPrefsControl(slot);
    }
  };
  mountJourneySpeechPrefs();
  window.addEventListener("c1-voices-updated", mountJourneySpeechPrefs);
  window.addEventListener("c1-speech-prefs-changed", mountJourneySpeechPrefs);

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
  window.openCardAddModal = openCardAddModal;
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
      await autoCompletePillar("capture");
    }
  });

  // Vault add card form + live preview
  document
    .getElementById("newSentence")
    .addEventListener("input", updateLiveClozePreview);
  const newHintUkEl = document.getElementById("newHintUk");
  if (newHintUkEl) {
    newHintUkEl.addEventListener("input", updateLiveClozePreview);
  }

  document
    .getElementById("addCardForm")
    .addEventListener("submit", async (e) => {
      e.preventDefault();
      state = await apiPost("/api/srs/add", {
        module: document.getElementById("newCardModule").value,
        category: document.getElementById("newCategory").value,
        sentence_cloze: document.getElementById("newSentence").value,
        answer: document.getElementById("newAnswer").value,
        hint_uk: document.getElementById("newHintUk")
          ? document.getElementById("newHintUk").value
          : "",
        translation_uk: document.getElementById("newTranslation").value,
        note: document.getElementById("newNote").value,
      });
      e.target.reset();
      updateLiveClozePreview();
      closeCardAddModal();
      renderAll();
      await autoCompletePillar("capture");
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
        hint_uk: document.getElementById("editHintUk")
          ? document.getElementById("editHintUk").value
          : "",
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
    vaultVisibleLimit = 20;
    renderVault();
  });

  document.querySelectorAll("#vaultFilterPills .filter-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      setVaultStatusFilter(pill.dataset.filter);
    });
  });

  const vaultCatSel = document.getElementById("vaultCategorySelect");
  if (vaultCatSel) {
    vaultCatSel.addEventListener("change", (e) => {
      vaultCategory = e.target.value || "all";
      vaultVisibleLimit = 20;
      renderVault();
    });
  }

  const vaultModSel = document.getElementById("vaultModuleSelect");
  if (vaultModSel) {
    vaultModSel.addEventListener("change", (e) => {
      vaultModule = e.target.value || "all";
      vaultVisibleLimit = 20;
      renderVault();
    });
  }

  const vaultSortSel = document.getElementById("vaultSortSelect");
  if (vaultSortSel) {
    vaultSortSel.addEventListener("change", (e) => {
      vaultSort = e.target.value || "newest";
      vaultVisibleLimit = 20;
      renderVault();
    });
  }

  const vaultTrainBtn = document.getElementById("vaultTrainFilteredBtn");
  if (vaultTrainBtn) {
    vaultTrainBtn.addEventListener("click", () => {
      if (
        vaultLastFilteredIds.length > 0 &&
        typeof window.startSrsCustomSession === "function"
      ) {
        window.startSrsCustomSession(
          vaultLastFilteredIds,
          buildVaultSelectionLabel()
        );
      }
    });
  }

  const vaultHideBtn = document.getElementById("vaultHideAnswersBtn");
  if (vaultHideBtn) {
    vaultHideBtn.addEventListener("click", () => {
      vaultHideAnswers = !vaultHideAnswers;
      localStorage.setItem("c1_vault_hide_answers", vaultHideAnswers ? "1" : "0");
      vaultRevealedIds.clear();
      renderVault();
    });
  }

  const vaultViewBtn = document.getElementById("vaultViewModeBtn");
  if (vaultViewBtn) {
    vaultViewBtn.addEventListener("click", () => {
      vaultViewMode = vaultViewMode === "compact" ? "cards" : "compact";
      localStorage.setItem("c1_vault_view_mode", vaultViewMode);
      renderVault();
    });
  }

  initThemeAndPwa();
  initUnifiedModalEscape();
  initThumbZoneModals();
}

function applyTheme(theme) {
  const isDark = theme === "dark";
  if (isDark) {
    document.documentElement.setAttribute("data-theme", "dark");
  } else {
    document.documentElement.removeAttribute("data-theme");
  }
  const meta = document.getElementById("metaThemeColor");
  if (meta) meta.setAttribute("content", isDark ? "#0f172a" : "#2563eb");
  const btn = document.getElementById("themeToggleBtn");
  if (btn) {
    btn.textContent = isDark ? "☀️" : "🌙";
    btn.title = isDark ? "Увімкнути світлу тему" : "Увімкнути темну тему";
  }
}

function initThemeAndPwa() {
  const current =
    document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  applyTheme(current);

  const btn = document.getElementById("themeToggleBtn");
  if (btn) {
    btn.addEventListener("click", () => {
      const next =
        document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      try {
        localStorage.setItem("c1_theme", next);
      } catch {
        // Ignore storage errors
      }
      applyTheme(next);
    });
  }

  if (
    "serviceWorker" in navigator &&
    (window.location.protocol === "https:" ||
      window.location.hostname === "127.0.0.1" ||
      window.location.hostname === "localhost")
  ) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

function initUnifiedModalEscape() {
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const aiDrawer = document.getElementById("aiChatDrawer");
    if (aiDrawer && !aiDrawer.hidden) {
      aiDrawer.hidden = true;
      document.body.classList.remove("ai-chat-open");
      return;
    }
    const openModals = [...document.querySelectorAll(".modal-overlay:not([hidden])")];
    if (!openModals.length) return;
    const topModal = openModals[openModals.length - 1];
    const closeBtn = topModal.querySelector(
      ".modal-close-btn, [id$='CloseBtn'], [data-modal-close]"
    );
    if (closeBtn) {
      closeBtn.click();
    } else {
      topModal.hidden = true;
    }
    if (typeof window.stopGermanSpeech === "function") {
      window.stopGermanSpeech();
    }
  });
}

function enhanceModalForThumbZone(overlay) {
  if (!overlay || overlay.dataset.thumbEnhanced === "1") return;
  const card = overlay.querySelector(".modal-card, .auth-modal-card");
  if (!card) return;
  overlay.dataset.thumbEnhanced = "1";

  const triggerClose = () => {
    const closeBtn = overlay.querySelector(
      ".modal-close-btn, .auth-close-btn, [id$='CloseBtn'], [data-modal-close]"
    );
    if (closeBtn) {
      closeBtn.click();
    } else {
      overlay.hidden = true;
    }
  };

  // Sticky bottom thumb bar for effortless one-handed closing on mobile
  if (!card.querySelector(".modal-thumb-footer")) {
    const footer = document.createElement("div");
    footer.className = "modal-thumb-footer";
    const closeThumbBtn = document.createElement("button");
    closeThumbBtn.type = "button";
    closeThumbBtn.className = "btn secondary modal-thumb-close-btn";
    closeThumbBtn.textContent = "✕ Закрити";
    closeThumbBtn.addEventListener("click", triggerClose);
    footer.appendChild(closeThumbBtn);
    card.appendChild(footer);
  }

  // Swipe-down gesture on mobile bottom-sheet header
  const header = card.querySelector(".modal-header, .auth-modal-head");
  if (header) {
    let startY = 0;
    let deltaY = 0;
    header.addEventListener(
      "touchstart",
      (e) => {
        if (window.innerWidth > 760 || !e.touches || e.touches.length !== 1) return;
        startY = e.touches[0].clientY;
        deltaY = 0;
      },
      { passive: true }
    );
    header.addEventListener(
      "touchmove",
      (e) => {
        if (!startY || !e.touches || e.touches.length !== 1) return;
        deltaY = e.touches[0].clientY - startY;
      },
      { passive: true }
    );
    header.addEventListener(
      "touchend",
      () => {
        if (deltaY > 65) {
          triggerClose();
        }
        startY = 0;
        deltaY = 0;
      },
      { passive: true }
    );
  }
}

function syncModalOpenBodyState() {
  const anyOpen = Boolean(
    document.querySelector(".modal-overlay:not([hidden]), .auth-modal-backdrop:not([hidden])")
  );
  document.body.classList.toggle("modal-is-open", anyOpen);
}

function initThumbZoneModals() {
  document
    .querySelectorAll(".modal-overlay, .auth-modal-backdrop")
    .forEach(enhanceModalForThumbZone);
  syncModalOpenBodyState();

  const observer = new MutationObserver((mutations) => {
    let shouldSync = false;
    for (const m of mutations) {
      if (m.type === "childList") {
        m.addedNodes.forEach((node) => {
          if (!(node instanceof Element)) return;
          if (node.matches(".modal-overlay, .auth-modal-backdrop")) {
            enhanceModalForThumbZone(node);
            shouldSync = true;
          } else {
            node
              .querySelectorAll(".modal-overlay, .auth-modal-backdrop")
              .forEach((el) => {
                enhanceModalForThumbZone(el);
                shouldSync = true;
              });
          }
        });
      } else if (
        m.type === "attributes" &&
        m.attributeName === "hidden" &&
        m.target instanceof Element &&
        m.target.matches(".modal-overlay, .auth-modal-backdrop")
      ) {
        enhanceModalForThumbZone(m.target);
        shouldSync = true;
      }
    }
    if (shouldSync) syncModalOpenBodyState();
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["hidden"],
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
      const pwdInput = document.getElementById("authPasswordInput");
      if (pwdInput) {
        pwdInput.autocomplete = authMode === "signup" ? "new-password" : "current-password";
      }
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
