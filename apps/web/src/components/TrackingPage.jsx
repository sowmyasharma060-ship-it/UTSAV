import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../lib/api.js";

const COPY = {
  kn: {
    title: "ಮೆರವಣಿಗೆ ಸ್ಥಳ ಹಂಚಿಕೆ",
    loading: "ಹಂಚಿಕೆ ಲಿಂಕ್ ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ.",
    invalid: "ಈ ಹಂಚಿಕೆ ಲಿಂಕ್ ಅಮಾನ್ಯವಾಗಿದೆ ಅಥವಾ ಅವಧಿ ಮುಗಿದಿದೆ.",
    heading: "ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಹಂಚಿಕೊಳ್ಳಿ",
    event: "ಕಾರ್ಯಕ್ರಮ",
    expires: "ಲಿಂಕ್ ಅವಧಿ ಮುಗಿಯುವ ಸಮಯ",
    consent:
      "ನನ್ನ ಮೆರವಣಿಗೆ ನಡೆಯುವಾಗ ನನ್ನ ಫೋನ್‌ನ ನಿಖರ ಸ್ಥಳವನ್ನು ಅಧಿಕಾರಿಗಳು ನೋಡಲು ನಾನು ಒಪ್ಪುತ್ತೇನೆ. ನಾನು ನಿಲ್ಲಿಸಿದಾಗ ಸ್ಥಳ ಅಳಿಸಲಾಗುತ್ತದೆ; ನವೀಕರಣಗಳು ಬಂದಿಲ್ಲದಿದ್ದರೆ ಸ್ಥಳ 90 ಸೆಕೆಂಡುಗಳಲ್ಲಿ ಸ್ವಯಂ ಅಳಿಯುತ್ತದೆ.",
    privacy:
      "ಪ್ರಾರಂಭ ಒತ್ತಿದಾಗ ಮಾತ್ರ ಹಂಚಿಕೆ ಆರಂಭವಾಗುತ್ತದೆ. ಪ್ರಾರಂಭಿಸಲು ಬ್ರೌಸರ್ ಸ್ಥಳ ಅನುಮತಿ ಬೇಕು. ಯಾವುದೇ ಸಮಯದಲ್ಲಿ ನಿಲ್ಲಿಸಬಹುದು. ಈ ಲಿಂಕ್ ಹೊಂದಿರುವವರು ಹಂಚಿಕೆಯನ್ನು ಪ್ರಾರಂಭಿಸಬಹುದು ಅಥವಾ ನಿಲ್ಲಿಸಬಹುದು; ಅದನ್ನು ಖಾಸಗಿಯಾಗಿ ಇಡಿ.",
    start: "ನೇರ ಸ್ಥಳ ಹಂಚಿಕೆ ಪ್ರಾರಂಭಿಸಿ",
    stop: "ಹಂಚಿಕೆ ನಿಲ್ಲಿಸಿ ಮತ್ತು ಸ್ಥಳ ಅಳಿಸಿ",
    starting: "GPS ಸ್ಥಳಕ್ಕಾಗಿ ಕಾಯಲಾಗುತ್ತಿದೆ.",
    active: "ಸ್ಥಳ ಹಂಚಿಕೆ ನಡೆಯುತ್ತಿದೆ. ಈ ಪುಟವನ್ನು ತೆರೆದಿಡಿ.",
    permission: "ಬ್ರೌಸರ್‌ನ ಸ್ಥಳ ಅನುಮತಿಯನ್ನು ನೀಡಿ; ನಂತರ ಮತ್ತೆ ಪ್ರಾರಂಭಿಸಿ.",
    unsupported: "ಈ ಸಾಧನದ ಬ್ರೌಸರ್ ಸ್ಥಳ ಹಂಚಿಕೆಯನ್ನು ಬೆಂಬಲಿಸುವುದಿಲ್ಲ.",
    unavailable: "ಸ್ಥಳ ಸೇವೆ ಲಭ್ಯವಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಸಹಾಯಕ್ಕಾಗಿ ಅಧಿಕಾರಿಯನ್ನು ಸಂಪರ್ಕಿಸಿ.",
    timeout: "GPS ಸಮಯ ಮೀರಿದೆ. ಹೊರಾಂಗಣಕ್ಕೆ ಹೋಗಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    stale: "ಹೊಸ GPS ನವೀಕರಣ ಬಂದಿಲ್ಲ. ಬ್ರೌಸರ್ ತೆರೆಯಿರಿ ಮತ್ತು ಸ್ಥಳ ಅನುಮತಿ ಪರಿಶೀಲಿಸಿ.",
    denied: "ಸ್ಥಳ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ಬ್ರೌಸರ್ ಸೆಟ್ಟಿಂಗ್‌ನಲ್ಲಿ ಅನುಮತಿಸಿ.",
    stopped: "ಹಂಚಿಕೆ ನಿಲ್ಲಿಸಲಾಗಿದೆ; ಸರ್ವರ್‌ನಲ್ಲಿದ್ದ ನಿಖರ ಸ್ಥಳ ಅಳಿಸಲಾಗಿದೆ.",
    stopFailed: "ಹಂಚಿಕೆ ನಿಲ್ಲಿಸುವ ವಿನಂತಿ ತಲುಪಲಿಲ್ಲ. ನೆಟ್‌ವರ್ಕ್ ಮರಳಿದಾಗ ಮತ್ತೆ ನಿಲ್ಲಿಸಿ; ಕೊನೆಯ ಸ್ಥಳ 90 ಸೆಕೆಂಡುಗಳಲ್ಲಿ ಅಳಿಯುತ್ತದೆ.",
    wake: "ಪರದೆ ಎಚ್ಚರವಾಗಿಡುವ ವಿನಂತಿ ಸಕ್ರಿಯವಾಗಿದೆ.",
    wakeUnavailable: "ಈ ಬ್ರೌಸರ್ ಪರದೆ ಎಚ್ಚರವಾಗಿಡುವುದನ್ನು ಬೆಂಬಲಿಸುವುದಿಲ್ಲ.",
    wakeDenied: "ಪರದೆ ಎಚ್ಚರವಾಗಿಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಫೋನ್ ಚಾರ್ಜ್ ಇಳಿಯದಂತೆ ಗಮನಿಸಿ.",
    hidden: "ಪುಟ ಹಿನ್ನೆಲೆಯಲ್ಲಿದೆ. ಫೋನ್ ಬ್ರೌಸರ್ GPS ನವೀಕರಣಗಳನ್ನು ನಿಲ್ಲಿಸಬಹುದು; ನಕ್ಷೆ/ಸ್ಥಳ ಹಂಚಿಕೆ ಖಚಿತವಲ್ಲ.",
    visibleAgain: "ಪುಟ ಮತ್ತೆ ತೆರೆದಿದೆ; ಸ್ಥಳ ನವೀಕರಣ ಮುಂದುವರಿಯುತ್ತಿದೆ.",
    sent: "ಸ್ಥಳ ನವೀಕರಣ ಸ್ವೀಕರಿಸಲಾಗಿದೆ.",
    expired: "ಈ ಲಿಂಕ್ ಅವಧಿ ಮುಗಿದಿದೆ. ಹೊಸ ಲಿಂಕ್‌ಗಾಗಿ ಆಯೋಜಕರನ್ನು ಸಂಪರ್ಕಿಸಿ.",
    accuracy: (value) => `ಕೊನೆಯ GPS ನಿಖರತೆ: ${Math.round(value)} ಮೀಟರ್.`,
    lastSeen: (time) => `ಕೊನೆಯ ನವೀಕರಣ: ${time}.`,
    battery:
      "ಮೊಬೈಲ್ ಬ್ರೌಸರ್‌ಗಳು ಪರದೆ ಲಾಕ್ ಆಗಿದಾಗ ಅಥವಾ ಆಪ್ ಹಿನ್ನೆಲೆಗೆ ಹೋದಾಗ GPS ನಿಲ್ಲಿಸಬಹುದು. ಪರದೆಯನ್ನು ತೆರೆದಿಡಿ; Wake Lock ಖಚಿತ ಭರವಸೆ ಅಲ್ಲ ಮತ್ತು ಬ್ಯಾಟರಿ ಬಳಕೆಯನ್ನು ಹೆಚ್ಚಿಸಬಹುದು. ಪವರ್ ಬ್ಯಾಂಕ್ ಇರಲಿ.",
    localeLabel: "ಭಾಷೆ",
  },
  en: {
    title: "Procession location sharing",
    loading: "Checking the sharing link.",
    invalid: "This sharing link is invalid or has expired.",
    heading: "Share your location",
    event: "Event",
    expires: "Link expires",
    consent:
      "I agree to share my phone's precise location with authorized event officers while my procession is underway. My location is deleted when I stop; if updates stop, it expires after 90 seconds.",
    privacy:
      "Sharing starts only when you tap Start. Browser location permission is required. You can stop at any time. Anyone with this private link can start or stop sharing, so do not forward it publicly.",
    start: "Start live location sharing",
    stop: "Stop sharing and delete my location",
    starting: "Waiting for a GPS fix.",
    active: "Location is being shared. Keep this page open.",
    permission: "Allow location access in your browser, then try again.",
    unsupported: "This browser does not support location sharing.",
    unavailable: "Location is unavailable. Try again outdoors or contact an event officer.",
    timeout: "GPS timed out. Move outdoors and try again.",
    stale: "No recent GPS update. Reopen this page and check location permission.",
    denied: "Location permission was denied. Allow it in your browser settings.",
    stopped: "Sharing stopped; the precise location on the server was deleted.",
    stopFailed: "The stop request did not reach the server. Retry when connected; the last location expires within 90 seconds.",
    wake: "A screen wake lock is active.",
    wakeUnavailable: "This browser does not support a screen wake lock.",
    wakeDenied: "The screen could not be kept awake. Watch your phone battery.",
    hidden: "This page is in the background. Your browser may pause GPS updates; continuous tracking is not guaranteed.",
    visibleAgain: "This page is visible again; location updates are continuing.",
    sent: "Location update received.",
    expired: "This link has expired. Ask the organizer for a new link.",
    accuracy: (value) => `Last GPS accuracy: ${Math.round(value)} metres.`,
    lastSeen: (time) => `Last update: ${time}.`,
    battery:
      "Mobile browsers may pause GPS when the screen locks or this page goes into the background. Keep the page visible. Wake Lock is not guaranteed and may use more battery; keep a power bank handy.",
    localeLabel: "Language",
  },
  hi: {
    title: "जुलूस का स्थान साझा करें",
    loading: "साझाकरण लिंक जाँचा जा रहा है।",
    invalid: "यह साझाकरण लिंक अमान्य है या समाप्त हो गया है।",
    heading: "अपना स्थान साझा करें",
    event: "कार्यक्रम",
    expires: "लिंक की समय-सीमा",
    consent:
      "मैं जुलूस के दौरान अपना फ़ोन स्थान अधिकृत अधिकारियों के साथ साझा करने की सहमति देता/देती हूँ। रुकने पर स्थान मिटा दिया जाएगा; अपडेट न आने पर यह 90 सेकंड में अपने-आप मिट जाएगा।",
    privacy:
      "साझाकरण केवल शुरू करें दबाने पर शुरू होगा। ब्राउज़र की स्थान अनुमति आवश्यक है। आप कभी भी रोक सकते हैं। इस निजी लिंक वाला कोई भी व्यक्ति साझाकरण शुरू या रोक सकता है; इसे सार्वजनिक रूप से साझा न करें।",
    start: "लाइव स्थान साझा करना शुरू करें",
    stop: "साझाकरण रोकें और स्थान मिटाएँ",
    starting: "GPS स्थान की प्रतीक्षा है।",
    active: "स्थान साझा हो रहा है। यह पृष्ठ खुला रखें।",
    permission: "ब्राउज़र में स्थान अनुमति दें, फिर दोबारा प्रयास करें।",
    unsupported: "यह ब्राउज़र स्थान साझा करने का समर्थन नहीं करता।",
    unavailable: "स्थान उपलब्ध नहीं है। बाहर जाकर प्रयास करें या अधिकारी से संपर्क करें।",
    timeout: "GPS समय समाप्त हुआ। बाहर जाकर फिर प्रयास करें।",
    stale: "नया GPS अपडेट नहीं आया। पृष्ठ खोलें और स्थान अनुमति जाँचें।",
    denied: "स्थान अनुमति अस्वीकार हुई। ब्राउज़र सेटिंग में अनुमति दें।",
    stopped: "साझाकरण रुक गया; सर्वर पर सटीक स्थान मिटा दिया गया।",
    stopFailed: "रोकने का अनुरोध सर्वर तक नहीं पहुँचा। कनेक्शन मिलने पर फिर रोकें; अंतिम स्थान 90 सेकंड में मिट जाएगा।",
    wake: "स्क्रीन चालू रखने का अनुरोध सक्रिय है।",
    wakeUnavailable: "यह ब्राउज़र स्क्रीन चालू रखने का समर्थन नहीं करता।",
    wakeDenied: "स्क्रीन चालू नहीं रखी जा सकी। बैटरी पर ध्यान दें।",
    hidden: "यह पृष्ठ पीछे है। ब्राउज़र GPS रोक सकता है; लगातार ट्रैकिंग की गारंटी नहीं है।",
    visibleAgain: "पृष्ठ फिर दिखाई दे रहा है; स्थान अपडेट जारी हैं।",
    sent: "स्थान अपडेट प्राप्त हुआ।",
    expired: "लिंक समाप्त हो गया है। आयोजक से नया लिंक माँगें।",
    accuracy: (value) => `अंतिम GPS सटीकता: ${Math.round(value)} मीटर।`,
    lastSeen: (time) => `अंतिम अपडेट: ${time}।`,
    battery:
      "स्क्रीन लॉक या पृष्ठ पीछे जाने पर मोबाइल ब्राउज़र GPS रोक सकते हैं। पृष्ठ खुला रखें। Wake Lock की गारंटी नहीं और बैटरी अधिक लग सकती है; पावर बैंक रखें।",
    localeLabel: "भाषा",
  },
};

