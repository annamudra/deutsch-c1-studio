/* Node tests for web/supabase_sync.js: merge rules and conflict-safe saving.
 * Run: node tests/test_sync.js   (also executed from tests/test_studio.py if node exists)
 */
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

/* ---------- Minimal browser + Supabase mocks ---------- */

function makeLocalStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

function makeFakeSupabase(table) {
  // table: Map user_id -> row ; shared between "devices"
  function query() {
    const filters = [];
    let op = "select";
    let payload = null;
    const api = {
      select() { return api; },
      insert(row) { op = "insert"; payload = row; return run(); },
      update(row) { op = "update"; payload = row; return api; },
      eq(col, val) { filters.push((r) => readCol(r, col) === String(val)); return api; },
      is(col, val) { filters.push((r) => (readCol(r, col) ?? null) === val); return api; },
      maybeSingle() { return run(true); },
      then(resolve, reject) { return run().then(resolve, reject); },
    };
    function readCol(row, col) {
      if (col === "user_id") return row.user_id;
      if (col === "state_json->>_rev") {
        const v = row.state_json && row.state_json._rev;
        return v === undefined || v === null ? null : String(v);
      }
      throw new Error("unknown column " + col);
    }
    async function run(single) {
      if (op === "insert") {
        if (table.has(payload.user_id)) return { error: { code: "23505" } };
        table.set(payload.user_id, JSON.parse(JSON.stringify(payload)));
        return { error: null };
      }
      const rows = [...table.values()].filter((r) => filters.every((f) => f(r)));
      if (op === "update") {
        for (const r of rows) Object.assign(r, JSON.parse(JSON.stringify(payload)));
        return { data: rows.map((r) => ({ user_id: r.user_id })), error: null };
      }
      if (single) return { data: rows[0] ? JSON.parse(JSON.stringify(rows[0])) : null, error: null };
      return { data: rows, error: null };
    }
    return api;
  }
  return {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: "u1" } } } }),
    },
    from: () => query(),
  };
}

/** Load supabase_sync.js into a fresh sandbox, simulating one browser/device. */
function makeDevice(sharedTable) {
  const sandbox = {
    localStorage: makeLocalStorage(),
    console,
    supabase: { createClient: () => makeFakeSupabase(sharedTable) },
  };
  sandbox.window = sandbox;
  const code = fs.readFileSync(path.join(__dirname, "..", "web", "supabase_sync.js"), "utf8");
  vm.runInNewContext(code, sandbox);
  return sandbox.window.SupabaseSync;
}

function baseState(extra = {}) {
  return {
    profile: { name: "Test", xp: 100, level: 2, unlocked_achievements: ["first_step"], daily_activity: {} },
    progress: { active_module: "goethe_c1", completed_sessions: [], mistake_log: [] },
    srs: { cards: [{ id: "c1-001", next_review: "2026-12-04", interval_days: 1 }] },
    vocab: { words: [] },
    essays: { entries: [] },
    ...extra,
  };
}

/* ---------- Tests ---------- */

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test("mergeStates keeps progress from both devices", () => {
  const sync = makeDevice(new Map());
  const local = baseState();
  local.profile.xp = 150;
  local.profile.unlocked_achievements = ["first_step", "srs_sprinter"];
  local.profile.daily_activity = { "2026-12-03": { xp: 50 } };
  local.srs.cards = [
    { id: "c1-001", next_review: "2026-12-08", interval_days: 4 },
    { id: "c1-phone", next_review: "2026-12-04", interval_days: 1 },
  ];
  local.essays.entries = [{ id: "essay-a", text: "Mac" }];

  const remote = baseState();
  remote.profile.xp = 120;
  remote.profile.unlocked_achievements = ["first_step", "daily_goal"];
  remote.profile.daily_activity = { "2026-12-03": { xp: 70 }, "2026-12-02": { xp: 20 } };
  remote.srs.cards = [
    { id: "c1-001", next_review: "2026-12-05", interval_days: 2 },
    { id: "c1-laptop", next_review: "2026-12-04", interval_days: 1 },
  ];
  remote.vocab.words = [{ id: "v-x", word: "die Voraussetzung" }];
  remote.essays.entries = [{ id: "essay-b", text: "Phone" }];

  const m = sync.mergeStates(local, remote);
  assert.strictEqual(m.profile.xp, 150);
  assert.deepStrictEqual([...m.profile.unlocked_achievements], ["daily_goal", "first_step", "srs_sprinter"]);
  assert.strictEqual(m.profile.daily_activity["2026-12-03"].xp, 70);
  assert.strictEqual(m.profile.daily_activity["2026-12-02"].xp, 20);
  const ids = [...m.srs.cards.map((c) => c.id)].sort();
  assert.deepStrictEqual(ids, ["c1-001", "c1-laptop", "c1-phone"]);
  assert.strictEqual(m.srs.cards.find((c) => c.id === "c1-001").next_review, "2026-12-08");
  assert.strictEqual(m.vocab.words.length, 1);
  assert.deepStrictEqual([...m.essays.entries.map((e) => e.id)].sort(), ["essay-a", "essay-b"]);
});

