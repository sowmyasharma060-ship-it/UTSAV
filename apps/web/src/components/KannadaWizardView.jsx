import { useState } from "react";
import { apiFetch, readCurrentGps } from "../lib/api.js";
import { SHIVAMOGGA_CENTER } from "../lib/i18n.js";
import { Icon } from "./Icons.jsx";
import { MapPanel } from "./MapPanel.jsx";

const STEPS = [
  {
    key: "name",
    kn: "ಪಂಡಾಲ್ ಹೆಸರು ಹೇಳಿ ಅಥವಾ ಬರೆಯಿರಿ",
    en: "Say or type your pandal name",
    icon: "mapPin",
  },
  {
    key: "crowd",
    kn: "ಎಷ್ಟು ಜನ ಸೇರುತ್ತಾರೆ?",
    en: "How many people are expected?",
    icon: "chart",
  },
  {
    key: "wave",
    kn: "ವಿಸರ್ಜನೆ ಯಾವ ದಿನ?",
    en: "Which day is immersion?",
    icon: "waves",
  },
  {
    key: "dj",
    kn: "ಡಿಜೆ / ಲೌಡ್‌ಸ್ಪೀಕರ್ ಇದೆಯೇ?",
    en: "Will you use DJ or loudspeaker?",
    icon: "megaphone",
  },
  {
    key: "location",
    kn: "ಪಂಡಾಲ್ ಇರುವ ಸ್ಥಳ ಗುರುತಿಸಿ",
    en: "Pin your pandal location on the map",
    icon: "crosshair",
  },
  {
    key: "confirm",
    kn: "ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಸಲ್ಲಿಸಿ",
    en: "Review and submit",
    icon: "checkCircle",
  },
];

/**
 * Innovation #3 (PS-03 headline): Picture + Kannada Voice Assisted Filing Wizard.
 * One question per screen, large icon buttons, Web Speech kn-IN voice input + audio read-back,
 * button/numpad fallbacks, and optional Constable Assisted Mode (logged in audit_logs).
 */
