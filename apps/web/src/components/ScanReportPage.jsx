import { useEffect, useState } from "react";
import { apiFetch } from "../lib/api.js";
import { Icon } from "./Icons.jsx";

const CHOICES = [
  { id: "noise", icon: "megaphone", en: "Loud DJ / Noise", kn: "ಜೋರು ಡಿಜೆ / ಶಬ್ದ", color: "#b45309", bg: "#fef3c7" },
  { id: "safety", icon: "alertTriangle", en: "Loose Wire / Fire", kn: "ತಂತಿ / ಬೆಂಕಿ ಅಪಾಯ", color: "#991b1b", bg: "#fee2e2" },
  { id: "traffic", icon: "route", en: "Blocked Road", kn: "ರಸ್ತೆ ತಡೆ", color: "#0369a1", bg: "#e0f2fe" },
  { id: "nuisance", icon: "users", en: "Fight / Crowd", kn: "ಜಗಳ / ಜನಸಂದಣಿ", color: "#6b21a8", bg: "#f3e8ff" },
  { id: "sanitation", icon: "shield", en: "Garbage / Clean", kn: "ಕಸ / ಸ್ವಚ್ಛತೆ", color: "#166534", bg: "#dcfce7" },
];

/**
 * Innovation #3: Scan-the-Pandal Public QR Complaint page (/report?pandal=ID or #/report?pandal=ID).
 * Zero login, zero address typing, big picture buttons, bilingual EN/KN, optional photo.
 */
export function ScanReportPage({ pandalRef }) {
  const [lang, setLang] = useState("kn");
  const [pandal, setPandal] = useState(null);
  const [selected, setSelected] = useState("");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pandalRef) return;
    apiFetch(`/platform/public/pandal/${encodeURIComponent(pandalRef)}`)
      .then((res) => setPandal(res))
      .catch((err) => setError(err.message));
  }, [pandalRef]);

  function speak(text) {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === "kn" ? "kn-IN" : "en-IN";
    window.speechSynthesis.speak(u);
  }

  async function submit(categoryId) {
    setSelected(categoryId);
    setBusy(true);
    setError("");
    try {
      const fd = new FormData();
      fd.append("category", categoryId);
      if (pandal?.id) fd.append("pandal_id", pandal.id);
      if (pandal?.lat != null) fd.append("lat", String(pandal.lat));
      if (pandal?.lon != null) fd.append("lon", String(pandal.lon));
      fd.append("source", "qr_scan");
      if (note.trim()) fd.append("description", note.trim());
      if (photo) fd.append("photo", photo);
      const res = await apiFetch("/platform/complaints", { method: "POST", body: fd });
      setResult(res);
      speak(
        lang === "kn"
          ? `ನಿಮ್ಮ ದೂರು ದಾಖಲಾಗಿದೆ. ಸಂಖ್ಯೆ ${res.tracking_code}`
          : `Report received. Tracking code ${res.tracking_code}`,
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ minHeight: "100vh", background: "#f8fafc", padding: 16 }}>
      <div style={{ maxWidth: 460, margin: "0 auto" }}>
        <div className="card" style={{ textAlign: "center" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <span className="pill pill-blue">Utsav · Quick Report</span>
            <button type="button" className="btn btn-sm btn-outline" onClick={() => setLang((l) => (l === "kn" ? "en" : "kn"))}>
              {lang === "kn" ? "English" : "ಕನ್ನಡ"}
            </button>
          </div>
          <h1 style={{ fontSize: 22, margin: "6px 0", color: "#0f172a" }}>
            {lang === "kn" ? "ಸಮಸ್ಯೆ ವರದಿ ಮಾಡಿ" : "Tap to Report an Issue"}
          </h1>
          {pandal ? (
            <div className="muted">
              <strong className="mono">{pandal.official_number}</strong> · {pandal.name}
              <div>{pandal.station_name}</div>
            </div>
          ) : (
            <div className="muted">Ref: {pandalRef}</div>
          )}
        </div>

        {error && <div className="banner banner-error">{error}</div>}

        {result ? (
          <div className="card" style={{ textAlign: "center" }}>
            <div style={{ display: "inline-grid", placeItems: "center", width: 52, height: 52, borderRadius: "50%", background: "#dcfce7", color: "#166534", marginBottom: 10 }}>
              <Icon name="check" size={28} />
            </div>
            <h3>{lang === "kn" ? "ಪೊಲೀಸರಿಗೆ ಮಾಹಿತಿ ಕಳುಹಿಸಲಾಗಿದೆ!" : "Sent to Police Control Room!"}</h3>
            <p className="mono" style={{ fontSize: 18, fontWeight: 700, margin: "6px 0" }}>{result.tracking_code}</p>
            {result.merged && (
              <div className="pill pill-amber" style={{ marginBottom: 8 }}>
                {result.report_count} nearby reports merged (Priority: {result.severity.toUpperCase()})
              </div>
            )}
            <p className="muted">{result.note}</p>
            <button type="button" className="btn btn-primary" onClick={() => setResult(null)}>
              {lang === "kn" ? "ಇನ್ನೊಂದು ದೂರು ನೀಡಿ" : "Report Another Issue"}
            </button>
          </div>
        ) : (
          <div className="card">
            <div style={{ display: "grid", gap: 10, marginBottom: 12 }}>
              {CHOICES.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  disabled={busy}
                  onClick={() => submit(ch.id)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 14,
                    width: "100%",
                    minHeight: 68,
                    padding: "12px 16px",
                    borderRadius: 12,
                    border: `2px solid ${selected === ch.id ? ch.color : "#e2e8f0"}`,
                    background: ch.bg,
                    color: ch.color,
                    fontSize: 17,
                    fontWeight: 700,
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <span style={{ display: "inline-grid", placeItems: "center", width: 42, height: 42, borderRadius: 10, background: "#ffffff" }}>
                    <Icon name={ch.icon} size={22} />
                  </span>
                  <span>{lang === "kn" ? ch.kn : ch.en}</span>
                </button>
              ))}
            </div>
            <label className="field" style={{ marginBottom: 8 }}>
              {lang === "kn" ? "ಫೋಟೋ ಸೇರಿಸಿ (ಐಚ್ಛಿಕ)" : "Add Photo (optional)"}
              <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(e) => setPhoto(e.target.files?.[0] || null)} />
            </label>
            <label className="field">
              {lang === "kn" ? "ಸಣ್ಣ ಟಿಪ್ಪಣಿ (ಐಚ್ಛಿಕ)" : "Short note (optional)"}
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={lang === "kn" ? "ಟೈಪ್ ಮಾಡುವ ಅಗತ್ಯವಿಲ್ಲ" : "Optional — no typing required"} />
            </label>
            <p className="muted" style={{ marginTop: 10, marginBottom: 0 }}>
              {lang === "kn"
                ? "ಲಾಗಿನ್ ಅಥವಾ ವಿಳಾಸ ಅಗತ್ಯವಿಲ್ಲ. ಅಧಿಕಾರಿಗಳು ಸ್ಥಳ ಪರಿಶೀಲಿಸುತ್ತಾರೆ."
                : "No login or address needed. Officers will verify on-site."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