test("mergeStates respects deletions (tombstones)", () => {
  const sync = makeDevice(new Map());
  const local = baseState();
  local.srs.cards = [];
  local.srs.deleted_ids = ["c1-001"];
  const remote = baseState();
  const m = sync.mergeStates(local, remote);
  assert.strictEqual(m.srs.cards.length, 0, "Deleted card must not come back");
});

test("stale device cannot silently overwrite newer cloud progress", async () => {
  const table = new Map();
  const mac = makeDevice(table);
  const phone = makeDevice(table);
  await mac.refreshSession();
  await phone.refreshSession();

  // Mac creates the cloud row
  await mac.saveCloudState(baseState());
  // Phone loads it
  const loaded = await phone.loadCloudState();
  phone.rememberRev(loaded.rev);

  // Mac earns XP and a new card
  const macState = baseState();
  macState.profile.xp = 300;
  macState.srs.cards.push({ id: "c1-mac", next_review: "2026-12-04", interval_days: 1 });
  await mac.saveCloudState(macState);

  // Phone (now stale) saves its own change
  const phoneState = JSON.parse(JSON.stringify(loaded.state));
  phoneState.vocab.words.push({ id: "v-phone", word: "die Herausforderung" });
  const result = await phone.saveCloudState(phoneState);

  assert.ok(result.merged, "Phone must detect the conflict and merge");
  const cloud = table.get("u1").state_json;
  assert.strictEqual(cloud.profile.xp, 300, "Mac XP must survive");
  assert.ok(cloud.srs.cards.some((c) => c.id === "c1-mac"), "Mac card must survive");
  assert.ok(cloud.vocab.words.some((w) => w.id === "v-phone"), "Phone word must be saved");
  assert.strictEqual(phone.hasUnsyncedChanges(), false);
});

test("rapid saves are queued and the last state wins without conflicts", async () => {
  const table = new Map();
  const dev = makeDevice(table);
  await dev.refreshSession();
  const saves = [];
  for (let xp = 10; xp <= 50; xp += 10) {
    const st = baseState();
    st.profile.xp = xp;
    saves.push(dev.saveCloudState(st));
  }
  await Promise.all(saves);
  assert.strictEqual(table.get("u1").state_json.profile.xp, 50);
  assert.strictEqual(dev.hasUnsyncedChanges(), false);
});

test("essays are included in cloud state", async () => {
  const table = new Map();
  const dev = makeDevice(table);
  await dev.refreshSession();
  const st = baseState();
  st.essays.entries.push({ id: "essay-1", text: "Hallo" });
  await dev.saveCloudState(st);
  assert.strictEqual(table.get("u1").state_json.essays.entries.length, 1);
});

test("mergeStates respects full_reset_at over stale cloud progress", () => {
  const table = new Map();
  const dev = makeDevice(table);
  const remote = baseState();
  remote.profile.xp = 500;
  remote.essays.entries.push({ id: "e1", text: "Old" });

  const local = baseState();
  local.profile.xp = 0;
  local.profile.full_reset_at = "2026-12-04T18:00:00.000Z";

  const merged = dev.mergeStates(local, remote);
  assert.strictEqual(merged.profile.xp, 0);
  assert.strictEqual(merged.essays.entries.length, 0);
  assert.strictEqual(merged.profile.full_reset_at, "2026-12-04T18:00:00.000Z");
});