export function KannadaWizardView({ user, onNavigate, onRefreshAll }) {
  const isStaff = Boolean(user && ["admin", "officer"].includes(user.role));
  const [step, setStep] = useState(0);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [form, setForm] = useState({
    name: "",
    committee_name: user?.committee_name || "",
    organiser_name: user?.full_name || "",
    organiser_phone: user?.phone || "",
    expected_crowd: 500,
    immersion_day_wave: "day_11",
    has_dj: false,
    land_type: "Government",
    idol_height_m: 3.0,
    lat: SHIVAMOGGA_CENTER.lat,
    lon: SHIVAMOGGA_CENTER.lon,
    assisted_mode: false,
    assisted_consent_note: "",
  });

  function speakPrompt(text) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "kn-IN";
      u.rate = 0.92;
      window.speechSynthesis.speak(u);
    } catch {
      // Ignore speech synthesis errors on unsupported browsers
    }
  }

  function startVoiceDictation(targetField) {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setError("Voice input is not supported in this browser — please use the buttons or keyboard below.");
      return;
    }
    setError("");
    const rec = new SpeechRec();
    rec.lang = "kn-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setListening(true);
    rec.onresult = (event) => {
      const text = event.results?.[0]?.[0]?.transcript || "";
      if (text) {
        setForm((f) => ({ ...f, [targetField]: text }));
      }
      setListening(false);
    };
    rec.onerror = () => {
      setListening(false);
      setError("Could not capture speech — please try again or type.");
    };
    rec.onend = () => setListening(false);
    rec.start();
  }

  async function captureGps() {
    setError("");
    try {
      const pos = await readCurrentGps();
      setForm((f) => ({ ...f, lat: pos.lat, lon: pos.lon }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitWizard() {
    if (!user) {
      onNavigate("login");
      return;
    }
    if (!form.name.trim()) {
      setError("Please enter a pandal name first.");
      setStep(0);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await apiFetch("/platform/pandals/assisted-register", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          expected_crowd: Number(form.expected_crowd),
          idol_height_m: Number(form.idol_height_m),
          lat: Number(form.lat),
          lon: Number(form.lon),
        }),
      });
      setResult(res);
      speakPrompt(`ನಿಮ್ಮ ಅರ್ಜಿ ಯಶಸ್ವಿಯಾಗಿದೆ. ಸಂಖ್ಯೆ ${res.official_number}`);
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const cur = STEPS[step];

  if (result) {
    return (
      <div className="auth-wrap" style={{ maxWidth: 620 }}>
        <div className="card" style={{ textAlign: "center", padding: "28px 24px" }}>
          <div style={{ display: "inline-flex", padding: 14, borderRadius: "50%", background: "#dcfce7", color: "#15803d", marginBottom: 12 }}>
            <Icon name="checkCircle" size={38} />
          </div>
          <h2 style={{ margin: "0 0 6px" }}>ಅರ್ಜಿ ಸಲ್ಲಿಕೆಯಾಗಿದೆ! / Application Submitted</h2>
          <p className="mono" style={{ fontSize: 22, fontWeight: 800, margin: "8px 0" }}>{result.official_number}</p>
          <p className="muted">
            Station: <strong>{result.station_code}</strong> · Suggested Class: <strong>{result.suggested_category}</strong>
            {result.assisted_mode && " · Logged as Assisted Filing"}
          </p>
          <div className="btn-row" style={{ justifyContent: "center", marginTop: 14 }}>
            <button type="button" className="btn btn-primary" onClick={() => onNavigate(isStaff ? "permissions" : "organiser-dashboard")}>
              View Application Status
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setResult(null);
                setStep(0);
                setForm((f) => ({ ...f, name: "" }));
              }}
            >
              Register Another
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 740, margin: "0 auto" }}>
      <div className="page-header">
        <div>
          <p className="page-eyebrow">PS-03 Accessible Filing · ಕನ್ನಡ ಚಿತ್ರ ಮತ್ತು ಧ್ವನಿ ಸಹಾಯ</p>
          <h2 className="page-title">Easy Pandal Filing Wizard (Kannada + Voice)</h2>
          <p className="page-desc">One question per screen with audio playback, big picture buttons, Kannada speech input, and optional Constable Assisted Mode.</p>
        </div>
      </div>

      {!user && (
        <div className="banner banner-warn">
          <span>Please sign in before submitting your application.</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("login")}>Sign In</button>
        </div>
      )}
      {error && <div className="banner banner-error">{error}</div>}

      {/* Progress dots */}
      <div style={{ display: "flex", gap: 8, marginBottom: 14, justifyContent: "center" }}>
        {STEPS.map((s, idx) => (
          <button
            key={s.key}
            type="button"
            aria-label={`Step ${idx + 1}: ${s.en}`}
            onClick={() => setStep(idx)}
            style={{
              width: idx === step ? 34 : 12,
              height: 12,
              borderRadius: 99,
              border: 0,
              cursor: "pointer",
              background: idx === step ? "#0284c7" : idx < step ? "#15803d" : "#cbd5e1",
              transition: "all 180ms ease",
            }}
          />
        ))}
      </div>

      <div className="card" style={{ padding: "24px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, marginBottom: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ padding: 12, borderRadius: 12, background: "#e0f2fe", color: "#0369a1" }}>
              <Icon name={cur.icon} size={26} />
            </div>
            <div>
              <div style={{ fontSize: 19, fontWeight: 700 }}>{cur.kn}</div>
              <div className="muted" style={{ fontSize: 13.5 }}>{cur.en}</div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => speakPrompt(`${cur.kn}. ${cur.en}`)}
            aria-label="Replay audio prompt"
          >
            <Icon name="megaphone" size={16} /> Audio
          </button>
        </div>

        {cur.key === "name" && (
          <div style={{ display: "grid", gap: 12 }}>
            <input
              style={{ fontSize: 18, padding: "12px 14px", borderRadius: 8, border: "2px solid #cbd5e1" }}
              placeholder="ಉದಾ: ಶ್ರೀ ವಿನಾಯಕ ಮಂಡಳಿ / Sri Vinayaka Pandal"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <button
              type="button"
              className={`btn ${listening ? "btn-danger" : "btn-amber"}`}
              style={{ minHeight: 48, fontSize: 15 }}
              onClick={() => startVoiceDictation("name")}
            >
              <Icon name="mic" size={18} /> {listening ? "ಕೇಳಲಾಗುತ್ತಿದೆ… (Listening)" : "ಮಾತನಾಡಿ / Speak Name (Kannada)"}
            </button>
          </div>
        )}

        {cur.key === "crowd" && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10 }}>
            {[
              [250, "ಚಿಕ್ಕದು", "Small (~250)"],
              [1000, "ಮಧ್ಯಮ", "Medium (~1,000)"],
              [3000, "ದೊಡ್ಡದು", "Large (~3,000)"],
              [10000, "ಅತಿ ದೊಡ್ಡದು", "Major (10,000+)"],
            ].map(([val, kn, en]) => (
              <button
                key={val}
                type="button"
                className={`btn ${Number(form.expected_crowd) === val ? "btn-primary" : "btn-outline"}`}
                style={{ minHeight: 84, flexDirection: "column", gap: 4, fontSize: 15 }}
                onClick={() => setForm({ ...form, expected_crowd: val })}
              >
                <strong style={{ fontSize: 17 }}>{kn}</strong>
                <span style={{ fontSize: 12, opacity: 0.9 }}>{en}</span>
              </button>
            ))}
          </div>
        )}

        {cur.key === "wave" && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(115px, 1fr))", gap: 10 }}>
            {[
              ["day_1", "1 ನೇ ದಿನ", "Day 1"],
              ["day_3", "3 ನೇ ದಿನ", "Day 3"],
              ["day_5", "5 ನೇ ದಿನ", "Day 5"],
              ["day_7", "7 ನೇ ದಿನ", "Day 7"],
              ["day_11", "11 ನೇ ದಿನ", "Day 11"],
              ["day_21", "21 ನೇ ದಿನ", "Day 21"],
            ].map(([val, kn, en]) => (
              <button
                key={val}
                type="button"
                className={`btn ${form.immersion_day_wave === val ? "btn-primary" : "btn-outline"}`}
                style={{ minHeight: 72, flexDirection: "column", gap: 2 }}
                onClick={() => setForm({ ...form, immersion_day_wave: val })}
              >
                <strong style={{ fontSize: 16 }}>{kn}</strong>
                <span style={{ fontSize: 12 }}>{en}</span>
              </button>
            ))}
          </div>
        )}

        {cur.key === "dj" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <button
              type="button"
              className={`btn ${form.has_dj ? "btn-amber" : "btn-outline"}`}
              style={{ minHeight: 92, flexDirection: "column", gap: 4 }}
              onClick={() => setForm({ ...form, has_dj: true })}
            >
              <Icon name="megaphone" size={24} />
              <strong style={{ fontSize: 16 }}>ಹೌದು / YES</strong>
              <span style={{ fontSize: 11.5 }}>10:00 PM cutoff applies</span>
            </button>
            <button
              type="button"
              className={`btn ${!form.has_dj ? "btn-success" : "btn-outline"}`}
              style={{ minHeight: 92, flexDirection: "column", gap: 4 }}
              onClick={() => setForm({ ...form, has_dj: false })}
            >
              <Icon name="checkCircle" size={24} />
              <strong style={{ fontSize: 16 }}>ಇಲ್ಲ / NO</strong>
              <span style={{ fontSize: 11.5 }}>No DJ / loudspeaker</span>
            </button>
          </div>
        )}

        {cur.key === "location" && (
          <div style={{ display: "grid", gap: 10 }}>
            <button type="button" className="btn btn-amber" style={{ minHeight: 46 }} onClick={captureGps}>
              <Icon name="crosshair" size={18} /> ನನ್ನ GPS ಸ್ಥಳ ಪಡೆಯಿರಿ / Use My Current GPS
            </button>
            <MapPanel
              compact
              features={[]}
              start={{ lat: form.lat, lon: form.lon }}
              onChooseLocation={(ll) => setForm((f) => ({ ...f, lat: Number(ll.lat.toFixed(6)), lon: Number(ll.lng.toFixed(6)) }))}
              language="kn"
            />
            <div className="muted mono" style={{ fontSize: 12 }}>
              Selected GPS: {Number(form.lat).toFixed(5)}, {Number(form.lon).toFixed(5)}
            </div>
          </div>
        )}

        {cur.key === "confirm" && (
          <div style={{ display: "grid", gap: 10 }}>
            <div className="record-card" style={{ background: "#f8fafc", display: "grid", gap: 4 }}>
              <div><strong>ಹೆಸರು / Name:</strong> {form.name || "—"}</div>
              <div><strong>ಜನಸಂದಣಿ / Crowd:</strong> {Number(form.expected_crowd).toLocaleString("en-IN")}</div>
              <div><strong>ವಿಸರ್ಜನೆ / Wave:</strong> {form.immersion_day_wave.replace("_", " ").toUpperCase()}</div>
              <div><strong>DJ / Sound:</strong> {form.has_dj ? "Yes (10 PM cutoff)" : "No"}</div>
              <div><strong>GPS:</strong> <span className="mono">{Number(form.lat).toFixed(5)}, {Number(form.lon).toFixed(5)}</span></div>
            </div>
            {isStaff && (
              <div className="record-card" style={{ borderColor: "#fde68a", background: "#fffbeb" }}>
                <label className="checkbox-row" style={{ marginBottom: 6 }}>
                  <input
                    type="checkbox"
                    checked={form.assisted_mode}
                    onChange={(e) => setForm({ ...form, assisted_mode: e.target.checked })}
                  />
                  <strong>Constable / Help-Desk Assisted Mode</strong> (logs your ID in audit_logs)
                </label>
                {form.assisted_mode && (
                  <input
                    style={{ width: "100%", padding: "8px 10px", borderRadius: 6, border: "1px solid #d97706" }}
                    placeholder="OTP consent / organiser name confirmation note"
                    value={form.assisted_consent_note}
                    onChange={(e) => setForm({ ...form, assisted_consent_note: e.target.value })}
                  />
                )}
              </div>
            )}
          </div>
        )}

        <div className="btn-row" style={{ justifyContent: "space-between", marginTop: 20 }}>
          <button type="button" className="btn btn-outline" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
            ಹಿಂದೆ / Back
          </button>
          {step < STEPS.length - 1 ? (
            <button type="button" className="btn btn-primary" style={{ minHeight: 44, padding: "0 24px" }} onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}>
              ಮುಂದೆ / Next
            </button>
          ) : (
            <button type="button" className="btn btn-success" style={{ minHeight: 44, padding: "0 24px" }} disabled={busy || !user} onClick={submitWizard}>
              {busy ? "ಸಲ್ಲಿಸಲಾಗುತ್ತಿದೆ…" : "ಸಲ್ಲಿಸಿ / Submit Application"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
