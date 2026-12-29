import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../lib/api.js";

const sourceLanguages = {
  kn: { label: "ಕನ್ನಡ", locale: "kn-IN" },
  en: { label: "English", locale: "en-IN" },
  hi: { label: "हिन्दी", locale: "hi-IN" },
};

const copy = {
  en: {
    title: "Speak instead of typing",
    intro: (language) =>
      `Speak in Kannada, English, or Hindi. Review the transcript, translate it into the current app language (${language}), then choose what to put in the field.`,
    sourceLabel: "Spoken language",
    consent:
      "I agree to use browser speech recognition. If I choose Translate, send only the transcript text to Google Gemini and show the result for me to review.",
    privacy:
      "Some browsers send audio to their speech-recognition provider. This app does not save audio. Translation sends the transcript text to Google Gemini; do not dictate sensitive personal information.",
    start: "Start speaking",
    stop: "Stop speaking",
    transcriptLabel: "Recognized words — review or edit",
    translate: (language) => `Translate to ${language}`,
    translatedLabel: (language) => `Translation in ${language} — review or edit`,
    useOriginal: "Use transcript in pandal name",
    useTranslation: "Use translation in pandal name",
    clear: "Clear voice draft",
    noRecognition:
      "Speech recognition is not available in this browser. You can still type the text in the field.",
    consentRequired: "Accept the speech and translation notice before recording or translating.",
    consentWithdrawn: "Consent withdrawn. Listening and any in-progress translation were stopped.",
    listening: (language) => `Listening in ${language}. Speak now.`,
    transcriptReady: "Speech recognized. Review or edit the transcript before using it.",
    emptyTranscript: "No speech was recognized. Try again or type into the field.",
    recognitionError:
      "Speech recognition stopped. Check microphone permission, try again, or type into the field.",
    translationRunning: "Translating the reviewed transcript.",
    translationReady: "Translation ready. Review or edit it before using it.",
    translationError: "Could not translate. Your transcript is still available to edit or use.",
    applyOriginal: "Transcript added to the pandal name field.",
    applyTranslation: "Translation added to the pandal name field.",
    canceled: "Existing pandal name kept.",
    clearStatus: "Voice draft cleared.",
    closed: "Voice input closed; listening and in-progress translation stopped.",
  },
  kn: {
    title: "ಟೈಪ್ ಮಾಡದೆ ಮಾತನಾಡಿ",
    intro: (language) =>
      `ಕನ್ನಡ, ಇಂಗ್ಲಿಷ್ ಅಥವಾ ಹಿಂದಿಯಲ್ಲಿ ಮಾತನಾಡಿ. ಗುರುತಿಸಿದ ಮಾತನ್ನು ಪರಿಶೀಲಿಸಿ, ಪ್ರಸ್ತುತ ಆಪ್ ಭಾಷೆಯಾದ ${language} ಗೆ ಅನುವಾದಿಸಿ, ನಂತರ ನಮೂನೆಗೆ ಯಾವ ಪಠ್ಯ ಸೇರಿಸಬೇಕು ಎಂದು ಆಯ್ಕೆಮಾಡಿ.`,
    sourceLabel: "ಮಾತನಾಡುವ ಭಾಷೆ",
    consent:
      "ಬ್ರೌಸರ್ ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆಗೆ ನಾನು ಒಪ್ಪುತ್ತೇನೆ. ಅನುವಾದ ಆಯ್ಕೆ ಮಾಡಿದರೆ ಮಾತ್ರ, ಗುರುತಿಸಿದ ಪಠ್ಯವನ್ನು Google Gemini ಗೆ ಕಳುಹಿಸಿ ಫಲಿತಾಂಶವನ್ನು ಪರಿಶೀಲಿಸಲು ತೋರಿಸಬಹುದು.",
    privacy:
      "ಕೆಲವು ಬ್ರೌಸರ್‌ಗಳು ಧ್ವನಿಯನ್ನು ತಮ್ಮ ಗುರುತಿಸುವಿಕೆ ಸೇವೆಗೆ ಕಳುಹಿಸಬಹುದು. ಈ ಆಪ್ ಧ್ವನಿ ಉಳಿಸುವುದಿಲ್ಲ. ಅನುವಾದಕ್ಕಾಗಿ ಪಠ್ಯ Google Gemini ಗೆ ಕಳುಹಿಸಲಾಗುತ್ತದೆ; ಸೂಕ್ಷ್ಮ ವೈಯಕ್ತಿಕ ಮಾಹಿತಿಯನ್ನು ಮಾತನಾಡಬೇಡಿ.",
    start: "ಮಾತನಾಡಲು ಪ್ರಾರಂಭಿಸಿ",
    stop: "ಮಾತು ನಿಲ್ಲಿಸಿ",
    transcriptLabel: "ಗುರುತಿಸಿದ ಮಾತು — ಪರಿಶೀಲಿಸಿ ಅಥವಾ ತಿದ್ದಿ",
    translate: (language) => `${language} ಗೆ ಅನುವಾದಿಸಿ`,
    translatedLabel: (language) => `${language} ಅನುವಾದ — ಪರಿಶೀಲಿಸಿ ಅಥವಾ ತಿದ್ದಿ`,
    useOriginal: "ಗುರುತಿಸಿದ ಪಠ್ಯವನ್ನು ಪಂಡಾಲ್ ಹೆಸರಿಗೆ ಬಳಸಿ",
    useTranslation: "ಅನುವಾದವನ್ನು ಪಂಡಾಲ್ ಹೆಸರಿಗೆ ಬಳಸಿ",
    clear: "ಧ್ವನಿ ಪಠ್ಯ ಅಳಿಸಿ",
    noRecognition:
      "ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಇಲ್ಲ. ಪಠ್ಯವನ್ನು ನಮೂನೆಯಲ್ಲಿ ಟೈಪ್ ಮಾಡಬಹುದು.",
    consentRequired: "ರೆಕಾರ್ಡ್ ಅಥವಾ ಅನುವಾದ ಮಾಡುವ ಮೊದಲು ಧ್ವನಿ ಮತ್ತು ಅನುವಾದ ಸೂಚನೆಗೆ ಒಪ್ಪಿ.",
    consentWithdrawn: "ಒಪ್ಪಿಗೆ ಹಿಂಪಡೆಯಲಾಗಿದೆ. ಧ್ವನಿ ಆಲಿಸುವಿಕೆ ಮತ್ತು ನಡೆಯುತ್ತಿದ್ದ ಅನುವಾದ ನಿಲ್ಲಿಸಲಾಗಿದೆ.",
    listening: (language) => `${language} ಭಾಷೆಯಲ್ಲಿ ಕೇಳುತ್ತಿದ್ದೇನೆ. ಈಗ ಮಾತನಾಡಿ.`,
    transcriptReady: "ಮಾತು ಗುರುತಿಸಲಾಗಿದೆ. ಬಳಸುವ ಮೊದಲು ಪರಿಶೀಲಿಸಿ ಅಥವಾ ತಿದ್ದಿ.",
    emptyTranscript: "ಮಾತು ಗುರುತಿಸಲಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.",
    recognitionError:
      "ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ನಿಂತಿದೆ. ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ಪರಿಶೀಲಿಸಿ ಅಥವಾ ಪಠ್ಯ ಟೈಪ್ ಮಾಡಿ.",
    translationRunning: "ಪರಿಶೀಲಿಸಿದ ಪಠ್ಯವನ್ನು ಅನುವಾದಿಸಲಾಗುತ್ತಿದೆ.",
    translationReady: "ಅನುವಾದ ಸಿದ್ಧ. ಬಳಸುವ ಮೊದಲು ಪರಿಶೀಲಿಸಿ ಅಥವಾ ತಿದ್ದಿ.",
    translationError: "ಅನುವಾದ ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಗುರುತಿಸಿದ ಪಠ್ಯವನ್ನು ತಿದ್ದಬಹುದು ಅಥವಾ ಬಳಸಬಹುದು.",
    applyOriginal: "ಗುರುತಿಸಿದ ಪಠ್ಯವನ್ನು ಪಂಡಾಲ್ ಹೆಸರಿಗೆ ಸೇರಿಸಲಾಗಿದೆ.",
    applyTranslation: "ಅನುವಾದವನ್ನು ಪಂಡಾಲ್ ಹೆಸರಿಗೆ ಸೇರಿಸಲಾಗಿದೆ.",
    canceled: "ಈಗಿರುವ ಪಂಡಾಲ್ ಹೆಸರು ಹಾಗೆಯೇ ಉಳಿಸಲಾಗಿದೆ.",
    clearStatus: "ಧ್ವನಿ ಕರಡು ಅಳಿಸಲಾಗಿದೆ.",
    closed: "ಧ್ವನಿ ನಮೂದು ಮುಚ್ಚಲಾಗಿದೆ; ಕೇಳುವಿಕೆ ಮತ್ತು ನಡೆಯುತ್ತಿದ್ದ ಅನುವಾದ ನಿಲ್ಲಿಸಲಾಗಿದೆ.",
  },
};