test("mergeStates preserves games, quests, exam reading, sprachbausteine, daily pillars & settings", () => {
  const dev = makeDevice(new Map());
  const local = baseState();
  local.profile.xp = 200;
  local.profile.completed_sprachbausteine = ["sb-goethe-1"];
  local.profile.completed_exam_readings = ["er-goethe-1"];
  local.profile.completed_quests = ["q-interview"];
  local.profile.game_stats = { games_played: 4, blitz_best: 12, runner_best: 9 };
  local.profile.streak_shields = 0;
  local.profile.shielded_dates = ["2026-12-06"];
  local.profile.daily_xp_goal = 100;
  local.profile.settings_updated_at = "2026-12-07T10:00:00.000Z";
  local.profile.daily_activity = {
    "2026-12-07": { xp: 40, actions: 3, pillars: ["input"], skills: ["lesen"], srs_reviews: 2 },
  };

  const remote = baseState();
  remote.profile.xp = 250;
  remote.profile.completed_sprachbausteine = ["sb-dtb-1"];
  remote.profile.completed_exam_readings = ["er-dtb-1"];
  remote.profile.completed_quests = ["q-landlord"];
  remote.profile.game_stats = { games_played: 6, blitz_best: 8, snake_best: 7 };
  remote.profile.streak_shields = 1;
  remote.profile.shielded_dates = [];
  remote.profile.daily_xp_goal = 60;
  remote.profile.settings_updated_at = "2026-12-06T08:00:00.000Z";
  remote.profile.daily_activity = {
    "2026-12-07": { xp: 60, actions: 4, pillars: ["srs"], skills: ["srs", "hoeren"], srs_reviews: 5 },
  };

  const merged = dev.mergeStates(local, remote);
  assert.deepStrictEqual([...merged.profile.completed_sprachbausteine], ["sb-dtb-1", "sb-goethe-1"]);
  assert.deepStrictEqual([...merged.profile.completed_exam_readings], ["er-dtb-1", "er-goethe-1"]);
  assert.deepStrictEqual([...merged.profile.completed_quests], ["q-interview", "q-landlord"]);
  assert.strictEqual(merged.profile.game_stats.games_played, 6);
  assert.strictEqual(merged.profile.game_stats.blitz_best, 12);
  assert.strictEqual(merged.profile.game_stats.runner_best, 9);
  assert.strictEqual(merged.profile.game_stats.snake_best, 7);
  assert.strictEqual(merged.profile.streak_shields, 0, "Consumed shield must stay consumed");
  assert.strictEqual(merged.profile.daily_xp_goal, 100, "Newer settings_updated_at must win");
  assert.deepStrictEqual([...merged.profile.daily_activity["2026-12-07"].pillars], ["input", "srs"]);
  assert.deepStrictEqual([...merged.profile.daily_activity["2026-12-07"].skills], ["hoeren", "lesen", "srs"]);
  assert.strictEqual(merged.profile.daily_activity["2026-12-07"].combo_active, true);
});

test("mergeStates preserves completed_speakings, completed_umformung, exam_date & ai_generated content", () => {
  const dev = makeDevice(new Map());
  const local = baseState();
  local.profile.completed_speakings = ["goethe_sprechen_vortrag"];
  local.profile.completed_umformung = ["umf-01", "umf-02"];
  local.profile.exam_date = "2027-04-20";
  local.profile.settings_updated_at = "2026-12-07T23:00:00.000Z";
  local.ai_generated = {
    reading: [{ id: "ai-read-1", title: "KI im Beruf" }],
    umformung: [{ id: "ai-umf-1", answer: "Trotz des Regens" }],
  };

  const remote = baseState();
  remote.profile.completed_speakings = ["dtb_sprechen_praesentation"];
  remote.profile.completed_umformung = ["umf-02", "umf-08"];
  remote.profile.exam_date = "2027-03-01";
  remote.profile.settings_updated_at = "2026-12-07T12:00:00.000Z";
  remote.ai_generated = {
    reading: [{ id: "ai-read-2", title: "Nachhaltigkeit" }],
    quests: [{ id: "ai-quest-1", title: "Meeting" }],
  };

  const merged = dev.mergeStates(local, remote);
  assert.deepStrictEqual(
    [...merged.profile.completed_speakings],
    ["dtb_sprechen_praesentation", "goethe_sprechen_vortrag"]
  );
  assert.deepStrictEqual(
    [...merged.profile.completed_umformung],
    ["umf-01", "umf-02", "umf-08"]
  );
  assert.strictEqual(merged.profile.exam_date, "2027-04-20");
  assert.strictEqual(merged.ai_generated.reading.length, 2);
  assert.strictEqual(merged.ai_generated.umformung.length, 1);
  assert.strictEqual(merged.ai_generated.quests.length, 1);
});

(async () => {
  let failed = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log(`ok   - ${name}`);
    } catch (err) {
      failed += 1;
      console.error(`FAIL - ${name}\n${err.stack}`);
    }
  }
  console.log(`${tests.length - failed}/${tests.length} sync tests passed`);
  process.exit(failed ? 1 : 0);
})();
