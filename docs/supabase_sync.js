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
    };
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
    if (l !== r) return l > r ? local : remote;
    return (local.interval_days || 0) >= (remote.interval_days || 0) ? local : remote;
  }

  function mergeProfile(local, remote) {
    const l = local || {};
    const r = remote || {};
    const localAhead = (l.xp || 0) >= (r.xp || 0);
    const merged = localAhead ? { ...r, ...l } : { ...l, ...r };
    merged.xp = Math.max(l.xp || 0, r.xp || 0);
    merged.level = Math.max(l.level || 1, r.level || 1);
    merged.streak_days = Math.max(l.streak_days || 0, r.streak_days || 0);
    for (const key of ["unlocked_achievements", "completed_skills", "completed_readings", "completed_listenings", "unlocked_gear", "shielded_dates"]) {
      merged[key] = unionSorted(l[key], r[key]);
    }
    const lSkills = l.skill_xp || {};
    const rSkills = r.skill_xp || {};
    const skillKeys = new Set(["srs", "lesen", "hoeren", "schreiben", "sprechen", ...Object.keys(lSkills), ...Object.keys(rSkills)]);
    merged.skill_xp = {};
    for (const sk of skillKeys) {
      merged.skill_xp[sk] = Math.max(Number(lSkills[sk] || 0), Number(rSkills[sk] || 0));
    }
    const days = { ...(r.daily_activity || {}) };
    for (const [date, entry] of Object.entries(l.daily_activity || {})) {
      const other = days[date];
      days[date] = !other || (entry && (entry.xp || 0) >= (other.xp || 0)) ? entry : other;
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
