/* Browser-native German Text-to-Speech (Web Speech API, de-DE)
 * Features: sentence chunking (avoids Chrome 15s cutoff on long Hören texts),
 * pause/resume, natural de-DE voice ranking, and user voice/speed preferences.
 */

(function () {
  const VOICE_STORAGE_KEY = "c1_tts_voice";
  const RATE_STORAGE_KEY = "c1_tts_rate";

  let activeButton = null;
  let cachedVoice = null;
  let sessionCounter = 0;
  let isSpeaking = false;
  let isPaused = false;
  let currentChunks = [];
  let currentChunkIdx = 0;
  let currentOptions = {};

  function getSavedVoiceURI() {
    try {
      return localStorage.getItem(VOICE_STORAGE_KEY) || "";
    } catch {
      return "";
    }
  }

  function getSavedRate() {
    try {
      const raw = Number(localStorage.getItem(RATE_STORAGE_KEY));
      if (Number.isFinite(raw) && raw >= 0.6 && raw <= 1.4) return raw;
    } catch {
      // ignore
    }
    return 0.94;
  }

  function scoreVoice(v) {
    const lang = String(v.lang || "").toLowerCase().replace("_", "-");
    const name = String(v.name || "").toLowerCase();
    let score = 0;
    if (lang === "de-de") score += 35;
    else if (lang.startsWith("de")) score += 20;
    else return -100;

    if (/enhanced|premium|natural|neural|online/.test(name)) score += 45;
    if (/google\s+deutsch|google\s+de/.test(name)) score += 38;
    if (/anna|markus|petra|viktor|yannick|katja|conrad|amala|florian|seraphina|vicki/.test(name)) score += 25;
    if (v.localService) score += 6;
    if (/compact|espeak|eloquence|albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox/.test(name)) score -= 50;
    return score;
  }

  function getGermanVoices() {
    if (!("speechSynthesis" in window)) return [];
    const voices = window.speechSynthesis.getVoices() || [];
    return voices
      .filter((v) => v && v.lang && String(v.lang).toLowerCase().startsWith("de"))
      .slice()
      .sort((a, b) => scoreVoice(b) - scoreVoice(a));
  }

  function pickGermanVoice() {
    const deVoices = getGermanVoices();
    if (deVoices.length === 0) return null;
    const savedUri = getSavedVoiceURI();
    if (savedUri) {
      const match = deVoices.find((v) => v.voiceURI === savedUri || v.name === savedUri);
      if (match) return match;
    }
    return deVoices[0];
  }

  if ("speechSynthesis" in window) {
    cachedVoice = pickGermanVoice();
    if (typeof window.speechSynthesis.addEventListener === "function") {
      window.speechSynthesis.addEventListener("voiceschanged", () => {
        cachedVoice = pickGermanVoice();
        window.dispatchEvent(new CustomEvent("c1-voices-updated"));
      });
    }
  }

  function clearActiveButton() {
    if (activeButton) {
      activeButton.classList.remove("speaking", "paused");
      activeButton = null;
    }
  }

  function emitStateChange() {
    window.dispatchEvent(
      new CustomEvent("c1-speech-state", {
        detail: {
          speaking: isSpeaking,
          paused: isPaused,
          chunkIndex: currentChunkIdx,
          chunkTotal: currentChunks.length,
        },
      })
    );
  }

  function stopGermanSpeech() {
    sessionCounter += 1;
    isSpeaking = false;
    isPaused = false;
    currentChunks = [];
    currentChunkIdx = 0;
    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    clearActiveButton();
    emitStateChange();
  }

  function pauseGermanSpeech() {
    if (!("speechSynthesis" in window) || !isSpeaking || isPaused) return false;
    try {
      window.speechSynthesis.pause();
      isPaused = true;
      if (activeButton) activeButton.classList.add("paused");
      emitStateChange();
      return true;
    } catch {
      return false;
    }
  }

  function resumeGermanSpeech() {
    if (!("speechSynthesis" in window) || !isSpeaking || !isPaused) return false;
    try {
      window.speechSynthesis.resume();
      isPaused = false;
      if (activeButton) activeButton.classList.remove("paused");
      emitStateChange();
      return true;
    } catch {
      return false;
    }
  }

  function togglePauseGermanSpeech() {
    if (!isSpeaking) return false;
    return isPaused ? resumeGermanSpeech() : pauseGermanSpeech();
  }

  function cleanGermanText(rawText, maskCloze) {
    let text = String(rawText || "");
    if (maskCloze) {
      text = text.replace(/\{\{.*?\}\}/g, " ... ");
    } else {
      text = text.replace(/\{\{(.*?)\}\}/g, "$1");
    }
    return text.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim();
  }

  function splitIntoChunks(text, maxLen = 185) {
    const clean = String(text || "").trim();
    if (!clean) return [];
    if (clean.length <= maxLen) return [clean];

    // Split by paragraphs and sentence boundaries while preserving punctuation
    const rawParts = clean
      .split(/\n+/)
      .flatMap((para) =>
        para
          .trim()
          .split(/(?<=[.!?…])\s+/)
          .map((s) => s.trim())
          .filter(Boolean)
      );

    const chunks = [];
    for (const sentence of rawParts) {
      if (sentence.length <= maxLen) {
        if (chunks.length > 0 && chunks[chunks.length - 1].length + sentence.length + 1 <= maxLen && chunks[chunks.length - 1].length < 60) {
          chunks[chunks.length - 1] += " " + sentence;
        } else {
          chunks.push(sentence);
        }
      } else {
        // Split very long German sentences on commas / semicolons / colons
        const subParts = sentence.split(/(?<=[,;:])\s+/);
        let buf = "";
        for (const sub of subParts) {
          if (buf && buf.length + sub.length + 1 > maxLen) {
            chunks.push(buf.trim());
            buf = sub;
          } else {
            buf = buf ? `${buf} ${sub}` : sub;
          }
        }
        if (buf.trim()) chunks.push(buf.trim());
      }
    }
    return chunks.length ? chunks : [clean];
  }

  function speakChunk(sessionId) {
    if (sessionId !== sessionCounter) return;
    if (currentChunkIdx >= currentChunks.length) {
      const doneCb = currentOptions.onEnd;
      isSpeaking = false;
      isPaused = false;
      clearActiveButton();
      emitStateChange();
      if (typeof doneCb === "function") doneCb();
      return;
    }

    const chunkText = currentChunks[currentChunkIdx];
    const utterance = new SpeechSynthesisUtterance(chunkText);
    utterance.lang = "de-DE";
    utterance.rate = currentOptions.rate || getSavedRate();
    utterance.pitch = 1.0;

    if (!cachedVoice) {
      cachedVoice = pickGermanVoice();
    }
    if (cachedVoice) {
      utterance.voice = cachedVoice;
    }

    if (typeof currentOptions.onProgress === "function") {
      currentOptions.onProgress(currentChunkIdx + 1, currentChunks.length);
    }
    emitStateChange();

    utterance.onend = () => {
      if (sessionId !== sessionCounter) return;
      currentChunkIdx += 1;
      speakChunk(sessionId);
    };
    utterance.onerror = () => {
      if (sessionId !== sessionCounter) return;
      isSpeaking = false;
      isPaused = false;
      clearActiveButton();
      emitStateChange();
    };

    window.speechSynthesis.speak(utterance);
  }

  function speakGerman(rawText, buttonOrOptions, maybeOptions) {
    if (!("speechSynthesis" in window)) {
      if (typeof showToast === "function") {
        showToast("Цей браузер не підтримує вбудовану озвучку.", "gold");
      }
      return;
    }

    let buttonEl = null;
    let options = {};
    if (buttonOrOptions && typeof buttonOrOptions === "object" && !(buttonOrOptions instanceof Element)) {
      options = buttonOrOptions;
    } else {
      buttonEl = buttonOrOptions || null;
      options = maybeOptions || {};
    }

    // Toggle off if clicking the currently speaking button
    if (buttonEl && activeButton === buttonEl && (isSpeaking || window.speechSynthesis.speaking)) {
      stopGermanSpeech();
      return;
    }

    const text = cleanGermanText(rawText, Boolean(options.maskCloze));
    if (!text) return;

    stopGermanSpeech();
    const mySession = sessionCounter;

    currentChunks = splitIntoChunks(text);
    currentChunkIdx = 0;
    currentOptions = { ...options };
    isSpeaking = true;
    isPaused = false;
    cachedVoice = pickGermanVoice();

    if (buttonEl) {
      activeButton = buttonEl;
      buttonEl.classList.add("speaking");
    }

    speakChunk(mySession);
  }

  function setSpeechPrefs({ voiceURI, rate } = {}) {
    if (voiceURI !== undefined) {
      try {
        if (voiceURI) localStorage.setItem(VOICE_STORAGE_KEY, String(voiceURI));
        else localStorage.removeItem(VOICE_STORAGE_KEY);
      } catch {
        // ignore
      }
      cachedVoice = pickGermanVoice();
    }
    if (rate !== undefined) {
      const num = Number(rate);
      if (Number.isFinite(num) && num >= 0.6 && num <= 1.4) {
        try {
          localStorage.setItem(RATE_STORAGE_KEY, String(num));
        } catch {
          // ignore
        }
      }
    }
    window.dispatchEvent(new CustomEvent("c1-speech-prefs-changed"));
  }

  function getSpeechPrefs() {
    return {
      voiceURI: getSavedVoiceURI(),
      activeVoiceName: (pickGermanVoice() || {}).name || "Системний голос de-DE",
      rate: getSavedRate(),
    };
  }

  document.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-speak]");
    if (!btn) return;
    event.preventDefault();
    event.stopPropagation();
    const maskCloze = btn.dataset.speakMask === "true";
    speakGerman(btn.dataset.speak || "", btn, { maskCloze });
  });

  function buildVoiceOptionsHtml() {
    const voices = getGermanVoices();
    const prefs = getSpeechPrefs();
    const esc = (s) =>
      String(s || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    const opts = [
      `<option value="" ${!prefs.voiceURI ? "selected" : ""}>Авто (${esc(prefs.activeVoiceName)})</option>`,
    ];
    for (const v of voices) {
      const sel = prefs.voiceURI && (prefs.voiceURI === v.voiceURI || prefs.voiceURI === v.name) ? "selected" : "";
      opts.push(`<option value="${esc(v.voiceURI || v.name)}" ${sel}>${esc(v.name)} (${esc(v.lang)})</option>`);
    }
    return opts.join("");
  }

  function renderSpeechPrefsControl(container) {
    if (!container) return;
    const prefs = getSpeechPrefs();
    container.innerHTML = `
      <div class="speech-prefs-bar">
        <label class="speech-pref-field">
          <span>🔊 Голос de-DE:</span>
          <select data-speech-voice-select>${buildVoiceOptionsHtml()}</select>
        </label>
        <label class="speech-pref-field">
          <span>Темп:</span>
          <select data-speech-rate-select>
            <option value="0.82" ${prefs.rate <= 0.85 ? "selected" : ""}>0.82× Повільно</option>
            <option value="0.94" ${prefs.rate > 0.85 && prefs.rate < 1.02 ? "selected" : ""}>0.94× Норма</option>
            <option value="1.08" ${prefs.rate >= 1.02 ? "selected" : ""}>1.08× Темп C1</option>
          </select>
        </label>
        <button type="button" class="btn secondary sm" data-speech-test-btn>▶ Тест</button>
      </div>
    `;
    const voiceSel = container.querySelector("[data-speech-voice-select]");
    const rateSel = container.querySelector("[data-speech-rate-select]");
    const testBtn = container.querySelector("[data-speech-test-btn]");
    if (voiceSel) {
      voiceSel.addEventListener("change", () => {
        setSpeechPrefs({ voiceURI: voiceSel.value });
      });
    }
    if (rateSel) {
      rateSel.addEventListener("change", () => {
        setSpeechPrefs({ rate: Number(rateSel.value) });
      });
    }
    if (testBtn) {
      testBtn.addEventListener("click", () => {
        speakGerman(
          "In Anbetracht der aktuellen Entwicklungen lässt sich festhalten, dass lebenslanges Lernen immer wichtiger wird.",
          testBtn
        );
      });
    }
  }

  window.speakGerman = speakGerman;
  window.speakGermanText = speakGerman;
  window.stopGermanSpeech = stopGermanSpeech;
  window.pauseGermanSpeech = pauseGermanSpeech;
  window.resumeGermanSpeech = resumeGermanSpeech;
  window.togglePauseGermanSpeech = togglePauseGermanSpeech;
  window.getGermanVoices = getGermanVoices;
  window.getSpeechPrefs = getSpeechPrefs;
  window.setSpeechPrefs = setSpeechPrefs;
  window.renderSpeechPrefsControl = renderSpeechPrefsControl;
  window.isGermanSpeaking = () => isSpeaking;
  window.isGermanPaused = () => isPaused;
})();
