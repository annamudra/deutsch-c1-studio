# Handoff — Поточний стан проєкту «Deutsch C1 Studio»

**Дата фіксації:** 2026-12-04  
**Мета проєкту:** Локальна модульна система підготовки до екзамену з німецької мови рівня C1 (перехід з `B2 Beruf` → `C1`) без використання платних ШІ API.

## Що вже працює
1. **Надійний локальний сервер (`server.py`) + автотести (`tests/test_studio.py`, `tests/test_sync.js`)**:
   - Обслуговує інтерфейс на `http://127.0.0.1:8765`, вимикає агресивний кеш (`Cache-Control: no-store`), створює чисті особисті файли (`profile.json`, `progress.json`, `essays.json`) з `core/defaults/`, зберігає прогрес атомарно (`fsync` + `os.replace`) із бекапами в `core/.backups/` та покритий автотестами (`17/17 OK`).
2. **Наповнені дані ядра (`core/`) та модулі (`modules/`)**:
   - `core/essays.json` (створюється при додаванні) — **Журнал есеїв Schreiben** із 4 критеріями C1 (1–5 балів за кожен, усього 20).
   - `core/reading_texts.json` — **Читання i+1** (6 коротких текстів `B2+ / C1` із клікабельними словами та питаннями на розуміння).
   - `core/vocab.json` — **Словничок невідомих слів** окремо для `B2` і `C1` (конвертація в SRS-картку в 1 клік).
   - `core/b2_audit.json` — **Аудит B2** (6 тем, 18 питань, шпаргалки закриття прогалин, 12 Cloze-карток).
   - `core/level_test.json` — **Діагностика рівня (B1 → B2 → C1)** (14 питань, оцінка CEFR).
   - `core/skill_tree.json` — усі **13 вузлів** мають шпаргалки `B2 → C1` та міні-квізи (4–5 питань).
   - `core/srs_cards.json` + `modules/*/exam.json` — картки та по 5 екзаменаційних тем із Leitpunkte і *C1-Redemittel*.
3. **Фронтенд (`web/`: `index.html`, `styles.css`, `app.js`, `srs_panel.js`, `exam_panel.js`, `speech.js`, `essays_panel.js`, `skill_modal.js`, `level_test_modal.js`, `b2_audit_modal.js`, `vocab_panel.js`, `reading_modal.js`, `listening_modal.js`, `speaking_modal.js`)**:
   - 4 вкладки за Jobs to be Done у яскравому ігровому стилі (плюс мобільна нижня навігація), вбудована озвучка `de-DE` (Web Speech API), керований SRS-тренажер (спринти 10/20/Усі, фільтр тем, інтервали в днях, Undo), прямі кнопки запуску вправ у «4 блоках дня», підвкладки у розділі **Екзамен і ШІ**, журнал *Schreiben* і тренажери *Hören* / *Sprechen*.

4. **GitHub та вебверсія**:
   - Репозиторій (публічний): https://github.com/annamudra/deutsch-c1-studio (гілка `main`).
   - Сайт: https://annamudra.github.io/deutsch-c1-studio/ — GitHub Pages із папки `docs/`.
   - Оновлення сайту: автоматично через `.github/workflows/publish_docs.yml` (при `push` у `main` запускає тести, перезбирає `docs/` через `build_pages.py` і комітить зміни; вручну також працює `python3 build_pages.py`).
   - Без сервера `web/app.js` автоматично перемикається на `web/static_backend.js` + `web/supabase_sync.js` (вхід в акаунт і синхронізація між пристроями через таблицю `user_progress` у Supabase).

## Як продовжити в новому чаті
1. Відкрийте новий чат у цьому ж робочому просторі (`/Users/annmudra/Documents/Проєкти/Німецька`).
2. Напишіть або скажіть: **«Продовжуємо роботу»**.
3. Асистент автоматично прочитає `HANDOFF.md` і `DEV_QUEUE.md` (включно із секцією **Технічний борг (CTO Watchlist)**).
4. **Стан черги й техборгу:** `TASK-001`..`TASK-028` завершені (лаконічний і спокійний інтерфейс із чистою палітрою, розвантажена вкладка «Сьогодні», 120 SRS-карток у 6 чистих категоріях з українськими підказками `hint_uk` і режимом введення відповіді з клавіатури, 14 текстів i+1, 6 аудіо-треків Hören, 4 тексти Sprachbausteine C1, 4 екзаменаційні тести Leseverstehen C1, аналітика слабких місць SRS/Schreiben на вкладці Маршрут, локальний шрифт `Nunito`, по 10 тем у Goethe C1 і DTB C1 Beruf, тренажер Sprechen із диктофоном, Gemini Prompt-Bridge для Schreiben, керований SRS зі спринтами й Undo, підвкладки екзамену, повноекранні модалки та мобільний UX без переповнень); техборг `DEBT-002` і `DEBT-004` закрито; автотести пройдено, `docs/` зібрано.
