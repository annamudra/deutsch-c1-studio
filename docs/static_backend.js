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

  function computeLevel(xp, levels) {
    const sorted = [...(levels || [])].sort((a, b) => a.min_xp - b.min_xp);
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
    return { current, next };
  }

  function computeStreak(dailyActivity, todayStr) {
    const active = new Set(
      Object.entries(dailyActivity || {})
        .filter(([, info]) => (info.xp || 0) > 0)
        .map(([d]) => d)
    );
    if (!active.size) return 0;
    const cursor = new Date(`${todayStr}T00:00:00Z`);
    if (!active.has(todayStr)) {
      cursor.setUTCDate(cursor.getUTCDate() - 1);
      if (!active.has(cursor.toISOString().slice(0, 10))) return 0;
    }
    let streak = 0;
    while (active.has(cursor.toISOString().slice(0, 10))) {
      streak += 1;
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    }
    return streak;
  }

  function applyGamification(st, xpGain, opts = {}) {
    const today = todayIso();
    const profile = st.profile;
    const activity = (profile.daily_activity = profile.daily_activity || {});
    const dayEntry = (activity[today] = activity[today] || {
      xp: 0,
      actions: 0,
      pillars: [],
      srs_reviews: 0,
    });
    dayEntry.xp = (dayEntry.xp || 0) + xpGain;
    dayEntry.actions = (dayEntry.actions || 0) + 1;
    dayEntry.srs_reviews = (dayEntry.srs_reviews || 0) + (opts.srsReviewInc || 0);
    if (opts.pillarId) {
      dayEntry.pillars = dayEntry.pillars || [];
      if (!dayEntry.pillars.includes(opts.pillarId)) {
        dayEntry.pillars.push(opts.pillarId);
      }
    }

    profile.xp = (profile.xp || 0) + xpGain;
    profile.streak_days = computeStreak(activity, today);
    st.progress.streak_days = profile.streak_days;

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

    const rules = {
      "total_actions >= 1": totalActions >= 1,
      any_day_goal_met: anyGoalMet,
      full_4_pillars_day: full4Pillars,
      "cards_count >= 4": ((st.srs && st.srs.cards) || []).length >= 4,
      "srs_reviews >= 5": totalReviews >= 5,
      "modules_used >= 2": modulesUsed >= 2,
      "streak >= 3": profile.streak_days >= 3,
      "streak >= 7": profile.streak_days >= 7,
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

    st.level_info = computeLevel(profile.xp, (st.gamification && st.gamification.levels) || []);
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
  }

  let seedCache = null;

  async function loadSeed() {
    if (!seedCache) {
      const res = await fetch("static_data.json");
      seedCache = await res.json();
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
    target.level_info = computeLevel(
      (target.profile && target.profile.xp) || 0,
      (seed.gamification && seed.gamification.levels) || []
    );
    return target;
  }

  function pickUserState(st, seed) {
    return {
      profile: st.profile,
      progress: st.progress || clone(seed.progress),
      srs: st.srs || clone(seed.srs),
      vocab: st.vocab || clone(seed.vocab),
      essays: st.essays || clone(seed.essays || { entries: [] }),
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
    localStorage.setItem(storageKey(), JSON.stringify(merged));
    window.dispatchEvent(new CustomEvent("c1-cloud-merged", { detail: { state: merged } }));
  }

  function saveState(st) {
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
      return saveState(st);
    }

    if (url === "/api/module/switch") {
      st.progress.active_module = String(body.module_id || st.progress.active_module);
      return saveState(st);
    }

    if (url === "/api/srs/review") {
      const card = (st.srs.cards || []).find((c) => c.id === body.card_id);
      if (card) {
        const cur = Math.max(1, Number(card.interval_days || 1));
        const q = body.quality || "good";
        const nextInt =
          q === "again"
            ? 1
            : q === "hard"
            ? Math.max(1, Math.round(cur * 1.2))
            : q === "easy"
            ? Math.max(3, Math.round(cur * 2.5))
            : Math.max(2, Math.round(cur * 1.8));
        card.interval_days = nextInt;
        const d = new Date(`${today}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() + nextInt);
        card.next_review = d.toISOString().slice(0, 10);
        const mistakes = Array.isArray(st.progress.mistake_log)
          ? st.progress.mistake_log.slice()
          : [];
        if (q === "again" || q === "hard") {
          if (!mistakes.includes(card.id)) mistakes.push(card.id);
        } else if (q === "good" || q === "easy") {
          const idx = mistakes.indexOf(card.id);
          if (idx !== -1) mistakes.splice(idx, 1);
        }
        st.progress.mistake_log = mistakes;
      }
      applyGamification(st, (st.gamification.xp_rewards || {}).srs_review || 5, { srsReviewInc: 1 });
      return saveState(st);
    }

    if (url === "/api/srs/undo") {
      const card = (st.srs.cards || []).find((c) => c.id === body.card_id);
      if (card) {
        card.interval_days = Math.max(1, Number(body.prev_interval_days || 1));
        card.next_review = String(body.prev_next_review || today);
        const srsXp = Number((st.gamification.xp_rewards || {}).srs_review || 5);
        const dayEntry = (st.profile.daily_activity || {})[today];
        if (dayEntry) {
          dayEntry.xp = Math.max(0, (dayEntry.xp || 0) - srsXp);
          dayEntry.actions = Math.max(0, (dayEntry.actions || 0) - 1);
          dayEntry.srs_reviews = Math.max(0, (dayEntry.srs_reviews || 0) - 1);
        }
        st.profile.xp = Math.max(0, (st.profile.xp || 0) - srsXp);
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
      applyGamification(st, (st.gamification.xp_rewards || {}).srs_add || 15);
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
        applyGamification(st, addedCount * ((st.gamification.xp_rewards || {}).srs_add || 15));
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
          applyGamification(st, target.xp || 45);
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
      applyGamification(st, xpGain, { pillarId });
      return saveState(st);
    }

    if (url === "/api/level-test/submit") {
      const bank = st.level_test || {};
      const qFilter = Array.isArray(body.question_ids) ? new Set(body.question_ids) : null;
      const questions = (bank.questions || []).filter((q) => !qFilter || qFilter.has(q.id));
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
      const xpEarned = alreadyToday ? 0 : bank.xp_reward || 30;
      if (xpEarned > 0) applyGamification(st, xpEarned);
      saveState(st);
      return { ...st, level_test_result: { ...result, xp_earned: xpEarned } };
    }

    if (url === "/api/b2-audit/submit") {
      const bank = st.b2_audit || {};
      const topics = bank.topics || [];
      const answers = body.answers || {};
      const selected = Array.isArray(body.topic_ids) ? new Set(body.topic_ids) : null;
      const qFilter = Array.isArray(body.question_ids) ? new Set(body.question_ids) : null;
      const prevAudit = st.profile.b2_audit || {};
      const alreadyToday = prevAudit.date === today;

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
      const result = {
        date: today,
        correct: totC,
        total: totQ,
        overall_pct: totQ ? Math.round((totC / totQ) * 100) : 0,
        topics: finalTopics,
        gaps: finalTopics.filter((t) => t.has_gap).map((t) => t.id),
      };
      st.profile.b2_audit = result;
      const xpEarned = alreadyToday ? 0 : bank.xp_reward || 35;
      if (xpEarned > 0) applyGamification(st, xpEarned);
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
        }
      }
      mergeSeedBanks(fresh, seed);
      saveState(fresh);
      return fresh;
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
      applyGamification(st, 10);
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
        xpEarned = (st.reading_texts && st.reading_texts.xp_reward) || 25;
        applyGamification(st, xpEarned);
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
        xpEarned = (st.listening_tasks && st.listening_tasks.xp_reward) || 25;
        applyGamification(st, xpEarned);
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
        xpEarned = (st.sprachbausteine && st.sprachbausteine.xp_reward) || 30;
        applyGamification(st, xpEarned);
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
        xpEarned = (st.exam_reading && st.exam_reading.xp_reward) || 30;
        applyGamification(st, xpEarned);
      }
      saveState(st);
      return { ...st, exam_reading_xp_earned: xpEarned };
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
      applyGamification(st, 25);
      return saveState(st);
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

  window.StaticBackend = {
    handleGet,
    handlePost,
  };
})();
