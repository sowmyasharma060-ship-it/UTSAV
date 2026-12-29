import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, readCurrentGps } from "../lib/api.js";
import { Icon } from "./Icons.jsx";

const DEFAULT_PROMPT_MIN = 15;

/**
 * Organiser Live Procession Tracker + Geo-Tagged Camera Photo Capture + Periodic Check-In Pop-Up.
 * Sends GPS every 15 seconds to POST /processions/{id}/watchdog-ping (saving breadcrumbs & firing
 * off-route/stall alerts to Police Command), and prompts the organiser periodically to snap and
 * upload a geo-tagged checkpoint photo for Admin visibility.
 */
export function LiveProcessionTracker({ processionId, officialNumber, pandalName, fallbackLocation, onActivity }) {
  const [tracking, setTracking] = useState(false);
  const [consent, setConsent] = useState(true);
  const [intervalMin, setIntervalMin] = useState(DEFAULT_PROMPT_MIN);
  const [lastPing, setLastPing] = useState(null);
  const [pingCount, setPingCount] = useState(0);
  const [currentGps, setCurrentGps] = useState(fallbackLocation || null);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  // Geo-tagged checkpoint photo state & periodic pop-up
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [photoFile, setPhotoFile] = useState(null);
  const [caption, setCaption] = useState("");
  const [uploading, setUploading] = useState(false);
  const [recentPhotos, setRecentPhotos] = useState([]);
  const [nextPromptSec, setNextPromptSec] = useState(null);
  const pingTimerRef = useRef(null);
  const promptTimerRef = useRef(null);
  const countdownRef = useRef(null);

  const sendPing = useCallback(async () => {
    try {
      const pos = await readCurrentGps();
      setCurrentGps(pos);
      const res = await apiFetch(`/platform/processions/${processionId}/watchdog-ping`, {
        method: "POST",
        body: JSON.stringify({ lat: pos.lat, lon: pos.lon, consented: true }),
      });
      setLastPing({
        time: new Date().toLocaleTimeString("en-IN"),
        off_route: res.off_route,
        distance_m: res.distance_from_route_m,
        stalled: res.stalled,
      });
      setPingCount((c) => c + 1);
      setError("");
      onActivity?.();
    } catch (err) {
      setError(err.message);
    }
  }, [processionId, onActivity]);

  // Manage 15-second live GPS broadcast loop
  useEffect(() => {
    if (!tracking) {
      if (pingTimerRef.current) clearInterval(pingTimerRef.current);
      if (promptTimerRef.current) clearInterval(promptTimerRef.current);
      if (countdownRef.current) clearInterval(countdownRef.current);
      setNextPromptSec(null);
      return undefined;
    }

    sendPing();
    pingTimerRef.current = setInterval(sendPing, 15000);

    const promptMs = Math.max(1, Number(intervalMin) || DEFAULT_PROMPT_MIN) * 60 * 1000;
    setNextPromptSec(Math.round(promptMs / 1000));
    promptTimerRef.current = setInterval(() => {
      setShowPhotoModal(true);
      setNextPromptSec(Math.round(promptMs / 1000));
    }, promptMs);
    countdownRef.current = setInterval(() => {
      setNextPromptSec((s) => (s != null && s > 0 ? s - 1 : s));
    }, 1000);

    return () => {
      clearInterval(pingTimerRef.current);
      clearInterval(promptTimerRef.current);
      clearInterval(countdownRef.current);
    };
  }, [tracking, intervalMin, sendPing]);

  useEffect(() => {
    if (!showPhotoModal) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setShowPhotoModal(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showPhotoModal]);

  async function uploadCheckpointPhoto(e) {
    e.preventDefault();
    if (!photoFile) {
      setError("Please capture or choose a photo first.");
      return;
    }
    setUploading(true);
    setError("");
    setStatusMsg("");
    try {
      let pos = currentGps;
      try {
        pos = await readCurrentGps();
        setCurrentGps(pos);
      } catch {
        if (!pos) throw new Error("GPS unavailable — enable location permission to geo-tag your photo.");
      }
      const fd = new FormData();
      fd.append("lat", String(pos.lat));
      fd.append("lon", String(pos.lon));
      fd.append("caption", caption.trim());
      fd.append("photo", photoFile);
      const res = await apiFetch(`/platform/processions/${processionId}/checkpoint-photo`, {
        method: "POST",
        body: fd,
      });
      setRecentPhotos((list) => [res, ...list]);
      setPhotoFile(null);
      setCaption("");
      setShowPhotoModal(false);
      setStatusMsg(
        `Geo-tagged photo sent to Police Command (${res.distance_from_route_m} m from approved route).`,
      );
      onActivity?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }

  function snoozePrompt() {
    setShowPhotoModal(false);
    setNextPromptSec(300);
    setTimeout(() => {
      if (tracking) setShowPhotoModal(true);
    }, 300000);
  }

  const fmtCountdown = (sec) => {
    if (sec == null) return "";
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div
      className="record-card"
      style={{
        background: tracking ? "#f0fdf4" : "#ffffff",
        borderColor: lastPing?.off_route ? "#dc2626" : tracking ? "#86efac" : "var(--color-border)",
        padding: "12px",
        marginTop: 10,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <div>
          <strong style={{ fontSize: 13 }}>
            <Icon name="crosshair" size={14} /> Live Procession GPS &amp; Geo-Photo Check-Ins
          </strong>
          <div className="muted" style={{ fontSize: 11.5 }}>
            {tracking
              ? `Broadcasting every 15s · ${pingCount} ping(s) sent · Next photo pop-up in ${fmtCountdown(nextPromptSec)}`
              : "Share live location with Shivamogga Police Command during your procession."}
          </div>
        </div>
        <div className="btn-row">
          {!tracking ? (
            <button
              type="button"
              className="btn btn-success btn-sm"
              disabled={!consent}
              onClick={() => {
                setStatusMsg("");
                setTracking(true);
              }}
            >
              Start Live Tracking
            </button>
          ) : (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => setTracking(false)}>
              Stop Tracking
            </button>
          )}
          <button
            type="button"
            className="btn btn-amber btn-sm"
            onClick={() => setShowPhotoModal(true)}
          >
            Capture Geo-Photo
          </button>
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, marginTop: 8, fontSize: 12 }}>
        <label className="checkbox-row" style={{ margin: 0 }}>
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          I consent to share live GPS with Police during this procession
        </label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          Photo pop-up every:
          <select
            value={intervalMin}
            onChange={(e) => setIntervalMin(Number(e.target.value))}
            style={{ padding: "2px 6px", border: "1px solid #94a3b8", borderRadius: 5, fontSize: 12 }}
          >
            <option value={1}>1 min (demo)</option>
            <option value={5}>5 min</option>
            <option value={15}>15 min</option>
            <option value={30}>30 min</option>
          </select>
        </label>
      </div>

      {lastPing && (
        <div className="btn-row" style={{ marginTop: 8, fontSize: 12 }}>
          <span className={`pill ${lastPing.off_route ? "pill-red" : "pill-green"}`}>
            {lastPing.off_route ? `OFF ROUTE (${lastPing.distance_m} m)` : `On Route (${lastPing.distance_m} m)`}
          </span>
          {lastPing.stalled && <span className="pill pill-amber">Stationary Alert</span>}
          <span className="muted mono">Last sent: {lastPing.time}</span>
          <span className="muted">Keep this screen open so GPS stays active.</span>
        </div>
      )}

      {statusMsg && <div className="banner banner-success" style={{ marginTop: 8, marginBottom: 0 }}>{statusMsg}</div>}
      {error && <div className="banner banner-error" style={{ marginTop: 8, marginBottom: 0 }}>{error}</div>}

      {recentPhotos.length > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
          {recentPhotos.map((ph) => (
            <div key={ph.id} style={{ width: 92, border: "1px solid #cbd5e1", borderRadius: 6, overflow: "hidden", background: "#fff" }}>
              <img
                src={ph.photo_url}
                alt={ph.caption || "Checkpoint photo"}
                style={{ width: "100%", height: 64, objectFit: "cover", display: "block" }}
              />
              <div style={{ padding: "2px 4px", fontSize: 10 }} className="mono">{Math.round(ph.distance_from_route_m)} m</div>
            </div>
          ))}
        </div>
      )}

      {showPhotoModal && (
        <div className="modal-backdrop" onClick={() => setShowPhotoModal(false)}>
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            style={{ textAlign: "left" }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="page-eyebrow">Procession Check-In Pop-Up · {officialNumber}</p>
            <h3 style={{ marginBottom: 4 }}>Upload Geo-Tagged Photo</h3>
            <p className="muted" style={{ marginTop: 0, marginBottom: 12 }}>
              Snap a live photo of <strong>{pandalName}</strong> procession so Shivamogga Police Command can verify current position, crowd movement, and route safety.
            </p>
            <form onSubmit={uploadCheckpointPhoto} style={{ display: "grid", gap: 10 }}>
              <label className="field">
                Live Camera Photo *
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  required
                  onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
                />
              </label>
              <label className="field">
                Landmark / Note (optional)
                <input
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="e.g. Crossing Gandhi Bazaar junction peacefully"
                />
              </label>
              <div className="muted mono" style={{ fontSize: 11.5 }}>
                GPS tag will be stamped automatically{currentGps ? ` (last: ${Number(currentGps.lat).toFixed(5)}, ${Number(currentGps.lon).toFixed(5)})` : ""}.
              </div>
              <div className="btn-row" style={{ justifyContent: "flex-end" }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={snoozePrompt}>
                  Snooze 5 min
                </button>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowPhotoModal(false)}>
                  Skip
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={uploading}>
                  {uploading ? "Uploading…" : "Stamp GPS & Send to Police"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
