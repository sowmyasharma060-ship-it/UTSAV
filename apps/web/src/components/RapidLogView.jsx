import { useState } from "react";
import { apiFetch, prettyStatus, readCurrentGps } from "../lib/api.js";
import { SHIVAMOGGA_CENTER } from "../lib/i18n.js";
import { Icon } from "./Icons.jsx";
import { MapPanel } from "./MapPanel.jsx";

/**
 * Innovation #4 (Police Interview Pain Point):
 * 10-Second Beat-Constable "Sudden / Unregistered Pandal" Rapid Log.
 * 1 tap GPS + 1 photo -> auto UNREG-{STATION}-{0001}, instant overlap & red-zone scan,
 * pushed straight to the SHO queue.
 */
export function RapidLogView({ user, onNavigate, onRefreshAll }) {
  const isStaff = Boolean(user && ["admin", "officer"].includes(user.role));
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [crowd, setCrowd] = useState(200);
  const [lat, setLat] = useState(SHIVAMOGGA_CENTER.lat);
  const [lon, setLon] = useState(SHIVAMOGGA_CENTER.lon);
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  async function captureGps() {
    setError("");
    try {
      const pos = await readCurrentGps();
      setLat(pos.lat);
      setLon(pos.lon);
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitRapid(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const fd = new FormData();
      fd.append("lat", String(lat));
      fd.append("lon", String(lon));
      fd.append("name", name.trim() || "Unregistered Field Spot");
      fd.append("notes", notes.trim());
      fd.append("estimated_crowd", String(crowd));
      if (photo) fd.append("photo", photo);
      const res = await apiFetch("/platform/pandals/rapid-log", { method: "POST", body: fd });
      setResult(res);
      setName("");
      setNotes("");
      setPhoto(null);
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: 820, margin: "0 auto" }}>
      <div className="page-header">
        <div>
          <p className="page-eyebrow">Field Enforcement · Beat Constable Rapid Capture</p>
          <h2 className="page-title">10-Second Sudden Pandal Rapid Log</h2>
          <p className="page-desc">
            Spot an unregistered installation? Capture GPS + photo to auto-issue a provisional <span className="mono">UNREG-STATION-0001</span> spot ID, scan overlaps and nearby red zones, and alert the SHO instantly.
          </p>
        </div>
      </div>

      {!isStaff && (
        <div className="banner banner-warn">
          <span>Officer or Admin sign-in is required to rapid-log unregistered field spots.</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("login")}>Sign In</button>
        </div>
      )}
      {error && <div className="banner banner-error">{error}</div>}

      {result && (
        <div className="card" style={{ borderLeft: "4px solid #d97706", marginBottom: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <div>
              <span className="pill pill-amber">Logged to SHO Queue</span>
              <h3 style={{ margin: "6px 0 2px" }} className="mono">{result.official_number}</h3>
              <div className="muted">Assigned Station: <strong>{result.station_code}</strong> · Photo attached: {result.has_photo ? "Yes" : "No"}</div>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("permissions")}>
              Open in Permission Review
            </button>
          </div>
          <div className="grid-2" style={{ marginTop: 10, gap: 10 }}>
            <div className="record-card" style={{ background: "#f8fafc" }}>
              <strong style={{ fontSize: 12 }}>Nearby Pandal Overlaps (100 m)</strong>
              {(result.nearby_overlaps || []).length === 0 ? (
                <div className="muted">No pandals within 100 m.</div>
              ) : (
                <ul style={{ margin: "4px 0 0", paddingLeft: 16, fontSize: 12 }}>
                  {result.nearby_overlaps.map((o) => (
                    <li key={o.official_number}><span className="mono">{o.official_number}</span> {o.name} ({o.distance_m} m)</li>
                  ))}
                </ul>
              )}
            </div>
            <div className="record-card" style={{ background: "#fef2f2", borderColor: "#fecaca" }}>
              <strong style={{ fontSize: 12 }}>Nearest Sensitive Red Zones</strong>
              {(result.nearest_red_zones || []).map((z, i) => (
                <div key={i} style={{ fontSize: 12 }}>{z.name} — {prettyStatus(z.category)} ({z.distance_m} m)</div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="card">
        <form onSubmit={submitRapid} style={{ display: "grid", gap: 12 }}>
          <button type="button" className="btn btn-amber" style={{ minHeight: 46 }} onClick={captureGps}>
            <Icon name="crosshair" size={18} /> Capture My Live GPS Position
          </button>
          <MapPanel
            compact
            features={[]}
            start={{ lat, lon }}
            onChooseLocation={(ll) => {
              setLat(Number(ll.lat.toFixed(6)));
              setLon(Number(ll.lng.toFixed(6)));
            }}
          />
          <div className="form-grid" style={{ marginBottom: 0 }}>
            <label className="field">
              Spot Label (optional)
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Corner tent near bus stand" />
            </label>
            <label className="field">
              Estimated Crowd
              <input type="number" min="0" value={crowd} onChange={(e) => setCrowd(e.target.value)} />
            </label>
            <label className="field">
              Photo (Camera / File)
              <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(e) => setPhoto(e.target.files?.[0] || null)} />
            </label>
            <label className="field">
              Officer Observation Notes
              <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Road encroachment, wire proximity, organiser present?" />
            </label>
          </div>
          <button type="submit" className="btn btn-danger" style={{ minHeight: 48, fontSize: 15 }} disabled={busy || !isStaff}>
            {busy ? "Logging Spot…" : "Log Unregistered Pandal & Alert SHO"}
          </button>
        </form>
      </div>
    </div>
  );
}
