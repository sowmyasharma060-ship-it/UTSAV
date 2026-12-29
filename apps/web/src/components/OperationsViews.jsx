import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch, formatDateTime, prettyStatus, readCurrentGps, statusClass } from "../lib/api.js";
import { SHIVAMOGGA_CENTER, WAVE_LABELS } from "../lib/i18n.js";
import { Icon } from "./Icons.jsx";
import { MapPanel } from "./MapPanel.jsx";

function PageHead({ eyebrow, title, desc, actions }) {
  return (
    <div className="page-header">
      <div>
        <p className="page-eyebrow">{eyebrow}</p>
        <h2 className="page-title">{title}</h2>
        {desc && <p className="page-desc">{desc}</p>}
      </div>
      {actions && <div className="btn-row no-print">{actions}</div>}
    </div>
  );
}

/* ============================================================
   Screen 7: Procession Route Planning
   ============================================================ */
export function ProcessionPlanningView({ user, onNavigate, onRefreshAll, language }) {
  const [pandals, setPandals] = useState([]);
  const [points, setPoints] = useState([]);
  const [processions, setProcessions] = useState([]);
  const [form, setForm] = useState({
    pandal_id: "",
    start_name: "",
    end_name: "",
    immersion_point_id: "",
    start_lat: "13.9308",
    start_lon: "75.5688",
    stop_lat: "",
    stop_lon: "",
    end_lat: "13.9234",
    end_lon: "75.5818",
    has_dj: false,
  });
  const [pickTarget, setPickTarget] = useState("start");
  const [previewRoute, setPreviewRoute] = useState(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const isStaff = user && ["admin", "officer"].includes(user.role);

  const load = useCallback(async () => {
    const [p, ip, pr] = await Promise.all([
      apiFetch("/platform/pandals").catch(() => ({ pandals: [] })),
      apiFetch("/platform/immersion-points").catch(() => ({ immersion_points: [] })),
      apiFetch("/platform/processions").catch(() => ({ processions: [] })),
    ]);
    setPandals(p.pandals || []);
    setPoints(ip.immersion_points || []);
    setProcessions(pr.processions || []);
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

  async function snapAndPreview() {
    setError("");
    setMsg("");
    try {
      const stops = form.stop_lat && form.stop_lon ? [{ lat: Number(form.stop_lat), lon: Number(form.stop_lon) }] : [];
      const data = await apiFetch("/gis/snap-route", {
        method: "POST",
        body: JSON.stringify({
          start: { lat: Number(form.start_lat), lon: Number(form.start_lon) },
          stops,
          end: { lat: Number(form.end_lat), lon: Number(form.end_lon) },
        }),
      });
      setPreviewRoute(data);
      setMsg(`OSRM route snapped: ${Math.round(data.distance_m)} m. Sensitive zone: ${data.sensitive_zone_check?.status?.toUpperCase()}.`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitProcession(e) {
    e.preventDefault();
    if (!user) return onNavigate("login");
    setError("");
    setMsg("");
    try {
      const stops = form.stop_lat && form.stop_lon ? [{ lat: Number(form.stop_lat), lon: Number(form.stop_lon) }] : [];
      const res = await apiFetch("/platform/processions", {
        method: "POST",
        body: JSON.stringify({
          pandal_id: form.pandal_id,
          start_name: form.start_name || "Pandal Start",
          end_name: form.end_name || "Immersion Point",
          start: { lat: Number(form.start_lat), lon: Number(form.start_lon) },
          stops,
          end: { lat: Number(form.end_lat), lon: Number(form.end_lon) },
          immersion_point_id: form.immersion_point_id || null,
          has_dj: form.has_dj,
        }),
      });
      setPreviewRoute({ geometry: res.route_geometry, distance_m: res.distance_m, step_names: res.step_names });
      setMsg(`Procession route submitted for ${res.official_number} (${Math.round(res.distance_m)} m, est. ${res.estimated_duration_min} min). ${res.congestion_note}`);
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  async function review(id, approval_status) {
    try {
      await apiFetch(`/platform/processions/${id}/review`, {
        method: "POST",
        body: JSON.stringify({
          approval_status,
          review_remarks: approval_status === "approved" ? "Approved with traffic diversion protocol." : "Alternate corridor requested to avoid congestion.",
          alt_route_notes: approval_status === "modification_requested" ? "Use parallel ring road bypass between 6–9 PM." : "",
        }),
      });
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  const allRoutes = useMemo(
    () =>
      processions
        .filter((p) => p.route_geometry)
        .map((p) => ({
          id: p.id,
          geometry: p.route_geometry,
          color: p.approval_status === "approved" ? "#15803d" : "#7c3aed",
          dashed: p.approval_status !== "approved",
          weight: 4,
        })),
    [processions],
  );

  return (
    <div>
      <PageHead
        eyebrow="Screen 7 · Module 3"
        title={language === "kn" ? "ಮೆರವಣಿಗೆ ಮಾರ್ಗ ಯೋಜನೆ" : "Procession Route Planning & Review"}
        desc="Digitally map start points, intermediate stops, and immersion destinations with OSRM street snapping, sensitive-zone checks, and congestion advisories."
      />
      {msg && <div className="banner banner-success">{msg}</div>}
      {error && <div className="banner banner-error">{error}</div>}
      {previewRoute?.sensitive_zone_check?.status === "alert" && (
        <div className="banner banner-warn" role="alert">
          <span className="banner-content"><Icon name="alertTriangle" size={16} /> <strong>{previewRoute.sensitive_zone_check.message}</strong></span>
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <h3>Submit Proposed Procession Route</h3>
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
                Immersion Destination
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
                  {points.map((pt) => (
                    <option key={pt.id} value={pt.id}>{pt.name}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Start Point Label
                <input value={form.start_name} onChange={(e) => setForm({ ...form, start_name: e.target.value })} placeholder="Gandhi Bazaar Main Rd" required />
              </label>
              <label className="field">
                End Point Label
                <input value={form.end_name} onChange={(e) => setForm({ ...form, end_name: e.target.value })} required />
              </label>
              <label className="field">Start Lat / Lon
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                  <input type="number" step="any" value={form.start_lat} onChange={(e) => setForm({ ...form, start_lat: e.target.value })} />
                  <input type="number" step="any" value={form.start_lon} onChange={(e) => setForm({ ...form, start_lon: e.target.value })} />
                </div>
              </label>
              <label className="field">Optional Stop Lat / Lon
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                  <input type="number" step="any" placeholder="Lat" value={form.stop_lat} onChange={(e) => setForm({ ...form, stop_lat: e.target.value })} />
                  <input type="number" step="any" placeholder="Lon" value={form.stop_lon} onChange={(e) => setForm({ ...form, stop_lon: e.target.value })} />
                </div>
              </label>
            </div>
            <div className="btn-row" style={{ marginBottom: "0.7rem" }}>
              <label className="checkbox-row">
                <input type="checkbox" checked={form.has_dj} onChange={(e) => setForm({ ...form, has_dj: e.target.checked })} />
                Procession has DJ / Amplified Sound
              </label>
              <button type="button" className={`btn btn-sm ${pickTarget === "start" ? "btn-amber" : "btn-outline"}`} onClick={() => setPickTarget("start")}>Pick Start on Map</button>
              <button type="button" className={`btn btn-sm ${pickTarget === "stop" ? "btn-amber" : "btn-outline"}`} onClick={() => setPickTarget("stop")}>Pick Stop on Map</button>
            </div>
            <div className="btn-row">
              <button type="button" className="btn btn-outline" onClick={snapAndPreview}>Preview OSRM Route</button>
              <button type="submit" className="btn btn-primary" disabled={!user}>Submit Route for Approval</button>
            </div>
          </form>
        </div>

        <div className="card">
          <h3>Route Map (Green = Approved, Dashed = Pending)</h3>
          <MapPanel
            compact
            language={language}
            features={points.map((pt) => ({
              type: "Feature",
              id: pt.id,
              geometry: { type: "Point", coordinates: [pt.lon, pt.lat] },
              properties: { category: "immersion_point", name: pt.name },
            }))}
            route={previewRoute}
            routes={allRoutes}
            start={{ lat: form.start_lat, lon: form.start_lon }}
            end={{ lat: form.end_lat, lon: form.end_lon }}
            onChooseLocation={(ll) => {
              if (pickTarget === "start") {
                setForm((f) => ({ ...f, start_lat: ll.lat.toFixed(6), start_lon: ll.lng.toFixed(6) }));
              } else {
                setForm((f) => ({ ...f, stop_lat: ll.lat.toFixed(6), stop_lon: ll.lng.toFixed(6) }));
              }
            }}
          />
        </div>
      </div>

      <div className="card">
        <h3>Submitted Procession Routes ({processions.length})</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Pandal</th><th>Corridor</th><th>Distance</th><th>Sensitive Zone</th><th>Congestion Note</th><th>Approval</th><th /></tr>
            </thead>
            <tbody>
              {processions.map((pr) => (
                <tr key={pr.id}>
                  <td><div className="mono">{pr.official_number}</div><div className="muted">{pr.pandal_name}</div></td>
                  <td>{pr.start_name} → {pr.end_name}</td>
                  <td>{pr.distance_m ? `${Math.round(pr.distance_m)} m` : "—"}</td>
                  <td><span className={statusClass(pr.sensitive_zone_status)}>{prettyStatus(pr.sensitive_zone_status)}</span></td>
                  <td className="muted">{pr.congestion_note || "—"}</td>
                  <td><span className={statusClass(pr.approval_status)}>{prettyStatus(pr.approval_status)}</span></td>
                  <td>
                    {isStaff && (
                      <div className="btn-row">
                        <button className="btn btn-sm btn-success" onClick={() => review(pr.id, "approved")}>Approve</button>
                        <button className="btn btn-sm btn-amber" onClick={() => review(pr.id, "modification_requested")}>Suggest Alt</button>
                        <button className="btn btn-sm btn-danger" onClick={() => review(pr.id, "rejected")}>Reject</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   Screen 8: Immersion Management
   ============================================================ */
export function ImmersionManagementView({ user, stations, liveVersion = 0, onNavigate, language }) {
  const [points, setPoints] = useState([]);
  const [slots, setSlots] = useState([]);
  const [pandals, setPandals] = useState([]);
  const [slotForm, setSlotForm] = useState({
    immersion_point_id: "",
    pandal_id: "",
    slot_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    start_time: "18:00",
    end_time: "20:00",
    notes: "",
  });
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const isStaff = user && ["admin", "officer"].includes(user.role);

  const load = useCallback(async () => {
    const [ip, sl, pd] = await Promise.all([
      apiFetch("/platform/immersion-points").catch(() => ({ immersion_points: [] })),
      apiFetch("/platform/immersion-slots").catch(() => ({ slots: [] })),
      apiFetch("/platform/pandals").catch(() => ({ pandals: [] })),
    ]);
    setPoints(ip.immersion_points || []);
    setSlots(sl.slots || []);
    setPandals(pd.pandals || []);
    setSlotForm((f) => ({
      ...f,
      immersion_point_id: f.immersion_point_id || ip.immersion_points?.[0]?.id || "",
      pandal_id: f.pandal_id || pd.pandals?.[0]?.id || "",
    }));
  }, []);

  useEffect(() => {
    load();
  }, [load, user, liveVersion]);

  async function bookSlot(e) {
    e.preventDefault();
    if (!user) return onNavigate("login");
    setError("");
    setMsg("");
    try {
      await apiFetch("/platform/immersion-slots", { method: "POST", body: JSON.stringify(slotForm) });
      setMsg("Immersion slot scheduled.");
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function updateSlotStatus(id, status) {
    try {
      await apiFetch(`/platform/immersion-slots/${id}`, { method: "PATCH", body: JSON.stringify({ status }) });
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <PageHead
        eyebrow="Screen 8 · Module 3"
        title={language === "kn" ? "ವಿಸರ್ಜನೆ ನಿರ್ವಹಣೆ" : "Immersion Points & Slot Scheduling"}
        desc="Manage designated Shivamogga immersion ghats/eco-tanks, available safety facilities, capacity limits, and wave-wise immersion slots."
      />
      {msg && <div className="banner banner-success">{msg}</div>}
      {error && <div className="banner banner-error">{error}</div>}

      <div className="grid-2">
        {points.map((pt) => (
          <div key={pt.id} className="card" style={{ marginBottom: 0 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 8 }}>
              <div>
                <h3 style={{ marginBottom: "0.2rem" }}>{pt.name}</h3>
                <div className="muted">
                  {pt.water_body} · Station: {pt.station_code || "—"} ·{" "}
                  <span className="mono">{Number(pt.lat).toFixed(5)}, {Number(pt.lon).toFixed(5)}</span>
                </div>
              </div>
              <div style={{ display: "grid", gap: 4, justifyItems: "end" }}>
                <span className="pill pill-blue">Cap {pt.capacity_per_slot}/slot</span>
                <span className={pt.verification_status === "verified" ? "pill pill-green" : "pill pill-amber"}>
                  {pt.verification_status === "verified" ? "Official · Verified" : "OSM Water · Unverified"}
                </span>
              </div>
            </div>
            <div className="btn-row" style={{ marginTop: "0.65rem", justifyContent: "space-between" }}>
              <div className="btn-row">
                {(pt.facilities || []).map((f) => (
                  <span key={f} className="pill pill-slate">{f}</span>
                ))}
              </div>
              {isStaff && pt.verification_status !== "verified" && (
                <button
                  type="button"
                  className="btn btn-sm btn-success"
                  onClick={async () => {
                    try {
                      await apiFetch(`/platform/immersion-points/${pt.id}/verify`, { method: "PATCH" });
                      await load();
                    } catch (err) {
                      setError(err.message);
                    }
                  }}
                >
                  Mark Verified
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="card" style={{ marginTop: "1rem" }}>
        <h3>Schedule Immersion Slot</h3>
        <form onSubmit={bookSlot} className="form-grid" style={{ alignItems: "end" }}>
          <label className="field">Immersion Point
            <select value={slotForm.immersion_point_id} onChange={(e) => setSlotForm({ ...slotForm, immersion_point_id: e.target.value })}>
              {points.map((pt) => <option key={pt.id} value={pt.id}>{pt.name}</option>)}
            </select>
          </label>
          <label className="field">Pandal
            <select value={slotForm.pandal_id} onChange={(e) => setSlotForm({ ...slotForm, pandal_id: e.target.value })}>
              {pandals.map((p) => <option key={p.id} value={p.id}>{p.official_number} — {p.name}</option>)}
            </select>
          </label>
          <label className="field">Date<input type="date" value={slotForm.slot_date} onChange={(e) => setSlotForm({ ...slotForm, slot_date: e.target.value })} required /></label>
          <label className="field">Start<input type="time" value={slotForm.start_time} onChange={(e) => setSlotForm({ ...slotForm, start_time: e.target.value })} required /></label>
          <label className="field">End<input type="time" value={slotForm.end_time} onChange={(e) => setSlotForm({ ...slotForm, end_time: e.target.value })} required /></label>
          <button type="submit" className="btn btn-primary" disabled={!user}>Assign Slot</button>
        </form>
      </div>

      <div className="card">
        <h3>Scheduled Immersion Slots ({slots.length})</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Date &amp; Time</th><th>Immersion Point</th><th>Pandal</th><th>Wave</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {slots.map((s) => (
                <tr key={s.id}>
                  <td>{s.slot_date} · {s.start_time}–{s.end_time}</td>
                  <td>{s.immersion_point_name}</td>
                  <td><span className="mono">{s.official_number}</span> {s.pandal_name}</td>
                  <td>{WAVE_LABELS[s.wave] || s.wave}</td>
                  <td><span className={statusClass(s.status)}>{prettyStatus(s.status)}</span></td>
                  <td>
                    {isStaff && (
                      <div className="btn-row">
                        <button className="btn btn-sm btn-outline" onClick={() => updateSlotStatus(s.id, "in_transit")}>In Transit</button>
                        <button className="btn btn-sm btn-success" onClick={() => updateSlotStatus(s.id, "immersed")}>Immersed</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   Screen 9: Safety Inspection
   ============================================================ */
export function SafetyInspectionView({ user, liveVersion = 0, onNavigate, onRefreshAll, language }) {
  const [pandals, setPandals] = useState([]);
  const [inspections, setInspections] = useState([]);
  const [form, setForm] = useState({
    pandal_id: "",
    electrical_status: "pass",
    fire_status: "pass",
    structural_status: "pass",
    crowd_status: "pass",
    observations: "",
    lat: "",
    lon: "",
  });
  const [photo, setPhoto] = useState(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const isStaff = user && ["admin", "officer"].includes(user.role);

  const load = useCallback(async () => {
    const [p, ins] = await Promise.all([
      apiFetch("/platform/pandals").catch(() => ({ pandals: [] })),
      user ? apiFetch("/platform/inspections").catch(() => ({ inspections: [] })) : Promise.resolve({ inspections: [] }),
    ]);
    setPandals(p.pandals || []);
    setInspections(ins.inspections || []);
    setForm((f) => ({ ...f, pandal_id: f.pandal_id || p.pandals?.[0]?.id || "" }));
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => {
        if (v !== "") fd.append(k, String(v));
      });
      if (photo) fd.append("photo", photo);
      const res = await apiFetch("/platform/inspections", { method: "POST", body: fd });
      setMsg(`Inspection saved: ${prettyStatus(res.overall_status)}. ${res.ai_preliminary_note}`);
      setForm((f) => ({ ...f, observations: "" }));
      setPhoto(null);
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <PageHead
        eyebrow="Screen 9 · Module 4"
        title={language === "kn" ? "ಸುರಕ್ಷತಾ ತಪಾಸಣೆ" : "Digital Safety Inspection Checklists"}
        desc="Record electrical, fire, structural, and crowd-management inspections with geotagged photographs and automatic deficiency alerts."
        actions={
          isStaff && (
            <button
              type="button"
              className="btn btn-amber btn-sm"
              onClick={async () => {
                try {
                  const res = await apiFetch("/platform/inspections/check-pending", { method: "POST" });
                  setMsg(`Pending-inspection check complete: ${res.pending_count} pandal(s) uninspected.${res.pending_count ? " Reminder alert broadcasted." : ""}`);
                  onRefreshAll?.();
                } catch (err) {
                  setError(err.message);
                }
              }}
            >
              Check Pending Inspections
            </button>
          )
        }
      />
      {!isStaff && (
        <div className="banner banner-warn">
          <span>Officer or Admin sign-in is required to conduct and save safety inspections.</span>
          <button className="btn btn-primary btn-sm" onClick={() => onNavigate("login")}>Sign In</button>
        </div>
      )}
      {msg && <div className="banner banner-success">{msg}</div>}
      {error && <div className="banner banner-error">{error}</div>}

      <div className="grid-2">
        <div className="card">
          <h3>Conduct Pandal Safety Inspection</h3>
          <form onSubmit={submit} style={{ display: "grid", gap: "0.7rem" }}>
            <label className="field">Pandal
              <select value={form.pandal_id} onChange={(e) => setForm({ ...form, pandal_id: e.target.value })} required>
                {pandals.map((p) => <option key={p.id} value={p.id}>{p.official_number} — {p.name}</option>)}
              </select>
            </label>
            <div className="form-grid" style={{ marginBottom: 0 }}>
              {[
                ["electrical_status", "Electrical Safety"],
                ["fire_status", "Fire Safety"],
                ["structural_status", "Structural Safety"],
                ["crowd_status", "Crowd Management"],
              ].map(([key, label]) => (
                <label key={key} className="field">
                  {label}
                  <select value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })}>
                    <option value="pass">Pass — Compliant</option>
                    <option value="warn">Warn — Minor Deficiency</option>
                    <option value="fail">Fail — Immediate Hazard</option>
                  </select>
                </label>
              ))}
            </div>
            <label className="field">Observations &amp; Corrective Requirements
              <textarea value={form.observations} onChange={(e) => setForm({ ...form, observations: e.target.value })} placeholder="Document wiring, extinguisher validity, exit widths, barricading…" />
            </label>
            <label className="field">Inspection Photo (optional)
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] || null)} />
            </label>
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={async () => {
                  try {
                    const pos = await readCurrentGps();
                    setForm((f) => ({ ...f, lat: String(pos.lat), lon: String(pos.lon) }));
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              >
                Stamp Current GPS
              </button>
              <button type="submit" className="btn btn-primary" disabled={!isStaff}>Save Inspection</button>
            </div>
          </form>
        </div>

        <div className="card">
          <h3>Recent Inspections ({inspections.length})</h3>
          {inspections.length === 0 ? (
            <div className="empty-state">Sign in to view recorded safety inspections.</div>
          ) : (
            <div style={{ display: "grid", gap: "0.65rem" }}>
              {inspections.map((ins) => (
                <div key={ins.id} style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "0.75rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <strong><span className="mono">{ins.official_number}</span> {ins.pandal_name}</strong>
                    <span className={statusClass(ins.overall_status)}>{prettyStatus(ins.overall_status)}</span>
                  </div>
                  <div className="btn-row" style={{ margin: "0.4rem 0" }}>
                    <span className={statusClass(ins.electrical_status)}>Elec: {ins.electrical_status}</span>
                    <span className={statusClass(ins.fire_status)}>Fire: {ins.fire_status}</span>
                    <span className={statusClass(ins.structural_status)}>Struct: {ins.structural_status}</span>
                    <span className={statusClass(ins.crowd_status)}>Crowd: {ins.crowd_status}</span>
                  </div>
                  {ins.observations && <div className="muted">{ins.observations}</div>}
                  {ins.has_photo && (
                    <div style={{ marginTop: 4 }}>
                      <a
                        href={`/api/platform/inspections/${ins.id}/photo`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-sm btn-outline"
                        style={{ textDecoration: "none" }}
                      >
                        <Icon name="download" size={13} /> View Photo
                      </a>
                    </div>
                  )}
                  {ins.ai_preliminary_note && (
                    <div className="muted" style={{ display: "flex", alignItems: "center", gap: 6, fontStyle: "italic", marginTop: 4 }}>
                      <Icon name="sparkles" size={14} /> {ins.ai_preliminary_note}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   Screen 10: Compliance Tracking
   ============================================================ */
export function ComplianceTrackingView({ user, liveVersion = 0, onNavigate, onRefreshAll, language }) {
  const [data, setData] = useState({ pandals: [], corrective_actions: [] });
  const [noteById, setNoteById] = useState({});
  const [error, setError] = useState("");
  const isStaff = user && ["admin", "officer"].includes(user.role);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch("/platform/compliance");
      setData(res);
    } catch (err) {
      setError(err.message);
    }
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  async function updateAction(id, status) {
    try {
      await apiFetch(`/platform/corrective-actions/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status, action_taken: noteById[id] || "" }),
      });
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <PageHead
        eyebrow="Screen 10 · Module 4"
        title={language === "kn" ? "ಅನುಸರಣೆ ಟ್ರ್ಯಾಕಿಂಗ್" : "Compliance Tracking & Corrective Actions"}
        desc="Monitor pandals awaiting inspection, unresolved safety deficiencies, organiser corrective submissions, and officer verification."
      />
      {!user && (
        <div className="banner banner-warn">
          <span>Sign in to track compliance status and update corrective actions.</span>
          <button className="btn btn-primary btn-sm" onClick={() => onNavigate("login")}>Sign In</button>
        </div>
      )}
      {error && <div className="banner banner-error">{error}</div>}

      <div className="card">
        <h3>Open &amp; Historical Corrective Actions ({data.corrective_actions.length})</h3>
        {data.corrective_actions.length === 0 ? (
          <div className="empty-state">No corrective actions logged yet.</div>
        ) : (
          <div style={{ display: "grid", gap: "0.7rem" }}>
            {data.corrective_actions.map((ca) => (
              <div key={ca.id} style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "0.8rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                  <strong><span className="mono">{ca.official_number}</span> {ca.pandal_name} · {prettyStatus(ca.category)}</strong>
                  <span className={statusClass(ca.status)}>{prettyStatus(ca.status)}</span>
                </div>
                <p style={{ margin: "0.35rem 0" }}>{ca.issue_summary}</p>
                {ca.action_taken && <p className="muted" style={{ margin: "0 0 0.45rem" }}>Action taken: {ca.action_taken}</p>}
                <div className="btn-row">
                  <input
                    style={{ flex: "1 1 220px", minHeight: "2rem", padding: "0.25rem 0.5rem", border: "1px solid #94a3b8", borderRadius: 6 }}
                    placeholder="Record corrective action note…"
                    value={noteById[ca.id] || ""}
                    onChange={(e) => setNoteById((m) => ({ ...m, [ca.id]: e.target.value }))}
                  />
                  <button className="btn btn-sm btn-amber" onClick={() => updateAction(ca.id, "submitted")}>Mark Submitted</button>
                  {isStaff && (
                    <>
                      <button className="btn btn-sm btn-success" onClick={() => updateAction(ca.id, "verified")}>Verify</button>
                      <button className="btn btn-sm btn-primary" onClick={() => updateAction(ca.id, "closed")}>Close</button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h3>Pandal-Wise Inspection Compliance</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>ID</th><th>Pandal</th><th>Station</th><th>Cat</th><th>Compliance Status</th><th>Last Inspected</th></tr>
            </thead>
            <tbody>
              {data.pandals.map((p) => (
                <tr key={p.pandal_id}>
                  <td className="mono">{p.official_number}</td>
                  <td>{p.name}</td>
                  <td>{p.station_code}</td>
                  <td>{p.category}</td>
                  <td><span className={statusClass(p.latest_status)}>{prettyStatus(p.latest_status)}</span></td>
                  <td>{formatDateTime(p.last_inspected_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   Screen 11: Public Grievance Portal
   ============================================================ */
export function GrievancePortalView({ user, liveVersion = 0, onRefreshAll, language }) {
  const [form, setForm] = useState({
    category: "",
    description: "",
    reporter_name: "",
    reporter_phone: "",
    lat: String(SHIVAMOGGA_CENTER.lat),
    lon: String(SHIVAMOGGA_CENTER.lon),
  });
  const [photo, setPhoto] = useState(null);
  const [submitted, setSubmitted] = useState(null);
  const [trackCode, setTrackCode] = useState("");
  const [trackResult, setTrackResult] = useState(null);
  const [queue, setQueue] = useState([]);
  const [officers, setOfficers] = useState([]);
  const [assigneeById, setAssigneeById] = useState({});
  const [actionNotes, setActionNotes] = useState({});
  const [error, setError] = useState("");
  const isStaff = user && ["admin", "officer"].includes(user.role);

  const loadQueue = useCallback(async () => {
    if (!isStaff) return;
    try {
      const [data, offData] = await Promise.all([
        apiFetch("/platform/grievances"),
        apiFetch("/platform/officers").catch(() => ({ officers: [] })),
      ]);
      setQueue(data.grievances || []);
      setOfficers(offData.officers || []);
    } catch (err) {
      setError(err.message);
    }
  }, [isStaff]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue, liveVersion]);

  async function submitComplaint(e) {
    e.preventDefault();
    setError("");
    setSubmitted(null);
    try {
      const fd = new FormData();
      fd.append("description", form.description);
      if (form.category) fd.append("category", form.category);
      fd.append("reporter_name", form.reporter_name || "Anonymous");
      fd.append("reporter_phone", form.reporter_phone || "");
      if (form.lat) fd.append("lat", form.lat);
      if (form.lon) fd.append("lon", form.lon);
      if (photo) fd.append("photo", photo);
      const res = await apiFetch("/platform/grievances", { method: "POST", body: fd });
      setSubmitted(res);
      setForm((f) => ({ ...f, description: "", category: "" }));
      setPhoto(null);
      await loadQueue();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  async function track(e) {
    e.preventDefault();
    setError("");
    setTrackResult(null);
    try {
      const res = await apiFetch(`/platform/grievances/track/${encodeURIComponent(trackCode.trim())}`);
      setTrackResult(res);
    } catch (err) {
      setError(err.message);
    }
  }

  async function updateGrievance(id, status) {
    try {
      await apiFetch(`/platform/grievances/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          assigned_officer: assigneeById[id] || user.full_name,
          action_taken: actionNotes[id] || "",
        }),
      });
      await loadQueue();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <PageHead
        eyebrow="Screen 11 · Module 5"
        title={language === "kn" ? "ಸಾರ್ವಜನಿಕ ದೂರು ಪೋರ್ಟಲ್" : "Public Grievance & Complaint Portal"}
        desc="Citizens can submit noise, traffic obstruction, or safety complaints with automatic NLP-style categorization and nearest-station routing."
      />
      {error && <div className="banner banner-error">{error}</div>}
      {submitted && (
        <div className="banner banner-success" style={{ display: "grid", gap: 4 }}>
          <div><strong>Complaint Logged: {submitted.tracking_code}</strong></div>
          <div>Auto-routed to <strong>{submitted.station_code}</strong> · Category: <strong>{prettyStatus(submitted.category)}</strong> · Priority: <span className={statusClass(submitted.auto_priority)}>{prettyStatus(submitted.auto_priority)}</span></div>
          <div className="muted">{submitted.ai_classification_note}</div>
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <h3>Submit a Festival Grievance</h3>
          <form onSubmit={submitComplaint} style={{ display: "grid", gap: "0.7rem" }}>
            <label className="field">Category (leave blank for Auto-Classification)
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="">Auto-classify from description</option>
                <option value="noise">Noise / DJ Violation</option>
                <option value="traffic">Traffic Obstruction</option>
                <option value="safety">Safety / Electrical Hazard</option>
                <option value="nuisance">Public Nuisance</option>
                <option value="sanitation">Sanitation / Waste</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label className="field">Complaint Description (English or Kannada) *
              <textarea required minLength={5} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Describe the issue (e.g. loud speaker / ಡಿಜೆ ಶಬ್ದ, live wire / ವಿದ್ಯುತ್ ತಂತಿ, road blocked / ರಸ್ತೆ ತಡೆ)…" />
            </label>
            <div className="form-grid" style={{ marginBottom: 0 }}>
              <label className="field">Your Name (optional)<input value={form.reporter_name} onChange={(e) => setForm({ ...form, reporter_name: e.target.value })} /></label>
              <label className="field">Phone (protected, optional)<input value={form.reporter_phone} onChange={(e) => setForm({ ...form, reporter_phone: e.target.value })} /></label>
              <label className="field">Latitude<input type="number" step="any" value={form.lat} onChange={(e) => setForm({ ...form, lat: e.target.value })} /></label>
              <label className="field">Longitude<input type="number" step="any" value={form.lon} onChange={(e) => setForm({ ...form, lon: e.target.value })} /></label>
            </div>
            <label className="field">Attach Photo (optional)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] || null)} /></label>
            <div className="btn-row">
              <button type="button" className="btn btn-outline btn-sm" onClick={async () => {
                try {
                  const pos = await readCurrentGps();
                  setForm((f) => ({ ...f, lat: String(pos.lat), lon: String(pos.lon) }));
                } catch (err) { setError(err.message); }
              }}>Use My GPS</button>
              <button type="submit" className="btn btn-amber">Submit Grievance</button>
            </div>
          </form>
        </div>

        <div className="card">
          <h3>Track Citizen Complaint</h3>
          <form onSubmit={track} className="btn-row" style={{ marginBottom: "0.75rem" }}>
            <input
              style={{ flex: 1, minHeight: "2.3rem", padding: "0.35rem 0.65rem", border: "1px solid #94a3b8", borderRadius: 6 }}
              placeholder="GRV-2026-0001"
              value={trackCode}
              onChange={(e) => setTrackCode(e.target.value)}
              required
            />
            <button type="submit" className="btn btn-primary">Track</button>
          </form>
          {trackResult && (
            <div className="banner banner-info" style={{ display: "grid", gap: 4 }}>
              <div><strong>{trackResult.tracking_code}</strong> · {prettyStatus(trackResult.category)} · Station: {trackResult.station_code}</div>
              <div>Status: <span className={statusClass(trackResult.status)}>{prettyStatus(trackResult.status)}</span></div>
              {trackResult.action_taken && <div>Action Taken: {trackResult.action_taken}</div>}
            </div>
          )}
          <hr style={{ border: 0, borderTop: "1px solid #e2e8f0", margin: "1rem 0" }} />
          <p className="muted">Citizen contact details are restricted to authorized police officers only.</p>
        </div>
      </div>

      {isStaff && (
        <div className="card">
          <h3>Officer Grievance Triage Queue ({queue.length})</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Tracking</th><th>Category / Priority</th><th>Station</th><th>Description</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody>
                {queue.map((g) => (
                  <tr key={g.id}>
                    <td className="mono">{g.tracking_code}</td>
                    <td>{prettyStatus(g.category)}<div style={{ marginTop: 3 }}><span className={statusClass(g.auto_priority)}>{prettyStatus(g.auto_priority)}</span></div></td>
                    <td>{g.station_code}</td>
                    <td>
                      {g.description}
                      <div className="muted">{g.ai_classification_note}</div>
                      {g.has_photo && (
                        <a
                          href={`/api/platform/grievances/${g.id}/photo`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-sm btn-outline"
                          style={{ textDecoration: "none", marginTop: 4 }}
                        >
                          View Photo
                        </a>
                      )}
                    </td>
                    <td><span className={statusClass(g.status)}>{prettyStatus(g.status)}</span>{g.assigned_officer && <div className="muted" style={{ marginTop: 2 }}>{g.assigned_officer}</div>}</td>
                    <td style={{ minWidth: 220 }}>
                      <select
                        className="inline-input inline-input-sm"
                        style={{ width: "100%", marginBottom: 4 }}
                        value={assigneeById[g.id] ?? g.assigned_officer ?? ""}
                        onChange={(e) => setAssigneeById((m) => ({ ...m, [g.id]: e.target.value }))}
                      >
                        <option value="">Assign officer…</option>
                        {officers.map((off) => (
                          <option key={off.id} value={off.full_name}>{off.full_name} ({off.station_code || off.role})</option>
                        ))}
                      </select>
                      <input
                        className="inline-input inline-input-sm"
                        style={{ width: "100%", marginBottom: 4 }}
                        placeholder="Action taken…"
                        value={actionNotes[g.id] || ""}
                        onChange={(e) => setActionNotes((m) => ({ ...m, [g.id]: e.target.value }))}
                      />
                      <div className="btn-row">
                        <button className="btn btn-sm btn-outline" onClick={() => updateGrievance(g.id, "in_progress")}>Assign / In Progress</button>
                        <button className="btn btn-sm btn-success" onClick={() => updateGrievance(g.id, "resolved")}>Resolve</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================
   Screen 12: Incident Management
   ============================================================ */
export function IncidentManagementView({ liveVersion = 0, onRefreshAll, language }) {
  const [incidents, setIncidents] = useState([]);
  const [forces, setForces] = useState([]);
  const [pandals, setPandals] = useState([]);
  const [sosNum, setSosNum] = useState("");
  const [forceForm, setForceForm] = useState({ unit_name: "", type: "KSRP", lat: "13.9310", lon: "75.5680" });
  const [spotForm, setSpotForm] = useState({ station_code: "SMGT", description: "" });
  const [spotPhoto, setSpotPhoto] = useState(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [inc, fr, pd] = await Promise.all([
      apiFetch("/platform/incidents-enriched")
        .catch(() => apiFetch("/incidents"))
        .catch(() => ({ incidents: [] })),
      apiFetch("/operations/forces").catch(() => ({ forces: [] })),
      apiFetch("/platform/pandals").catch(() => ({ pandals: [] })),
    ]);
    setIncidents(inc.incidents || []);
    setForces(fr.forces || []);
    setPandals(pd.pandals || []);
    setSosNum((cur) => cur || pd.pandals?.[0]?.official_number || "");
  }, []);

  async function splitReport(incId, grvId) {
    setError("");
    try {
      await apiFetch(`/platform/incidents/${incId}/split/${grvId}`, { method: "POST" });
      setMsg("Merged complaint split into its own separate incident.");
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    load();
  }, [load]);

  async function dispatch(incId) {
    setError("");
    try {
      const res = await apiFetch(`/incidents/${incId}/dispatch`, { method: "POST" });
      setMsg(`Dispatched ${res.unit.unit_name} (${res.unit.type}) to incident for ${res.official_number}.`);
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  async function triggerSos() {
    if (!sosNum) return;
    setError("");
    try {
      const pos = await readCurrentGps().catch(() => SHIVAMOGGA_CENTER);
      const res = await apiFetch("/sos", {
        method: "POST",
        body: JSON.stringify({ official_number: sosNum, location: pos, description: "Control-room / Field SOS Alert" }),
      });
      setMsg(`SOS triggered for ${res.official_number}. Nearest unit: ${res.nearest_unit?.unit_name || "none on standby"}.`);
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  async function addForce(e) {
    e.preventDefault();
    try {
      await apiFetch("/operations/forces", {
        method: "POST",
        body: JSON.stringify({ unit_name: forceForm.unit_name, type: forceForm.type, location: { lat: Number(forceForm.lat), lon: Number(forceForm.lon) } }),
      });
      setForceForm((f) => ({ ...f, unit_name: "" }));
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function reportSpot(e) {
    e.preventDefault();
    if (!spotPhoto) return setError("Attach a field photo.");
    try {
      const pos = await readCurrentGps().catch(() => SHIVAMOGGA_CENTER);
      const fd = new FormData();
      fd.append("station_code", spotForm.station_code);
      fd.append("lat", String(pos.lat));
      fd.append("lon", String(pos.lon));
      fd.append("description", spotForm.description || "Unregistered pandal reported");
      fd.append("photo", spotPhoto);
      const res = await apiFetch("/operations/field-spots", { method: "POST", body: fd });
      setMsg(`Unregistered field spot logged as ${res.official_number}.`);
      setSpotPhoto(null);
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <PageHead
        eyebrow="Screen 12 · Module 6"
        title={language === "kn" ? "ಘಟನೆ ಮತ್ತು ಪಡೆ ನಿರ್ವಹಣೆ" : "Incident Management & Force Dispatch"}
        desc="Monitor open incidents, dispatch nearest standby police units (PostGIS distance), log unregistered pandal spots, or trigger SOS."
      />
      {msg && <div className="banner banner-success">{msg}</div>}
      {error && <div className="banner banner-error">{error}</div>}

      <div className="grid-2">
        <div className="card">
          <h3>Open Incidents ({incidents.length})</h3>
          <div style={{ display: "grid", gap: "0.65rem" }}>
            {incidents.length === 0 ? (
              <div className="empty-state">No open incidents.</div>
            ) : (
              incidents.map((inc) => (
                <div key={inc.id} style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "0.75rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <strong><span className="mono">{inc.official_number || "GENERAL"}</span> · {prettyStatus(inc.incident_type)}</strong>
                    <div className="btn-row">
                      {(inc.report_count || 1) > 1 && (
                        <span className="pill pill-purple">{inc.report_count} reports</span>
                      )}
                      <span className={statusClass(inc.severity)}>{prettyStatus(inc.severity)}</span>
                    </div>
                  </div>
                  <div className="muted" style={{ margin: "0.3rem 0" }}>{inc.description}</div>
                  {Array.isArray(inc.reports) && inc.reports.length > 1 && (
                    <div style={{ margin: "6px 0", padding: "6px 8px", background: "#f8fafc", borderRadius: 6, border: "1px solid var(--color-border)", display: "grid", gap: 4 }}>
                      <strong style={{ fontSize: 11.5 }}>Merged &ldquo;Me Too&rdquo; Reports (officer can split):</strong>
                      {inc.reports.map((rep) => (
                        <div key={rep.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, fontSize: 11.5 }}>
                          <span><span className="mono">{rep.tracking_code}</span> · {rep.description}</span>
                          <button type="button" className="btn btn-sm btn-outline" style={{ minHeight: 22, padding: "0 6px", fontSize: 11 }} onClick={() => splitReport(inc.id, rep.id)}>
                            Split
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="btn-row">
                    <span className={statusClass(inc.status)}>{prettyStatus(inc.status)}</span>
                    <button className="btn btn-sm btn-primary" onClick={() => dispatch(inc.id)}>Dispatch Nearest Standby Force</button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div style={{ display: "grid", gap: "1rem", alignContent: "start" }}>
          <div className="card" style={{ marginBottom: 0 }}>
            <h3><Icon name="alertTriangle" size={16} /> Trigger Emergency SOS</h3>
            <div className="btn-row">
              <select style={{ flex: 1, minHeight: "2.3rem", padding: "0.3rem 0.5rem", border: "1px solid #94a3b8", borderRadius: 6 }} value={sosNum} onChange={(e) => setSosNum(e.target.value)}>
                {pandals.map((p) => <option key={p.id} value={p.official_number}>{p.official_number} — {p.name}</option>)}
              </select>
              <button className="btn btn-danger" onClick={triggerSos}>Send Critical SOS</button>
            </div>
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <h3>Police Force Units ({forces.length})</h3>
            <form onSubmit={addForce} className="btn-row" style={{ marginBottom: "0.65rem" }}>
              <input style={{ flex: 1, minHeight: "2rem", padding: "0.25rem 0.5rem", border: "1px solid #94a3b8", borderRadius: 6 }} placeholder="Unit name" value={forceForm.unit_name} onChange={(e) => setForceForm({ ...forceForm, unit_name: e.target.value })} required />
              <select style={{ minHeight: "2rem" }} value={forceForm.type} onChange={(e) => setForceForm({ ...forceForm, type: e.target.value })}>
                <option value="KSRP">KSRP</option>
                <option value="DAR">DAR</option>
                <option value="Civil">Civil</option>
              </select>
              <button className="btn btn-sm btn-primary" type="submit">Add Unit</button>
            </form>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Unit</th><th>Type</th><th>Status</th></tr></thead>
                <tbody>
                  {forces.map((f) => (
                    <tr key={f.id}>
                      <td>{f.unit_name}</td>
                      <td>{f.type}</td>
                      <td><span className={statusClass(f.status)}>{prettyStatus(f.status)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <h3>Report Unregistered Field Spot</h3>
            <form onSubmit={reportSpot} style={{ display: "grid", gap: "0.55rem" }}>
              <div className="btn-row">
                <input style={{ width: 90, minHeight: "2rem", padding: "0.25rem 0.45rem", border: "1px solid #94a3b8", borderRadius: 6 }} value={spotForm.station_code} onChange={(e) => setSpotForm({ ...spotForm, station_code: e.target.value.toUpperCase() })} />
                <input style={{ flex: 1, minHeight: "2rem", padding: "0.25rem 0.45rem", border: "1px solid #94a3b8", borderRadius: 6 }} placeholder="Observation" value={spotForm.description} onChange={(e) => setSpotForm({ ...spotForm, description: e.target.value })} />
              </div>
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setSpotPhoto(e.target.files?.[0] || null)} required />
              <button type="submit" className="btn btn-amber btn-sm">Log Field Spot &amp; Alert Control Room</button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   Screen 13: Alerts & Notifications
   ============================================================ */
export function AlertsView({ user, alerts, onRefreshAlerts, onNavigate, language }) {
  const [form, setForm] = useState({ title: "", message: "", severity: "warning" });
  const [simulate10pm, setSimulate10pm] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const isStaff = user && ["admin", "officer"].includes(user.role);

  async function broadcast(e) {
    e.preventDefault();
    setError("");
    try {
      await apiFetch("/platform/alerts", { method: "POST", body: JSON.stringify(form) });
      setForm({ title: "", message: "", severity: "warning" });
      setMsg("Operational alert broadcast over WebSocket & persisted.");
      onRefreshAlerts?.();
    } catch (err) {
      setError(err.message);
    }
  }

  async function ack(id) {
    try {
      await apiFetch(`/platform/alerts/${id}/acknowledge`, { method: "PATCH" });
      onRefreshAlerts?.();
    } catch (err) {
      setError(err.message);
    }
  }

  async function runNoiseMonitor() {
    try {
      const res = await apiFetch("/operations/noise-monitor", {
        method: "POST",
        body: JSON.stringify({ simulate_past_10pm: simulate10pm }),
      });
      setMsg(`DJ Cutoff Monitor checked ${res.active_dj_pandals.length} active DJ pandal(s); ${res.violations.length} flagged.`);
      onRefreshAlerts?.();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <PageHead
        eyebrow="Screen 13 · Module 6"
        title={language === "kn" ? "ಎಚ್ಚರಿಕೆ ಮತ್ತು ಸೂಚನೆಗಳು" : "Alerts & Real-Time Notifications"}
        desc="Live WebSocket alerts for overlaps, sensitive-zone entry, safety deficiencies, high-priority grievances, SOS, and the 10 PM DJ cutoff monitor."
        actions={<button className="btn btn-outline btn-sm" onClick={() => onRefreshAlerts?.()}>Refresh Feed</button>}
      />
      {msg && <div className="banner banner-success">{msg}</div>}
      {error && <div className="banner banner-error">{error}</div>}

      <div className="grid-2">
        <div className="card">
          <h3>Broadcast Operational Alert</h3>
          {!isStaff ? (
            <div className="empty-state">Officer/Admin login required to broadcast alerts. <button className="btn btn-sm btn-primary" onClick={() => onNavigate("login")}>Sign In</button></div>
          ) : (
            <form onSubmit={broadcast} style={{ display: "grid", gap: "0.65rem" }}>
              <label className="field">Title<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
              <label className="field">Severity
                <select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}>
                  <option value="info">Info</option>
                  <option value="warning">Warning</option>
                  <option value="critical">Critical</option>
                </select>
              </label>
              <label className="field">Message<textarea required value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></label>
              <button type="submit" className="btn btn-amber">Broadcast Live Alert</button>
            </form>
          )}
        </div>

        <div className="card">
          <h3>10:00 PM DJ / Sound Cutoff Monitor</h3>
          <p className="muted">Automatically checks active DJ pandals and processions against 22:00 Asia/Kolkata time.</p>
          <label className="checkbox-row" style={{ marginBottom: "0.75rem" }}>
            <input type="checkbox" checked={simulate10pm} onChange={(e) => setSimulate10pm(e.target.checked)} />
            Simulate past 10:00 PM cutoff (demo only)
          </label>
          <button type="button" className="btn btn-primary" onClick={runNoiseMonitor}>Run Cutoff Check Now</button>
        </div>
      </div>

      <div className="card">
        <h3>Operational Alert Feed ({alerts.length})</h3>
        <div style={{ display: "grid", gap: "0.55rem" }}>
          {alerts.map((a) => (
            <div key={a.id} style={{ border: "1px solid #cbd5e1", borderLeft: `4px solid ${a.severity === "critical" ? "#dc2626" : a.severity === "warning" ? "#d97706" : "#2563eb"}`, borderRadius: 8, padding: "0.7rem 0.9rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                <strong>{a.title}</strong>
                <div className="btn-row">
                  <span className={statusClass(a.severity)}>{prettyStatus(a.severity)}</span>
                  {a.acknowledged ? (
                    <span className="pill pill-green">Ack by {a.acknowledged_by}</span>
                  ) : (
                    isStaff && <button className="btn btn-sm btn-outline" onClick={() => ack(a.id)}>Acknowledge</button>
                  )}
                </div>
              </div>
              <div className="muted" style={{ marginTop: 3 }}>{a.message}</div>
              <div className="muted" style={{ fontSize: "0.72rem", marginTop: 2 }}>{formatDateTime(a.created_at)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   Screen 14: Reports & Analytics
   ============================================================ */
export function ReportsAnalyticsView({ analytics, user, onNavigate, language }) {
  const k = analytics?.kpis || {};
  const isStaff = user && ["admin", "officer"].includes(user.role);
  const isAdmin = user?.role === "admin";
  const [archiveMsg, setArchiveMsg] = useState("");
  const [archiveErr, setArchiveErr] = useState("");
  const [publicRecords, setPublicRecords] = useState([]);

  useEffect(() => {
    apiFetch("/platform/public-records")
      .then((res) => setPublicRecords(res.records || []))
      .catch(() => {});
  }, []);

  function downloadCsv(type) {
    window.location.href = `/api/platform/reports/export?report_type=${type}`;
  }

  async function archiveYear() {
    setArchiveErr("");
    setArchiveMsg("");
    try {
      const res = await apiFetch("/platform/admin/archive-year", {
        method: "POST",
        body: JSON.stringify({ festival_year: 2026, notes: "Archived from live 2026 Shivamogga operations." }),
      });
      setArchiveMsg(`Archived ${res.archived_year} summary across ${res.stations_archived} police stations.`);
    } catch (err) {
      setArchiveErr(err.message);
    }
  }

  const trendSeries = [
    ...(analytics?.historical_years || []),
  ];
  if (!trendSeries.some((y) => y.year === 2026)) {
    trendSeries.push({
      year: 2026,
      total_pandals: k.total_pandals ?? 0,
      total_approved: k.approved_applications ?? 0,
      total_rejected: k.rejected_applications ?? 0,
      total_incidents: k.open_incidents ?? 0,
      total_grievances: k.total_grievances ?? 0,
    });
  }
  const maxTrendVal = Math.max(10, ...trendSeries.map((y) => y.total_pandals));

  return (
    <div>
      <PageHead
        eyebrow="Screen 14 · Module 7"
        title={language === "kn" ? "ವರದಿ ಮತ್ತು ವಿಶ್ಲೇಷಣೆ" : "Festival Reports & Analytics"}
        desc="Pandal-wise, station-wise, compliance, grievance, and historical year-over-year operational insights with CSV export and printable summary."
        actions={
          <>
            {isAdmin && (
              <button type="button" className="btn btn-amber btn-sm" onClick={archiveYear}>
                Archive 2026 to History
              </button>
            )}
            <button className="btn btn-primary btn-sm" onClick={() => window.print()}>
              <Icon name="printer" size={14} /> Print Report
            </button>
          </>
        }
      />
      {archiveMsg && <div className="banner banner-success">{archiveMsg}</div>}
      {archiveErr && <div className="banner banner-error">{archiveErr}</div>}

      <div className="kpi-grid">
        <div className="kpi-card blue"><div className="kpi-top"><span className="kpi-label">Total Pandals</span><span className="kpi-icon"><Icon name="mapPin" size={15} /></span></div><div className="kpi-value">{k.total_pandals ?? 0}</div></div>
        <div className="kpi-card green"><div className="kpi-top"><span className="kpi-label">Safety Compliance</span><span className="kpi-icon"><Icon name="shield" size={15} /></span></div><div className="kpi-value">{k.compliance_rate_pct ?? 0}%</div></div>
        <div className="kpi-card amber"><div className="kpi-top"><span className="kpi-label">Pending Inspections</span><span className="kpi-icon"><Icon name="clipboard" size={15} /></span></div><div className="kpi-value">{k.pending_inspections ?? 0}</div></div>
        <div className="kpi-card purple"><div className="kpi-top"><span className="kpi-label">Approved Routes</span><span className="kpi-icon"><Icon name="route" size={15} /></span></div><div className="kpi-value">{k.approved_processions ?? 0}/{k.total_processions ?? 0}</div></div>
        <div className="kpi-card green"><div className="kpi-top"><span className="kpi-label">Grievances Resolved</span><span className="kpi-icon"><Icon name="checkCircle" size={15} /></span></div><div className="kpi-value">{k.resolved_grievances ?? 0}/{k.total_grievances ?? 0}</div></div>
      </div>

      <div className="card no-print">
        <h3><Icon name="download" size={16} /> Download CSV Operational Reports</h3>
        {!isStaff ? (
          <div className="muted">Officer or Admin login required to export CSV data. <button className="btn btn-sm btn-primary" onClick={() => onNavigate("login")}>Sign In</button></div>
        ) : (
          <div className="btn-row">
            <button className="btn btn-outline" onClick={() => downloadCsv("pandals")}><Icon name="download" size={14} /> Pandals Report (CSV)</button>
            <button className="btn btn-outline" onClick={() => downloadCsv("stations")}><Icon name="download" size={14} /> Station Summary (CSV)</button>
            <button className="btn btn-outline" onClick={() => downloadCsv("inspections")}><Icon name="download" size={14} /> Inspections Report (CSV)</button>
            <button className="btn btn-outline" onClick={() => downloadCsv("grievances")}><Icon name="download" size={14} /> Grievances Report (CSV)</button>
          </div>
        )}
      </div>

      <div className="grid-2">
        <div className="card">
          <h3>Sensitivity Category Distribution</h3>
          <div className="bar-list">
            {["A", "B", "C"].map((cat) => {
              const count = analytics?.by_category?.[cat] || 0;
              return (
                <div key={cat} className="bar-row">
                  <span><strong>Category {cat}</strong></span>
                  <div className="bar-track">
                    <div className={`bar-fill ${cat === "A" ? "red" : cat === "B" ? "amber" : "green"}`} style={{ width: `${Math.min(100, (count / Math.max(1, k.total_pandals || 1)) * 100)}%` }} />
                  </div>
                  <span>{count}</span>
                </div>
              );
            })}
          </div>
        </div>
        <div className="card">
          <h3>Immersion Day Waves</h3>
          <div className="bar-list">
            {(analytics?.by_wave || []).map((w) => (
              <div key={w.wave} className="bar-row">
                <span>{WAVE_LABELS[w.wave] || w.wave}</span>
                <div className="bar-track">
                  <div className="bar-fill amber" style={{ width: `${Math.min(100, (w.count / Math.max(1, k.total_pandals || 1)) * 100)}%` }} />
                </div>
                <span>{w.count}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <h3>Station-Wise Breakdown</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Station</th><th>Name</th><th>Pandals</th><th>Approved</th><th>Grievances</th><th>Resolved</th></tr>
            </thead>
            <tbody>
              {(analytics?.by_station || []).map((s) => (
                <tr key={s.code}>
                  <td className="mono">{s.code}</td>
                  <td>{s.name}</td>
                  <td>{s.pandals}</td>
                  <td>{s.approved}</td>
                  <td>{s.grievances}</td>
                  <td>{s.resolved_grievances}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3><Icon name="chart" size={16} /> Multi-Year Festival Comparison (2024–2026)</h3>
        <div style={{ width: "100%", overflowX: "auto" }}>
          <svg viewBox="0 0 640 200" style={{ width: "100%", maxWidth: 680, height: "auto", display: "block" }} role="img" aria-label="Year over year pandals and approved trend chart">
            <line x1="45" y1="165" x2="610" y2="165" stroke="#cbd5e1" strokeWidth="1" />
            {trendSeries.map((item, idx) => {
              const step = 520 / Math.max(1, trendSeries.length);
              const xBase = 75 + idx * step;
              const hTotal = Math.max(4, (item.total_pandals / maxTrendVal) * 130);
              const hApp = Math.max(4, (item.total_approved / maxTrendVal) * 130);
              const hGrv = Math.max(4, (item.total_grievances / maxTrendVal) * 130);
              return (
                <g key={item.year}>
                  <rect x={xBase} y={165 - hTotal} width="26" height={hTotal} rx="3" fill="#0f172a" />
                  <rect x={xBase + 30} y={165 - hApp} width="26" height={hApp} rx="3" fill="#15803d" />
                  <rect x={xBase + 60} y={165 - hGrv} width="26" height={hGrv} rx="3" fill="#0369a1" />
                  <text x={xBase + 43} y="185" textAnchor="middle" fontSize="12" fontWeight="700" fill="#334155">{item.year}</text>
                  <text x={xBase + 13} y={160 - hTotal} textAnchor="middle" fontSize="10" fill="#0f172a">{item.total_pandals}</text>
                  <text x={xBase + 43} y={160 - hApp} textAnchor="middle" fontSize="10" fill="#166534">{item.total_approved}</text>
                  <text x={xBase + 73} y={160 - hGrv} textAnchor="middle" fontSize="10" fill="#075985">{item.total_grievances}</text>
                </g>
              );
            })}
          </svg>
          <div className="legend-inline" style={{ marginTop: 6 }}>
            <span><i className="swatch" style={{ background: "#0f172a" }} /> Total Pandals</span>
            <span><i className="swatch" style={{ background: "#15803d" }} /> Approved</span>
            <span><i className="swatch" style={{ background: "#0369a1" }} /> Grievances</span>
          </div>
        </div>
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="data-table">
            <thead>
              <tr><th>Year</th><th>Total Pandals</th><th>Approved</th><th>Rejected</th><th>Incidents</th><th>Grievances</th></tr>
            </thead>
            <tbody>
              {trendSeries.map((h) => (
                <tr key={h.year}>
                  <td><strong>{h.year}</strong></td>
                  <td className="tabular">{h.total_pandals}</td>
                  <td className="tabular">{h.total_approved}</td>
                  <td className="tabular">{h.total_rejected}</td>
                  <td className="tabular">{h.total_incidents}</td>
                  <td className="tabular">{h.total_grievances}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {publicRecords.length > 0 && (
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
            <div>
              <h3 style={{ margin: 0 }}><Icon name="route" size={16} /> Shivamogga Public-Record Operational Reference (2024–2026)</h3>
              <p className="muted" style={{ margin: "2px 0 0" }}>
                Shivamogga District Police do not publish a downloadable pandal survey spreadsheet. These historical reference records are compiled from published traffic orders, press reports, and municipal advisories — kept strictly separate from live festival counts.
              </p>
            </div>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate("dashboard")}>
              Toggle Ref Corridors on Map
            </button>
          </div>
          <div style={{ display: "grid", gap: 10 }}>
            {publicRecords.map((rec) => (
              <div key={rec.id} className="record-card" style={{ padding: "10px 12px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>{rec.title}</strong>
                    <div className="muted" style={{ fontSize: 11.5 }}>
                      Source: {rec.source_name} ({rec.source_date})
                    </div>
                  </div>
                  <span className="pill pill-blue">{prettyStatus(rec.record_type)} · {rec.festival_year}</span>
                </div>
                <p style={{ margin: "6px 0 4px", fontSize: 12.5 }}>{rec.summary}</p>
                {Array.isArray(rec.details?.published_stops) && (
                  <div className="muted" style={{ fontSize: 12 }}>
                    <strong>Stops:</strong> {rec.details.published_stops.join(" → ")}
                    {rec.details.distance_m ? ` (${rec.details.distance_m.toLocaleString("en-IN")} m snapped)` : ""}
                  </div>
                )}
                {Array.isArray(rec.details?.wards) && (
                  <div className="muted" style={{ fontSize: 12 }}>
                    <strong>{rec.details.zone_office} Wards:</strong> {rec.details.wards.join(", ")} · <strong>Equipment:</strong> {(rec.details.equipment || []).join(", ")}
                  </div>
                )}
                {Array.isArray(rec.details?.closed_roads) && (
                  <div className="muted" style={{ fontSize: 12 }}>
                    <strong>Closed Roads:</strong> {rec.details.closed_roads.join(", ")} · <strong>Parking:</strong> {rec.details.parking_ban}
                  </div>
                )}
                {rec.details?.approx_time && (
                  <div className="muted" style={{ fontSize: 12 }}>
                    <strong>Reported Passing Time:</strong> {rec.details.approx_time} · {rec.details.control_note}
                  </div>
                )}
                {rec.details?.units && (
                  <div className="muted" style={{ fontSize: 12 }}>
                    <strong>Units &amp; Tech:</strong> {rec.details.units.join(", ")} · {rec.details.drones} drones · {rec.details.videographers} videographers
                  </div>
                )}
                <div className="muted" style={{ fontSize: 11, marginTop: 4, fontStyle: "italic" }}>
                  {rec.verification_note}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================
   Screen 15: Administration
   ============================================================ */
export function AdminView({ user, stations, onNavigate, onRefreshAll, language }) {
  const [users, setUsers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [settings, setSettings] = useState([]);
  const [newStation, setNewStation] = useState({ code: "", name: "", contact_number: "", lat: "13.93", lon: "75.57" });
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const isAdmin = user?.role === "admin";
  const isStaff = user && ["admin", "officer"].includes(user.role);

  const load = useCallback(async () => {
    if (!isStaff) return;
    const tasks = [
      apiFetch("/platform/admin/audit-logs?limit=40").catch(() => ({ logs: [] })),
      apiFetch("/platform/admin/settings").catch(() => ({ settings: [] })),
    ];
    if (isAdmin) tasks.push(apiFetch("/platform/admin/users").catch(() => ({ users: [] })));
    const [logRes, setRes, usrRes] = await Promise.all(tasks);
    setLogs(logRes.logs || []);
    setSettings(setRes.settings || []);
    if (usrRes) setUsers(usrRes.users || []);
  }, [isAdmin, isStaff]);

  useEffect(() => {
    load();
  }, [load]);

  async function seedDemo() {
    setError("");
    try {
      const res = await apiFetch("/platform/admin/seed-demo", { method: "POST" });
      setMsg(res.note);
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  async function saveStation(e) {
    e.preventDefault();
    try {
      await apiFetch("/platform/admin/stations", {
        method: "POST",
        body: JSON.stringify({ ...newStation, code: newStation.code.toUpperCase(), lat: Number(newStation.lat), lon: Number(newStation.lon) }),
      });
      setNewStation({ code: "", name: "", contact_number: "", lat: "13.93", lon: "75.57" });
      setMsg("Police station saved.");
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <PageHead
        eyebrow="Screen 15 · System Governance"
        title={language === "kn" ? "ಆಡಳಿತ ಮತ್ತು ಆಡಿಟ್ ಲಾಗ್" : "Administration, Users & Audit Logs"}
        desc="Manage police stations, user roles, platform settings, digital audit trails, and Shivamogga demo data."
        actions={isAdmin && <button className="btn btn-amber btn-sm" onClick={seedDemo}>Re-seed Shivamogga Demo Data</button>}
      />
      {!isStaff && (
        <div className="banner banner-warn">
          <span>Admin or Officer login is required for system administration and audit logs.</span>
          <button className="btn btn-primary btn-sm" onClick={() => onNavigate("login")}>Sign In</button>
        </div>
      )}
      {msg && <div className="banner banner-success">{msg}</div>}
      {error && <div className="banner banner-error">{error}</div>}

      <div className="grid-2">
        <div className="card">
          <h3>Police Stations ({stations.length})</h3>
          <div className="table-wrap" style={{ marginBottom: "0.75rem" }}>
            <table className="data-table">
              <thead><tr><th>Code</th><th>Name</th><th>Contact</th></tr></thead>
              <tbody>
                {stations.map((s) => (
                  <tr key={s.code}><td className="mono">{s.code}</td><td>{s.name}</td><td>{s.contact_number}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {isAdmin && (
            <form onSubmit={saveStation} className="btn-row">
              <input style={{ width: 85, minHeight: "2rem", padding: "0.25rem 0.45rem", border: "1px solid #94a3b8", borderRadius: 6 }} placeholder="CODE" value={newStation.code} onChange={(e) => setNewStation({ ...newStation, code: e.target.value.toUpperCase() })} required />
              <input style={{ flex: 1, minHeight: "2rem", padding: "0.25rem 0.45rem", border: "1px solid #94a3b8", borderRadius: 6 }} placeholder="Station name" value={newStation.name} onChange={(e) => setNewStation({ ...newStation, name: e.target.value })} required />
              <button className="btn btn-sm btn-primary" type="submit">Add</button>
            </form>
          )}
        </div>

        <div className="card">
          <h3>Platform Configuration</h3>
          {settings.length === 0 ? (
            <div className="empty-state">Sign in to view configuration settings.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Key</th><th>Value</th></tr></thead>
                <tbody>
                  {settings.map((st) => (
                    <tr key={st.key}>
                      <td className="mono">{st.key}</td>
                      <td className="mono" style={{ fontSize: "0.75rem" }}>{JSON.stringify(st.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {isAdmin && (
        <div className="card">
          <h3>Users &amp; Roles ({users.length})</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Station / Committee</th><th>Status</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>{u.full_name}</td>
                    <td>{u.email}</td>
                    <td><span className="pill pill-blue">{u.role}</span></td>
                    <td>{u.station_code || u.committee_name || "—"}</td>
                    <td><span className={statusClass(u.is_active ? "active" : "inactive")}>{u.is_active ? "Active" : "Disabled"}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isStaff && (
        <div className="card">
          <h3>Digital Audit Trail (latest {logs.length} events)</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Time</th><th>Actor</th><th>Role</th><th>Action</th><th>Entity</th></tr></thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="muted">{formatDateTime(l.created_at)}</td>
                    <td>{l.actor_email}</td>
                    <td><span className="pill pill-slate">{l.actor_role}</span></td>
                    <td className="mono">{l.action}</td>
                    <td className="muted">{l.entity_type}: {l.entity_id}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
