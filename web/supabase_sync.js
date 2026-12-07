/* Supabase Auth + per-user cloud sync for Deutsch C1 Studio.
 *
 * Sync safety (TASK-016):
 *  - Every cloud save carries a revision number (state_json._rev). A save only
 *    succeeds if the cloud still holds the revision this device last saw, so a
 *    stale tab or another device can never silently overwrite newer progress.
 *  - On conflict the two states are merged (union of cards, words, essays,
 *    achievements; max XP; per-day best activity) and saved again.
 *  - Saves are queued one at a time, so fast actions (e.g. SRS reviews) never
 *    race each other.
 *  - Unsynced local changes (offline) are remembered and merged on next load.
 */

(function () {
  const SUPABASE_URL = "https://sexkbdtwhfvfohbuglwz.supabase.co";
  const SUPABASE_KEY = "sb_publishable_SuhXl2jhocaUoe7e4oQIBw_zHZNqBxE";
  const TABLE = "user_progress";
  const REV_PREFIX = "deutsch_c1_cloud_rev_";
  const DIRTY_PREFIX = "deutsch_c1_cloud_dirty_";
  const MAX_CONFLICT_RETRIES = 3;

  let client = null;
  let currentUser = null;

  function initClient() {
    if (client) return client;
    if (window.supabase && typeof window.supabase.createClient === "function") {
      client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    }
    return client;
  }

  /* ---------- Local sync bookkeeping ---------- */

  function getKnownRev() {
    if (!currentUser) return null;
    const raw = localStorage.getItem(REV_PREFIX + currentUser.id);
    return raw === null ? null : Number(raw);
  }

  function setKnownRev(rev) {
    if (!currentUser) return;
    if (rev === null || rev === undefined) {
      localStorage.removeItem(REV_PREFIX + currentUser.id);
    } else {
      localStorage.setItem(REV_PREFIX + currentUser.id, String(rev));
    }
  }

  function hasUnsyncedChanges() {
    return Boolean(currentUser) && localStorage.getItem(DIRTY_PREFIX + currentUser.id) === "1";
  }

  function setDirty(flag) {
    if (!currentUser) return;
    if (flag) localStorage.setItem(DIRTY_PREFIX + currentUser.id, "1");
    else localStorage.removeItem(DIRTY_PREFIX + currentUser.id);
  }

  /* ---------- State shape & merge ---------- */

  function extractUserState(st) {
    return {
      profile: st.profile || {},
      progress: st.progress || {},
      srs: st.srs || { cards: [] },
      vocab: st.vocab || { words: [] },
      essays: st.essays || { entries: [] },
      ai_generated:
        st && st.ai_generated && typeof st.ai_generated === "object"
          ? st.ai_generated
          : {},
    };
  }

  function mergeAiGenerated(localAi, remoteAi) {
    const l = localAi && typeof localAi === "object" ? localAi : {};
    const r = remoteAi && typeof remoteAi === "object" ? remoteAi : {};
    const keys = new Set([...Object.keys(r), ...Object.keys(l)]);
    const out = {};
    for (const k of keys) {
      const lList = Array.isArray(l[k]) ? l[k] : [];
      const rList = Array.isArray(r[k]) ? r[k] : [];
      const byId = new Map();
      for (const item of rList) {
        if (item && item.id) byId.set(item.id, item);
      }
      for (const item of lList) {
        if (item && item.id) byId.set(item.id, item);
      }
      const combined = [...byId.values()].slice(0, 12);
      if (combined.length > 0) out[k] = combined;
    }
    return out;
  }

  function unionSorted(a, b) {
    return [...new Set([...(a || []), ...(b || [])])].sort();
  }

  function unionByJson(a, b) {
    const seen = new Set();
    const out = [];
    for (const item of [...(b || []), ...(a || [])]) {
      const key = JSON.stringify(item);
      if (!seen.has(key)) {
        seen.add(key);
        out.push(item);
      }
    }
    return out;
  }

  /** Merge two id-keyed lists; `pick(local, remote)` resolves duplicates. */
  function mergeById(localList, remoteList, deletedIds, pick) {
    const deleted = new Set(deletedIds || []);
    const byId = new Map();
    for (const item of remoteList || []) {
      if (item && item.id !== undefined) byId.set(item.id, item);
    }
    for (const item of localList || []) {
      if (!item || item.id === undefined) continue;
      const existing = byId.get(item.id);
      byId.set(item.id, existing ? pick(item, existing) : item);
    }
    return [...byId.values()].filter((item) => !deleted.has(item.id));
  }

  function pickMoreReviewedCard(local, remote) {
    const l = String(local.next_review || "");
    const r = String(remote.next_review || "");
    let winner;
    if (l !== r) {
      winner = l > r ? { ...local } : { ...remote };
    } else if ((local.reps || 0) !== (remote.reps || 0)) {
      winner = (local.reps || 0) >= (remote.reps || 0) ? { ...local } : { ...remote };
    } else {
      winner = (local.interval_days || 0) >= (remote.interval_days || 0) ? { ...local } : { ...remote };
    }
    const maxLapses = Math.max(Number(local.lapses || 0), Number(remote.lapses || 0));
    if (maxLapses > 0) winner.lapses = maxLapses;
    return winner;
  }

  function mergeGameStats(localStats, remoteStats) {
    const l = (localStats && typeof localStats === "object") ? localStats : {};
    const r = (remoteStats && typeof remoteStats === "object") ? remoteStats : {};
    const keys = new Set(["games_played", "blitz_best", ...Object.keys(l), ...Object.keys(r)]);
    const merged = {};
    for (const k of keys) {
      merged[k] = Math.max(Number(l[k] || 0), Number(r[k] || 0));
    }
    return merged;
  }

  function mergeDayEntry(localEntry, remoteEntry) {
    if (!localEntry) return remoteEntry;
    if (!remoteEntry) return localEntry;
    const pillars = unionSorted(localEntry.pillars, remoteEntry.pillars);
    const skills = unionSorted(localEntry.skills, remoteEntry.skills);
    return {
      ...remoteEntry,
      ...localEntry,
      xp: Math.max(Number(localEntry.xp || 0), Number(remoteEntry.xp || 0)),
      actions: Math.max(Number(localEntry.actions || 0), Number(remoteEntry.actions || 0)),
      srs_reviews: Math.max(Number(localEntry.srs_reviews || 0), Number(remoteEntry.srs_reviews || 0)),
      pillars,
      skills,
      combo_active: Boolean(localEntry.combo_active || remoteEntry.combo_active || skills.length >= 3),
      balance_bonus_given: Boolean(localEntry.balance_bonus_given || remoteEntry.balance_bonus_given),
      shield_awarded: Boolean(localEntry.shield_awarded || remoteEntry.shield_awarded),
    };
  }

  function mergeProfile(local, remote) {
    const l = local || {};
    const r = remote || {};
    const localAhead = (l.xp || 0) >= (r.xp || 0);
    const merged = localAhead ? { ...r, ...l } : { ...l, ...r };
    merged.xp = Math.max(l.xp || 0, r.xp || 0);
    merged.level = Math.max(l.level || 1, r.level || 1);
    merged.streak_days = Math.max(l.streak_days || 0, r.streak_days || 0);
    merged.last_shield_streak = Math.max(Number(l.last_shield_streak || 0), Number(r.last_shield_streak || 0));
    for (const key of [
      "unlocked_achievements",
      "completed_skills",
      "completed_readings",
      "completed_listenings",
      "completed_sprachbausteine",
      "completed_exam_readings",
      "completed_quests",
      "completed_speakings",
      "completed_umformung",
      "unlocked_gear",
      "shielded_dates",
    ]) {
      merged[key] = unionSorted(l[key], r[key]);
    }
    const lShieldUsed = (l.shielded_dates || []).length;
    const rShieldUsed = (r.shielded_dates || []).length;
    if (lShieldUsed !== rShieldUsed) {
      const shieldSrc = lShieldUsed > rShieldUsed ? l : r;
      merged.streak_shields = Math.max(0, Math.min(2, Number(shieldSrc.streak_shields ?? 1)));
    } else {
      const shieldSrc = localAhead ? l : r;
      merged.streak_shields = Math.max(0, Math.min(2, Number(shieldSrc.streak_shields ?? 1)));
    }
    if (l.game_stats || r.game_stats) {
      merged.game_stats = mergeGameStats(l.game_stats, r.game_stats);
    }
    if (l.mock_exam_history || r.mock_exam_history) {
      merged.mock_exam_history = unionByJson(l.mock_exam_history, r.mock_exam_history).slice(-20);
    }
    const lSetAt = String(l.settings_updated_at || "");
    const rSetAt = String(r.settings_updated_at || "");
    if (lSetAt !== rSetAt) {
      const sWin = lSetAt > rSetAt ? l : r;
      merged.settings_updated_at = sWin.settings_updated_at;
      if (sWin.name) merged.name = sWin.name;
      if (sWin.daily_xp_goal != null) merged.daily_xp_goal = sWin.daily_xp_goal;
      if (sWin.habit_reminder_time) merged.habit_reminder_time = sWin.habit_reminder_time;
      if (sWin.habit_reminder_enabled !== undefined) merged.habit_reminder_enabled = sWin.habit_reminder_enabled;
      if (sWin.exam_date !== undefined) merged.exam_date = sWin.exam_date;
    }
    const lSkills = l.skill_xp || {};
    const rSkills = r.skill_xp || {};
    const skillKeys = new Set(["srs", "lesen", "hoeren", "schreiben", "sprechen", ...Object.keys(lSkills), ...Object.keys(rSkills)]);
    merged.skill_xp = {};
    for (const sk of skillKeys) {
      merged.skill_xp[sk] = Math.max(Number(lSkills[sk] || 0), Number(rSkills[sk] || 0));
    }
    const days = {};
    const allDates = new Set([...Object.keys(r.daily_activity || {}), ...Object.keys(l.daily_activity || {})]);
    for (const date of allDates) {
      days[date] = mergeDayEntry((l.daily_activity || {})[date], (r.daily_activity || {})[date]);
    }
    merged.daily_activity = days;
    const lReset = String(l.tests_reset_at || "");
    const rReset = String(r.tests_reset_at || "");
    if (lReset !== rReset) {
      const winner = lReset > rReset ? l : r;
      merged.tests_reset_at = winner.tests_reset_at;
      merged.last_level_check = winner.last_level_check ?? null;
      merged.level_history = Array.isArray(winner.level_history) ? [...winner.level_history] : [];
      merged.b2_audit = winner.b2_audit ?? null;
      if (winner.current_level_cefr) {
        merged.current_level_cefr = winner.current_level_cefr;
      }
    } else {
      merged.level_history = unionByJson(l.level_history, r.level_history);
    }
    return merged;
  }

  /** Merge local (this device) with remote (cloud) user state without losing progress. */
  function mergeStates(localFull, remoteFull) {
    const local = extractUserState(localFull || {});
    const remote = extractUserState(remoteFull || {});

    const lFullReset = String(local.profile.full_reset_at || "");
    const rFullReset = String(remote.profile.full_reset_at || "");
    if (lFullReset !== rFullReset) {
      const winner = lFullReset > rFullReset ? local : remote;
      return {
        profile: { ...winner.profile },
        progress: { ...winner.progress },
        srs: { ...winner.srs },
        vocab: { ...winner.vocab },
        essays: { ...winner.essays },
        ai_generated: { ...(winner.ai_generated || {}) },
      };
    }

    const deletedCards = unionSorted(local.srs.deleted_ids, remote.srs.deleted_ids);
    const deletedWords = unionSorted(local.vocab.deleted_ids, remote.vocab.deleted_ids);
    const deletedEssays = unionSorted(local.essays.deleted_ids, remote.essays.deleted_ids);

    return {
      profile: mergeProfile(local.profile, remote.profile),
      progress: {
        ...remote.progress,
        ...local.progress,
        completed_sessions: unionByJson(local.progress.completed_sessions, remote.progress.completed_sessions),
        mistake_log: unionByJson(local.progress.mistake_log, remote.progress.mistake_log),
      },
      srs: {
        ...remote.srs,
        ...local.srs,
        cards: mergeById(local.srs.cards, remote.srs.cards, deletedCards, pickMoreReviewedCard),
        deleted_ids: deletedCards,
      },
      vocab: {
        ...remote.vocab,
        ...local.vocab,
        words: mergeById(local.vocab.words, remote.vocab.words, deletedWords, (l) => l),
        deleted_ids: deletedWords,
      },
      essays: {
        ...remote.essays,
        ...local.essays,
        entries: mergeById(local.essays.entries, remote.essays.entries, deletedEssays, (l) => l),
        deleted_ids: deletedEssays,
      },
      ai_generated: mergeAiGenerated(local.ai_generated, remote.ai_generated),
    };
  }

  /* ---------- Auth ---------- */

  async function refreshSession() {
    const sb = initClient();
    if (!sb) return null;
    try {
      const { data } = await sb.auth.getSession();
      currentUser = (data && data.session && data.session.user) || null;
      return currentUser;
    } catch {
      return null;
    }
  }

  async function signUp(email, password, displayName) {
    const sb = initClient();
    if (!sb) throw new Error("Не вдалося підключитися до Supabase.");
    const { data, error } = await sb.auth.signUp({
      email,
      password,
      options: {
        data: { display_name: displayName || "" },
        emailRedirectTo: `${window.location.origin}${window.location.pathname}`,
      },
    });
    if (error) throw error;
    currentUser = data.user || (data.session && data.session.user) || null;
    return data;
  }

  async function signIn(email, password) {
    const sb = initClient();
    if (!sb) throw new Error("Не вдалося підключитися до Supabase.");
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    currentUser = data.user || null;
    return data;
  }

  async function signOut() {
    const sb = initClient();
    if (!sb) return;
    await sb.auth.signOut();
    currentUser = null;
  }

  /* ---------- Cloud read / write ---------- */

  /** Returns { state, rev } or null when the user has no cloud row yet. */
  async function loadCloudState() {
    const sb = initClient();
    if (!sb || !currentUser) return null;
    const { data, error } = await sb
      .from(TABLE)
      .select("state_json, updated_at")
      .eq("user_id", currentUser.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const state = data.state_json || {};
    return { state, rev: Number(state._rev || 0) };
  }

  /** Try one conditional write. Resolves true on success, false on revision conflict. */
  async function tryWrite(userState, knownRev) {
    const sb = initClient();
    const nextRev = (knownRev || 0) + 1;
    const row = {
      state_json: { ...userState, _rev: nextRev },
      updated_at: new Date().toISOString(),
    };

    if (knownRev === null) {
      const { error } = await sb.from(TABLE).insert({ user_id: currentUser.id, ...row });
      if (!error) {
        setKnownRev(nextRev);
        return true;
      }
      if (error.code === "23505") return false; // row already exists → conflict
      throw error;
    }

    let query = sb.from(TABLE).update(row).eq("user_id", currentUser.id);
    query = knownRev === 0
      ? query.is("state_json->>_rev", null) // legacy row saved before revisions existed
      : query.eq("state_json->>_rev", String(knownRev));
    const { data, error } = await query.select("user_id");
    if (error) throw error;
    if (data && data.length) {
      setKnownRev(nextRev);
      return true;
    }
    return false;
  }

  /** Push one state, resolving conflicts by merging. Returns merged state or null. */
  async function pushWithConflictCheck(fullState) {
    let userState = extractUserState(fullState);
    let merged = null;
    for (let attempt = 0; attempt <= MAX_CONFLICT_RETRIES; attempt += 1) {
      if (await tryWrite(userState, getKnownRev())) return merged;
      const remote = await loadCloudState();
      if (!remote) {
        setKnownRev(null);
        continue;
      }
      userState = mergeStates(userState, remote.state);
      merged = userState;
      setKnownRev(remote.rev);
    }
    throw new Error("Не вдалося узгодити прогрес із хмарою. Спробуйте ще раз.");
  }

  let pendingState = null;
  let running = null;

  /**
   * Queue a cloud save. Resolves to { ok: true, merged } where `merged` is the
   * combined state if progress from another device was merged in (else null).
   */
  function saveCloudState(fullState) {
    if (!initClient() || !currentUser) return Promise.resolve({ ok: false, merged: null });
    setDirty(true);
    pendingState = fullState;
    if (!running) {
      running = (async () => {
        let lastMerged = null;
        try {
          while (pendingState) {
            let next = pendingState;
            pendingState = null;
            if (lastMerged) next = mergeStates(next, lastMerged);
            const merged = await pushWithConflictCheck(next);
            if (merged) lastMerged = merged;
          }
          setDirty(false);
          return { ok: true, merged: lastMerged };
        } finally {
          running = null;
        }
      })();
    }
    return running;
  }

  window.SupabaseSync = {
    isAvailable: () => Boolean(initClient()),
    getUser: () => currentUser,
    refreshSession,
    signUp,
    signIn,
    signOut,
    loadCloudState,
    saveCloudState,
    mergeStates,
    hasUnsyncedChanges,
    rememberRev: setKnownRev,
  };
})();
