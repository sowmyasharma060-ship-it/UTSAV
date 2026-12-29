import { useRef, useState } from "react";

const helpInstructions = {
  kn: "ಶಿವಮೊಗ್ಗ ಗಣಪತಿ ಸುರಕ್ಷತಾ ನಕ್ಷೆ. ಆರಂಭ ಮತ್ತು ಗಮ್ಯಸ್ಥಾನ ಆಯ್ಕೆಮಾಡಿ. ನಂತರ ರಸ್ತೆ ಮಾರ್ಗ ಪರಿಶೀಲಿಸಿ ಅಥವಾ ಸಿಮ್ಯುಲೇಶನ್ ನಡೆಸಿ. ಸಹಾಯ ಬೇಕಾದರೆ, ಸಹಾಯ ಎಂದು ಹೇಳಿ.",
  en: "Choose a start and destination on the map, or enter coordinates in the labelled fields. Then check the road route or run a simulation. Say choose start, choose destination, run simulation, or help.",
};

const languageOptions = {
  kn: {
    locale: "kn-IN",
    name: "ಕನ್ನಡ",
    eyebrow: "ಐಚ್ಛಿಕ ಧ್ವನಿ ಸಹಾಯ",
    title: "ಕೇಳಿ ಅಥವಾ ಮಾತನಾಡಿ",
    languageLabel: "ಆಪ್ ಭಾಷೆ",
    help:
      "ಹಂತ ಹಂತದ ಸೂಚನೆಗಳನ್ನು ಕೇಳಿ ಅಥವಾ ಚಿಕ್ಕ ಆಜ್ಞೆ ನೀಡಿ. “ಸಿಮ್ಯುಲೇಶನ್ ನಡೆಸಿ” ಎಂದರೆ ಪರೀಕ್ಷೆ ಉಳಿಸಲಾಗುತ್ತದೆ. ಅಳಿಸುವ ಮೊದಲು ದೃಢೀಕರಣ ಕೇಳಲಾಗುತ್ತದೆ.",
    listen: "ಸೂಚನೆಗಳನ್ನು ಕೇಳಿ",
    speak: "ಆಜ್ಞೆ ನೀಡಿ",
    stop: "ಕೇಳುವುದನ್ನು ನಿಲ್ಲಿಸಿ",
    listenUpdate: "ಇತ್ತೀಚಿನ ಮಾಹಿತಿಯನ್ನು ಕೇಳಿ",
    instructions: helpInstructions.kn,
    commandsText:
      "ಹೀಗೆ ಹೇಳಿ: “ಆರಂಭದ ಸ್ಥಳ”, “ಗಮ್ಯಸ್ಥಾನ”, “ಮಾರ್ಗ ಪರಿಶೀಲಿಸಿ”, “ಸಿಮ್ಯುಲೇಶನ್ ನಡೆಸಿ” ಅಥವಾ “ಸಹಾಯ”.",
    commands: [
      { phrases: ["ಆರಂಭದ ಸ್ಥಳ", "ಪ್ರಾರಂಭ ಸ್ಥಳ"], action: "choose-start" },
      { phrases: ["ಗಮ್ಯಸ್ಥಾನ", "ಕೊನೆಯ ಸ್ಥಳ"], action: "choose-end" },
      { phrases: ["ಮಾರ್ಗ ಪರಿಶೀಲಿಸಿ"], action: "check-route" },
      { phrases: ["ಸಿಮ್ಯುಲೇಶನ್ ನಡೆಸಿ"], action: "run" },
      { phrases: ["ಸಹಾಯ", "ಮಾರ್ಗದರ್ಶನ"], action: "help" },
    ],
    privacy:
      "ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ನಿಮ್ಮ ಬ್ರೌಸರ್ ಅಥವಾ ಅದರ ಸೇವೆಯಿಂದ ಪ್ರಕ್ರಿಯೆಯಾಗಬಹುದು; ಈ ಆಪ್ ಧ್ವನಿ ರೆಕಾರ್ಡಿಂಗ್ ಉಳಿಸುವುದಿಲ್ಲ. ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ಮತ್ತು ಇಂಟರ್ನೆಟ್ ಬೇಕಾಗಬಹುದು. ಫೋನ್‌ನಲ್ಲಿ HTTPS ಬಳಸಿ. ಬಟನ್‌ಗಳು ಮತ್ತು ಸ್ಥಳ ನಮೂದುಗಳನ್ನೂ ಬಳಸಬಹುದು.",
    initial: "ಕನ್ನಡ ಧ್ವನಿ ಆಯ್ಕೆ ಮಾಡಲಾಗಿದೆ.",
    unavailable:
      "ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಲಭ್ಯವಿಲ್ಲ. ನಕ್ಷೆ ಅಥವಾ ಸ್ಥಳ ನಮೂದು ಬಳಸಿ.",
    playbackUnavailable:
      "ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಧ್ವನಿ ಓದು ಲಭ್ಯವಿಲ್ಲ. ಕೆಳಗಿನ ನಕ್ಷೆ ಮತ್ತು ಹೆಸರಿರುವ ನಮೂದುಗಳನ್ನು ಬಳಸಿ.",
    listeningCommand: "ಕನ್ನಡದಲ್ಲಿ ಚಿಕ್ಕ ಆಜ್ಞೆ ಕೇಳುತ್ತಿದ್ದೇನೆ.",
    empty: "ಮಾತು ಗುರುತಿಸಲಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ನಮೂದು ಬಳಸಿ.",
    notRecognized:
      "ಆಜ್ಞೆ ತಿಳಿಯಲಿಲ್ಲ. ಆರಂಭದ ಸ್ಥಳ, ಗಮ್ಯಸ್ಥಾನ, ಮಾರ್ಗ ಪರಿಶೀಲಿಸಿ, ಸಿಮ್ಯುಲೇಶನ್ ನಡೆಸಿ ಅಥವಾ ಸಹಾಯ ಎಂದು ಹೇಳಿ.",
    denied: "ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ಬ್ರೌಸರ್ ಅನುಮತಿ ಬದಲಿಸಿ ಅಥವಾ ನಕ್ಷೆ ಬಳಸಿ.",
    noSpeech: "ಮಾತು ಕೇಳಿಸಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ನಕ್ಷೆ ಬಳಸಿ.",
    stoppedError: "ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ನಿಂತಿತು. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ನಕ್ಷೆ ಬಳಸಿ.",
    startError: "ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಆರಂಭವಾಗಲಿಲ್ಲ. ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ಪರಿಶೀಲಿಸಿ.",
    stopped: "ಕೇಳುವುದನ್ನು ನಿಲ್ಲಿಸಲಾಗಿದೆ.",
    speaking: "ಕನ್ನಡದಲ್ಲಿ ಸೂಚನೆಗಳನ್ನು ಓದುತ್ತಿದ್ದೇನೆ.",
    updateUnavailable: "ಇತ್ತೀಚಿನ ಮಾಹಿತಿಯನ್ನು ಧ್ವನಿಯಲ್ಲಿ ಓದಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.",
  },
  en: {
    locale: "en-IN",
    name: "English",
    eyebrow: "OPTIONAL VOICE HELP",
    title: "Listen or speak",
    languageLabel: "App language",
    help:
      "Listen to step-by-step help or speak a short command. Saying “run simulation” saves a test run. Reset always asks for confirmation.",
    listen: "Listen to instructions",
    speak: "Speak a command",
    stop: "Stop listening",
    listenUpdate: "Listen to latest update",
    instructions: helpInstructions.en,
    commandsText:
      "Try: “choose start”, “choose destination”, “check route”, “run simulation”, or “help”.",
    commands: [
      { phrases: ["choose start", "start location"], action: "choose-start" },
      { phrases: ["choose destination", "end location"], action: "choose-end" },
      { phrases: ["check route"], action: "check-route" },
      { phrases: ["run simulation"], action: "run" },
      { phrases: ["help", "repeat instructions"], action: "help" },
    ],
    privacy:
      "Speech recognition may be processed by your browser or its service; this app does not save audio recordings. Microphone permission and internet may be required. Use HTTPS on a phone. Buttons and coordinate fields are also available.",
    initial: "English voice selected.",
    unavailable:
      "Voice recognition is unavailable in this browser. Use the map or coordinate fields.",
    playbackUnavailable:
      "Spoken playback is unavailable in this browser. Use the map and labelled fields below.",
    listeningCommand: "Listening for a short command in English.",
    empty: "No speech was recognised. Try again or use the fields.",
    notRecognized:
      "Command not recognised. Say choose start, choose destination, check route, run simulation, or help.",
    denied:
      "Microphone access was denied. Change browser permission or use the map and coordinate fields.",
    noSpeech: "No speech was detected. Try again or use the map and coordinate fields.",
    stoppedError:
      "Voice recognition stopped. Try again or use the map and coordinate fields.",
    startError:
      "Voice recognition could not start. Check microphone permission or use the fields.",
    stopped: "Stopped listening.",
    speaking: "Speaking instructions in English.",
    updateUnavailable: "The latest update could not be read aloud.",
  },
};

