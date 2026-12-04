/* Interactive i+1 Short Texts Reading & Word Mining Modal */

(function () {
  let stepMode = "list"; // "list" | "read"
  let listFilter = "all"; // "all" | "B2+" | "C1" | "unread"
  let activeText = null;
  let selectedVocabIdx = null;
  let selectedCustomWord = null; // { word, level, example }
  let quizAnswers = {}; // { qIndex: optionIndex }

  function modalEl() {
    return document.getElementById("readingModalOverlay");
  }

  function closeModal() {
    if (typeof stopGermanSpeech === "function") stopGermanSpeech();
    const overlay = modalEl();
    if (!overlay) return;
    overlay.hidden = true;
    document.body.style.overflow = "";
  }

  function extractSentenceAt(fullText, offset) {
    const text = String(fullText || "");
    let start = 0;
    for (let i = offset - 1; i >= 0; i -= 1) {
      if (text[i] === "." || text[i] === "!" || text[i] === "?") {
        start = i + 1;
        break;
      }
    }
    let end = text.length;
    for (let i = offset; i < text.length; i += 1) {
      if (text[i] === "." || text[i] === "!" || text[i] === "?") {
        end = i + 1;
        break;
      }
    }
    return text.slice(start, end).trim();
  }

  function renderPlainSegment(segment, baseOffset, fullText) {
    const tokenRegex = /([A-Za-zÄÖÜäöüß-]+)/g;
    let out = "";
    let lastIndex = 0;
    let match;
    while ((match = tokenRegex.exec(segment)) !== null) {
      if (match.index > lastIndex) {
        out += escapeHtml(segment.slice(lastIndex, match.index));
      }
      const word = match[1];
      if (word.length >= 2) {
        const sentence = extractSentenceAt(fullText, baseOffset + match.index);
        const isActive =
          selectedCustomWord &&
          selectedCustomWord.word === word &&
          selectedCustomWord.offset === baseOffset + match.index;
        out += `<button type="button" class="reading-plain-word ${
          isActive ? "active" : ""
        }" data-plain-word="${escapeHtml(word)}" data-plain-offset="${
          baseOffset + match.index
        }" data-plain-sentence="${escapeHtml(sentence)}">${escapeHtml(
          word
        )}</button>`;
      } else {
        out += escapeHtml(word);
      }
      lastIndex = tokenRegex.lastIndex;
    }
    if (lastIndex < segment.length) {
      out += escapeHtml(segment.slice(lastIndex));
    }
    return out;
  }

  function highlightBodyTokens(bodyText, vocabItems) {
    const fullText = String(bodyText || "");
    if (!vocabItems || vocabItems.length === 0) {
      return renderPlainSegment(fullText, 0, fullText);
    }

    // Sort longest matches first to avoid partial overlap
    const indexed = vocabItems
      .map((item, idx) => ({ item, idx }))
      .sort((a, b) => (b.item.match || "").length - (a.item.match || "").length);

    let cursor = 0;
    const parts = [];

    while (cursor < fullText.length) {
      const remaining = fullText.slice(cursor);
      let bestPos = -1;
      let bestEntry = null;

      for (const entry of indexed) {
        const needle = entry.item.match || "";
        if (!needle) continue;
        const pos = remaining.toLowerCase().indexOf(needle.toLowerCase());
        if (pos !== -1 && (bestPos === -1 || pos < bestPos)) {
          bestPos = pos;
          bestEntry = entry;
        }
      }

      if (bestPos === -1 || !bestEntry) {
        parts.push(renderPlainSegment(remaining, cursor, fullText));
        break;
      }

      if (bestPos > 0) {
        parts.push(
          renderPlainSegment(remaining.slice(0, bestPos), cursor, fullText)
        );
      }

      const matchedText = remaining.slice(
        bestPos,
        bestPos + bestEntry.item.match.length
      );
      const isSelected = selectedVocabIdx === bestEntry.idx;
      const lvlCls = bestEntry.item.level === "C1" ? "tok-c1" : "tok-b2";
      parts.push(
        `<button type="button" class="reading-token ${lvlCls} ${
          isSelected ? "active" : ""
        }" data-vocab-idx="${bestEntry.idx}">${escapeHtml(matchedText)}</button>`
      );

      cursor += bestPos + bestEntry.item.match.length;
    }

    return parts.join("");
  }

  function buildClozeExample(example, matchStr, fallbackWord) {
    const ex = String(example || "").trim();
    if (!ex) return `{{${fallbackWord}}}`;
    const target = String(matchStr || fallbackWord || "").trim();
    const idx = ex.toLowerCase().indexOf(target.toLowerCase());
    if (idx !== -1) {
      const matched = ex.slice(idx, idx + target.length);
      return `${ex.slice(0, idx)}{{${matched}}}${ex.slice(idx + target.length)}`;
    }
    return `${ex} ({{${fallbackWord}}})`;
  }

  function resetModalScroll() {
    const overlay = modalEl();
    const card = overlay && overlay.querySelector(".modal-card");
    if (card) card.scrollTop = 0;
  }

  function renderModal() {
    const body = document.getElementById("readingModalBody");
    const badge = document.getElementById("readingModalBadge");
    if (!body || !state) return;

    const readingData = state.reading_texts || {};
    const texts = readingData.texts || [];
    const completed = new Set(
      (state.profile && state.profile.completed_readings) || []
    );
    const xpReward = readingData.xp_reward || 25;

    if (stepMode === "list") {
      badge.textContent = `${completed.size} / ${texts.length} прочитано`;
      badge.className = "pill blue";

      const filtered = texts.filter((t) => {
        if (listFilter === "B2+" && t.level !== "B2+") return false;
        if (listFilter === "C1" && t.level !== "C1") return false;
        if (listFilter === "unread" && completed.has(t.id)) return false;
        return true;
      });

      const cardsHtml = filtered
        .map((t) => {
          const isDone = completed.has(t.id);
          return `
            <div class="reading-list-card ${isDone ? "done" : ""}">
              <div class="b2-topic-top">
                <div class="srs-tags">
                  <span class="pill ${t.level === "C1" ? "purple" : "blue"}">${escapeHtml(
            t.level
          )}</span>
                  <span class="pill neutral">⏱ ${t.read_time_min || 3} хв</span>
                </div>
                <span class="pill ${isDone ? "green" : "gold"}">${
            isDone ? "✓ Прочитано" : `+${xpReward} XP`
          }</span>
              </div>
              <h3>${escapeHtml(t.title)}</h3>
              <p class="muted">${(t.vocab_items || []).length} ключових слів · ${
            (t.questions || []).length
          } питання</p>
              <button type="button" class="btn ${
                isDone ? "secondary" : "blue"
              } sm" data-open-text="${escapeHtml(t.id)}">
                ${isDone ? "📖 Перечитати текст" : "📖 Читати і розбирати слова →"}
              </button>
            </div>
          `;
        })
        .join("");

      body.innerHTML = `
        <p class="lesson-summary">
          Читай короткі автентичні тексти рівня <strong>B2+ / C1</strong>. Натискай на слова прямо в тексті, щоб побачити переклад і додати їх у словничок або картки для повторення.
        </p>

        <div class="filter-pills" id="readingFilterPills">
          <button type="button" class="filter-pill ${
            listFilter === "all" ? "active" : ""
          }" data-r-filter="all">Усі (${texts.length})</button>
          <button type="button" class="filter-pill ${
            listFilter === "B2+" ? "active" : ""
          }" data-r-filter="B2+">Рівень B2+</button>
          <button type="button" class="filter-pill ${
            listFilter === "C1" ? "active" : ""
          }" data-r-filter="C1">Рівень C1</button>
          <button type="button" class="filter-pill ${
            listFilter === "unread" ? "active" : ""
          }" data-r-filter="unread">Непрочитані</button>
          <button type="button" class="btn purple sm" id="readingAiGenBtn">✨ Новий текст із ШІ</button>
        </div>

        <div class="reading-list-grid">
          ${cardsHtml || `<p class="muted">Усі тексти за цим фільтром уже прочитано!</p>`}
        </div>

        <div class="lesson-footer">
          <span class="muted">Порада: додавай у словничок лише ті слова, які справді не знала</span>
          <button type="button" class="btn secondary" id="readingCloseBtnList">Закрити</button>
        </div>
      `;

      document
        .getElementById("readingCloseBtnList")
        .addEventListener("click", closeModal);

      const aiGenBtn = document.getElementById("readingAiGenBtn");
      if (aiGenBtn) {
        aiGenBtn.addEventListener("click", async () => {
          if (typeof window.generateAiReadingText !== "function") return;
          aiGenBtn.disabled = true;
          const prev = aiGenBtn.textContent;
          aiGenBtn.textContent = "⏳ Генерую...";
          try {
            const item = await window.generateAiReadingText();
            if (!item) return;
            activeText = item;
            selectedVocabIdx = 0;
            selectedCustomWord = null;
            quizAnswers = {};
            stepMode = "read";
            renderModal();
            resetModalScroll();
            showToast("✨ Новий текст рівня C1 готовий!", "green");
          } catch (err) {
            const msg =
              typeof window.friendlyGeminiError === "function"
                ? window.friendlyGeminiError(err)
                : String((err && err.message) || err);
            showToast(msg, "gold");
          } finally {
            aiGenBtn.disabled = false;
            aiGenBtn.textContent = prev;
          }
        });
      }

      body.querySelectorAll("button[data-r-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          listFilter = btn.dataset.rFilter;
          renderModal();
        });
      });

      body.querySelectorAll("button[data-open-text]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeText = texts.find((t) => t.id === btn.dataset.openText) || null;
          selectedVocabIdx = 0;
          selectedCustomWord = null;
          quizAnswers = {};
          stepMode = "read";
          renderModal();
          resetModalScroll();
        });
      });
      return;
    }

    // stepMode === "read"
    if (!activeText) {
      stepMode = "list";
      renderModal();
      return;
    }

    const isDone = completed.has(activeText.id);
    badge.textContent = isDone
      ? `${activeText.level} · Прочитано ✓`
      : `${activeText.level} · +${xpReward} XP`;
    badge.className = `pill ${isDone ? "green" : "purple"}`;

    const vocabItems = activeText.vocab_items || [];
    const selectedItem =
      selectedVocabIdx !== null && vocabItems[selectedVocabIdx]
        ? vocabItems[selectedVocabIdx]
        : null;

    const existingVocabWords = new Set(
      ((state.vocab && state.vocab.words) || []).map(
        (w) => `${String(w.word).toLowerCase()}::${String(w.level).toUpperCase()}`
      )
    );
    const inVocabAlready = selectedItem
      ? existingVocabWords.has(
          `${selectedItem.word.toLowerCase()}::${selectedItem.level.toUpperCase()}`
        )
      : false;

    let inspectorHtml = "";
    if (selectedItem) {
      inspectorHtml = `
        <div class="reading-word-inspector">
          <div class="reading-inspector-top">
            <div class="srs-tags">
              <span class="pill ${
                selectedItem.level === "C1" ? "purple" : "blue"
              }">${escapeHtml(selectedItem.level)}</span>
              <strong>${escapeHtml(selectedItem.word)}</strong>
              <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(selectedItem.word)}" title="Озвучити слово">🔊</button>
            </div>
            <div class="vocab-item-actions">
              <button type="button" id="readingAddVocabBtn" class="btn blue sm" ${
                inVocabAlready ? "disabled" : ""
              }>
                ${inVocabAlready ? "✓ Вже у словничку" : "+ У словничок (+10 XP)"}
              </button>
              <button type="button" id="readingAddSrsBtn" class="btn green sm">⚡ У картки</button>
            </div>
          </div>
          <div class="reading-inspector-trans">🇺🇦 ${escapeHtml(
            selectedItem.translation_uk
          )}</div>
          ${
            selectedItem.note
              ? `<div class="muted">💡 ${escapeHtml(selectedItem.note)}</div>`
              : ""
          }
        </div>
      `;
    } else if (selectedCustomWord) {
      const cw = selectedCustomWord;
      inspectorHtml = `
        <div class="reading-word-inspector custom">
          <div class="reading-inspector-top">
            <div class="srs-tags">
              <span class="pill neutral">Своє слово</span>
              <strong>${escapeHtml(cw.word)}</strong>
              <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(cw.word)}" title="Озвучити слово">🔊</button>
            </div>
          </div>
          <div class="muted" style="font-size:0.8rem;">💬 ${escapeHtml(cw.example)} <button type="button" class="speak-btn inline-icon" data-speak="${escapeHtml(cw.example)}" title="Озвучити речення">🔊</button></div>
          <div class="reading-custom-row">
            <input type="text" id="readingCustomTrans" placeholder="${
              cw.translating ? "⏳ Перекладаю..." : "Впиши переклад українською..."
            }" value="${escapeHtml(cw.translation_uk || "")}" />
            <select id="readingCustomLevel" aria-label="Рівень слова">
              <option value="C1" ${cw.level === "C1" ? "selected" : ""}>C1</option>
              <option value="B2" ${cw.level === "B2" ? "selected" : ""}>B2</option>
            </select>
            <button type="button" id="readingCustomAddVocabBtn" class="btn blue sm">+ У словничок (+10 XP)</button>
            <button type="button" id="readingCustomAddSrsBtn" class="btn green sm">⚡ У картки</button>
          </div>
        </div>
      `;
    } else {
      inspectorHtml = `<div class="reading-word-inspector muted">👆 Натисни на будь-яке слово в тексті вище (підсвічене або звичайне), щоб розібрати його й зберегти.</div>`;
    }

    const questions = activeText.questions || [];
    const allAnswered = questions.every((_, idx) => quizAnswers[idx] !== undefined);
    const allCorrect =
      allAnswered &&
      questions.every((q, idx) => quizAnswers[idx] === q.correct_index);

    const questionsHtml = questions
      .map((q, qIdx) => {
        const chosen = quizAnswers[qIdx];
        const answered = chosen !== undefined;
        const optsHtml = (q.options || [])
          .map((opt, oIdx) => {
            let cls = "reading-q-opt";
            if (answered) {
              if (oIdx === q.correct_index) cls += " correct";
              else if (oIdx === chosen) cls += " wrong";
            }
            return `<button type="button" class="${cls}" data-rq="${qIdx}" data-ro="${oIdx}" ${
              answered ? "disabled" : ""
            }>${escapeHtml(opt)}</button>`;
          })
          .join("");
        return `
          <div class="reading-q-block">
            <div class="reading-q-title">${qIdx + 1}. ${escapeHtml(q.question)}</div>
            <div class="reading-q-opts">${optsHtml}</div>
          </div>
        `;
      })
      .join("");

    body.innerHTML = `
      <div class="lesson-progress-strip">
        <strong style="font-size:1.05rem;">${escapeHtml(activeText.title)}</strong>
        <div class="srs-tags">
          <button type="button" class="speak-btn" data-speak="${escapeHtml(activeText.body)}" title="Прослухати весь текст німецькою">🔊 Прослухати текст</button>
          <span class="muted">Клікай на будь-яке слово в тексті</span>
        </div>
      </div>

      <div class="reading-article-box">
        ${highlightBodyTokens(activeText.body, vocabItems)}
      </div>

      ${inspectorHtml}

      <div class="reading-check-section">
        <div class="reading-check-head">
          <strong>✅ Перевірка розуміння (Leseverstehen)</strong>
          <span class="muted">${
            allCorrect ? "Усе вірно!" : "Дай відповіді на 2 питання"
          }</span>
        </div>
        ${questionsHtml}
      </div>

      <div class="lesson-footer">
        <button type="button" class="btn secondary" id="readingBackListBtn">← До всіх текстів</button>
        <button type="button" class="btn green" id="readingCompleteBtn" ${
          !allAnswered ? "disabled" : ""
        }>
          ${
            isDone
              ? "✓ Вже зараховано (Закрити)"
              : allAnswered
              ? `Завершити читання (+${xpReward} XP)`
              : "Спочатку дай відповідь на питання"
          }
        </button>
      </div>
    `;

    body.querySelectorAll("button[data-vocab-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedVocabIdx = Number(btn.dataset.vocabIdx);
        selectedCustomWord = null;
        renderModal();
      });
    });

    body.querySelectorAll("button[data-plain-word]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const clickedWord = btn.dataset.plainWord;
        const clickedOffset = Number(btn.dataset.plainOffset);
        selectedVocabIdx = null;
        selectedCustomWord = {
          word: clickedWord,
          offset: clickedOffset,
          example: btn.dataset.plainSentence || "",
          level: activeText.level === "C1" ? "C1" : "B2",
          translation_uk: "",
          translating: true,
        };
        renderModal();

        try {
          const data = await apiGet(
            `/api/translate?word=${encodeURIComponent(clickedWord)}`
          );
          if (
            selectedCustomWord &&
            selectedCustomWord.word === clickedWord &&
            selectedCustomWord.offset === clickedOffset
          ) {
            selectedCustomWord.translating = false;
            if (!selectedCustomWord.translation_uk && data.translation_uk) {
              selectedCustomWord.translation_uk = data.translation_uk;
            }
            const input = document.getElementById("readingCustomTrans");
            if (input) {
              input.placeholder = "Впиши переклад українською...";
              if (!input.value && data.translation_uk) {
                input.value = data.translation_uk;
              }
            }
          }
        } catch {
          if (selectedCustomWord) selectedCustomWord.translating = false;
        }
      });
    });

    const customTransInput = document.getElementById("readingCustomTrans");
    const customLevelSelect = document.getElementById("readingCustomLevel");
    if (customTransInput && selectedCustomWord) {
      customTransInput.addEventListener("input", (e) => {
        selectedCustomWord.translation_uk = e.target.value;
      });
    }
    if (customLevelSelect && selectedCustomWord) {
      customLevelSelect.addEventListener("change", (e) => {
        selectedCustomWord.level = e.target.value;
      });
    }

    const customAddVocabBtn = document.getElementById("readingCustomAddVocabBtn");
    if (customAddVocabBtn && selectedCustomWord) {
      customAddVocabBtn.addEventListener("click", async () => {
        const trans = (
          document.getElementById("readingCustomTrans").value || ""
        ).trim();
        const lvl = document.getElementById("readingCustomLevel").value || "C1";
        if (!trans) {
          showToast("Впиши переклад слова українською", "gold");
          document.getElementById("readingCustomTrans").focus();
          return;
        }
        const res = await apiPost("/api/vocab/add", {
          word: selectedCustomWord.word,
          level: lvl,
          translation_uk: trans,
          example: selectedCustomWord.example,
          note: `З тексту: ${activeText.title}`,
          source: "Lesen",
        });
        if (res.error) {
          showToast(res.error, "gold");
          return;
        }
        state = res;
        showToast(
          `📖 «${selectedCustomWord.word}» (${lvl}) додано у словничок!`,
          "blue"
        );
        selectedCustomWord = null;
        renderAll();
        renderModal();
        if (typeof window.autoCompletePillar === "function") {
          await window.autoCompletePillar("capture");
        }
      });
    }

    const customAddSrsBtn = document.getElementById("readingCustomAddSrsBtn");
    if (customAddSrsBtn && selectedCustomWord) {
      customAddSrsBtn.addEventListener("click", async () => {
        const trans = (
          document.getElementById("readingCustomTrans").value || ""
        ).trim();
        const lvl = document.getElementById("readingCustomLevel").value || "C1";
        const cloze = buildClozeExample(
          selectedCustomWord.example,
          selectedCustomWord.word,
          selectedCustomWord.word
        );
        state = await apiPost("/api/srs/add", {
          module: activeText.module || "shared",
          category: "Wortschatz",
          sentence_cloze: cloze,
          answer: selectedCustomWord.word,
          hint_uk: trans,
          translation_uk: trans,
          note: `З тексту: ${activeText.title}`,
        });
        showToast(
          `⚡ «${selectedCustomWord.word}» додано в тренажер карток!`,
          "green"
        );
        selectedCustomWord = null;
        renderAll();
        renderModal();
        if (typeof window.autoCompletePillar === "function") {
          await window.autoCompletePillar("capture");
        }
      });
    }

    const addVocabBtn = document.getElementById("readingAddVocabBtn");
    if (addVocabBtn && selectedItem) {
      addVocabBtn.addEventListener("click", async () => {
        const res = await apiPost("/api/vocab/add", {
          word: selectedItem.word,
          level: selectedItem.level,
          translation_uk: selectedItem.translation_uk,
          example: selectedItem.example,
          note: selectedItem.note || "",
          source: "Lesen",
        });
        if (res.error) {
          showToast(res.error, "gold");
          return;
        }
        state = res;
        showToast(`📖 «${selectedItem.word}» додано у словничок!`, "blue");
        renderAll();
        renderModal();
        if (typeof window.autoCompletePillar === "function") {
          await window.autoCompletePillar("capture");
        }
      });
    }

    const addSrsBtn = document.getElementById("readingAddSrsBtn");
    if (addSrsBtn && selectedItem) {
      addSrsBtn.addEventListener("click", async () => {
        const cloze = buildClozeExample(
          selectedItem.example,
          selectedItem.match,
          selectedItem.word
        );
        const m = cloze.match(/\{\{(.*?)\}\}/);
        const answer = m ? m[1] : selectedItem.word;
        state = await apiPost("/api/srs/add", {
          module: activeText.module || "shared",
          category: "Wortschatz",
          sentence_cloze: cloze,
          answer,
          hint_uk: selectedItem.translation_uk || "",
          translation_uk: selectedItem.translation_uk,
          note: selectedItem.note || `З тексту: ${activeText.title}`,
        });
        showToast(`⚡ «${selectedItem.word}» додано в тренажер карток!`, "green");
        renderAll();
        renderModal();
        if (typeof window.autoCompletePillar === "function") {
          await window.autoCompletePillar("capture");
        }
      });
    }

    body.querySelectorAll("button[data-rq]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const qIdx = Number(btn.dataset.rq);
        const oIdx = Number(btn.dataset.ro);
        quizAnswers[qIdx] = oIdx;
        renderModal();
      });
    });

    document
      .getElementById("readingBackListBtn")
      .addEventListener("click", () => {
        stepMode = "list";
        activeText = null;
        renderModal();
        resetModalScroll();
      });

    const completeBtn = document.getElementById("readingCompleteBtn");
    if (completeBtn) {
      completeBtn.addEventListener("click", async () => {
        if (isDone) {
          closeModal();
          return;
        }
        state = await apiPost("/api/reading/complete", {
          text_id: activeText.id,
        });
        renderAll();
        if (typeof window.autoCompletePillar === "function") {
          await window.autoCompletePillar("input");
        }
        stepMode = "list";
        activeText = null;
        renderModal();
      });
    }
  }

  window.openReadingModal = function () {
    stepMode = "list";
    activeText = null;
    selectedVocabIdx = null;
    quizAnswers = {};
    const overlay = modalEl();
    if (!overlay) return;
    overlay.hidden = false;
    document.body.style.overflow = "hidden";
    renderModal();
    resetModalScroll();
  };

  document.addEventListener("DOMContentLoaded", () => {
    const closeBtn = document.getElementById("readingModalCloseBtn");
    const overlay = modalEl();
    if (closeBtn) closeBtn.addEventListener("click", closeModal);
    if (overlay) {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) closeModal();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && overlay && !overlay.hidden) {
        closeModal();
      }
    });
  });
})();