function recognitionConstructor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function VoiceToText({
  uiLanguage,
  targetLabel,
  onApply,
  onAnnouncement,
}) {
  const text = copy[uiLanguage];
  const targetLanguage = sourceLanguages[uiLanguage];
  const [sourceLanguage, setSourceLanguage] = useState(uiLanguage);
  const [consent, setConsent] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [translatedText, setTranslatedText] = useState("");
  const [translatedLanguage, setTranslatedLanguage] = useState("");
  const [translationLoading, setTranslationLoading] = useState(false);
  const [error, setError] = useState("");
  const recognitionRef = useRef(null);
  const translationControllerRef = useRef(null);
  const translationSequenceRef = useRef(0);
  const targetLanguageRef = useRef(uiLanguage);
  const previousTargetLanguageRef = useRef(uiLanguage);
  targetLanguageRef.current = uiLanguage;

  useEffect(
    () => () => {
      recognitionRef.current?.abort();
      translationControllerRef.current?.abort();
      translationSequenceRef.current += 1;
    },
    [],
  );

  useEffect(() => {
    if (previousTargetLanguageRef.current === uiLanguage) return;
    previousTargetLanguageRef.current = uiLanguage;
    translationControllerRef.current?.abort();
    translationSequenceRef.current += 1;
    setTranslationLoading(false);
  }, [uiLanguage]);

  function announce(message) {
    onAnnouncement(message);
  }

  function startOrStopRecognition() {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      announce(text.transcriptReady);
      return;
    }
    if (!consent) {
      announce(text.consentRequired);
      return;
    }
    const Recognition = recognitionConstructor();
    if (!Recognition) {
      setError(text.noRecognition);
      announce(text.noRecognition);
      return;
    }

    setError("");
    const recognition = new Recognition();
    recognition.lang = sourceLanguages[sourceLanguage].locale;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;
    recognition.onresult = (event) => {
      const result = event.results?.[0]?.[0]?.transcript?.trim() || "";
      if (!result) {
        announce(text.emptyTranscript);
        return;
      }
      setTranscript((current) => current ? `${current} ${result}` : result);
      setTranslatedText("");
      setTranslatedLanguage("");
      announce(text.transcriptReady);
    };
    recognition.onerror = (event) => {
      if (event.error === "aborted") return;
      setError(text.recognitionError);
      announce(text.recognitionError);
    };
    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };
    try {
      recognition.start();
      setListening(true);
      announce(text.listening(sourceLanguages[sourceLanguage].label));
    } catch {
      setListening(false);
      recognitionRef.current = null;
      setError(text.recognitionError);
      announce(text.recognitionError);
    }
  }

  function updateTranscript(value) {
    translationControllerRef.current?.abort();
    translationSequenceRef.current += 1;
    setTranslationLoading(false);
    setTranslatedText("");
    setTranslatedLanguage("");
    setTranscript(value);
  }

  function updateSourceLanguage(value) {
    translationControllerRef.current?.abort();
    translationSequenceRef.current += 1;
    setTranslationLoading(false);
    setTranslatedText("");
    setTranslatedLanguage("");
    setSourceLanguage(value);
  }

  function updateConsent(accepted) {
    setConsent(accepted);
    if (accepted) return;
    recognitionRef.current?.abort();
    translationControllerRef.current?.abort();
    translationSequenceRef.current += 1;
    setListening(false);
    setTranslationLoading(false);
    announce(text.consentWithdrawn);
  }

  async function translateTranscript() {
    if (translationLoading) return;
    if (!consent) {
      announce(text.consentRequired);
      return;
    }
    const reviewedTranscript = transcript.trim();
    if (!reviewedTranscript) {
      announce(text.emptyTranscript);
      return;
    }

    translationControllerRef.current?.abort();
    const controller = new AbortController();
    translationControllerRef.current = controller;
    const sequence = ++translationSequenceRef.current;
    const target = targetLanguageRef.current;
    setTranslationLoading(true);
    setError("");
    announce(text.translationRunning);
    try {
      const result = await apiFetch("/translation/translate", {
        method: "POST",
        signal: controller.signal,
        body: JSON.stringify({
          text: reviewedTranscript,
          source_language: sourceLanguage,
          target_language: target,
        }),
      });
      if (
        controller.signal.aborted ||
        sequence !== translationSequenceRef.current ||
        target !== targetLanguageRef.current
      ) {
        return;
      }
      setTranslatedText(result.translated_text);
      setTranslatedLanguage(result.target_language);
      announce(text.translationReady);
    } catch {
      if (controller.signal.aborted) return;
      setError(text.translationError);
      announce(text.translationError);
    } finally {
      if (sequence === translationSequenceRef.current) {
        setTranslationLoading(false);
        translationControllerRef.current = null;
      }
    }
  }

  function applyText(value, status) {
    const selectedText = value.trim();
    if (!selectedText) return;
    if (onApply(selectedText) === false) {
      announce(text.canceled);
      return;
    }
    announce(status);
  }

  function clearDraft() {
    recognitionRef.current?.abort();
    translationControllerRef.current?.abort();
    translationSequenceRef.current += 1;
    setListening(false);
    setTranslationLoading(false);
    setTranscript("");
    setTranslatedText("");
    setTranslatedLanguage("");
    setError("");
    setConsent(false);
    announce(text.clearStatus);
  }

  function handlePanelToggle(event) {
    if (event.currentTarget.open) return;
    recognitionRef.current?.abort();
    translationControllerRef.current?.abort();
    translationSequenceRef.current += 1;
    setListening(false);
    setTranslationLoading(false);
    announce(text.closed);
  }

  return (
    <details
      className="voice-to-text"
      aria-busy={translationLoading}
      onToggle={handlePanelToggle}
    >
      <summary>{text.title}</summary>
      <p className="voice-target"><strong>{targetLabel}</strong></p>
      <p>{text.intro(targetLanguage.label)}</p>
      <p className="voice-note">{text.privacy}</p>
      <label className="language-control" htmlFor="speech-source-language">
        {text.sourceLabel}
        <select
          id="speech-source-language"
          value={sourceLanguage}
          disabled={listening || translationLoading}
          onChange={(event) => updateSourceLanguage(event.target.value)}
        >
          {Object.entries(sourceLanguages).map(([code, language]) => (
            <option key={code} value={code}>
              {language.label}
            </option>
          ))}
        </select>
      </label>
      <label className="voice-consent">
        <input
          type="checkbox"
          checked={consent}
          onChange={(event) => updateConsent(event.target.checked)}
        />
        <span>{text.consent}</span>
      </label>
      <div className="voice-actions">
        <button type="button" className="voice-button" onClick={startOrStopRecognition}>
          {listening ? text.stop : text.start}
        </button>
        <button
          type="button"
          className="secondary-button"
          onClick={translateTranscript}
        >
          {translationLoading ? text.translationRunning : text.translate(targetLanguage.label)}
        </button>
        <button
          type="button"
          className="secondary-button"
          onClick={clearDraft}
        >
          {text.clear}
        </button>
      </div>
      {transcript && (
        <div className="voice-draft">
          <label htmlFor="voice-transcript">{text.transcriptLabel}</label>
          <textarea
            id="voice-transcript"
            lang={sourceLanguages[sourceLanguage].locale}
            rows={3}
            maxLength={1500}
            value={transcript}
            onChange={(event) => updateTranscript(event.target.value)}
          />
          <button
            type="button"
            className="secondary-button"
            onClick={() => applyText(transcript, text.applyOriginal)}
          >
            {text.useOriginal}
          </button>
        </div>
      )}
      {translatedText && (
        <div className="voice-draft">
          <label htmlFor="voice-translation">
            {text.translatedLabel(sourceLanguages[translatedLanguage].label)}
          </label>
          <textarea
            id="voice-translation"
            lang={sourceLanguages[translatedLanguage].locale}
            rows={3}
            maxLength={1500}
            value={translatedText}
            onChange={(event) => setTranslatedText(event.target.value)}
          />
          <button
            type="button"
            className="primary-button"
            onClick={() => applyText(translatedText, text.applyTranslation)}
          >
            {text.useTranslation}
          </button>
        </div>
      )}
      {error && <p className="error-message">{error}</p>}
    </details>
  );
}