function trackingErrorMessage(error, text) {
  if (error?.code === 1) return text.denied;
  if (error?.code === 3) return text.timeout;
  if (error?.code === 2) return text.unavailable;
  return text.unavailable;
}

export function TrackingPage({ token }) {
  const [language, setLanguage] = useState("kn");
  const text = COPY[language];
  const [session, setSession] = useState(null);
  const [consented, setConsented] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(text.loading);
  const [error, setError] = useState("");
  const [lastLocation, setLastLocation] = useState(null);
  const [pageVisible, setPageVisible] = useState(true);
  const [wakeLockState, setWakeLockState] = useState("");
  const watchIdRef = useRef(null);
  const wakeLockRef = useRef(null);
  const sharingRef = useRef(false);
  const lastSentAtRef = useRef(0);
  const textRef = useRef(text);
  textRef.current = text;

  const trackingRequest = useCallback(
    (path, options = {}) =>
      apiFetch(`/tracking${path}`, {
        ...options,
        headers: {
          ...options.headers,
          Authorization: `Bearer ${token}`,
        },
      }),
    [token],
  );

  const releaseWakeLock = useCallback(async () => {
    if (!wakeLockRef.current) return;
    const wakeLock = wakeLockRef.current;
    wakeLockRef.current = null;
    try {
      await wakeLock.release();
    } catch {
      setWakeLockState("");
    }
  }, []);

  const acquireWakeLock = useCallback(async () => {
    if (!("wakeLock" in navigator)) {
      setWakeLockState(textRef.current.wakeUnavailable);
      return;
    }
    if (document.visibilityState !== "visible") return;
    try {
      wakeLockRef.current = await navigator.wakeLock.request("screen");
      wakeLockRef.current.addEventListener("release", () => {
        wakeLockRef.current = null;
      });
      setWakeLockState(textRef.current.wake);
    } catch {
      setWakeLockState(textRef.current.wakeDenied);
    }
  }, []);

  const sendPosition = useCallback(
    async (position) => {
      const observedAt = new Date(position.timestamp).toISOString();
      await trackingRequest("/participant/location", {
        method: "POST",
        body: JSON.stringify({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy_m: position.coords.accuracy,
          observed_at: observedAt,
        }),
      });
      setLastLocation({
        accuracy: position.coords.accuracy,
        observedAt,
      });
      lastSentAtRef.current = Date.now();
    },
    [trackingRequest],
  );

  const stopLocalTracking = useCallback(() => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    sharingRef.current = false;
    setSharing(false);
    void releaseWakeLock();
  }, [releaseWakeLock]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    let active = true;
    trackingRequest("/participant/session")
      .then((result) => {
        if (!active) return;
        setSession(result);
        setError("");
        setStatus(result.active ? textRef.current.stale : "");
      })
      .catch(() => {
        if (!active) return;
        setError(textRef.current.invalid);
        setStatus(textRef.current.invalid);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      stopLocalTracking();
    };
  }, [stopLocalTracking, trackingRequest]);

  useEffect(() => {
    const onVisibilityChange = () => {
      const visible = document.visibilityState === "visible";
      setPageVisible(visible);
      if (!sharingRef.current) return;
      if (visible) {
        setStatus(textRef.current.visibleAgain);
        void acquireWakeLock();
      } else {
        setStatus(textRef.current.hidden);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    const onPageHide = () => {
      if (!sharingRef.current) return;
      stopLocalTracking();
      void fetch("/api/tracking/participant/stop", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        keepalive: true,
      });
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [acquireWakeLock, stopLocalTracking, token]);

  async function startTracking() {
    setError("");
    if (!consented) {
      setStatus(text.consent);
      return;
    }
    if (!navigator.geolocation) {
      setError(text.unsupported);
      setStatus(text.unsupported);
      return;
    }
    setBusy(true);
    setStatus(text.starting);
    try {
      const position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          maximumAge: 5000,
          timeout: 20000,
        });
      });
      await trackingRequest("/participant/start", {
        method: "POST",
        body: JSON.stringify({ consented: true }),
      });
      await sendPosition(position);
      sharingRef.current = true;
      setSharing(true);
      setStatus(text.active);
      await acquireWakeLock();
      watchIdRef.current = navigator.geolocation.watchPosition(
        (nextPosition) => {
          setLastLocation({
            accuracy: nextPosition.coords.accuracy,
            observedAt: new Date(nextPosition.timestamp).toISOString(),
          });
          if (Date.now() - lastSentAtRef.current < 5000) return;
          sendPosition(nextPosition).catch(() => {
            setStatus(textRef.current.stale);
          });
        },
        (locationError) => {
          const message = trackingErrorMessage(locationError, textRef.current);
          setError(message);
          setStatus(message);
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
      );
    } catch (locationError) {
      const message =
        typeof locationError?.code === "number"
          ? trackingErrorMessage(locationError, text)
          : locationError?.message?.includes("expired")
            ? text.expired
            : text.unavailable;
      setError(message);
      setStatus(message);
    } finally {
      setBusy(false);
    }
  }

  async function stopTracking() {
    setBusy(true);
    stopLocalTracking();
    try {
      await trackingRequest("/participant/stop", { method: "POST" });
      setSession((current) => current && { ...current, active: false, completed: true });
      setLastLocation(null);
      setStatus(text.stopped);
      setError("");
      window.history.replaceState(null, "", `${window.location.pathname}#/track-ended`);
    } catch {
      setStatus(text.stopFailed);
      setError(text.stopFailed);
    } finally {
      setBusy(false);
    }
  }

  const expired = error === text.expired || error === text.invalid;
  const startDisabled = loading || busy || sharing || !consented || expired || session?.completed;

  return (
    <div className="tracking-page" lang={language}>
      <header className="tracking-header">
        <p className="eyebrow">SHIVAMOGGA EVENT SAFETY</p>
        <label className="language-control" htmlFor="tracking-language">
          {text.localeLabel}
          <select
            id="tracking-language"
            value={language}
            onChange={(event) => setLanguage(event.target.value)}
          >
            <option value="kn">ಕನ್ನಡ</option>
            <option value="en">English</option>
            <option value="hi">हिन्दी</option>
          </select>
        </label>
      </header>
      <main className="tracking-main" aria-labelledby="tracking-title">
        <p className="eyebrow">{text.title}</p>
        <h1 id="tracking-title">{text.heading}</h1>
        {loading && <p>{text.loading}</p>}
        {!loading && session && (
          <>
            <dl className="tracking-session-details">
              <div>
                <dt>{text.event}</dt>
                <dd>{session.event_name}</dd>
              </div>
              <div>
                <dt>{text.expires}</dt>
                <dd>{new Date(session.expires_at).toLocaleString(language)}</dd>
              </div>
            </dl>
            <p className="tracking-privacy">{text.privacy}</p>
            <label className="tracking-consent">
              <input
                type="checkbox"
                checked={consented}
                onChange={(event) => setConsented(event.target.checked)}
                disabled={busy || sharing || session.completed}
              />
              <span>{text.consent}</span>
            </label>
            <p id="tracking-start-help" className="field-help">
              {text.battery}
            </p>
            <div className="tracking-actions">
              {!sharing ? (
                <button
                  type="button"
                  className="primary-button"
                  onClick={startTracking}
                  disabled={startDisabled}
                  aria-describedby="tracking-start-help"
                >
                  {busy ? text.starting : text.start}
                </button>
              ) : (
                <button
                  type="button"
                  className="danger-button"
                  onClick={stopTracking}
                  disabled={busy}
                >
                  {text.stop}
                </button>
              )}
            </div>
            {sharing && (
              <section className="tracking-live" aria-labelledby="tracking-live-title">
                <h2 id="tracking-live-title">{text.active}</h2>
                {lastLocation && (
                  <p aria-live="off">
                    {text.accuracy(lastLocation.accuracy)}{" "}
                    {text.lastSeen(new Date(lastLocation.observedAt).toLocaleTimeString(language))}
                  </p>
                )}
                {!pageVisible && <p className="tracking-warning">{text.hidden}</p>}
                {wakeLockState && <p className="tracking-warning">{wakeLockState}</p>}
              </section>
            )}
          </>
        )}
        {error && <p className="tracking-error">{error}</p>}
        {!loading && !session && <p className="tracking-error">{text.invalid}</p>}
        <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
          {status}
        </p>
      </main>
    </div>
  );
}
