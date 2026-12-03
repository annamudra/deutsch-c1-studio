/* Browser-native German Text-to-Speech (Web Speech API, de-DE) */

(function () {
  let activeButton = null;
  let cachedVoice = null;

  function pickGermanVoice() {
    if (!("speechSynthesis" in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    if (voices.length === 0) return null;

    const exact = voices.find(
      (v) => v.lang && v.lang.toLowerCase().replace("_", "-") === "de-de"
    );
    if (exact) return exact;

    const anyDe = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("de"));
    return anyDe || null;
  }

  if ("speechSynthesis" in window) {
    cachedVoice = pickGermanVoice();
    if (typeof window.speechSynthesis.addEventListener === "function") {
      window.speechSynthesis.addEventListener("voiceschanged", () => {
        cachedVoice = pickGermanVoice();
      });
    }
  }

  function clearActiveButton() {
    if (activeButton) {
      activeButton.classList.remove("speaking");
      activeButton = null;
    }
  }

  function stopGermanSpeech() {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    clearActiveButton();
  }

  function cleanGermanText(rawText, maskCloze) {
    let text = String(rawText || "");
    if (maskCloze) {
      text = text.replace(/\{\{.*?\}\}/g, " ... ");
    } else {
      text = text.replace(/\{\{(.*?)\}\}/g, "$1");
    }
    return text.replace(/\s+/g, " ").trim();
  }

  function speakGerman(rawText, buttonEl, options = {}) {
    if (!("speechSynthesis" in window)) {
      if (typeof showToast === "function") {
        showToast("Цей браузер не підтримує вбудовану озвучку.", "gold");
      }
      return;
    }

    // Toggle off if clicking the currently speaking button
    if (buttonEl && activeButton === buttonEl && window.speechSynthesis.speaking) {
      stopGermanSpeech();
      return;
    }

    const text = cleanGermanText(rawText, Boolean(options.maskCloze));
    if (!text) return;

    window.speechSynthesis.cancel();
    clearActiveButton();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "de-DE";
    utterance.rate = options.rate || 0.94;
    utterance.pitch = 1.0;

    if (!cachedVoice) {
      cachedVoice = pickGermanVoice();
    }
    if (cachedVoice) {
      utterance.voice = cachedVoice;
    }

    if (buttonEl) {
      activeButton = buttonEl;
      buttonEl.classList.add("speaking");
    }

    utterance.onend = () => {
      if (activeButton === buttonEl) {
        clearActiveButton();
      }
    };
    utterance.onerror = () => {
      if (activeButton === buttonEl) {
        clearActiveButton();
      }
    };

    window.speechSynthesis.speak(utterance);
  }

  document.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-speak]");
    if (!btn) return;
    event.preventDefault();
    event.stopPropagation();
    const maskCloze = btn.dataset.speakMask === "true";
    speakGerman(btn.dataset.speak || "", btn, { maskCloze });
  });

  window.speakGerman = speakGerman;
  window.stopGermanSpeech = stopGermanSpeech;
})();
