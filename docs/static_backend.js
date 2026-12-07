/* Static client-side fallback backend for GitHub Pages (no Python server). */

(function () {
  const GUEST_KEY = "deutsch_c1_studio_guest_v1";
  const USER_PREFIX = "deutsch_c1_studio_user_";

  function storageKey() {
    const user = window.SupabaseSync && window.SupabaseSync.getUser();
    return user ? `${USER_PREFIX}${user.id}` : GUEST_KEY;
  }

  function todayIso() {
    return new Date().toISOString().slice(0, 10);
  }

  /** Unique id that never collides across deletions or devices (e.g. "c1-mbx3k2-7f4q"). */
  function uniqueId(prefix) {
    const rand = Math.random().toString(36).slice(2, 6);
    return `${prefix}-${Date.now().toString(36)}-${rand}`;
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  const DEFAULT_SKILL_XP = { srs: 0, lesen: 0, hoeren: 0, schreiben: 0, sprechen: 0 };

  function normalizeProfile(profile) {
    if (!profile) return profile;
    const sx = (profile.skill_xp = profile.skill_xp && typeof profile.skill_xp === "object" ? profile.skill_xp : {});
    for (const [k, v] of Object.entries(DEFAULT_SKILL_XP)) {
      if (sx[k] == null) sx[k] = v;
    }
    if (profile.streak_shields == null) profile.streak_shields = 1;
    if (!Array.isArray(profile.shielded_dates)) profile.shielded_dates = [];
    if (profile.last_shield_streak == null) profile.last_shield_streak = 0;
    if (!Array.isArray(profile.completed_speakings)) profile.completed_speakings = [];
    if (!Array.isArray(profile.completed_umformung)) profile.completed_umformung = [];
    if (profile.exam_date == null) profile.exam_date = "";
    return profile;
  }

  function toRoman(num) {
    const pairs = [
      [10, "X"],
      [9, "IX"],
      [5, "V"],
      [4, "IV"],
      [1, "I"],
    ];
    let n = Math.max(1, num);
    let out = "";
    for (const [val, sym] of pairs) {
      while (n >= val) {
        out += sym;
        n -= val;
      }
    }
    return out;
  }

  function computeSm2Review(card, quality) {
    const cur = Math.max(1, Number((card && card.interval_days) || 1));
    let ef = Number(card && card.ease_factor != null ? card.ease_factor : 2.5);
    if (!Number.isFinite(ef)) ef = 2.5;
    ef = Math.max(1.3, Math.min(3.0, ef));
    const reps = Number(card && card.reps != null ? card.reps : cur <= 1 ? 0 : 1) || 0;
    const lapses = Number(card && card.lapses != null ? card.lapses : 0) || 0;

    let nextEf = ef;
    let nextReps = reps;
    let nextLapses = lapses;
    let nextInterval = cur;

    if (quality === "again") {
      nextEf = Math.max(1.3, Math.round((ef - 0.2) * 100) / 100);
      nextReps = 0;
      nextLapses = lapses + 1;
      nextInterval = 1;
    } else if (quality === "hard") {
      nextEf = Math.max(1.3, Math.round((ef - 0.15) * 100) / 100);
      nextReps = Math.max(1, reps);
      nextInterval = Math.max(1, Math.min(120, Math.round(cur * 1.2)));
    } else if (quality === "easy") {
      nextEf = Math.min(3.0, Math.round((ef + 0.15) * 100) / 100);
      nextReps = reps + 1;
      nextInterval =
        reps === 0 ? 4 : Math.max(4, Math.min(240, Math.round(cur * nextEf * 1.3)));
    } else {
      nextReps = reps + 1;
      if (reps === 0) nextInterval = 2;
      else if (reps === 1) nextInterval = 5;
      else nextInterval = Math.max(3, Math.min(180, Math.round(cur * nextEf)));
    }

    return {
      interval_days: nextInterval,
      ease_factor: nextEf,
      reps: nextReps,
      lapses: nextLapses,
    };
  }

  function accuracyBonusXp(accuracyPct, fullBonus = 25, highBonus = 15) {
    const pct = Number(accuracyPct);
    if (!Number.isFinite(pct)) return 0;
    if (pct >= 100) return fullBonus;
    if (pct >= 80) return highBonus;
    return 0;
  }

  function computeLevel(xp, levels, masteryStepXp = 500) {
    const sorted = [...(levels || [])].sort((a, b) => a.min_xp - b.min_xp);
    const topLvl = sorted[sorted.length - 1] || { level: 10, min_xp: 2700, title_uk: "C1", title_de: "C1" };
    const baseMaxXp = Number(topLvl.min_xp || 2700);
    const step = Math.max(100, Number(masteryStepXp || 500));

    if (xp >= baseMaxXp + step) {
      const tier = Math.floor((xp - baseMaxXp) / step);
      const roman = toRoman(tier);
      const nextRoman = toRoman(tier + 1);
      return {
        current: {
          level: Number(topLvl.level) + tier,
          min_xp: baseMaxXp + tier * step,
          title_uk: `C1+ Майстерність ${roman}`,
          title_de: `C1+ Souveränität ${roman}`,
          milestone: "Поглиблена автоматизація рівня C1+",
          is_mastery: true,
        },
        next: {
          level: Number(topLvl.level) + tier + 1,
          min_xp: baseMaxXp + (tier + 1) * step,
          title_uk: `C1+ Майстерність ${nextRoman}`,
          title_de: `C1+ Souveränität ${nextRoman}`,
        },
      };
    }

    let current = sorted[0] || { level: 1, min_xp: 0, title_uk: "Start", title_de: "Start" };
    let next = null;
    for (const lvl of sorted) {
      if (xp >= lvl.min_xp) {
        current = lvl;
      } else if (!next) {
        next = lvl;
        break;
      }
    }
    if (current.level === topLvl.level && !next) {
      next = {
        level: Number(topLvl.level) + 1,
        min_xp: baseMaxXp + step,
        title_uk: "C1+ Майстерність I",
        title_de: "C1+ Souveränität I",
      };
    }
    return { current, next };
  }

  function computeStreak(dailyActivity, todayStr, profile = null) {
    const active = new Set(
      Object.entries(dailyActivity || {})
        .filter(([, info]) => (info.xp || 0) > 0)
        .map(([d]) => d)
    );
    if (!active.size) return 0;

    const shielded = new Set((profile && profile.shielded_dates) || []);
    const yDate = new Date(`${todayStr}T00:00:00Z`);
    yDate.setUTCDate(yDate.getUTCDate() - 1);
    const yesterdayStr = yDate.toISOString().slice(0, 10);
    const dbDate = new Date(`${todayStr}T00:00:00Z`);
    dbDate.setUTCDate(dbDate.getUTCDate() - 2);
    const dayBeforeStr = dbDate.toISOString().slice(0, 10);

    if (
      profile &&
      !active.has(yesterdayStr) &&
      !shielded.has(yesterdayStr) &&
      (active.has(dayBeforeStr) || shielded.has(dayBeforeStr)) &&
      Number(profile.streak_shields || 0) > 0
    ) {
      profile.streak_shields = Number(profile.streak_shields || 0) - 1;
      shielded.add(yesterdayStr);
      profile.shielded_dates = [...shielded].sort();
    }

    const covered = new Set([...active, ...shielded]);
    const cursor = new Date(`${todayStr}T00:00:00Z`);
    if (!covered.has(todayStr)) {
      cursor.setUTCDate(cursor.getUTCDate() - 1);
      if (!covered.has(cursor.toISOString().slice(0, 10))) return 0;
    }
    let streak = 0;
    while (covered.has(cursor.toISOString().slice(0, 10))) {
      const iso = cursor.toISOString().slice(0, 10);
      if (active.has(iso)) streak += 1;
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    }
    return streak;
  }

  function applyGamification(st, xpGain, opts = {}) {
    const today = todayIso();
    const profile = normalizeProfile(st.profile);
    const activity = (profile.daily_activity = profile.daily_activity || {});
    const dayEntry = (activity[today] = activity[today] || {
      xp: 0,
      actions: 0,
      pillars: [],
      skills: [],
      srs_reviews: 0,
    });
    const daySkills = (dayEntry.skills = dayEntry.skills || []);
    if (opts.skillId && !daySkills.includes(opts.skillId)) {
      daySkills.push(opts.skillId);
    }

    const comboActive = daySkills.length >= 3;
    const finalXp = comboActive && xpGain > 0 ? Math.round(xpGain * 1.25) : xpGain;
    let balanceBonus = 0;
    if (daySkills.length >= 2 && !dayEntry.balance_bonus_given) {
      dayEntry.balance_bonus_given = true;
      balanceBonus = Number(((st.gamification && st.gamification.xp_rewards) || {}).balance_bonus || 10);
    }

    dayEntry.combo_active = comboActive;
    dayEntry.xp = (dayEntry.xp || 0) + finalXp + balanceBonus;
    dayEntry.actions = (dayEntry.actions || 0) + 1;
    dayEntry.srs_reviews = (dayEntry.srs_reviews || 0) + (opts.srsReviewInc || 0);
    if (opts.pillarId) {
      dayEntry.pillars = dayEntry.pillars || [];
      if (!dayEntry.pillars.includes(opts.pillarId)) {
        dayEntry.pillars.push(opts.pillarId);
      }
    }

    if (opts.skillId && profile.skill_xp[opts.skillId] != null && finalXp > 0) {
      profile.skill_xp[opts.skillId] = Number(profile.skill_xp[opts.skillId] || 0) + finalXp;
    }

    profile.xp = (profile.xp || 0) + finalXp + balanceBonus;
    profile.streak_days = computeStreak(activity, today, profile);
    st.progress.streak_days = profile.streak_days;

    let shields = Number(profile.streak_shields || 0);
    const streak = profile.streak_days;
    if (streak > 0 && streak % 5 === 0 && Number(profile.last_shield_streak || 0) !== streak) {
      profile.last_shield_streak = streak;
      if (shields < 2) shields += 1;
    }
    if ((dayEntry.pillars || []).length >= 4 && !dayEntry.shield_awarded) {
      dayEntry.shield_awarded = true;
      if (shields < 2) shields += 1;
    }
    profile.streak_shields = Math.min(2, shields);

    const totalActions = Object.values(activity).reduce((s, d) => s + (d.actions || 0), 0);
    const totalReviews = Object.values(activity).reduce((s, d) => s + (d.srs_reviews || 0), 0);
    const dailyGoal = profile.daily_xp_goal || 60;
    const anyGoalMet = Object.values(activity).some((d) => (d.xp || 0) >= dailyGoal);
    const full4Pillars = Object.values(activity).some((d) => (d.pillars || []).length >= 4);
    const modulesUsed = new Set(
      (st.progress.completed_sessions || [])
        .map((s) => s.module)
        .filter(Boolean)
        .concat([st.progress.active_module])
    ).size;

    const gamesPlayed = Number((profile.game_stats && profile.game_stats.games_played) || 0);
    const questsCompleted = (profile.completed_quests || []).length;
    const examReadingTotal =
      (profile.completed_exam_readings || []).length +
      (profile.completed_sprachbausteine || []).length;
    const listeningsCompleted = (profile.completed_listenings || []).length;
    const essaysCount = ((st.essays && st.essays.entries) || []).length;
    const mockExamPassed = (profile.mock_exam_history || []).filter((m) => m && m.passed).length;

    const rules = {
      "total_actions >= 1": totalActions >= 1,
      any_day_goal_met: anyGoalMet,
      full_4_pillars_day: full4Pillars,
      "cards_count >= 4": ((st.srs && st.srs.cards) || []).length >= 4,
      "srs_reviews >= 5": totalReviews >= 5,
      "modules_used >= 2": modulesUsed >= 2,
      "streak >= 3": profile.streak_days >= 3,
      "streak >= 7": profile.streak_days >= 7,
      "games_played >= 3": gamesPlayed >= 3,
      "quests_completed >= 1": questsCompleted >= 1,
      "exam_reading_total >= 2": examReadingTotal >= 2,
      "listenings_completed >= 2": listeningsCompleted >= 2,
      "essays_count >= 1": essaysCount >= 1,
      "mock_exam_passed >= 1": mockExamPassed >= 1,
    };

    const unlocked = new Set(profile.unlocked_achievements || []);
    for (const ach of (st.gamification && st.gamification.achievements) || []) {
      if (!unlocked.has(ach.id) && rules[ach.rule]) {
        unlocked.add(ach.id);
        const bonus = ach.xp_bonus || 0;
        profile.xp += bonus;
        dayEntry.xp += bonus;
      }
    }
    profile.unlocked_achievements = [...unlocked].sort();

    st.level_info = computeLevel(
      profile.xp,
      (st.gamification && st.gamification.levels) || [],
      (st.gamification && st.gamification.mastery_step_xp) || 500
    );
    profile.level = st.level_info.current.level;

    const completedSkills = new Set(profile.completed_skills || []);
    const gear = new Set(profile.unlocked_gear || ["boots_basic"]);
    for (const g of (st.gamification && st.gamification.avatar_gear) || []) {
      const rule = g.unlock_rule || "";
      if (rule === "always") gear.add(g.id);
      else if (rule.startsWith("achievement:") && unlocked.has(rule.split(":")[1])) gear.add(g.id);
      else if (rule.startsWith("skill:") && completedSkills.has(rule.split(":")[1])) gear.add(g.id);
      else if (rule.startsWith("level:") && profile.level >= Number(rule.split(":")[1])) gear.add(g.id);
    }
    profile.unlocked_gear = [...gear].sort();
    return finalXp;
  }

  let seedCache = null;

  async function loadSeed() {
    if (!seedCache) {
      if (window.__STATIC_SEED__) {
        seedCache = clone(window.__STATIC_SEED__);
      } else {
        const res = await fetch("static_data.json", { cache: "no-store" });
        seedCache = await res.json();
      }
    }
    return seedCache;
  }

  function mergeSeedBanks(target, seed) {
    target.today = todayIso();
    target.is_static_mode = true;
    target.modules = seed.modules;
    target.gamification = seed.gamification;
    target.methodology = seed.methodology;
    target.skill_tree = seed.skill_tree;
    target.level_test = seed.level_test;
    target.b2_audit = seed.b2_audit;
    target.reading_texts = seed.reading_texts;
    target.listening_tasks = seed.listening_tasks;
    target.sprachbausteine = seed.sprachbausteine;
    target.exam_reading = seed.exam_reading;
    target.quests = seed.quests;
    target.mini_games = seed.mini_games;
    target.umformung = seed.umformung;
    if (
      target.srs &&
      Array.isArray(target.srs.cards) &&
      seed.srs &&
      Array.isArray(seed.srs.cards)
    ) {
      const catAlias = {
        "Konnektor C1": "Konnektoren",
        "Konnektoren B2": "Konnektoren",
        "Nomen-Verb": "Nomen-Verb-Verbindung",
        "Grammatik C1": "Grammatik",
        "Grammatik B2": "Grammatik",
        "Rektion B2": "Grammatik",
        "Wortschatz C1": "Wortschatz",
        "Wortschatz B2": "Wortschatz",
        "Beruf C1": "Beruf & E-Mail",
        "Beruf B2": "Beruf & E-Mail",
      };
      const seedHints = new Map(
        seed.srs.cards.map((c) => [c.id, c.hint_uk || ""])
      );
      for (const c of target.srs.cards) {
        if (!c.hint_uk && seedHints.has(c.id)) {
          c.hint_uk = seedHints.get(c.id);
        }
        if (c.category && catAlias[c.category]) {
          c.category = catAlias[c.category];
        }
      }
    }
    normalizeProfile(target.profile);
    target.level_info = computeLevel(
      (target.profile && target.profile.xp) || 0,
      (seed.gamification && seed.gamification.levels) || [],
      (seed.gamification && seed.gamification.mastery_step_xp) || 500
    );
    return target;
  }

  function pickUserState(st, seed) {
    const aiGen =
      st && st.ai_generated && typeof st.ai_generated === "object"
        ? st.ai_generated
        : typeof window.exportAiGeneratedContent === "function"
        ? window.exportAiGeneratedContent()
        : {};
    return {
      profile: st.profile,
      progress: st.progress || clone(seed.progress),
      srs: st.srs || clone(seed.srs),
      vocab: st.vocab || clone(seed.vocab),
      essays: st.essays || clone(seed.essays || { entries: [] }),
      ai_generated: aiGen,
    };
  }

  /**
   * Load the user's state.
   * fromCloud=true (page open / refresh): pull the cloud copy and merge any
   * unsynced local changes. fromCloud=false (every action): use the local cache,
   * so quick actions never race against in-flight cloud saves.
   */
  async function loadState({ fromCloud = false } = {}) {
    const seed = await loadSeed();
    const key = storageKey();
    const user = window.SupabaseSync && window.SupabaseSync.getUser();
    const localRaw = localStorage.getItem(key);

    if (user && (fromCloud || !localRaw)) {
      try {
        await window.SupabaseSync.refreshSession();
        const cloud = await window.SupabaseSync.loadCloudState();
        if (cloud && cloud.state && cloud.state.profile) {
          let userState = pickUserState(cloud.state, seed);
          const needsMerge = localRaw && window.SupabaseSync.hasUnsyncedChanges();
          if (needsMerge) {
            userState = window.SupabaseSync.mergeStates(JSON.parse(localRaw), cloud.state);
          }
          window.SupabaseSync.rememberRev(cloud.rev);
          const merged = mergeSeedBanks(userState, seed);
          if (merged.ai_generated && typeof window.importAiGeneratedContent === "function") {
            window.importAiGeneratedContent(merged.ai_generated, { merge: true });
          }
          localStorage.setItem(key, JSON.stringify(merged));
          if (needsMerge) saveState(merged);
          return merged;
        }
        if (!cloud) {
          window.SupabaseSync.rememberRev(null);
          if (localRaw) {
            // Local progress exists but the cloud is empty → upload it.
            const local = mergeSeedBanks(JSON.parse(localRaw), seed);
            saveState(local);
            return local;
          }
        }
      } catch (err) {
        console.warn("Cloud load failed, using local cache:", err);
      }
    }

    if (!localRaw) {
      const fresh = clone(seed);
      if (user && user.user_metadata && user.user_metadata.display_name) {
        fresh.profile.name = user.user_metadata.display_name;
      } else if (user && user.email) {
        fresh.profile.name = user.email.split("@")[0];
      }
      mergeSeedBanks(fresh, seed);
      localStorage.setItem(key, JSON.stringify(fresh));
      if (user) saveState(fresh);
      return fresh;
    }

    const parsed = JSON.parse(localRaw);
    return mergeSeedBanks(parsed, seed);
  }

  async function applyMergedFromCloud(userState) {
    const seed = await loadSeed();
    const merged = mergeSeedBanks(pickUserState(userState, seed), seed);
    if (merged.ai_generated && typeof window.importAiGeneratedContent === "function") {
      window.importAiGeneratedContent(merged.ai_generated, { merge: true });
    }
    localStorage.setItem(storageKey(), JSON.stringify(merged));
    window.dispatchEvent(new CustomEvent("c1-cloud-merged", { detail: { state: merged } }));
  }

  function saveState(st) {
    if (typeof window.exportAiGeneratedContent === "function") {
      st.ai_generated = window.exportAiGeneratedContent();
    }
    localStorage.setItem(storageKey(), JSON.stringify(st));
    const user = window.SupabaseSync && window.SupabaseSync.getUser();
    if (user) {
      window.SupabaseSync.saveCloudState(st)
        .then((result) => {
          if (result && result.merged) applyMergedFromCloud(result.merged);
          window.dispatchEvent(new CustomEvent("c1-cloud-synced", { detail: { ok: true } }));
        })
        .catch((err) => {
          console.warn("Cloud save failed, changes kept locally:", err);
          window.dispatchEvent(new CustomEvent("c1-cloud-synced", { detail: { ok: false } }));
        });
    }
    return st;
  }

  function rememberDeleted(collection, id) {
    if (!collection) return;
    const ids = new Set(collection.deleted_ids || []);
    ids.add(id);
    collection.deleted_ids = [...ids];
  }

  async function handleGet(url) {
    if (url === "/api/state") {
      return loadState({ fromCloud: true });
    }
    if (url.startsWith("/api/translate")) {
      const q = new URL(url, window.location.href).searchParams.get("q") || "";
      const apiUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=de|uk`;
      try {
        const r = await fetch(apiUrl);
        const data = await r.json();
        const translated = (data && data.responseData && data.responseData.translatedText) || "";
        return { translation: translated };
      } catch {
        return { translation: "" };
      }
    }
    throw new Error(`Unsupported static GET: ${url}`);
  }

  async function handlePost(url, body) {
    const st = await loadState();
    const today = todayIso();

    if (url === "/api/profile/update") {
      if (body.name && String(body.name).trim()) st.profile.name = String(body.name).trim();
      if (body.daily_xp_goal != null) {
        st.profile.daily_xp_goal = Math.max(20, Math.min(300, Number(body.daily_xp_goal)));
      }
      if (body.habit_reminder_time) st.profile.habit_reminder_time = String(body.habit_reminder_time).trim();
      if (body.habit_reminder_enabled !== undefined) {
        st.profile.habit_reminder_enabled = Boolean(body.habit_reminder_enabled);
      }
      if (body.exam_date !== undefined) {
        const rawDate = String(body.exam_date || "").trim();
        if (rawDate === "" || /^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
          st.profile.exam_date = rawDate;
        }
      }
      st.profile.settings_updated_at = new Date().toISOString();
      return saveState(st);
    }

    if (url === "/api/module/switch") {
      st.progress.active_module = String(body.module_id || st.progress.active_module);
      return saveState(st);
    }

    if (url === "/api/srs/review") {
      const card = (st.srs.cards || []).find((c) => c.id === body.card_id);
      let wasMistake = false;
      if (card) {
        const q = body.quality || "good";
        const sm2 = computeSm2Review(card, q);
        card.interval_days = sm2.interval_days;
        card.ease_factor = sm2.ease_factor;
        card.reps = sm2.reps;
        card.lapses = sm2.lapses;
        const d = new Date(`${today}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() + sm2.interval_days);
        card.next_review = d.toISOString().slice(0, 10);
        const mistakes = Array.isArray(st.progress.mistake_log)
          ? st.progress.mistake_log.slice()
          : [];
        wasMistake = mistakes.includes(card.id);
        if (q === "again" || q === "hard") {
          if (!mistakes.includes(card.id)) mistakes.push(card.id);
        } else if (q === "good" || q === "easy") {
          const idx = mistakes.indexOf(card.id);
          if (idx !== -1) mistakes.splice(idx, 1);
        }
        st.progress.mistake_log = mistakes;
      }
      const q = body.quality || "good";
      const rewards = (st.gamification && st.gamification.xp_rewards) || {};
      const baseSrsXp =
        wasMistake && (q === "good" || q === "easy")
          ? Number(rewards.srs_mistake_fix || 8)
          : q === "again"
          ? Number(rewards.srs_review_again || 2)
          : q === "easy"
          ? Number(rewards.srs_review_easy || 7)
          : q === "hard"
          ? Number(rewards.srs_review_hard || 5)
          : Number(rewards.srs_review_good || rewards.srs_review || 5);
      const earnedSrsXp = applyGamification(st, baseSrsXp, { srsReviewInc: 1, skillId: "srs" });
      saveState(st);
      return { ...st, srs_xp_earned: earnedSrsXp };
    }

    if (url === "/api/srs/undo") {
      const card = (st.srs.cards || []).find((c) => c.id === body.card_id);
      if (card) {
        card.interval_days = Math.max(1, Number(body.prev_interval_days || 1));
        card.next_review = String(body.prev_next_review || today);
        if (body.prev_ease_factor != null) card.ease_factor = Number(body.prev_ease_factor);
        if (body.prev_reps != null) card.reps = Number(body.prev_reps);
        if (body.prev_lapses != null) card.lapses = Number(body.prev_lapses);
        const defaultSrsXp = Number((st.gamification.xp_rewards || {}).srs_review || 5);
        const srsXp = Number(body.xp_earned || defaultSrsXp);
        normalizeProfile(st.profile);
        const dayEntry = (st.profile.daily_activity || {})[today];
        if (dayEntry) {
          dayEntry.xp = Math.max(0, (dayEntry.xp || 0) - srsXp);
          dayEntry.actions = Math.max(0, (dayEntry.actions || 0) - 1);
          dayEntry.srs_reviews = Math.max(0, (dayEntry.srs_reviews || 0) - 1);
        }
        st.profile.xp = Math.max(0, (st.profile.xp || 0) - srsXp);
        st.profile.skill_xp.srs = Math.max(0, Number(st.profile.skill_xp.srs || 0) - srsXp);
        st.progress.srs_reviews_total = Math.max(0, (st.progress.srs_reviews_total || 0) - 1);
      }
      return saveState(st);
    }

    if (url === "/api/srs/add") {
      const cards = (st.srs.cards = st.srs.cards || []);
      cards.push({
        id: uniqueId("c1"),
        module: body.module || "shared",
        category: body.category || "Wortschatz",
        sentence_cloze: body.sentence_cloze,
        answer: body.answer,
        hint_uk: body.hint_uk || "",
        translation_uk: body.translation_uk || "",
        note: body.note || "",
        interval_days: 1,
        next_review: today,
      });
      applyGamification(st, (st.gamification.xp_rewards || {}).srs_add || 15, { skillId: "srs" });
      return saveState(st);
    }

    if (url === "/api/srs/import") {
      const items = Array.isArray(body.cards) ? body.cards : [];
      const cards = (st.srs.cards = st.srs.cards || []);
      const existing = new Set(cards.map((c) => (c.sentence_cloze || "").toLowerCase().trim()));
      let addedCount = 0;
      for (const item of items) {
        if (!item || !item.sentence_cloze || !item.answer) continue;
        const key = String(item.sentence_cloze).toLowerCase().trim();
        if (existing.has(key)) continue;
        existing.add(key);
        cards.push({
          id: uniqueId("c1"),
          module: item.module || body.default_module || "shared",
          category: item.category || "Wortschatz",
          sentence_cloze: item.sentence_cloze,
          answer: item.answer,
          hint_uk: item.hint_uk || "",
          translation_uk: item.translation_uk || "",
          note: item.note || "",
          interval_days: 1,
          next_review: today,
        });
        addedCount += 1;
      }
      if (addedCount > 0) {
        applyGamification(st, addedCount * ((st.gamification.xp_rewards || {}).srs_add || 15), { skillId: "srs" });
      }
      saveState(st);
      return { ...st, import_summary: { added_count: addedCount, skipped_duplicates: 0, skipped_invalid: 0 } };
    }

    if (url === "/api/skill/complete") {
      const skillId = String(body.skill_id || "");
      let target = null;
      for (const br of (st.skill_tree && st.skill_tree.branches) || []) {
        for (const n of br.nodes || []) {
          if (n.id === skillId) target = n;
        }
      }
      if (target) {
        st.profile.completed_skills = st.profile.completed_skills || [];
        if (!st.profile.completed_skills.includes(skillId)) {
          st.profile.completed_skills.push(skillId);
          applyGamification(st, target.xp || 45, { skillId: "srs" });
        }
      }
      return saveState(st);
    }

    if (url === "/api/session/complete") {
      const pillarId = String(body.pillar_id || "");
      st.progress.completed_sessions = st.progress.completed_sessions || [];
      st.progress.completed_sessions.push({
        date: today,
        pillar_id: pillarId,
        module: st.progress.active_module,
      });
      const xpGain = (st.gamification.xp_rewards || {})[`pillar_${pillarId}`] || 25;
      const skillMap = { input: "lesen", capture: "srs", srs: "srs", output: "sprechen" };
      applyGamification(st, xpGain, { pillarId, skillId: skillMap[pillarId] });
      return saveState(st);
    }

    if (url === "/api/level-test/submit") {
      const bank = st.level_test || {};
      const sourceQuestions =
        Array.isArray(body.custom_questions) && body.custom_questions.length > 0
          ? body.custom_questions
          : bank.questions || [];
      const qFilter = Array.isArray(body.question_ids) ? new Set(body.question_ids) : null;
      const questions = sourceQuestions.filter((q) => !qFilter || qFilter.has(q.id));
      const answers = body.answers || {};
      let correct = 0;
      let earnedWeight = 0;
      let totalWeight = 0;
      const topicStats = {};

      const details = questions.map((q) => {
        const chosen = answers[q.id];
        const w = Number(q.weight || 1);
        totalWeight += w;
        const topic = q.topic || "Загальне";
        topicStats[topic] = topicStats[topic] || { correct: 0, total: 0 };
        topicStats[topic].total += 1;
        const isCorrect = chosen !== undefined && chosen !== null && Number(chosen) === Number(q.correct_index);
        if (isCorrect) {
          correct += 1;
          earnedWeight += w;
          topicStats[topic].correct += 1;
        }
        return {
          id: q.id,
          is_correct: isCorrect,
          chosen: chosen !== undefined ? Number(chosen) : null,
          correct_index: q.correct_index,
          explanation: q.explanation || q.explanation_uk || "",
        };
      });

      const total = questions.length;
      const scorePct = totalWeight ? Math.round((earnedWeight / totalWeight) * 100) : 0;
      let cefrCode = "B1";
      let cefrLabel = "База B1 (потрібне зміцнення)";
      if (scorePct >= 88) {
        cefrCode = "C1";
        cefrLabel = "Впевнений C1";
      } else if (scorePct >= 72) {
        cefrCode = "B2+";
        cefrLabel = "B2+ (Перехід до C1)";
      } else if (scorePct >= 55) {
        cefrCode = "B2.2";
        cefrLabel = "B2 Beruf (Стійкий B2)";
      } else if (scorePct >= 38) {
        cefrCode = "B2.1";
        cefrLabel = "Початковий B2";
      }

      const topics = Object.entries(topicStats).map(([topic, stat]) => ({
        topic,
        correct: stat.correct,
        total: stat.total,
        pct: stat.total ? Math.round((stat.correct / stat.total) * 100) : 0,
      }));

      const skillTitles = {};
      for (const br of (st.skill_tree && st.skill_tree.branches) || []) {
        for (const n of br.nodes || []) skillTitles[n.id] = n.title;
      }
      const weakSkillMap = {};
      for (const q of questions) {
        const chosen = answers[q.id];
        const isCorrect = chosen !== undefined && chosen !== null && Number(chosen) === Number(q.correct_index);
        if (!isCorrect && q.recommended_skill) {
          weakSkillMap[q.recommended_skill] = (weakSkillMap[q.recommended_skill] || 0) + 1;
        }
      }
      const recommendedSkills = Object.entries(weakSkillMap)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([id, misses]) => ({ id, title: skillTitles[id] || id, misses }));

      const result = {
        date: today,
        correct,
        total,
        score_pct: scorePct,
        cefr_code: cefrCode,
        cefr_label: cefrLabel,
        topics,
        recommended_skills: recommendedSkills,
        details,
      };
      const alreadyToday = (st.profile.last_level_check || {}).date === today;
      st.profile.last_level_check = result;
      st.profile.level_history = (st.profile.level_history || [])
        .concat([{ date: today, cefr_code: cefrCode, score_pct: scorePct }])
        .slice(-10);
      let xpEarned = alreadyToday ? 0 : bank.xp_reward || 30;
      if (xpEarned > 0) {
        xpEarned = applyGamification(st, xpEarned + accuracyBonusXp(scorePct, 20, 15), { skillId: "srs" });
      }
      saveState(st);
      return { ...st, level_test_result: { ...result, xp_earned: xpEarned } };
    }

    if (url === "/api/b2-audit/submit") {
      const bank = st.b2_audit || {};
      const prevAudit = st.profile.b2_audit || {};
      const alreadyToday = prevAudit.date === today;

      let result;
      if (Array.isArray(body.ai_topics)) {
        const finalTopics = body.ai_topics
          .filter((item) => item && Number(item.total) > 0)
          .map((item, idx) => {
            const total = Math.max(0, Number(item.total) || 0);
            const correct = Math.max(0, Math.min(total, Number(item.correct) || 0));
            const pct = total ? Math.round((correct / total) * 100) : 0;
            const id = String(item.id || `ai_topic_${idx + 1}`);
            return {
              id,
              title: String(item.title || id),
              correct,
              total,
              pct,
              has_gap: pct < 100,
            };
          });
        const totC = finalTopics.reduce((s, t) => s + t.correct, 0);
        const totQ = finalTopics.reduce((s, t) => s + t.total, 0);
        result = {
          date: today,
          source: "ai",
          correct: totC,
          total: totQ,
          overall_pct: totQ ? Math.round((totC / totQ) * 100) : 0,
          topics: finalTopics,
          gaps: finalTopics.filter((t) => t.has_gap).map((t) => t.id),
        };
      } else {
        const topics = bank.topics || [];
        const answers = body.answers || {};
        const selected = Array.isArray(body.topic_ids) ? new Set(body.topic_ids) : null;
        const qFilter = Array.isArray(body.question_ids) ? new Set(body.question_ids) : null;

        const evaluated = topics
          .filter((t) => !selected || selected.has(t.id))
          .map((t) => {
            const qs = (t.questions || []).filter((q) => !qFilter || qFilter.has(q.id));
            let c = 0;
            const details = qs.map((q) => {
              const ch = answers[q.id];
              const ok = ch !== undefined && ch !== null && Number(ch) === Number(q.correct_index);
              if (ok) c += 1;
              return {
                id: q.id,
                is_correct: ok,
                chosen: ch !== undefined ? Number(ch) : null,
                correct_index: q.correct_index,
                explanation: q.explanation || q.explanation_uk || "",
              };
            });
            const pct = qs.length ? Math.round((c / qs.length) * 100) : 0;
            return { id: t.id, title: t.title, correct: c, total: qs.length, pct, has_gap: pct < 80, details };
          });

        let finalTopics = evaluated;
        if (selected && Array.isArray(prevAudit.topics)) {
          const merged = Object.fromEntries(prevAudit.topics.map((t) => [t.id, t]));
          for (const t of evaluated) merged[t.id] = t;
          finalTopics = topics.map((t) => merged[t.id]).filter(Boolean);
        }
        const totC = finalTopics.reduce((s, t) => s + t.correct, 0);
        const totQ = finalTopics.reduce((s, t) => s + t.total, 0);
        result = {
          date: today,
          correct: totC,
          total: totQ,
          overall_pct: totQ ? Math.round((totC / totQ) * 100) : 0,
          topics: finalTopics,
          gaps: finalTopics.filter((t) => t.has_gap).map((t) => t.id),
        };
      }
      st.profile.b2_audit = result;
      let xpEarned = alreadyToday ? 0 : bank.xp_reward || 35;
      if (xpEarned > 0) {
        xpEarned = applyGamification(st, xpEarned + accuracyBonusXp(result.overall_pct, 20, 15), { skillId: "srs" });
      }
      saveState(st);
      return { ...st, b2_audit_result: { ...result, xp_earned: xpEarned } };
    }

    if (url === "/api/reset-tests") {
      st.profile.last_level_check = null;
      st.profile.level_history = [];
      st.profile.b2_audit = null;
      st.profile.current_level_cefr = "B2 Beruf";
      st.profile.tests_reset_at = new Date().toISOString();
      saveState(st);
      return st;
    }

    if (url === "/api/reset-progress") {
      const seed = await loadSeed();
      const prevName = st.profile && st.profile.name;
      const fresh = clone(seed);
      if (prevName) fresh.profile.name = prevName;
      fresh.profile.full_reset_at = new Date().toISOString();
      if (fresh.srs && Array.isArray(fresh.srs.cards)) {
        for (const card of fresh.srs.cards) {
          card.interval_days = 1;
          card.next_review = today;
          card.ease_factor = 2.5;
          card.reps = 0;
          card.lapses = 0;
        }
      }
      mergeSeedBanks(fresh, seed);
      saveState(fresh);
      return fresh;
    }

    if (url === "/api/backup/restore") {
      if (
        !body ||
        typeof body.profile !== "object" ||
        !body.profile ||
        typeof body.progress !== "object" ||
        !body.progress ||
        !body.srs ||
        !Array.isArray(body.srs.cards) ||
        !body.vocab ||
        !Array.isArray(body.vocab.words)
      ) {
        return {
          error: "Невірний формат файлу бекапу. Обери експортований JSON із Deutsch C1 Studio.",
        };
      }
      const seed = await loadSeed();
      const restored = clone(seed);
      restored.profile = normalizeProfile(clone(body.profile));
      restored.profile.full_reset_at = new Date().toISOString();
      restored.progress = {
        active_module: "goethe_c1",
        completed_sessions: [],
        mistake_log: [],
        ...clone(body.progress),
      };
      restored.srs = clone(body.srs);
      restored.vocab = clone(body.vocab);
      restored.essays =
        body.essays && Array.isArray(body.essays.entries)
          ? clone(body.essays)
          : { entries: [] };
      if (body.ai_generated && typeof body.ai_generated === "object") {
        restored.ai_generated = clone(body.ai_generated);
        if (typeof window.importAiGeneratedContent === "function") {
          window.importAiGeneratedContent(restored.ai_generated, { merge: false });
        }
      }
      mergeSeedBanks(restored, seed);
      saveState(restored);
      return restored;
    }

    if (url === "/api/vocab/add") {
      const words = (st.vocab = st.vocab || { words: [] }).words;
      words.push({
        id: uniqueId("v"),
        level: String(body.level || "C1").toUpperCase(),
        word: String(body.word || "").trim(),
        translation_uk: String(body.translation_uk || "").trim(),
        example: String(body.example || "").trim(),
        note: String(body.note || "").trim(),
        source: String(body.source || "").trim(),
        status: "learning",
        added_at: today,
      });
      applyGamification(st, 10, { skillId: "srs" });
      return saveState(st);
    }

    if (url === "/api/vocab/toggle") {
      const item = ((st.vocab && st.vocab.words) || []).find((w) => w.id === body.id);
      if (item) item.status = item.status === "mastered" ? "learning" : "mastered";
      return saveState(st);
    }

    if (url === "/api/vocab/update") {
      const words = (st.vocab && st.vocab.words) || [];
      const word = String(body.word || "").trim();
      const translation_uk = String(body.translation_uk || "").trim();
      const level = String(body.level || "C1").toUpperCase() === "B2" ? "B2" : "C1";
      if (!word || !translation_uk) {
        return { error: "Потрібно вказати слово та переклад українською." };
      }
      const normKey = word.toLowerCase().replace(/\s+/g, " ");
      if (
        words.some(
          (w) =>
            w.id !== body.id &&
            String(w.word || "").toLowerCase().replace(/\s+/g, " ") === normKey &&
            String(w.level || "").toUpperCase() === level
        )
      ) {
        return { error: `Слово «${word}» (${level}) вже є у словничку.` };
      }
      const item = words.find((w) => w.id === body.id);
      if (item) {
        item.word = word;
        item.level = level;
        item.translation_uk = translation_uk;
        item.example = String(body.example || "").trim();
        item.note = String(body.note || "").trim();
      }
      return saveState(st);
    }

    if (url === "/api/vocab/delete") {
      if (st.vocab && st.vocab.words) {
        st.vocab.words = st.vocab.words.filter((w) => w.id !== body.id);
        rememberDeleted(st.vocab, body.id);
      }
      return saveState(st);
    }

    if (url === "/api/reading/complete") {
      const textId = String(body.text_id || "");
      st.profile.completed_readings = st.profile.completed_readings || [];
      let xpEarned = 0;
      if (!st.profile.completed_readings.includes(textId)) {
        st.profile.completed_readings.push(textId);
        const baseXp = (st.reading_texts && st.reading_texts.xp_reward) || 25;
        xpEarned = applyGamification(st, baseXp + accuracyBonusXp(body.accuracy_pct, 15, 10), { skillId: "lesen" });
      }
      saveState(st);
      return { ...st, reading_result: { text_id: textId, xp_earned: xpEarned } };
    }

    if (url === "/api/listening/complete") {
      const trackId = String(body.track_id || "");
      st.profile.completed_listenings = st.profile.completed_listenings || [];
      let xpEarned = 0;
      if (!st.profile.completed_listenings.includes(trackId)) {
        st.profile.completed_listenings.push(trackId);
        const baseXp = (st.listening_tasks && st.listening_tasks.xp_reward) || 25;
        xpEarned = applyGamification(st, baseXp + accuracyBonusXp(body.accuracy_pct, 25, 15), { skillId: "hoeren" });
      }
      saveState(st);
      return { ...st, listening_result: { track_id: trackId, xp_earned: xpEarned } };
    }

    if (url === "/api/sprachbausteine/complete") {
      const taskId = String(body.task_id || "");
      st.profile.completed_sprachbausteine = st.profile.completed_sprachbausteine || [];
      let xpEarned = 0;
      if (!st.profile.completed_sprachbausteine.includes(taskId)) {
        st.profile.completed_sprachbausteine.push(taskId);
        const baseXp = (st.sprachbausteine && st.sprachbausteine.xp_reward) || 30;
        xpEarned = applyGamification(st, baseXp + accuracyBonusXp(body.accuracy_pct, 25, 15), { skillId: "lesen" });
      }
      saveState(st);
      return { ...st, sprachbausteine_xp_earned: xpEarned };
    }

    if (url === "/api/exam-reading/complete") {
      const taskId = String(body.task_id || "");
      st.profile.completed_exam_readings = st.profile.completed_exam_readings || [];
      let xpEarned = 0;
      if (!st.profile.completed_exam_readings.includes(taskId)) {
        st.profile.completed_exam_readings.push(taskId);
        const baseXp = (st.exam_reading && st.exam_reading.xp_reward) || 30;
        xpEarned = applyGamification(st, baseXp + accuracyBonusXp(body.accuracy_pct, 25, 15), { skillId: "lesen" });
      }
      saveState(st);
      return { ...st, exam_reading_xp_earned: xpEarned };
    }

    if (url === "/api/quest/complete") {
      const questId = String(body.quest_id || "").trim();
      const trustVal = Math.max(0, Math.min(100, Number(body.final_trust) || 50));
      st.profile.completed_quests = st.profile.completed_quests || [];
      let xpEarned = 0;
      if (questId && !st.profile.completed_quests.includes(questId)) {
        st.profile.completed_quests.push(questId);
        const baseXp = (st.quests && st.quests.xp_reward) || 35;
        const bonus = trustVal >= 80 ? 20 : trustVal >= 50 ? 10 : 0;
        xpEarned = applyGamification(st, baseXp + bonus, { skillId: "sprechen" });
      }
      saveState(st);
      return { ...st, quest_xp_earned: xpEarned };
    }

    if (url === "/api/game/complete") {
      const gameType = String(body.game_type || "").trim();
      const score = Math.max(0, Number(body.score) || 0);
      const maxScore = Math.max(1, Number(body.max_score) || 1);
      st.profile.game_stats = st.profile.game_stats || { games_played: 0, blitz_best: 0 };
      st.profile.game_stats.games_played = (Number(st.profile.game_stats.games_played) || 0) + 1;
      let rawXp = 0;
      let skillId = "srs";
      if (gameType === "blitz") {
        st.profile.game_stats.blitz_best = Math.max(Number(st.profile.game_stats.blitz_best) || 0, score);
        rawXp = score > 0 ? Math.min(40, Math.max(5, Math.round(score * 1.5))) : 0;
        skillId = "srs";
      } else if (gameType === "runner" || gameType === "snake") {
        const key = `${gameType}_best`;
        st.profile.game_stats[key] = Math.max(Number(st.profile.game_stats[key]) || 0, score);
        rawXp = score > 0 ? Math.min(45, Math.max(5, Math.round(score * 3))) : 0;
        skillId = "srs";
      } else {
        const ratio = Math.min(1, score / maxScore);
        rawXp = score > 0 ? Math.min(45, Math.max(8, Math.round(10 + ratio * 30))) : 5;
        skillId = gameType === "style_upgrade" ? "schreiben" : "srs";
      }
      const xpEarned = rawXp > 0 ? applyGamification(st, rawXp, { skillId }) : 0;
      saveState(st);
      return { ...st, game_xp_earned: xpEarned };
    }

    if (url === "/api/mock-exam/complete") {
      const moduleId = String(body.module || "goethe_c1").trim() || "goethe_c1";
      const rawSec = body.sections && typeof body.sections === "object" ? body.sections : {};
      const clampPct = (k) => Math.max(0, Math.min(100, Math.round(Number(rawSec[k]) || 0)));
      const sections = {
        lesen: clampPct("lesen"),
        sprachbausteine: clampPct("sprachbausteine"),
        hoeren: clampPct("hoeren"),
        schreiben: clampPct("schreiben"),
      };
      const totalPct = Math.round(
        (sections.lesen + sections.sprachbausteine + sections.hoeren + sections.schreiben) / 4
      );
      const passed = totalPct >= 60;
      normalizeProfile(st.profile);
      const history = Array.isArray(st.profile.mock_exam_history)
        ? st.profile.mock_exam_history.slice()
        : [];
      const entry = { date: today, module: moduleId, sections, total_pct: totalPct, passed };
      history.push(entry);
      st.profile.mock_exam_history = history.slice(-20);
      st.profile.skill_xp.lesen = Number(st.profile.skill_xp.lesen || 0) + 20;
      st.profile.skill_xp.hoeren = Number(st.profile.skill_xp.hoeren || 0) + 20;
      const rawXp = 60 + (passed ? 25 : 0) + (totalPct >= 80 ? 20 : 0);
      const xpEarned = applyGamification(st, rawXp, { skillId: "schreiben" });
      saveState(st);
      return { ...st, mock_exam_result: { ...entry, xp_earned: xpEarned } };
    }

    if (url === "/api/speaking/complete") {
      const taskId = String(body.task_id || "").trim();
      normalizeProfile(st.profile);
      let xpEarned = 0;
      if (taskId && !st.profile.completed_speakings.includes(taskId)) {
        st.profile.completed_speakings.push(taskId);
        let bonus = accuracyBonusXp(body.ai_score_pct, 20, 12);
        if (bonus === 0) {
          const wc = Number(body.word_count || 0);
          const rm = Number(body.used_redemittel_count || 0);
          if (wc >= 60 || rm >= 2) bonus = 10;
        }
        xpEarned = applyGamification(st, 30 + bonus, { skillId: "sprechen" });
      }
      saveState(st);
      return { ...st, speaking_xp_earned: xpEarned };
    }

    if (url === "/api/umformung/complete") {
      normalizeProfile(st.profile);
      const rawIds = Array.isArray(body.item_ids)
        ? body.item_ids.map((x) => String(x || "").trim()).filter(Boolean)
        : body.item_id
        ? [String(body.item_id).trim()]
        : [];
      const newlyAdded = [];
      for (const iid of rawIds) {
        if (!st.profile.completed_umformung.includes(iid)) {
          st.profile.completed_umformung.push(iid);
          newlyAdded.push(iid);
        }
      }
      let xpEarned = 0;
      if (newlyAdded.length > 0) {
        const xpPer = (st.umformung && st.umformung.xp_per_item) || 12;
        xpEarned = applyGamification(st, Math.min(72, newlyAdded.length * xpPer), {
          skillId: "schreiben",
        });
      }
      saveState(st);
      return { ...st, umformung_xp_earned: xpEarned };
    }

    if (url === "/api/srs/update") {
      const card = ((st.srs && st.srs.cards) || []).find((c) => c.id === body.id);
      if (card) {
        card.module = String(body.module || card.module || "shared").trim() || "shared";
        card.category = String(body.category || card.category || "Wortschatz").trim() || "Wortschatz";
        card.sentence_cloze = String(body.sentence_cloze || card.sentence_cloze).trim();
        card.answer = String(body.answer || card.answer).trim();
        card.hint_uk = String(body.hint_uk || "").trim();
        card.translation_uk = String(body.translation_uk || "").trim();
        card.note = String(body.note || "").trim();
      }
      return saveState(st);
    }

    if (url === "/api/srs/delete") {
      if (st.srs && st.srs.cards) {
        st.srs.cards = st.srs.cards.filter((c) => c.id !== body.id);
        rememberDeleted(st.srs, body.id);
      }
      return saveState(st);
    }

    if (url === "/api/srs/status") {
      const card = ((st.srs && st.srs.cards) || []).find((c) => c.id === body.id);
      if (card) {
        const today = todayIso();
        if (body.action === "due_today") {
          card.interval_days = 1;
          card.next_review = today;
        } else if (body.action === "master") {
          card.interval_days = 14;
          const d = new Date(`${today}T00:00:00Z`);
          d.setUTCDate(d.getUTCDate() + 14);
          card.next_review = d.toISOString().slice(0, 10);
          if (st.progress && Array.isArray(st.progress.mistake_log)) {
            st.progress.mistake_log = st.progress.mistake_log.filter((id) => id !== body.id);
          }
        }
      }
      return saveState(st);
    }

    if (url === "/api/essays/add") {
      const entries = (st.essays = st.essays || { entries: [] }).entries;
      const rawScores = body.scores || {};
      const clamp = (k) => Math.max(1, Math.min(5, Number(rawScores[k]) || 3));
      const scores = {
        task_fulfillment: clamp("task_fulfillment"),
        coherence: clamp("coherence"),
        lexis_register: clamp("lexis_register"),
        grammar_accuracy: clamp("grammar_accuracy"),
      };
      const totalScore =
        scores.task_fulfillment + scores.coherence + scores.lexis_register + scores.grammar_accuracy;
      const text = String(body.text || "").trim();
      entries.push({
        id: uniqueId("essay"),
        date: today,
        module: String(body.module || "goethe_c1").trim() || "goethe_c1",
        topic_title: String(body.topic_title || "").trim(),
        text,
        word_count: text ? text.split(/\s+/).length : 0,
        scores,
        total_score: totalScore,
        max_score: 20,
        feedback: String(body.feedback || "").trim(),
      });
      const essayXp = applyGamification(st, 15 + totalScore, { skillId: "schreiben" });
      saveState(st);
      return { ...st, essay_xp_earned: essayXp };
    }

    if (url === "/api/essays/delete") {
      if (st.essays && st.essays.entries) {
        st.essays.entries = st.essays.entries.filter((e) => e.id !== body.id);
        rememberDeleted(st.essays, body.id);
      }
      return saveState(st);
    }

    return st;
  }

  if (typeof window.addEventListener === "function") {
    window.addEventListener("c1-ai-content-updated", () => {
      const key = storageKey();
      const raw = localStorage.getItem(key);
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        saveState(parsed);
      } catch {
        // ignore
      }
    });
  }

  window.StaticBackend = {
    handleGet,
    handlePost,
  };
})();
