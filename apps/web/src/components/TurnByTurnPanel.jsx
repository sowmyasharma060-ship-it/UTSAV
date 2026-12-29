import { useEffect, useState } from "react";
import { apiFetch, readCurrentGps } from "../lib/api.js";
import { Icon } from "./Icons.jsx";

function formatDist(m) {
  if (!Number.isFinite(m)) return "—";
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

function formatDur(s) {
  if (!Number.isFinite(s)) return "—";
  const mins = Math.max(1, Math.round(s / 60));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${hrs}h ${rem}m`;
}

function etaClock(s) {
  const dt = new Date(Date.now() + s * 1000);
  return dt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

function PlaceInput({ label, value, onSelectPlace, placeholder, quickItems }) {
  const [text, setText] = useState(value?.label || "");
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setText(value?.label || "");
  }, [value?.label]);

  useEffect(() => {
    if (!open || text.trim().length < 2) {
      setResults([]);
      return undefined;
    }
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await apiFetch(`/gis/geocode?q=${encodeURIComponent(text.trim())}`);
        setResults(res.results || []);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 320);
    return () => window.clearTimeout(timer);
  }, [text, open]);

  return (
    <div className="nav-place-field">
      <label className="field" style={{ gap: 3 }}>
        {label}
        <input
          value={text}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 180)}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
          }}
          placeholder={placeholder}
        />
      </label>
      {open && (results.length > 0 || quickItems.length > 0 || loading) && (
        <div className="nav-autocomplete">
          {loading && <div className="muted" style={{ padding: "6px 8px" }}>Searching Shivamogga…</div>}
          {results.map((r) => (
            <button
              key={r.id}
              type="button"
              className="nav-ac-item"
              onMouseDown={(e) => {
                e.preventDefault();
                onSelectPlace({ lat: r.lat, lon: r.lon, label: r.name });
                setText(r.name);
                setOpen(false);
              }}
            >
              <strong>{r.name}</strong>
              <span className="muted">{r.display_name}</span>
            </button>
          ))}
          {!loading && text.trim().length < 2 && quickItems.slice(0, 5).map((q) => (
            <button
              key={q.id}
              type="button"
              className="nav-ac-item"
              onMouseDown={(e) => {
                e.preventDefault();
                onSelectPlace({ lat: q.lat, lon: q.lon, label: q.label });
                setText(q.label);
                setOpen(false);
              }}
            >
              <strong>{q.label}</strong>
              <span className="muted">{q.kind}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function TurnByTurnPanel({
  pandals = [],
  immersionPoints = [],
  origin,
  destination,
  onOriginChange,
  onDestinationChange,
  routeOptions,
  activeRouteIdx,
  onRoutesLoaded,
  onSelectRouteIdx,
  onFocusStep,
  followUser,
  onToggleFollowUser,
  language,
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const quickItems = [
    ...pandals.slice(0, 6).map((p) => ({
      id: `p-${p.id}`,
      label: `${p.official_number} · ${p.name}`,
      kind: "Pandal",
      lat: p.location.lat,
      lon: p.location.lon,
    })),
    ...immersionPoints.map((ip) => ({
      id: `i-${ip.id}`,
      label: ip.name,
      kind: "Immersion Ghat",
      lat: ip.lat,
      lon: ip.lon,
    })),
  ];

  async function calculateDirections() {
    if (!origin || !destination) {
      setError("Choose both a starting point and destination.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await apiFetch("/gis/directions", {
        method: "POST",
        body: JSON.stringify({
          start: { lat: Number(origin.lat), lon: Number(origin.lon) },
          end: { lat: Number(destination.lat), lon: Number(destination.lon) },
        }),
      });
      onRoutesLoaded(res.routes || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function useMyGps() {
    setError("");
    try {
      const pos = await readCurrentGps();
      onOriginChange({ lat: pos.lat, lon: pos.lon, label: "My Live GPS Location" });
    } catch (err) {
      setError(err.message);
    }
  }

  function swapPoints() {
    const prevO = origin;
    onOriginChange(destination);
    onDestinationChange(prevO);
  }

  function speakNextTurn(text) {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = language === "kn" ? "kn-IN" : "en-IN";
    window.speechSynthesis.speak(utter);
  }

  const activeRoute = routeOptions[activeRouteIdx] || null;
  const gmapsUrl =
    origin && destination
      ? `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lon}&destination=${destination.lat},${destination.lon}&travelmode=driving`
      : null;

  return (
    <div className="tbt-panel">
      <div className="tbt-inputs">
        <PlaceInput
          label="From"
          value={origin}
          onSelectPlace={onOriginChange}
          placeholder="Search street, pandal, landmark…"
          quickItems={quickItems}
        />
        <PlaceInput
          label="To"
          value={destination}
          onSelectPlace={onDestinationChange}
          placeholder="Search destination or ghat…"
          quickItems={quickItems}
        />
        <div className="btn-row">
          <button type="button" className="btn btn-sm btn-outline" onClick={useMyGps}>
            <Icon name="crosshair" size={13} /> My GPS
          </button>
          <button type="button" className="btn btn-sm btn-outline" onClick={swapPoints}>
            Swap A/B
          </button>
          <button type="button" className="btn btn-sm btn-amber" disabled={busy} onClick={calculateDirections} style={{ flex: 1 }}>
            <Icon name="route" size={13} /> {busy ? "Routing…" : "Get Directions"}
          </button>
        </div>
      </div>

      {error && <div className="banner banner-error" style={{ margin: "0 0 8px", fontSize: 12 }}>{error}</div>}

      {routeOptions.length > 0 && (
        <div className="tbt-routes">
          {routeOptions.map((rt, idx) => (
            <button
              key={rt.id}
              type="button"
              className={`tbt-route-card${idx === activeRouteIdx ? " active" : ""}`}
              onClick={() => onSelectRouteIdx(idx)}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <strong>{rt.label}</strong>
                <span className="tbt-eta tabular">{formatDur(rt.duration_s)}</span>
              </div>
              <div className="muted tabular">
                {formatDist(rt.distance_m)} · ETA {etaClock(rt.duration_s)}
                {rt.sensitive_zone_check?.status === "alert" && " · Quiet Zone"}
              </div>
              <div className="muted" style={{ fontSize: 11 }}>{rt.summary}</div>
            </button>
          ))}
        </div>
      )}

      {activeRoute && (
        <>
          <div className="btn-row" style={{ margin: "8px 0" }}>
            <button
              type="button"
              className={`btn btn-sm ${followUser ? "btn-primary" : "btn-outline"}`}
              style={{ flex: 1 }}
              onClick={onToggleFollowUser}
            >
              <Icon name="compass" size={13} /> {followUser ? "Stop Live GPS" : "Start Live GPS"}
            </button>
            {gmapsUrl && (
              <a
                href={gmapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm btn-outline"
                style={{ textDecoration: "none" }}
              >
                Google Maps
              </a>
            )}
          </div>

          <div className="tbt-steps">
            {(activeRoute.steps || []).map((st, idx) => (
              <button
                key={`${idx}-${st.lat}-${st.lon}`}
                type="button"
                className="tbt-step"
                onClick={() => {
                  onFocusStep({ lat: st.lat, lon: st.lon, zoom: 17, label: st.instruction });
                  if (followUser) speakNextTurn(st.instruction);
                }}
              >
                <span className="tbt-step-num tabular">{idx + 1}</span>
                <span className="tbt-step-body">
                  <strong>{st.instruction}</strong>
                  <span className="muted tabular">
                    {formatDist(st.distance_m)} · {formatDur(st.duration_s)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      {!activeRoute && (
        <div className="muted" style={{ padding: "8px 2px" }}>
          Search any real Shivamogga road/landmark above or pick from the Pandals tab to compute real turn-by-turn directions with OSRM.
        </div>
      )}
    </div>
  );
}
