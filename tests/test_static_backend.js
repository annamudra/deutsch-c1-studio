/* Node parity tests for web/static_backend.js against the server API contract.
 * Run: node tests/test_static_backend.js (also executed via tests/test_studio.py)
 */
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");

function makeLocalStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

function loadJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
}

function buildTestSeed() {
  return {
    today: new Date().toISOString().slice(0, 10),
    profile: loadJson("core/defaults/profile.json"),
    progress: loadJson("core/defaults/progress.json"),
    essays: loadJson("core/defaults/essays.json"),
    gamification: loadJson("core/gamification.json"),
    methodology: loadJson("core/methodology.json"),
    skill_tree: loadJson("core/skill_tree.json"),
    level_test: loadJson("core/level_test.json"),
    b2_audit: loadJson("core/b2_audit.json"),
    reading_texts: loadJson("core/reading_texts.json"),
    listening_tasks: loadJson("core/listening_tasks.json"),
    sprachbausteine: loadJson("core/sprachbausteine.json"),
    exam_reading: loadJson("core/exam_reading.json"),
    quests: loadJson("core/quests.json"),
    mini_games: loadJson("core/mini_games.json"),
    umformung: loadJson("core/umformung.json"),
    srs: loadJson("core/srs_cards.json"),
    vocab: loadJson("core/vocab.json"),
    modules: [
      loadJson("modules/goethe_c1/exam.json"),
      loadJson("modules/dtb_c1_beruf/exam.json"),
    ],
  };
}

