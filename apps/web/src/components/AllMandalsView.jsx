import { useCallback, useEffect, useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { apiFetch, formatDateTime, prettyStatus, statusClass } from "../lib/api.js";
import { Icon } from "./Icons.jsx";
import { MapPanel } from "./MapPanel.jsx";

/**
 * Unified Admin / Officer "All Mandals" Console.
 * Lists EVERY registered & rapid-logged mandal in one searchable console; clicking a mandal
 * opens its complete profile right beside it: approved route, live GPS breadcrumb trail,
 * off-route status, geo-tagged checkpoint photo gallery, slot, docs, QR, inspections, and grievances.
 */
export function AllMandalsView({ user, liveVersion = 0, onNavigate, language }) {
  const isStaff = Boolean(user && ["admin", "officer"].includes(user.role));
  const [mandals, setMandals] = useState([]);
  const [redZones, setRedZones] = useState([]);
  const [filter, setFilter] = useState("all");
  const [classFilter, setClassFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [profile, setProfile] = useState(null);
  const [detailTab, setDetailTab] = useState("overview");
  const [classDraft, setClassDraft] = useState("B");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [photoLightbox, setPhotoLightbox] = useState(null);
  const [unlockMap, setUnlockMap] = useState(false);

  const loadList = useCallback(async () => {
    if (!isStaff) return;
    try {
      const [mRes, rzRes] = await Promise.all([
        apiFetch("/platform/mandals-overview"),
        apiFetch("/platform/red-zones").catch(() => ({ zones: [] })),
      ]);
      const list = mRes.mandals || [];
      setMandals(list);
      setRedZones(rzRes.zones || []);
      setSelectedId((cur) => cur || list[0]?.id || null);
    } catch (err) {
      setError(err.message);
    }
  }, [isStaff]);

  const loadProfile = useCallback(async (id) => {
    if (!id || !isStaff) return;
    try {
      const res = await apiFetch(`/platform/mandals/${id}/full-profile`);
      setProfile(res);
      setClassDraft(res.pandal?.category || "B");
    } catch (err) {
      setError(err.message);
    }
  }, [isStaff]);

  useEffect(() => {
    loadList();
    const t = setInterval(loadList, 10000);
    return () => clearInterval(t);
  }, [loadList, liveVersion]);

  useEffect(() => {
    if (!selectedId) return undefined;
    loadProfile(selectedId);
    const t = setInterval(() => loadProfile(selectedId), 10000);
    return () => clearInterval(t);
  }, [selectedId, loadProfile, liveVersion]);

  useEffect(() => {
    if (!photoLightbox) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setPhotoLightbox(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [photoLightbox]);

  async function saveCategory() {
    if (!profile?.pandal) return;
    setError("");
    setMsg("");
    try {
      await apiFetch(`/platform/pandals/${profile.pandal.id}/classify-final`, {
        method: "PATCH",
        body: JSON.stringify({ category: classDraft, note: "Updated from All Mandals console." }),
      });
      setMsg(`${profile.pandal.official_number} updated to Category ${classDraft}.`);
      await Promise.all([loadList(), loadProfile(profile.pandal.id)]);
    } catch (err) {
      setError(err.message);
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mandals.filter((m) => {
      if (filter === "live" && !m.is_live_now) return false;
      if (filter === "off_route" && !m.off_route_flag) return false;
      if (["approved", "pending", "on_hold", "rejected"].includes(filter) && m.application_status !== filter) return false;
      if (classFilter !== "all" && m.category !== classFilter) return false;
      if (!q) return true;
      return (
        m.official_number?.toLowerCase().includes(q) ||
        m.name?.toLowerCase().includes(q) ||
        m.station_code?.toLowerCase().includes(q) ||
        m.organiser_name?.toLowerCase().includes(q)
      );
    });
  }, [mandals, filter, classFilter, query]);

  const mapFeatures = useMemo(() => {
    if (!profile) return [];
    const list = [];
    if (profile.pandal) {
      list.push({
        type: "Feature",
        id: `p-${profile.pandal.id}`,
        geometry: { type: "Point", coordinates: [profile.pandal.lon, profile.pandal.lat] },
        properties: {
          category: profile.pandal.application_status === "approved" ? "pandal_approved" : "pandal_pending",
          official_number: profile.pandal.official_number,
          name: profile.pandal.name,
          status: prettyStatus(profile.pandal.application_status),
        },
      });
    }
    if (profile.slot?.lat != null) {
      list.push({
        type: "Feature",
        id: `imm-${profile.slot.id}`,
        geometry: { type: "Point", coordinates: [profile.slot.lon, profile.slot.lat] },
        properties: {
          category: "immersion_point",
          name: profile.slot.immersion_point_name || "Immersion Ghat",
          status: `${profile.slot.start_time}–${profile.slot.end_time}`,
        },
      });
    }
    if (profile.procession?.live_lat != null) {
      list.push({
        type: "Feature",
        id: `live-${profile.procession.id}`,
        geometry: { type: "Point", coordinates: [profile.procession.live_lon, profile.procession.live_lat] },
        properties: {
          category: profile.procession.off_route_flag ? "incident" : "live_procession",
          official_number: profile.pandal.official_number,
          name: `LIVE POSITION (${profile.procession.off_route_flag ? "OFF ROUTE" : "On Route"})`,
          status: profile.procession.last_off_route_m != null ? `${profile.procession.last_off_route_m} m from route` : "",
        },
      });
    }
    (profile.checkpoints || []).forEach((cp, idx) => {
      list.push({
        type: "Feature",
        id: `cp-${cp.id}`,
        geometry: { type: "Point", coordinates: [cp.lon, cp.lat] },
        properties: {
          category: cp.distance_from_route_m > 50 ? "incident" : "grievance",
          name: `Photo #${profile.checkpoints.length - idx}${cp.caption ? `: ${cp.caption}` : ""}`,
          status: `${Math.round(cp.distance_from_route_m)} m from route`,
        },
      });
    });
    return list;
  }, [profile]);

  const mapRoutes = useMemo(() => {
    const list = [];
    if (profile?.track_geojson) {
      list.push({
        id: `track-${profile.pandal.id}`,
        geometry: profile.track_geojson,
        color: "#16a34a",
        weight: 4.5,
        opacity: 0.92,
        dashed: true,
      });
    }
    return list;
  }, [profile]);

  const liveCount = mandals.filter((m) => m.is_live_now).length;
  const offRouteCount = mandals.filter((m) => m.off_route_flag).length;
  const totalPhotos = mandals.reduce((acc, m) => acc + (m.photo_count || 0), 0);

  if (!isStaff) {
    return (
      <div className="banner banner-warn">
        <span>Admin or Officer sign-in is required to view the All Mandals console.</span>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("login")}>Sign In</button>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <p className="page-eyebrow">Police Command · Unified Mandal Control</p>
          <h2 className="page-title">
            {language === "kn" ? "ಎಲ್ಲಾ ಮಂಡಲಿಗಳ ನಿಯಂತ್ರಣ" : "All Mandals — Live Tracking & Full Dossier"}
          </h2>
          <p className="page-desc">
            Every registered &amp; rapid-logged mandal in one view: live GPS path, off-route status, geo-tagged checkpoint photos, approved route, time slot, A/B/C class, docs, QR, inspections, and grievances.
          </p>
        </div>
        <div className="btn-row">
          <button type="button" className="btn btn-outline btn-sm" onClick={() => { loadList(); if (selectedId) loadProfile(selectedId); }}>
            <Icon name="refresh" size={14} /> Refresh
          </button>
          <button type="button" className="btn btn-amber btn-sm" onClick={() => onNavigate("rapid-log")}>
            Rapid Log Spot
          </button>
        </div>
      </div>

      {msg && <div className="banner banner-success">{msg}</div>}
      {error && <div className="banner banner-error">{error}</div>}

      <div className="kpi-grid">
        <div className="kpi-card blue"><div className="kpi-top"><span className="kpi-label">Total Mandals</span></div><div className="kpi-value">{mandals.length}</div></div>
        <div className="kpi-card green"><div className="kpi-top"><span className="kpi-label">Live Tracking Now</span></div><div className="kpi-value">{liveCount}</div></div>
        <div className={`kpi-card ${offRouteCount > 0 ? "red" : "green"}`}><div className="kpi-top"><span className="kpi-label">Off-Route Alerts</span></div><div className="kpi-value">{offRouteCount}</div></div>
        <div className="kpi-card purple"><div className="kpi-top"><span className="kpi-label">Geo-Tagged Photos</span></div><div className="kpi-value">{totalPhotos}</div></div>
      </div>

      <div className="grid-2" style={{ gridTemplateColumns: "minmax(290px, 370px) 1fr", alignItems: "start" }}>
        {/* Left: Searchable All Mandals List */}
        <div className="card" style={{ padding: 12 }}>
          <input
            style={{ width: "100%", padding: "8px 10px", border: "1px solid #cbd5e1", borderRadius: 7, marginBottom: 8 }}
            placeholder="Search ID, name, station, organiser…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
            {[
              ["all", "All"],
              ["live", "Live"],
              ["off_route", "Off Route"],
              ["approved", "Approved"],
              ["pending", "Pending"],
              ["on_hold", "Hold"],
              ["rejected", "Rejected"],
            ].map(([k, lbl]) => (
              <button key={k} type="button" className={`btn btn-sm ${filter === k ? "btn-primary" : "btn-outline"}`} style={{ minHeight: 26, padding: "0 8px", fontSize: 11.5 }} onClick={() => setFilter(k)}>
                {lbl}
              </button>
            ))}
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              style={{ height: 26, fontSize: 11.5, borderRadius: 5, border: "1px solid #cbd5e1", padding: "0 4px" }}
              aria-label="Filter by class"
            >
              <option value="all">Any Class</option>
              <option value="A">Class A</option>
              <option value="B">Class B</option>
              <option value="C">Class C</option>
            </select>
          </div>

          <div style={{ display: "grid", gap: 6, maxHeight: "72vh", overflowY: "auto" }}>
            {filtered.length === 0 ? (
              <div className="muted" style={{ padding: 10 }}>No mandals match this filter.</div>
            ) : (
              filtered.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedId(m.id)}
                  style={{
                    textAlign: "left",
                    padding: "10px",
                    borderRadius: 8,
                    cursor: "pointer",
                    border: m.id === selectedId ? "2px solid #0284c7" : "1px solid #cbd5e1",
                    background: m.off_route_flag ? "#fef2f2" : m.id === selectedId ? "#f0f9ff" : "#ffffff",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 4, alignItems: "center" }}>
                    <span className="mono" style={{ fontWeight: 800, fontSize: 12 }}>{m.official_number}</span>
                    <div style={{ display: "flex", gap: 3 }}>
                      {m.is_live_now && <span className="pill pill-green" style={{ fontSize: 10, padding: "1px 6px" }}>LIVE</span>}
                      {m.off_route_flag && <span className="pill pill-red" style={{ fontSize: 10, padding: "1px 6px" }}>OFF</span>}
                      <span className={statusClass(m.application_status)} style={{ fontSize: 10, padding: "1px 6px" }}>{prettyStatus(m.application_status)}</span>
                    </div>
                  </div>
                  <div style={{ fontWeight: 600, fontSize: 13.5, marginTop: 2 }}>{m.name}</div>
                  <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                    {m.station_code} · Class {m.category} · {m.expected_crowd} crowd · Photos: <strong>{m.photo_count}</strong> · Pts: <strong>{m.track_count}</strong>
                  </div>
                  {m.slot_date && (
                    <div className="muted tabular" style={{ fontSize: 11 }}>
                      Slot: {m.slot_date} ({m.start_time}–{m.end_time})
                    </div>
                  )}
                </button>
              ))
            )}
          </div>
        </div>

        {/* Right: Single Unified Mandal Profile */}
        <div className="card">
          {!profile ? (
            <div className="empty-state">Select a mandal from the list to view its live tracking, geo-tagged photos, route plan, and full dossier.</div>
          ) : (
            <div style={{ display: "grid", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10, alignItems: "flex-start" }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span className="mono" style={{ fontWeight: 800, fontSize: 14 }}>{profile.pandal.official_number}</span>
                    <span className={statusClass(profile.pandal.application_status)}>{prettyStatus(profile.pandal.application_status)}</span>
                    {profile.procession?.is_live_now && <span className="pill pill-green">LIVE TRACKING</span>}
                    {profile.procession?.off_route_flag && (
                      <span className="pill pill-red">OFF ROUTE ({profile.procession.last_off_route_m} m)</span>
                    )}
                  </div>
                  <h3 style={{ margin: "4px 0 2px", fontSize: 20 }}>{profile.pandal.name}</h3>
                  <div className="muted" style={{ fontSize: 12.5 }}>
                    Organiser: <strong>{profile.pandal.organiser_name || "—"}</strong> ({profile.pandal.organiser_phone || "no phone"}) · Station {profile.pandal.station_code} · Land: {profile.pandal.land_type}
                  </div>
                </div>
                <div className="btn-row">
                  <span className="inline-classify-bar">
                    <span className="muted" style={{ fontSize: 11, fontWeight: 600 }}>Class</span>
                    <select value={classDraft} onChange={(e) => setClassDraft(e.target.value)}>
                      <option value="A">A</option>
                      <option value="B">B</option>
                      <option value="C">C</option>
                    </select>
                    <button type="button" className="btn btn-outline btn-sm" style={{ minHeight: "1.7rem", padding: "0 8px", fontSize: 11.5 }} onClick={saveCategory}>Save</button>
                  </span>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("permissions")}>Review / Approve</button>
                </div>
              </div>

              {/* Live Map: Approved Route + Actual GPS Breadcrumb Trail + Live Pin + Photo Pins */}
              {(() => {
                const liveLat = profile.procession?.live_lat;
                const liveLon = profile.procession?.live_lon;
                const outsideDistrict =
                  liveLat != null &&
                  liveLon != null &&
                  (liveLat < 13.45 || liveLat > 14.66 || liveLon < 74.62 || liveLon > 75.88);
                return (
                  <div>
                    {profile.procession?.last_seen_at && (
                      <div
                        className={`banner ${profile.procession.off_route_flag ? "banner-error" : "banner-success"}`}
                        style={{ marginBottom: 8, justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}
                      >
                        <span>
                          <strong>
                            {profile.procession.off_route_flag
                              ? `OFF ROUTE ALERT (${Math.round(profile.procession.last_off_route_m || 0)} m away)`
                              : "Live GPS Tracking Active"}
                          </strong>{" "}
                          · Last ping: {formatDateTime(profile.procession.last_seen_at)} ·{" "}
                          <span className="mono">{liveLat?.toFixed(5)}, {liveLon?.toFixed(5)}</span> ({profile.track_points?.length || 0} pts)
                          {outsideDistrict && (
                            <div style={{ fontSize: 11.5, marginTop: 2 }}>
                              Device GPS is outside locked Shivamogga District bounds — unlock the map to view the live pin &amp; trail.
                            </div>
                          )}
                        </span>
                        {outsideDistrict && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => setUnlockMap((u) => !u)}
                          >
                            {unlockMap ? "Re-lock to Shivamogga" : "Unlock Map & Show Live Pin"}
                          </button>
                        )}
                      </div>
                    )}
                    <MapPanel
                      compact
                      language={language}
                      features={mapFeatures}
                      allowOutsideBounds={unlockMap}
                      focusTarget={
                        unlockMap && liveLat != null
                          ? { lat: liveLat, lon: liveLon, zoom: 16, label: `${profile.pandal.official_number} · LIVE GPS` }
                          : null
                      }
                      route={
                        profile.procession?.route_geometry
                          ? { id: `approved-${profile.pandal.id}`, geometry: profile.procession.route_geometry }
                          : null
                      }
                      routes={mapRoutes}
                      redZoneCircles={redZones}
                    />
                    <div className="legend-inline" style={{ marginTop: 6, fontSize: 11.5 }}>
                      <span><i className="swatch" style={{ background: "#0284c7" }} /> Approved Route</span>
                      <span><i className="swatch" style={{ background: "#16a34a" }} /> Actual Live GPS Trail ({profile.track_points?.length || 0} pts)</span>
                      <span><i className="swatch" style={{ background: "#dc2626" }} /> Red Zones / Off-Route</span>
                    </div>
                  </div>
                );
              })()}

              {/* Sub-tabs inside the single mandal panel */}
              <div className="filter-bar" style={{ marginBottom: 0 }}>
                {[
                  ["overview", "Overview & Route"],
                  ["photos", `Geo-Photos (${profile.checkpoints?.length || 0})`],
                  ["docs", `Docs & QR (${profile.documents?.length || 0})`],
                  ["inspections", `Inspections (${profile.inspections?.length || 0})`],
                  ["grievances", `Grievances (${profile.grievances?.length || 0})`],
                ].map(([id, lbl]) => (
                  <button key={id} type="button" className={`btn btn-sm ${detailTab === id ? "btn-primary" : "btn-outline"}`} onClick={() => setDetailTab(id)}>
                    {lbl}
                  </button>
                ))}
              </div>

              {detailTab === "overview" && (
                <div className="grid-2" style={{ gap: 10 }}>
                  <div className="record-card" style={{ background: "#f8fafc" }}>
                    <strong style={{ fontSize: 12 }}>Procession &amp; Live Telemetry</strong>
                    {profile.procession ? (
                      <div style={{ fontSize: 12.5, marginTop: 4, display: "grid", gap: 3 }}>
                        <div>{profile.procession.start_name} → {profile.procession.end_name}</div>
                        <div className="muted tabular">Distance: {profile.procession.distance_m ? `${profile.procession.distance_m} m` : "—"} · Est. {profile.procession.estimated_duration_min || "—"} min</div>
                        <div>Last GPS Seen: <strong>{formatDateTime(profile.procession.last_seen_at)}</strong></div>
                        <div>Route Drift: <strong>{profile.procession.last_off_route_m != null ? `${profile.procession.last_off_route_m} m` : "—"}</strong></div>
                      </div>
                    ) : (
                      <div className="muted">No procession route assigned yet.</div>
                    )}
                  </div>
                  <div className="record-card" style={{ background: "#f8fafc" }}>
                    <strong style={{ fontSize: 12 }}>Immersion Slot &amp; Details</strong>
                    {profile.slot ? (
                      <div style={{ fontSize: 12.5, marginTop: 4, display: "grid", gap: 3 }}>
                        <div><strong>{profile.slot.immersion_point_name}</strong></div>
                        <div className="tabular">{profile.slot.slot_date} · {profile.slot.start_time}–{profile.slot.end_time}</div>
                      </div>
                    ) : (
                      <div className="muted">No slot assigned yet.</div>
                    )}
                    <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                      Crowd: {profile.pandal.expected_crowd} · DJ: {profile.pandal.has_dj ? "Yes" : "No"} · Idol: {profile.pandal.idol_height_m} m
                    </div>
                  </div>
                  <div className="record-card" style={{ gridColumn: "1 / -1" }}>
                    <strong style={{ fontSize: 12 }}>Sensitive Red Zones Crossed ({profile.red_zones_crossed?.length || 0})</strong>
                    {(profile.red_zones_crossed || []).length === 0 ? (
                      <div className="muted" style={{ fontSize: 12 }}>None crossed on the assigned route.</div>
                    ) : (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                        {profile.red_zones_crossed.map((z) => (
                          <span key={z.id} className="pill pill-red" style={{ fontSize: 11 }}>
                            {z.name} ({prettyStatus(z.category)}, {z.distance_m} m)
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {detailTab === "photos" && (
                <div>
                  {(profile.checkpoints || []).length === 0 ? (
                    <div className="empty-state">No geo-tagged checkpoint photos uploaded by the organiser yet.</div>
                  ) : (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(195px, 1fr))", gap: 10 }}>
                      {profile.checkpoints.map((cp) => (
                        <div key={cp.id} className="record-card" style={{ padding: 0, overflow: "hidden" }}>
                          <img
                            src={cp.photo_url}
                            alt={cp.caption || "Geo-tagged checkpoint"}
                            style={{ width: "100%", height: 138, objectFit: "cover", display: "block", cursor: "pointer" }}
                            onClick={() => setPhotoLightbox(cp)}
                          />
                          <div style={{ padding: 8, fontSize: 11.5 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", gap: 4 }}>
                              <strong>{cp.uploaded_by_name}</strong>
                              <span className={`pill ${cp.distance_from_route_m > 50 ? "pill-red" : "pill-green"}`} style={{ fontSize: 10, padding: "1px 5px" }}>
                                {Math.round(cp.distance_from_route_m)} m
                              </span>
                            </div>
                            {cp.caption && <div style={{ marginTop: 2 }}>{cp.caption}</div>}
                            <div className="muted mono" style={{ fontSize: 10.5, marginTop: 3 }}>{cp.lat.toFixed(5)}, {cp.lon.toFixed(5)}</div>
                            <div className="muted" style={{ fontSize: 10.5 }}>{formatDateTime(cp.captured_at)}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {detailTab === "docs" && (
                <div className="grid-2" style={{ gap: 12 }}>
                  <div>
                    <strong style={{ fontSize: 12.5 }}>Uploaded Documents</strong>
                    {(profile.documents || []).length === 0 ? (
                      <div className="muted">No documents uploaded.</div>
                    ) : (
                      <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
                        {profile.documents.map((d) => (
                          <a key={d.id} href={d.download_url} target="_blank" rel="noopener noreferrer" className="btn btn-outline btn-sm" style={{ textDecoration: "none", justifyContent: "flex-start" }}>
                            <Icon name="download" size={14} /> {d.original_filename} ({prettyStatus(d.doc_type)})
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: "center" }}>
                    <strong style={{ fontSize: 12.5, display: "block", marginBottom: 6 }}>Permission QR Certificate</strong>
                    {profile.certificate?.qr_data ? (
                      <div className="qr-pass-frame"><QRCodeSVG value={profile.certificate.qr_data} size={148} includeMargin={false} /></div>
                    ) : profile.certificate?.revoked ? (
                      <span className="pill pill-red">Certificate Revoked</span>
                    ) : (
                      <div className="muted">No certificate issued yet.</div>
                    )}
                  </div>
                </div>
              )}

              {detailTab === "inspections" && (
                <div style={{ display: "grid", gap: 8 }}>
                  {(profile.inspections || []).length === 0 ? (
                    <div className="empty-state">No safety inspections recorded yet.</div>
                  ) : (
                    profile.inspections.map((i) => (
                      <div key={i.id} className="record-card">
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                          <strong>{i.inspector_name || "Inspector"}</strong>
                          <span className={statusClass(i.overall_status)}>{prettyStatus(i.overall_status)}</span>
                        </div>
                        <div className="muted" style={{ fontSize: 12 }}>
                          Electrical: {i.electrical_status} · Fire: {i.fire_status} · Structural: {i.structural_status} · Crowd: {i.crowd_status}
                        </div>
                        {i.observations && <div style={{ fontSize: 12.5, marginTop: 3 }}>{i.observations}</div>}
                      </div>
                    ))
                  )}
                </div>
              )}

              {detailTab === "grievances" && (
                <div style={{ display: "grid", gap: 8 }}>
                  {(profile.grievances || []).length === 0 ? (
                    <div className="empty-state">No grievances or QR complaints linked to this mandal.</div>
                  ) : (
                    profile.grievances.map((g) => (
                      <div key={g.id} className="record-card">
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                          <span className="mono"><strong>{g.tracking_code}</strong> · {prettyStatus(g.category)}</span>
                          <span className={statusClass(g.status)}>{prettyStatus(g.status)}</span>
                        </div>
                        <div style={{ fontSize: 12.5, marginTop: 3 }}>{g.description}</div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {photoLightbox && (
        <div className="modal-backdrop" onClick={() => setPhotoLightbox(null)}>
          <div className="modal-card modal-wide" role="dialog" aria-modal="true" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
            <img src={photoLightbox.photo_url} alt={photoLightbox.caption || "Checkpoint"} style={{ width: "100%", maxHeight: "65vh", objectFit: "contain", borderRadius: 8 }} />
            <div style={{ marginTop: 10, display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <div>
                <strong>{photoLightbox.caption || "Geo-Tagged Checkpoint Photo"}</strong>
                <div className="muted mono" style={{ fontSize: 12 }}>
                  {photoLightbox.lat.toFixed(6)}, {photoLightbox.lon.toFixed(6)} · {Math.round(photoLightbox.distance_from_route_m)} m from route · {formatDateTime(photoLightbox.captured_at)}
                </div>
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setPhotoLightbox(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