function speak(text, locale) {
  if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
    return false;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = locale;
  utterance.rate = 0.88;
  window.speechSynthesis.speak(utterance);
  return true;
}

function recognitionConstructor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function VoiceAssist({
  language,
  onLanguageChange,
  onCommand,
  onAnnouncement,
  latestUpdate,
}) {
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState("");
  const recognitionRef = useRef(null);
  const selectedLanguage = languageOptions[language];

  function publish(text) {
    setMessage(text);
    onAnnouncement(text);
  }

  function replayInstructions() {
    if (speak(selectedLanguage.instructions, selectedLanguage.locale)) {
      publish(selectedLanguage.speaking);
    } else {
      publish(selectedLanguage.playbackUnavailable);
    }
  }

  function listenToUpdate() {
    const text = latestUpdate || message || helpInstructions[language];
    if (speak(text, selectedLanguage.locale)) return;
    publish(selectedLanguage.updateUnavailable);
  }

  function startListening() {
    const Recognition = recognitionConstructor();
    if (!Recognition) {
      publish(selectedLanguage.unavailable);
      return;
    }

    if (recognitionRef.current) recognitionRef.current.abort();
    const recognition = new Recognition();
    recognition.lang = selectedLanguage.locale;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;
    setListening(true);
    publish(selectedLanguage.listeningCommand);

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim();
      if (!transcript) {
        publish(selectedLanguage.empty);
        return;
      }
      const normalized = transcript.toLocaleLowerCase().replace(/[.,!?]/g, "").trim();
      const command = selectedLanguage.commands.find((candidate) =>
        candidate.phrases.some((phrase) => normalized.includes(phrase)),
      );
      if (!command) {
        publish(`${selectedLanguage.notRecognized} ${transcript}`);
        return;
      }
      if (command.action === "help") {
        replayInstructions();
        return;
      }
      onCommand(command.action);
    };

    recognition.onerror = (event) => {
      const errorMessage =
        event.error === "not-allowed"
          ? selectedLanguage.denied
          : event.error === "no-speech"
            ? selectedLanguage.noSpeech
            : selectedLanguage.stoppedError;
      publish(errorMessage);
    };

    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };

    try {
      recognition.start();
    } catch {
      setListening(false);
      recognitionRef.current = null;
      publish(selectedLanguage.startError);
    }
  }

  function stopListening() {
    recognitionRef.current?.stop();
    setListening(false);
    publish(selectedLanguage.stopped);
  }

  return (
    <section className="voice-panel" aria-labelledby="voice-title" lang={language === "kn" ? "kn" : "en"}>
      <div className="voice-heading">
        <div>
          <p className="eyebrow">{selectedLanguage.eyebrow}</p>
          <h2 id="voice-title">{selectedLanguage.title}</h2>
        </div>
        <label className="language-control" htmlFor="voice-language">
          {selectedLanguage.languageLabel}
          <select
            id="voice-language"
            value={language}
            onChange={(event) => {
              onLanguageChange(event.target.value);
              setMessage("");
            }}
          >
            <option value="kn">ಕನ್ನಡ (Kannada)</option>
            <option value="en">English</option>
          </select>
        </label>
      </div>
      <p>{selectedLanguage.help}</p>
      <div className="voice-actions">
        <button type="button" className="voice-button" onClick={replayInstructions}>
          <span aria-hidden="true">🔊</span>
          {selectedLanguage.listen}
        </button>
        <button
          type="button"
          className="voice-button"
          onClick={startListening}
          disabled={listening}
        >
          <span aria-hidden="true">🎙️</span>
          {selectedLanguage.speak}
        </button>
        <button
          type="button"
          className="secondary-button"
          onClick={listenToUpdate}
          disabled={!latestUpdate && !message}
        >
          {selectedLanguage.listenUpdate}
        </button>
        <button
          type="button"
          className="secondary-button"
          onClick={stopListening}
          disabled={!listening}
        >
          {selectedLanguage.stop}
        </button>
      </div>
      <p className="voice-commands" lang={language === "kn" ? "kn" : "en"}>
        {selectedLanguage.commandsText}
      </p>
      <p className="voice-feedback" aria-live="off">
        {message || selectedLanguage.initial}
      </p>
      <p className="voice-note">{selectedLanguage.privacy}</p>
    </section>
  );
}
