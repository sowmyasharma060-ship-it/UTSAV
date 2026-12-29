import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch, formatDateTime, prettyStatus, statusClass } from "../lib/api.js";
import { Icon } from "./Icons.jsx";
import { MapPanel } from "./MapPanel.jsx";

const DEPARTMENTS = ["Police", "Traffic Police", "MESCOM", "Fire & Emergency", "Municipal Corp"];

export function ProcessionFullView({ user, liveVersion = 0, onNavigate, onRefreshAll, language }) {
  const [pandals, setPandals] = useState([]);
  const [points, setPoints] = useState([]);
  const [processions, setProcessions] = useState([]);
  const [restrictions, setRestrictions] = useState([]);
  const [forces, setForces] = useState([]);

  const [form, setForm] = useState({
    pandal_id: "",
    start_name: "",
    end_name: "",
    immersion_point_id: "",
    scheduled_start: new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 16),
    start_lat: "13.9308",
    start_lon: "75.5688",
    end_lat: "13.9234",
    end_lon: "75.5818",
    has_dj: false,
  });
  const [stops, setStops] = useState([]); // [{ lat, lon }]
  const [pickTarget, setPickTarget] = useState("start"); // "start" | "end" | "stop-0" | "restriction"
  const [analysis, setAnalysis] = useState(null);
  const [altRoute, setAltRoute] = useState(null);

  const [rstForm, setRstForm] = useState({
    title: "",
    restriction_type: "barricade",
    severity: "warning",
    radius_m: 80,
    clearance_m: "",
    description: "",
    lat: "13.9292",
    lon: "75.5720",
  });

  const [shareTarget, setShareTarget] = useState(null);
  const [shareDepts, setShareDepts] = useState(["Police", "Traffic Police"]);
  const [shareUnit, setShareUnit] = useState("");
  const [shareNotes, setShareNotes] = useState("");
  const [shareHistory, setShareHistory] = useState([]);

  // Safe Passage + Overhead Hazards + Ambulance Access + Watchdog
  const [hazards, setHazards] = useState([]);
  const [hazardForm, setHazardForm] = useState({ kind: "low_wire", title: "", clearance_m: "4.5", source: "mescom_verified", lat: "13.9295", lon: "75.5710" });
  const [idolHeight, setIdolHeight] = useState("3.5");
  const [trailerHeight, setTrailerHeight] = useState("1.5");
  const [safePassageRes, setSafePassageRes] = useState(null);
  const [ambulanceRes, setAmbulanceRes] = useState(null);

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const isStaff = user && ["admin", "officer"].includes(user.role);

  const load = useCallback(async () => {
    const [p, ip, pr, rs, fr, hz] = await Promise.all([
      apiFetch("/platform/pandals").catch(() => ({ pandals: [] })),
      apiFetch("/platform/immersion-points").catch(() => ({ immersion_points: [] })),
      apiFetch("/platform/processions").catch(() => ({ processions: [] })),
      apiFetch("/platform/road-restrictions").catch(() => ({ restrictions: [] })),
      apiFetch("/operations/forces").catch(() => ({ forces: [] })),
      apiFetch("/platform/hazards").catch(() => ({ hazards: [] })),
    ]);
    setPandals(p.pandals || []);
    setPoints(ip.immersion_points || []);
    setProcessions(pr.processions || []);
    setRestrictions(rs.restrictions || []);
    setForces(fr.forces || []);
    setHazards(hz.hazards || []);
    setForm((f) => ({
      ...f,
      pandal_id: f.pandal_id || p.pandals?.[0]?.id || "",
      immersion_point_id: f.immersion_point_id || ip.immersion_points?.[0]?.id || "",
      end_name: f.end_name || ip.immersion_points?.[0]?.name || "",
    }));
  }, []);

  useEffect(() => {
    load();
  }, [load, user, liveVersion]);

  function parsedStops() {
    return stops
      .filter((s) => s.lat && s.lon && Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lon)))
      .map((s) => ({ lat: Number(s.lat), lon: Number(s.lon) }));
  }

  async function analyzeCurrentRoute() {
    setError("");
    setMsg("");
    setBusy(true);
    try {
      const res = await apiFetch("/platform/processions/analyze", {
        method: "POST",
        body: JSON.stringify({
          start: { lat: Number(form.start_lat), lon: Number(form.start_lon) },
          stops: parsedStops(),
          end: { lat: Number(form.end_lat), lon: Number(form.end_lon) },
        }),
      });
      setAnalysis(res);
      setAltRoute(null);
      setMsg(
        `Analyzed OSRM route: ${Math.round(res.distance_m)} m (~${res.estimated_duration_min} min) · ` +
          `${res.road_restrictions.length} restriction(s) · ${res.sensitive_zone_check.zones.length} sensitive zone(s) · ` +
          `${res.nearby_facilities.length} nearby facility/ies.`,
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function suggestAlternative(procId = null, startPt = null, endPt = null, avoid = null) {
    setError("");
    setMsg("");
    setBusy(true);
    try {
      const sPt = startPt || { lat: Number(form.start_lat), lon: Number(form.start_lon) };
      const ePt = endPt || { lat: Number(form.end_lat), lon: Number(form.end_lon) };
      const res = await apiFetch("/platform/processions/suggest-alternative", {
        method: "POST",
        body: JSON.stringify({
          start: sPt,
          stops: procId ? [] : parsedStops(),
          end: ePt,
          avoid_lat: avoid?.lat ?? analysis?.road_restrictions?.[0]?.lat ?? null,
          avoid_lon: avoid?.lon ?? analysis?.road_restrictions?.[0]?.lon ?? null,
          procession_id: procId,
        }),
      });
      setAltRoute(res.best_alternative);
      setMsg(
        `Alternative OSRM route computed (${res.candidates_evaluated} candidates evaluated): ` +
          `${Math.round(res.best_alternative.distance_m)} m · ` +
          `${res.best_alternative.road_restrictions.length} restriction(s) · ` +
          `${res.best_alternative.sensitive_zone_check.zones.length} sensitive zone(s).`,
      );
      if (procId) await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitProcession(e) {
    e.preventDefault();
    if (!user) return onNavigate("login");
    setError("");
    setMsg("");
    setBusy(true);
    try {
      const res = await apiFetch("/platform/processions", {
        method: "POST",
        body: JSON.stringify({
          pandal_id: form.pandal_id,
          start_name: form.start_name || "Pandal Start",
          end_name: form.end_name || "Immersion Point",
          start: { lat: Number(form.start_lat), lon: Number(form.start_lon) },
          stops: parsedStops(),
          end: { lat: Number(form.end_lat), lon: Number(form.end_lon) },
          immersion_point_id: form.immersion_point_id || null,
          scheduled_start: form.scheduled_start ? new Date(form.scheduled_start).toISOString() : null,
          has_dj: form.has_dj,
        }),
      });
      setAnalysis({ ...res, geometry: res.route_geometry });
      setMsg(`Submitted ${res.official_number} (${Math.round(res.distance_m)} m, est. ${res.estimated_duration_min} min). Broadcasted live.`);
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function review(id, approval_status) {
    try {
      await apiFetch(`/platform/processions/${id}/review`, {
        method: "POST",
        body: JSON.stringify({
          approval_status,
          review_remarks:
            approval_status === "approved"
              ? "Approved with real-time department monitoring."
              : "Alternative corridor requested due to restrictions/congestion.",
        }),
      });
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  async function setLiveStatus(id, status) {
    try {
      await apiFetch(`/platform/processions/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  async function addRestriction(e) {
    e.preventDefault();
    setError("");
    try {
      await apiFetch("/platform/road-restrictions", {
        method: "POST",
        body: JSON.stringify({
          ...rstForm,
          radius_m: Number(rstForm.radius_m),
          clearance_m: rstForm.clearance_m ? Number(rstForm.clearance_m) : null,
          lat: Number(rstForm.lat),
          lon: Number(rstForm.lon),
        }),
      });
      setRstForm((r) => ({ ...r, title: "", description: "" }));
      setMsg("Road restriction published and broadcasted live.");
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleRestriction(id, is_active) {
    try {
      await apiFetch(`/platform/road-restrictions/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active }),
      });
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function openShare(proc) {
    setShareTarget(proc);
    setShareNotes(proc.review_remarks || "");
    const res = await apiFetch(`/platform/processions/${proc.id}/shares`).catch(() => ({ shares: [] }));
    setShareHistory(res.shares || []);
  }

  async function dispatchShare(e) {
    e.preventDefault();
    if (!shareTarget || shareDepts.length === 0) return;
    setError("");
    try {
      await apiFetch(`/platform/processions/${shareTarget.id}/share`, {
        method: "POST",
        body: JSON.stringify({ departments: shareDepts, recipient_unit: shareUnit, notes: shareNotes }),
      });
      const res = await apiFetch(`/platform/processions/${shareTarget.id}/shares`);
      setShareHistory(res.shares || []);
      setMsg(`Route brief dispatched to ${shareDepts.join(", ")}.`);
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  const mapFeatures = useMemo(() => {
    const list = points.map((pt) => ({
      type: "Feature",
      id: pt.id,
      geometry: { type: "Point", coordinates: [pt.lon, pt.lat] },
      properties: { category: "immersion_point", name: pt.name, status: `Cap ${pt.capacity_per_slot}/slot` },
    }));
    restrictions
      .filter((r) => r.is_active)
      .forEach((r) => {
        list.push({
          type: "Feature",
          id: r.id,
          geometry: { type: "Point", coordinates: [r.lon, r.lat] },
          properties: {
            category: "incident",
            name: `${r.title} (${r.restriction_type.replace("_", " ")})`,
            severity: r.severity,
            status: `${Math.round(r.radius_m)} m zone`,
          },
        });
      });
    return list;
  }, [points, restrictions]);

  const allRoutes = useMemo(() => {
    const list = processions
      .filter((p) => p.route_geometry)
      .map((p) => ({
        id: p.id,
        geometry: p.route_geometry,
        color: p.approval_status === "approved" ? "#15803d" : "#64748b",
        weight: 4,
      }));
    processions
      .filter((p) => p.alt_route_geometry)
      .forEach((p) => {
        list.push({
          id: `${p.id}-alt`,
          geometry: p.alt_route_geometry,
          color: "#0d9488",
          weight: 4,
        });
      });
    if (altRoute?.geometry) {
      list.push({ id: "preview-alt", geometry: altRoute.geometry, color: "#0d9488", weight: 5 });
    }
    return list;
  }, [processions, altRoute]);

  function handleMapClick(ll) {
    const lat = ll.lat.toFixed(6);
    const lon = ll.lng.toFixed(6);
    if (pickTarget === "start") {
      setForm((f) => ({ ...f, start_lat: lat, start_lon: lon }));
    } else if (pickTarget === "end") {
      setForm((f) => ({ ...f, end_lat: lat, end_lon: lon }));
    } else if (pickTarget === "restriction") {
      setRstForm((r) => ({ ...r, lat, lon }));
    } else if (pickTarget === "hazard") {
      setHazardForm((h) => ({ ...h, lat, lon }));
    } else if (pickTarget.startsWith("stop-")) {
      const idx = Number(pickTarget.split("-")[1]);
      setStops((arr) => arr.map((s, i) => (i === idx ? { lat, lon } : s)));
    }
  }

  async function addHazard(e) {
    e.preventDefault();
    setError("");
    try {
      await apiFetch("/platform/hazards", {
        method: "POST",
        body: JSON.stringify({
          ...hazardForm,
          clearance_m: Number(hazardForm.clearance_m),
          lat: Number(hazardForm.lat),
          lon: Number(hazardForm.lon),
        }),
      });
      setHazardForm((h) => ({ ...h, title: "" }));
      setMsg("Overhead clearance hazard tagged.");
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function runSafePassage(procId = null) {
    setError("");
    try {
      const payload = {
        procession_id: procId,
        route_geometry: procId ? null : analysis?.geometry || null,
        idol_height_m: Number(idolHeight),
        trailer_height_m: Number(trailerHeight),
        safety_margin_m: 0.5,
      };
      const res = await apiFetch("/platform/hazards/safe-passage-check", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setSafePassageRes(res);
      setMsg(`Safe Passage: ${res.status.replace(/_/g, " ").toUpperCase()} (needs ${res.required_clearance_m} m clearance).`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function runAmbulanceCheck(procId) {
    setError("");
    try {
      const res = await apiFetch(`/platform/processions/${procId}/ambulance-check`, { method: "POST" });
      setAmbulanceRes(res);
      setMsg(`Ambulance Access Check: ${res.hospitals_affected} hospital approach(es) within 150 m.`);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <p className="page-eyebrow">Screen 7 · Module 3 · Real-Time Routing</p>
          <h2 className="page-title">
            {language === "kn" ? "ಮೆರವಣಿಗೆ ಮಾರ್ಗ ಮತ್ತು ಸಂಚಾರ ನಿರ್ವಹಣೆ" : "Procession & Immersion Route Planning"}
          </h2>
          <p className="page-desc">
            Multi-stop OSRM street snapping, live PostGIS road restrictions, real OSM sensitive-zone &amp; facility checks,
            auto-computed alternative routes, scheduling, and real-time department dispatch.
          </p>
        </div>
      </div>

      {msg && (
        <div className="banner banner-success" role="status">
          <span className="banner-content"><Icon name="checkCircle" size={16} /> {msg}</span>
        </div>
      )}
      {error && (
        <div className="banner banner-error" role="alert">
          <span className="banner-content"><Icon name="alertTriangle" size={16} /> {error}</span>
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <h3><Icon name="route" size={16} /> Plan &amp; Analyze Procession Route</h3>
          <form onSubmit={submitProcession}>
            <div className="form-grid">
              <label className="field">
                Pandal
                <select value={form.pandal_id} onChange={(e) => setForm({ ...form, pandal_id: e.target.value })} required>
                  {pandals.map((p) => (
                    <option key={p.id} value={p.id}>{p.official_number} — {p.name}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Immersion Site
                <select
                  value={form.immersion_point_id}
                  onChange={(e) => {
                    const pt = points.find((x) => x.id === e.target.value);
                    setForm({
                      ...form,
                      immersion_point_id: e.target.value,
                      end_name: pt?.name || "",
                      end_lat: pt ? String(pt.lat) : form.end_lat,
                      end_lon: pt ? String(pt.lon) : form.end_lon,
                    });
                  }}
                >
                  {points.map((pt) => <option key={pt.id} value={pt.id}>{pt.name}</option>)}
                </select>
              </label>
              <label className="field">Start Point Label
                <input value={form.start_name} onChange={(e) => setForm({ ...form, start_name: e.target.value })} placeholder="Gandhi Bazaar Main Rd" required />
              </label>
              <label className="field">Scheduled Start Time
                <input type="datetime-local" value={form.scheduled_start} onChange={(e) => setForm({ ...form, scheduled_start: e.target.value })} />
              </label>
            </div>

            <div className="btn-row" style={{ marginBottom: 8 }}>
              <button type="button" className={`btn btn-sm ${pickTarget === "start" ? "btn-amber" : "btn-outline"}`} onClick={() => setPickTarget("start")}>
                <Icon name="mapPin" size={13} /> Click Map: Start
              </button>
              <button type="button" className={`btn btn-sm ${pickTarget === "end" ? "btn-amber" : "btn-outline"}`} onClick={() => setPickTarget("end")}>
                <Icon name="mapPin" size={13} /> Click Map: End
              </button>
              {stops.length < 5 && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => {
                    const idx = stops.length;
                    setStops((s) => [...s, { lat: "", lon: "" }]);
                    setPickTarget(`stop-${idx}`);
                  }}
                >
                  <Icon name="plus" size={13} /> Add Stop ({stops.length}/5)
                </button>
              )}
              <label className="checkbox-row">
                <input type="checkbox" checked={form.has_dj} onChange={(e) => setForm({ ...form, has_dj: e.target.checked })} />
                DJ / Sound
              </label>
            </div>

            {stops.map((st, idx) => (
              <div key={idx} className="btn-row" style={{ marginBottom: 6 }}>
                <span className="muted" style={{ width: 52 }}>Stop {idx + 1}</span>
                <input className="inline-input inline-input-sm" style={{ width: 112 }} placeholder="Lat" value={st.lat} onChange={(e) => setStops((a) => a.map((x, i) => (i === idx ? { ...x, lat: e.target.value } : x)))} />
                <input className="inline-input inline-input-sm" style={{ width: 112 }} placeholder="Lon" value={st.lon} onChange={(e) => setStops((a) => a.map((x, i) => (i === idx ? { ...x, lon: e.target.value } : x)))} />
                <button type="button" className={`btn btn-sm ${pickTarget === `stop-${idx}` ? "btn-amber" : "btn-outline"}`} onClick={() => setPickTarget(`stop-${idx}`)}>Pick</button>
                <button type="button" className="btn btn-sm btn-outline" onClick={() => setStops((a) => a.filter((_, i) => i !== idx))}>Remove</button>
              </div>
            ))}

            <div className="btn-row" style={{ marginTop: 10 }}>
              <button type="button" className="btn btn-outline" disabled={busy} onClick={analyzeCurrentRoute}>
                <Icon name="search" size={14} /> Analyze Route
              </button>
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => suggestAlternative()}>
                <Icon name="route" size={14} /> Suggest Alternative
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy || !user}>
                Submit for Approval
              </button>
            </div>
          </form>

          {analysis && (
            <div className="record-card" style={{ marginTop: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                <strong>Real-Time Route Check</strong>
                <span className="muted tabular">{Math.round(analysis.distance_m)} m · ~{analysis.estimated_duration_min} min</span>
              </div>
              <div className="btn-row" style={{ margin: "6px 0" }}>
                <span className={statusClass(analysis.sensitive_zone_check?.status === "alert" ? "warning" : "pass")}>
                  Sensitive Zones: {analysis.sensitive_zone_check?.zones?.length ?? 0}
                </span>
                <span className={statusClass(analysis.road_restrictions?.length ? "fail" : "pass")}>
                  Restrictions Hit: {analysis.road_restrictions?.length ?? 0}
                </span>
                <span className={statusClass(analysis.overlapping_corridors?.length ? "warning" : "pass")}>
                  Corridor Overlaps: {analysis.overlapping_corridors?.length ?? 0}
                </span>
                <span className="pill pill-blue">Nearby Facilities: {analysis.nearby_facilities?.length ?? 0}</span>
              </div>
              {analysis.road_restrictions?.length > 0 && (
                <div className="muted">Conflicts: {analysis.road_restrictions.map((r) => `${r.title} (${r.distance_m} m)`).join(", ")}</div>
              )}
              {analysis.nearby_facilities?.length > 0 && (
                <div className="muted">OSM Nearby: {analysis.nearby_facilities.slice(0, 4).map((f) => `${f.name} [${f.category}]`).join(", ")}</div>
              )}
            </div>
          )}

          {altRoute && (
            <div className="banner banner-info" style={{ marginTop: 10, marginBottom: 0 }}>
              <span className="banner-content">
                <Icon name="sparkles" size={16} />
                <div>
                  <strong>Alternative ({altRoute.side}):</strong> {Math.round(altRoute.distance_m)} m · {altRoute.road_restrictions.length} restriction(s) · {altRoute.sensitive_zone_check.zones.length} sensitive zone(s)
                </div>
              </span>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  setStops([
                    {
                      lat: String(altRoute.detour_waypoint.lat),
                      lon: String(altRoute.detour_waypoint.lon),
                    },
                  ]);
                  setMsg("Alternative detour waypoint loaded — click Submit for Approval to save.");
                }}
              >
                Use Alt Route
              </button>
            </div>
          )}
        </div>

        <div className="card">
          <h3><Icon name="map" size={16} /> Interactive Route Map (Teal = Alternative)</h3>
          <MapPanel
            compact
            language={language}
            features={mapFeatures}
            route={analysis}
            routes={allRoutes}
            start={{ lat: form.start_lat, lon: form.start_lon }}
            end={{ lat: form.end_lat, lon: form.end_lon }}
            onChooseLocation={handleMapClick}
          />
          <hr style={{ border: 0, borderTop: "1px solid var(--color-border)", margin: "12px 0" }} />
          <h3><Icon name="alertTriangle" size={16} /> Active Road Restrictions ({restrictions.filter((r) => r.is_active).length})</h3>
          {isStaff && (
            <form onSubmit={addRestriction} className="btn-row" style={{ marginBottom: 8 }}>
              <input className="inline-input inline-input-sm" style={{ flex: 1, minWidth: 140 }} placeholder="Road closure / barricade title" value={rstForm.title} onChange={(e) => setRstForm({ ...rstForm, title: e.target.value })} required />
              <select className="inline-input inline-input-sm" value={rstForm.restriction_type} onChange={(e) => setRstForm({ ...rstForm, restriction_type: e.target.value })}>
                <option value="closure">Road Closure</option>
                <option value="barricade">Barricade</option>
                <option value="one_way">One Way</option>
                <option value="heavy_vehicle_ban">Heavy Vehicle Ban</option>
                <option value="height_limit">Height Limit</option>
                <option value="construction">Construction</option>
              </select>
              <button type="button" className={`btn btn-sm ${pickTarget === "restriction" ? "btn-amber" : "btn-outline"}`} onClick={() => setPickTarget("restriction")}>Pin on Map</button>
              <button type="submit" className="btn btn-sm btn-danger">Add</button>
            </form>
          )}
          <div style={{ display: "grid", gap: 6, maxHeight: 150, overflowY: "auto" }}>
            {restrictions.length === 0 ? (
              <div className="muted">No temporary road restrictions placed yet. Officers can pin closures above.</div>
            ) : (
              restrictions.map((r) => (
                <div key={r.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 12, padding: "4px 8px", border: "1px solid var(--color-border)", borderRadius: 6 }}>
                  <span><strong>{r.title}</strong> · {prettyStatus(r.restriction_type)} ({Math.round(r.radius_m)} m)</span>
                  <div className="btn-row">
                    <span className={statusClass(r.is_active ? "warning" : "closed")}>{r.is_active ? "Active" : "Cleared"}</span>
                    {isStaff && (
                      <button type="button" className="btn btn-sm btn-outline" onClick={() => toggleRestriction(r.id, !r.is_active)}>
                        {r.is_active ? "Clear" : "Reopen"}
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="card">
        <h3><Icon name="clipboard" size={16} /> Procession Routes &amp; Dispatch ({processions.length})</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Pandal</th>
                <th>Corridor &amp; Schedule</th>
                <th>Distance / Time</th>
                <th>Checks</th>
                <th>Approval / Live</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {processions.map((pr) => (
                <tr key={pr.id}>
                  <td><div className="mono">{pr.official_number}</div><div className="muted">{pr.pandal_name}</div></td>
                  <td>
                    <div>{pr.start_name} → {pr.end_name}</div>
                    <div className="muted">{pr.scheduled_start ? formatDateTime(pr.scheduled_start) : "Unscheduled"}</div>
                  </td>
                  <td className="tabular">{pr.distance_m ? `${Math.round(pr.distance_m)} m` : "—"}<div className="muted">{pr.estimated_duration_min ? `~${pr.estimated_duration_min} min` : ""}</div></td>
                  <td>
                    <div className="btn-row">
                      <span className={statusClass(pr.sensitive_zone_status === "alert" ? "warning" : pr.sensitive_zone_status)}>
                        Zone: {prettyStatus(pr.sensitive_zone_status)}
                      </span>
                      {(pr.restriction_warnings?.length || 0) > 0 && (
                        <span className="pill pill-red">{pr.restriction_warnings.length} Restriction</span>
                      )}
                      {pr.share_count > 0 && (
                        <span className="pill pill-blue">Shared ({pr.share_count})</span>
                      )}
                    </div>
                  </td>
                  <td>
                    <div style={{ display: "grid", gap: 4 }}>
                      <span className={statusClass(pr.approval_status)}>{prettyStatus(pr.approval_status)}</span>
                      <span className="muted">Live: {prettyStatus(pr.status)}</span>
                    </div>
                  </td>
                  <td>
                    <div className="btn-row">
                      {isStaff && (
                        <>
                          <button type="button" className="btn btn-sm btn-success" onClick={() => review(pr.id, "approved")}>Approve</button>
                          <button type="button" className="btn btn-sm btn-amber" onClick={() => openShare(pr)}>Share</button>
                          <button type="button" className="btn btn-sm btn-outline" onClick={() => runSafePassage(pr.id)}>Safe Passage</button>
                          <button type="button" className="btn btn-sm btn-outline" onClick={() => runAmbulanceCheck(pr.id)}>Ambulance</button>
                          {pr.status === "queued" && <button type="button" className="btn btn-sm btn-outline" onClick={() => setLiveStatus(pr.id, "in_progress")}>Start</button>}
                          {pr.status === "in_progress" && <button type="button" className="btn btn-sm btn-primary" onClick={() => setLiveStatus(pr.id, "completed")}>Complete</button>}
                        </>
                      )}
                      <a className="btn btn-sm btn-outline" href={`/api/platform/processions/${pr.id}/geojson`} style={{ textDecoration: "none" }}>
                        GeoJSON
                      </a>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3><Icon name="shield" size={16} /> Safe Passage — Height vs Overhead Hazards ({hazards.length})</h3>
          <p className="muted">Checks <span className="mono">idol + trailer + 0.5 m margin</span> against measured low wires, arches, branches &amp; bridges within 15 m of route.</p>
          <div className="btn-row" style={{ marginBottom: 8 }}>
            <label className="field" style={{ width: 110 }}>Idol (m)<input type="number" step="0.1" value={idolHeight} onChange={(e) => setIdolHeight(e.target.value)} /></label>
            <label className="field" style={{ width: 110 }}>Trailer (m)<input type="number" step="0.1" value={trailerHeight} onChange={(e) => setTrailerHeight(e.target.value)} /></label>
            <button type="button" className="btn btn-primary btn-sm" style={{ marginTop: 18 }} onClick={() => runSafePassage(null)} disabled={!analysis?.geometry}>
              Check Analyzed Route
            </button>
          </div>
          {safePassageRes && (
            <div className={`banner ${safePassageRes.conflicts.length ? "banner-error" : "banner-warn"}`}>
              <div>
                <strong>{safePassageRes.status.replace(/_/g, " ").toUpperCase()}</strong> — Needs {safePassageRes.required_clearance_m} m clearance.{" "}
                {safePassageRes.conflicts.length > 0
                  ? `${safePassageRes.conflicts.length} conflict(s): ${safePassageRes.conflicts.map((c) => `${c.title} (${c.clearance_m} m, short by ${c.shortfall_m} m)`).join(", ")}`
                  : safePassageRes.disclaimer}
              </div>
            </div>
          )}
          {isStaff && (
            <form onSubmit={addHazard} className="btn-row" style={{ marginTop: 8 }}>
              <input className="inline-input inline-input-sm" style={{ flex: 1, minWidth: 130 }} placeholder="Low wire / arch location" value={hazardForm.title} onChange={(e) => setHazardForm({ ...hazardForm, title: e.target.value })} required />
              <select className="inline-input inline-input-sm" value={hazardForm.kind} onChange={(e) => setHazardForm({ ...hazardForm, kind: e.target.value })}>
                <option value="low_wire">Low Wire</option>
                <option value="arch">Arch</option>
                <option value="tree_branch">Branch</option>
                <option value="bridge">Bridge</option>
              </select>
              <input className="inline-input inline-input-sm" style={{ width: 72 }} type="number" step="0.1" value={hazardForm.clearance_m} onChange={(e) => setHazardForm({ ...hazardForm, clearance_m: e.target.value })} placeholder="m" required />
              <button type="button" className={`btn btn-sm ${pickTarget === "hazard" ? "btn-amber" : "btn-outline"}`} onClick={() => setPickTarget("hazard")}>Pin</button>
              <button type="submit" className="btn btn-sm btn-danger">Tag</button>
            </form>
          )}
        </div>

        <div className="card">
          <h3><Icon name="alertTriangle" size={16} /> Ambulance Access Check (61 Real OSM Hospitals)</h3>
          {!ambulanceRes ? (
            <div className="muted">Click <strong>Ambulance</strong> on any submitted route row above to detect hospitals within 150 m and compute estimated blocked time windows.</div>
          ) : (
            <div style={{ display: "grid", gap: 6 }}>
              <div><strong>{ambulanceRes.official_number}:</strong> {ambulanceRes.hospitals_affected} hospital approach(es) affected.</div>
              {(ambulanceRes.warnings || []).map((w) => (
                <div key={w.hospital_id} className="record-card" style={{ padding: "8px 10px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                    <strong>{w.name}</strong>
                    <span className="pill pill-red">{w.distance_m} m away</span>
                  </div>
                  <div className="muted">Est. block window: <span className="mono">{w.estimated_block_window}</span> — {w.advisory}</div>
                </div>
              ))}
              <div className="muted">{ambulanceRes.note}</div>
            </div>
          )}
        </div>
      </div>

      {shareTarget && (
        <div className="modal-backdrop" onClick={() => setShareTarget(null)}>
          <div className="modal-card" role="dialog" aria-modal="true" style={{ textAlign: "left", width: "min(520px, 100%)" }} onClick={(e) => e.stopPropagation()}>
            <p className="page-eyebrow">Share Route Brief</p>
            <h3 style={{ marginBottom: 8 }}>{shareTarget.official_number} · {shareTarget.pandal_name}</h3>
            <p className="muted">{shareTarget.start_name} → {shareTarget.end_name}</p>
            <form onSubmit={dispatchShare} style={{ display: "grid", gap: 10 }}>
              <div className="layer-bar" style={{ marginBottom: 0 }}>
                {DEPARTMENTS.map((dept) => (
                  <label key={dept} className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={shareDepts.includes(dept)}
                      onChange={(e) =>
                        setShareDepts((arr) =>
                          e.target.checked ? [...arr, dept] : arr.filter((d) => d !== dept),
                        )
                      }
                    />
                    {dept}
                  </label>
                ))}
              </div>
              <label className="field">Assign Police Unit (optional)
                <select value={shareUnit} onChange={(e) => setShareUnit(e.target.value)}>
                  <option value="">All units in station</option>
                  {forces.map((f) => <option key={f.id} value={f.unit_name}>{f.unit_name} ({f.type})</option>)}
                </select>
              </label>
              <label className="field">Briefing Notes
                <textarea value={shareNotes} onChange={(e) => setShareNotes(e.target.value)} placeholder="Diversion timings, quiet-zone enforcement, escort order…" />
              </label>
              <div className="btn-row">
                <button type="submit" className="btn btn-primary">Dispatch Live Brief</button>
                <button type="button" className="btn btn-outline" onClick={() => setShareTarget(null)}>Close</button>
              </div>
            </form>
            {shareHistory.length > 0 && (
              <div style={{ marginTop: 12, borderTop: "1px solid var(--color-border)", paddingTop: 8 }}>
                <strong style={{ fontSize: 12 }}>Dispatch History ({shareHistory.length})</strong>
                {shareHistory.map((sh) => (
                  <div key={sh.id} className="muted" style={{ marginTop: 4 }}>
                    {sh.department}{sh.recipient_unit ? ` · ${sh.recipient_unit}` : ""} — {formatDateTime(sh.created_at)}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