function makeBackend() {
  const seed = buildTestSeed();
  const sandbox = {
    localStorage: makeLocalStorage(),
    console,
    URL,
    CustomEvent: function CustomEvent(type, init) {
      this.type = type;
      this.detail = init && init.detail;
    },
    dispatchEvent: () => {},
    location: { href: "http://127.0.0.1/" },
    __STATIC_SEED__: seed,
  };
  sandbox.window = sandbox;
  const code = fs.readFileSync(path.join(ROOT, "web", "static_backend.js"), "utf8");
  vm.runInNewContext(code, sandbox);
  return sandbox.window.StaticBackend;
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test("GET /api/state initializes clean static state with all content banks", async () => {
  const sb = makeBackend();
  const st = await sb.handleGet("/api/state");
  assert.strictEqual(st.is_static_mode, true);
  assert.strictEqual(st.profile.xp, 0);
  assert.ok(st.srs.cards.length >= 120);
  assert.ok(st.modules.length >= 2);
  assert.ok(st.mini_games && Array.isArray(st.mini_games.blitz_articles));
});

test("Profile update sets settings_updated_at and clamps daily_xp_goal", async () => {
  const sb = makeBackend();
  const st = await sb.handlePost("/api/profile/update", {
    name: "Anna",
    daily_xp_goal: 100,
    habit_reminder_time: "20:30",
    habit_reminder_enabled: true,
    exam_date: "2027-03-15",
  });
  assert.strictEqual(st.profile.name, "Anna");
  assert.strictEqual(st.profile.daily_xp_goal, 100);
  assert.strictEqual(st.profile.habit_reminder_time, "20:30");
  assert.strictEqual(st.profile.exam_date, "2027-03-15");
  assert.ok(st.profile.settings_updated_at);
});

test("SRS review, mistake tracking, undo, add, update, status & delete work cleanly", async () => {
  const sb = makeBackend();
  const initial = await sb.handleGet("/api/state");
  const card = initial.srs.cards[0];

  const afterAgain = await sb.handlePost("/api/srs/review", { card_id: card.id, quality: "again" });
  assert.ok(afterAgain.progress.mistake_log.includes(card.id));
  assert.ok(afterAgain.srs_xp_earned >= 2);
  const reviewedCard = afterAgain.srs.cards.find((c) => c.id === card.id);
  assert.strictEqual(reviewedCard.lapses, 1);
  assert.strictEqual(reviewedCard.ease_factor, 2.3);

  const afterUndo = await sb.handlePost("/api/srs/undo", {
    card_id: card.id,
    prev_interval_days: 1,
    prev_next_review: initial.today,
    prev_ease_factor: 2.5,
    prev_reps: 0,
    prev_lapses: 0,
    xp_earned: afterAgain.srs_xp_earned,
  });
  assert.strictEqual(afterUndo.profile.xp, afterAgain.profile.xp - afterAgain.srs_xp_earned);
  const undoneCard = afterUndo.srs.cards.find((c) => c.id === card.id);
  assert.strictEqual(undoneCard.ease_factor, 2.5);
  assert.strictEqual(undoneCard.lapses, 0);

  const mockRes = await sb.handlePost("/api/mock-exam/complete", {
    module: "goethe_c1",
    sections: { lesen: 80, sprachbausteine: 75, hoeren: 67, schreiben: 80 },
  });
  assert.strictEqual(mockRes.mock_exam_result.passed, true);
  assert.ok(mockRes.mock_exam_result.xp_earned >= 85);
  assert.strictEqual(mockRes.profile.mock_exam_history.length, 1);

  const afterEasy = await sb.handlePost("/api/srs/review", { card_id: card.id, quality: "easy" });
  assert.ok(!afterEasy.progress.mistake_log.includes(card.id));

  const added = await sb.handlePost("/api/srs/add", {
    sentence_cloze: "Das steht außer {{Frage}}.",
    answer: "Frage",
    hint_uk: "поза сумнівом",
    category: "Argumentation",
  });
  const created = added.srs.cards.find((c) => c.answer === "Frage");
  assert.ok(created);

  const mastered = await sb.handlePost("/api/srs/status", { id: created.id, action: "master" });
  const masteredCard = mastered.srs.cards.find((c) => c.id === created.id);
  assert.strictEqual(masteredCard.interval_days, 14);

  const afterDel = await sb.handlePost("/api/srs/delete", { id: created.id });
  assert.ok(!afterDel.srs.cards.some((c) => c.id === created.id));
  assert.ok(afterDel.srs.deleted_ids.includes(created.id));
});

test("All completion endpoints (reading, listening, sprachbausteine, exam_reading, quest, game, essay) award XP", async () => {
  const sb = makeBackend();
  const init = await sb.handleGet("/api/state");

  const r1 = await sb.handlePost("/api/reading/complete", { text_id: init.reading_texts.texts[0].id, accuracy_pct: 100 });
  assert.ok(r1.profile.completed_readings.includes(init.reading_texts.texts[0].id));
  assert.ok(r1.reading_result.xp_earned > 0);

  const l1 = await sb.handlePost("/api/listening/complete", { track_id: init.listening_tasks.tracks[0].id, accuracy_pct: 100 });
  assert.ok(l1.profile.completed_listenings.includes(init.listening_tasks.tracks[0].id));

  const s1 = await sb.handlePost("/api/sprachbausteine/complete", { task_id: init.sprachbausteine.tasks[0].id, accuracy_pct: 90 });
  assert.ok(s1.sprachbausteine_xp_earned > 0);

  const e1 = await sb.handlePost("/api/exam-reading/complete", { task_id: init.exam_reading.tasks[0].id, accuracy_pct: 80 });
  assert.ok(e1.exam_reading_xp_earned > 0);

  const q1 = await sb.handlePost("/api/quest/complete", { quest_id: init.quests.quests[0].id, final_trust: 90 });
  assert.ok(q1.quest_xp_earned > 0);

  const g1 = await sb.handlePost("/api/game/complete", { game_type: "swipe", score: 7, max_score: 8 });
  assert.ok(g1.game_xp_earned > 0);
  assert.strictEqual(g1.profile.game_stats.games_played, 1);

  const sp1 = await sb.handlePost("/api/speaking/complete", {
    task_id: "goethe_sprechen_vortrag",
    word_count: 95,
    used_redemittel_count: 2,
    ai_score_pct: 85,
  });
  assert.ok(sp1.speaking_xp_earned >= 42);
  assert.ok(sp1.profile.completed_speakings.includes("goethe_sprechen_vortrag"));
  const sp2 = await sb.handlePost("/api/speaking/complete", { task_id: "goethe_sprechen_vortrag" });
  assert.strictEqual(sp2.speaking_xp_earned, 0);

  const u1 = await sb.handlePost("/api/umformung/complete", { item_id: "umf-01" });
  assert.ok(u1.umformung_xp_earned > 0);
  assert.ok(u1.profile.completed_umformung.includes("umf-01"));
  const u2 = await sb.handlePost("/api/umformung/complete", { item_id: "umf-01" });
  assert.strictEqual(u2.umformung_xp_earned, 0);

  const es1 = await sb.handlePost("/api/essays/add", {
    topic_title: "Homeoffice",
    text: "Ein ausführlicher C1-Text über flexible Arbeitsmodelle.",
    scores: { task_fulfillment: 4, coherence: 4, lexis_register: 5, grammar_accuracy: 4 },
  });
  assert.ok(es1.essay_xp_earned > 0);
  assert.strictEqual(es1.essays.entries.length, 1);
  assert.ok(es1.profile.skill_xp.lesen > 0);
  assert.ok(es1.profile.skill_xp.hoeren > 0);
  assert.ok(es1.profile.skill_xp.sprechen > 0);
  assert.ok(es1.profile.skill_xp.schreiben > 0);
  assert.ok(es1.profile.unlocked_achievements.includes("quest_diplomat"));
  assert.ok(es1.profile.unlocked_achievements.includes("exam_reader"));
  assert.ok(es1.profile.unlocked_achievements.includes("essay_author"));
});

test("Backup restore validates schema and restores full user state", async () => {
  const sb = makeBackend();
  const bad = await sb.handlePost("/api/backup/restore", { profile: null });
  assert.ok(bad.error);

  const init = await sb.handleGet("/api/state");
  const backup = {
    profile: { ...init.profile, name: "Restored", xp: 777, completed_quests: ["q-1"] },
    progress: { ...init.progress, active_module: "dtb_c1_beruf" },
    srs: { cards: init.srs.cards },
    vocab: { words: [{ id: "v-1", word: "der Meilenstein", translation_uk: "віха", level: "C1", status: "learning" }] },
    essays: { entries: [{ id: "e-1", topic_title: "Test", text: "Hallo", total_score: 18 }] },
    ai_generated: { umformung: [{ id: "ai-umf-1", source_b2: "Weil...", answer: "Aufgrund..." }] },
  };
  const restored = await sb.handlePost("/api/backup/restore", backup);
  assert.strictEqual(restored.profile.name, "Restored");
  assert.strictEqual(restored.profile.xp, 777);
  assert.strictEqual(restored.progress.active_module, "dtb_c1_beruf");
  assert.strictEqual(restored.vocab.words.length, 1);
  assert.strictEqual(restored.essays.entries.length, 1);
  assert.strictEqual(restored.ai_generated.umformung.length, 1);
  assert.ok(restored.profile.full_reset_at);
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
  console.log(`${tests.length - failed}/${tests.length} static_backend parity tests passed`);
  process.exit(failed ? 1 : 0);
})();
