/* Supabase Auth + per-user cloud sync for Deutsch C1 Studio. */

(function () {
  const SUPABASE_URL = "https://sexkbdtwhfvfohbuglwz.supabase.co";
  const SUPABASE_KEY = "sb_publishable_SuhXl2jhocaUoe7e4oQIBw_zHZNqBxE";

  let client = null;
  let currentUser = null;

  function initClient() {
    if (client) return client;
    if (window.supabase && typeof window.supabase.createClient === "function") {
      client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    }
    return client;
  }

  function extractUserState(st) {
    return {
      profile: st.profile || {},
      progress: st.progress || {},
      srs: st.srs || { cards: [] },
      vocab: st.vocab || { words: [] },
    };
  }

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

  async function loadCloudState() {
    const sb = initClient();
    if (!sb || !currentUser) return null;
    const { data, error } = await sb
      .from("user_progress")
      .select("state_json, updated_at")
      .eq("user_id", currentUser.id)
      .maybeSingle();
    if (error) throw error;
    return data ? data.state_json : null;
  }

  async function saveCloudState(fullState) {
    const sb = initClient();
    if (!sb || !currentUser) return false;
    const payload = {
      user_id: currentUser.id,
      state_json: extractUserState(fullState),
      updated_at: new Date().toISOString(),
    };
    const { error } = await sb
      .from("user_progress")
      .upsert(payload, { onConflict: "user_id" });
    if (error) throw error;
    return true;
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
  };
})();
