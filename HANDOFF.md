# Handoff — Поточний стан проєкту «Deutsch C1 Studio»

**Дата фіксації:** 2026-12-07  
**Мета проєкту:** Локальна та PWA веб-система підготовки до екзамену з німецької мови рівня C1 (перехід з `B2 Beruf` → `C1`) без використання платних ШІ API.

## Що вже працює
1. **Надійний локальний сервер (`server.py`) + автотести (`tests/test_studio.py`, `tests/test_sync.js`, `tests/test_static_backend.js`)**:
   - Обслуговує інтерфейс на `http://127.0.0.1:8765`, вимикає агресивний кеш (`Cache-Control: no-store`), створює чисті особисті файли (`profile.json`, `progress.json`, `essays.json`) з `core/defaults/`, зберігає прогрес атомарно (`fsync` + `os.replace`) із бекапами в `core/.backups/`, підтримує JSON експорт/відновлення (`/api/backup/restore` v2 включно із ШІ-контентом), SM-2 алгоритм повторень, Пробний іспит C1 (`/api/mock-exam/complete`), трекінг тем *Sprechen* (`/api/speaking/complete`), тренажер *Umformung* (`/api/umformung/complete`) та цільову дату іспиту (`exam_date`). Усі **33 API-ендпоїнти** у повному паритеті з `web/static_backend.js`, покрито автотестами (**37/37** Python, **8/8** sync, **5/5** parity).
2. **Наповнені дані ядра (`core/`) та модулі (`modules/`)**:
   - `core/essays.json` (створюється при додаванні) — **Журнал есеїв Schreiben** із 4 критеріями C1 (1–5 балів за кожен, усього 20).
   - `core/reading_texts.json` — **Читання B2+/C1** (14 текстів із клікабельними словами та питаннями на розуміння).
   - `core/exam_reading.json` — **Leseverstehen C1** (**10 завдань** у 3 реальних форматах: *Richtig / Falsch / Nicht im Text*, *Реконструкція тексту Goethe C1 Teil 2* та *Зіставлення позицій експертів Zuordnung*).
   - `core/listening_tasks.json` — **Hören C1** (**10 треків**: 8 аудіо-квізів + 2 телефонні нотатки формату *DTB C1 Hören und Schreiben*, 5 хв).
   - `core/umformung.json` — **Перетворення B2 → C1 (Umformung)** (**21 завдання** у 3 категоріях: *Nominalisierung ↔ Verbalisierung*, *Partizipialattribute ↔ Relativsätze*, *Passiversatzformen*).
   - `core/vocab.json` — **Словничок невідомих слів** окремо для `B2` і `C1` (конвертація в SRS-картку або ШІ C1-картку в 1 клік).
   - `core/b2_audit.json` — **Аудит B2** (6 тем, ШІ-генерація 12 свіжих питань по одній кнопці + стандартний банк).
   - `core/level_test.json` — **Діагностика рівня (B1 → B2 → C1)** (14 питань, оцінка CEFR + ШІ-генерація без повторів).
   - `core/skill_tree.json` — усі **13 вузлів** мають шпаргалки `B2 → C1` та міні-квізи (4–5 питань).
   - `core/srs_cards.json` — **147 збалансованих C1-карток** у 6 категоріях (`Argumentation` 22, `Beruf & E-Mail` 22, `Grammatik` 24, `Wortschatz` 25, `Konnektoren` 27, `Nomen-Verb-Verbindung` 27) з `hint_uk` і SM-2.
   - `core/quests.json` (**5 сюжетних квестів C1**), `core/mini_games.json` (**8 ігор/аркад**), `core/gamification.json` (**14 досягнень**), `modules/*/exam.json` (по 10 тем у *Goethe C1* та *DTB C1 Beruf*).
3. **Фронтенд (`web/`: `index.html`, `styles.css`, `manifest.json`, `icon.svg`, `sw.js`, `app.js`, `mock_exam_modal.js`, `umformung_modal.js`, `arcade_games.js`, `games_hub.js`, `quest_modal.js`, `ai_chat.js`, `ai_generators.js`, `srs_panel.js`, `exam_panel.js`, `speech.js`, `essays_panel.js`, `skill_modal.js`, `level_test_modal.js`, `b2_audit_modal.js`, `vocab_panel.js`, `reading_modal.js`, `listening_modal.js`, `speaking_modal.js`, `exam_reading_modal.js`, `sprachbausteine_modal.js`)**:
   - Світла та **темна тема** (`🌙`/`☀️` + автовизначення + `prefers-reduced-motion`), **PWA та офлайн-режим**, єдине закриття всіх модалок по `Esc`, блок **«Наступний розумний крок»**, **План до дати іспиту + Індекс готовності до C1**, **Підсумок за 7 днів** (із тренуванням «упертих» карток), **Повний пробний іспит C1 2.0** (із детальним розбором помилок, збереженням есею в Журнал та історією спроб), **Sprechen C1** (із живим диктуванням `de-DE`, автопідсвіткою `Redemittel` та ШІ-оцінкою), **Umformung B2 → C1**, стабільна озвучка `de-DE` з розбиттям по реченнях, паузою й вибором голосу, Ігровий центр C1 (8 ігор), живий ШІ-тренер та бекап/синхронізація включно із ШІ-матеріалами.

4. **GitHub та вебверсія**:
   - Репозиторій (публічний): https://github.com/annamudra/deutsch-c1-studio (гілка `main`).
   - Сайт: https://annamudra.github.io/deutsch-c1-studio/ — GitHub Pages із папки `docs/`.
   - Оновлення сайту: автоматично через `.github/workflows/publish_docs.yml` (при `push` у `main` запускає тести, перезбирає `docs/` через `build_pages.py` і комітить зміни; вручну також працює `python3 build_pages.py`).
   - Без сервера `web/app.js` автоматично перемикається на `web/static_backend.js` + `web/supabase_sync.js` (вхід в акаунт і синхронізація між пристроями через таблицю `user_progress` у Supabase).

## Як продовжити в новому чаті
1. Відкрийте новий чат у цьому ж робочому просторі (`/Users/annmudra/Documents/Проєкти/Німецька`).
2. Напишіть або скажіть: **«Продовжуємо роботу»**.
3. Асистент автоматично прочитає `HANDOFF.md` і `DEV_QUEUE.md` (включно із секцією **Технічний борг (CTO Watchlist)**).
4. **Стан черги й техборгу:** `TASK-001`..`TASK-063` завершені (щойно виконано повний пакет **Deutsch C1 Studio 2.1**: виправлена та стабілізована озвучка `de-DE` у `web/speech.js` із розбиттям довгих текстів, паузою й вибором голосу; Пробний іспит C1 2.0 із розбором помилок, збереженням есею та історією спроб; апгрейд `Sprechen C1` із живим диктуванням, детектором `Redemittel`, ШІ-оцінкою та обліком тем; новий тренажер `Umformung B2 → C1` із 21 завданням і ШІ-генерацією; нові формати `Leseverstehen` — реконструкція тексту й зіставлення позицій експертів — та телефонні нотатки `DTB C1 Hören und Schreiben`; план до дати іспиту з індексом готовності, підсумок тижня та синхронізація/бекап ШІ-контенту). Техборг — **🟢 Низький** (`0` високих, `0` середніх, `3` низьких). Усі автотести пройдено (`37/37` Python + `8/8` sync + `5/5` parity), `docs/` перезібрано, візуальний QA у браузері пройдено без помилок.
