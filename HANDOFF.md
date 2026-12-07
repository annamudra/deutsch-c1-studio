# Handoff — Поточний стан проєкту «Deutsch C1 Studio»

**Дата фіксації:** 2026-12-07  
**Мета проєкту:** Локальна та PWA веб-система підготовки до екзамену з німецької мови рівня C1 (перехід з `B2 Beruf` → `C1`) без використання платних ШІ API.

## Що вже працює
1. **Надійний локальний сервер (`server.py`) + автотести (`tests/test_studio.py`, `tests/test_sync.js`, `tests/test_static_backend.js`)**:
   - Обслуговує інтерфейс на `http://127.0.0.1:8765`, вимикає агресивний кеш (`Cache-Control: no-store`), створює чисті особисті файли (`profile.json`, `progress.json`, `essays.json`) з `core/defaults/`, зберігає прогрес атомарно (`fsync` + `os.replace`) із бекапами в `core/.backups/`, підтримує JSON експорт/відновлення (`/api/backup/restore`), SM-2 алгоритм повторень та Пробний іспит C1 (`/api/mock-exam/complete`). Усі 31 API-ендпоїнти у повному паритеті з `web/static_backend.js`, покрито автотестами (`34/34` Python, `7/7` sync, `5/5` parity).
2. **Наповнені дані ядра (`core/`) та модулі (`modules/`)**:
   - `core/essays.json` (створюється при додаванні) — **Журнал есеїв Schreiben** із 4 критеріями C1 (1–5 балів за кожен, усього 20).
   - `core/reading_texts.json` — **Читання B2+/C1** (14 текстів із клікабельними словами та питаннями на розуміння).
   - `core/vocab.json` — **Словничок невідомих слів** окремо для `B2` і `C1` (конвертація в SRS-картку або ШІ C1-картку в 1 клік).
   - `core/b2_audit.json` — **Аудит B2** (6 тем, ШІ-генерація 12 свіжих питань по одній кнопці + стандартний банк).
   - `core/level_test.json` — **Діагностика рівня (B1 → B2 → C1)** (14 питань, оцінка CEFR + ШІ-генерація без повторів).
   - `core/skill_tree.json` — усі **13 вузлів** мають шпаргалки `B2 → C1` та міні-квізи (4–5 питань).
   - `core/srs_cards.json` — **147 збалансованих C1-карток** у 6 категоріях (`Argumentation` 22, `Beruf & E-Mail` 22, `Grammatik` 24, `Wortschatz` 25, `Konnektoren` 27, `Nomen-Verb-Verbindung` 27) з `hint_uk` і SM-2.
   - `core/quests.json` (**5 сюжетних квестів C1**), `core/mini_games.json` (**8 ігор/аркад**, зокрема 14 місій *Знешкодь бомбу*, по 16 завдань в *Апгрейд B2→C1* і *Конструктор речень*), `core/gamification.json` (**14 досягнень**), `modules/*/exam.json` (по 10 тем у *Goethe C1* та *DTB C1 Beruf*).
3. **Фронтенд (`web/`: `index.html`, `styles.css`, `manifest.json`, `icon.svg`, `sw.js`, `app.js`, `mock_exam_modal.js`, `arcade_games.js`, `games_hub.js`, `quest_modal.js`, `ai_chat.js`, `ai_generators.js`, `srs_panel.js`, `exam_panel.js`, `speech.js`, `essays_panel.js`, `skill_modal.js`, `level_test_modal.js`, `b2_audit_modal.js`, `vocab_panel.js`, `reading_modal.js`, `listening_modal.js`, `speaking_modal.js`, `exam_reading_modal.js`, `sprachbausteine_modal.js`)**:
   - Світла та **темна тема** (`🌙`/`☀️` + автовизначення + `prefers-reduced-motion`), **PWA та офлайн-режим**, єдине закриття всіх модалок по `Esc`, блок **«Наступний розумний крок»**, **Повний пробний іспит C1** (4 частини під таймером із вердиктом *Bestanden ≥ 60%*), SM-2 тренажер із позначкою «🔥 Уперте слово», вбудована озвучка `de-DE`, Ігровий центр C1 (8 ігор), живий ШІ-тренер і експорт/імпорт резервної копії прогресу.

4. **GitHub та вебверсія**:
   - Репозиторій (публічний): https://github.com/annamudra/deutsch-c1-studio (гілка `main`).
   - Сайт: https://annamudra.github.io/deutsch-c1-studio/ — GitHub Pages із папки `docs/`.
   - Оновлення сайту: автоматично через `.github/workflows/publish_docs.yml` (при `push` у `main` запускає тести, перезбирає `docs/` через `build_pages.py` і комітить зміни; вручну також працює `python3 build_pages.py`).
   - Без сервера `web/app.js` автоматично перемикається на `web/static_backend.js` + `web/supabase_sync.js` (вхід в акаунт і синхронізація між пристроями через таблицю `user_progress` у Supabase).

## Як продовжити в новому чаті
1. Відкрийте новий чат у цьому ж робочому просторі (`/Users/annmudra/Documents/Проєкти/Німецька`).
2. Напишіть або скажіть: **«Продовжуємо роботу»**.
3. Асистент автоматично прочитає `HANDOFF.md` і `DEV_QUEUE.md` (включно із секцією **Технічний борг (CTO Watchlist)**).
4. **Стан черги й техборгу:** `TASK-001`..`TASK-057` завершені (комплексне оновлення **Deutsch C1 Studio 2.0** у 4 хвилях: повна хмарна синхронізація всіх полів профілю й денних блоків у `web/supabase_sync.js`, JSON-бекап `/api/backup/restore` і кнопки `💾 Бекап`/`📥 Відновити`, тести паритету `tests/test_static_backend.js` для всіх 31 ендпоїнта; повноцінна темна тема `🌙`/`☀️` з токенізованим `web/styles.css`, `prefers-reduced-motion`, PWA `manifest.json`/`icon.svg`/`sw.js` з автоверсіонуванням у `build_pages.py` та єдиним закриттям модалок по `Esc`; розумний алгоритм SM-2 із `ease_factor`, `reps`, `lapses` і позначкою `🔥 Уперте (N)`, Повний 4-частинний пробний іспит C1 у `web/mock_exam_modal.js` із `/api/mock-exam/complete` та динамічний блок «Наступний розумний крок»; розширена база до **147 збалансованих SRS-карток**, **5 сюжетних квестів C1**, 14–16 завдань у міні-іграх та **14 досягнень**). Техборг — **🟢 Низький** (`0` високих, `0` середніх, `3` низьких). Усі автотести пройдено (`34/34` Python + `7/7` sync + `5/5` parity), `docs/` перезібрано, візуальний QA в браузері пройдено без помилок.
