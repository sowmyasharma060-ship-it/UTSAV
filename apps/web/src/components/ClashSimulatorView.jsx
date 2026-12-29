import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch, prettyStatus, statusClass } from "../lib/api.js";
import { Icon } from "./Icons.jsx";
import { MapPanel } from "./MapPanel.jsx";

/**
 * Combines:
 * - Innovation #1 (Brief B): 4D Procession Clash & Time-Scrubber Simulator
 * - Innovation #2: Smart Force Deployment & Uncovered Red-Zone Gap Map
 */
export function ClashSimulatorView({ user, liveVersion = 0, language }) {
  const isStaff = Boolean(user && ["admin", "officer"].includes(user.role));
  const [tab, setTab] = useState("clash");
  const [speedKmh, setSpeedKmh] = useState(3.0);
  const [clashDistM, setClashDistM] = useState(150);
  const [data, setData] = useState({ processions: [], clashes: [], post_10pm_overruns: [], frames: [] });
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);

  const [gapRadiusM, setGapRadiusM] = useState(500);
  const [gapData, setGapData] = useState({ gaps: [], covered: [], total_forces: 0, standby_count: 0 });
  const [redZones, setRedZones] = useState([]);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const loadClash = useCallback(async () => {
    setError("");
    try {
      const res = await apiFetch(
        `/platform/processions/clash-timeline?speed_kmh=${speedKmh}&clash_distance_m=${clashDistM}&step_min=5`,
      );
      setData(res);
      setFrameIdx(0);
    } catch (err) {
      setError(err.message);
    }
  }, [speedKmh, clashDistM]);

  const loadGaps = useCallback(async () => {
    setError("");
    try {
      const [gRes, rzRes] = await Promise.all([
        apiFetch(`/platform/forces/coverage-gaps?radius_m=${gapRadiusM}`),
        apiFetch("/platform/red-zones").catch(() => ({ zones: [] })),
      ]);
      setGapData(gRes);
      setRedZones(rzRes.zones || []);
    } catch (err) {
      setError(err.message);
    }
  }, [gapRadiusM]);

  useEffect(() => {
    loadClash();
    loadGaps();
  }, [loadClash, loadGaps, liveVersion]);

  useEffect(() => {
    if (!playing || !data.frames?.length) return undefined;
    const t = setInterval(() => {
      setFrameIdx((idx) => (idx + 1) % data.frames.length);
    }, 650);
    return () => clearInterval(t);
  }, [playing, data.frames]);

  async function applyStagger(processionId, newStartTime, label) {
    setError("");
    setMsg("");
    try {
      await apiFetch(`/platform/processions/${processionId}/apply-stagger`, {
        method: "POST",
        body: JSON.stringify({ new_start_time: newStartTime }),
      });
      setMsg(`Applied staggered start ${newStartTime} to ${label}. Re-simulating timeline…`);
      await loadClash();
    } catch (err) {
      setError(err.message);
    }
  }

  const currentFrame = data.frames?.[frameIdx] || null;

  const clashFeatures = useMemo(() => {
    if (!currentFrame) return [];
    return (currentFrame.markers || []).map((m) => ({
      type: "Feature",
      id: `sim-${m.id}`,
      geometry: { type: "Point", coordinates: [m.lon, m.lat] },
      properties: {
        category: m.clashing ? "incident" : "live_procession",
        official_number: m.official_number,
        name: `${m.pandal_name} @ ${currentFrame.time}${m.clashing ? " — CLASH!" : ""}`,
        sensitivity: m.category,
        status: m.clashing ? "CLASH" : "Clear",
      },
    }));
  }, [currentFrame]);

  const clashRoutes = useMemo(
    () =>
      (data.processions || [])
        .filter((p) => p.route_geometry)
        .map((p) => ({
          id: p.id,
          geometry: p.route_geometry,
          color: p.post_10pm_overrun ? "#dc2626" : "#0284c7",
          weight: 3.5,
          opacity: 0.55,
          dashed: p.approval_status !== "approved",
        })),
    [data.processions],
  );

  const gapFeatures = useMemo(() => {
    const list = [];
    (gapData.gaps || []).forEach((g) => {
      list.push({
        type: "Feature",
        id: `gap-${g.id}`,
        geometry: { type: "Point", coordinates: [g.lon, g.lat] },
        properties: {
          category: "incident",
          name: `UNCOVERED: ${g.name}`,
          status: g.recommended_standby
            ? `Nearest standby: ${g.recommended_standby.unit_name} (${g.recommended_standby.distance_m} m, ~${g.recommended_standby.est_eta_min} min)`
            : "No standby units available",
        },
      });
    });
    (gapData.covered || []).forEach((c) => {
      list.push({
        type: "Feature",
        id: `cov-${c.id}`,
        geometry: { type: "Point", coordinates: [c.lon, c.lat] },
        properties: {
          category: "pandal_approved",
          name: `Covered: ${c.name}`,
          status: c.nearest_unit ? `${c.nearest_unit.unit_name} (${c.nearest_unit.distance_m} m)` : "Covered",
        },
      });
    });
    return list;
  }, [gapData]);

  return (
    <div>
      <div className="page-header">
        <div>
          <p className="page-eyebrow">Command Intelligence · 4D Planning &amp; Deployment</p>
          <h2 className="page-title">
            {language === "kn" ? "4D ಮೆರವಣಿಗೆ ಸಂಘರ್ಷ ಮತ್ತು ಪಡೆ ನಿಯೋಜನೆ" : "4D Clash Simulator & Force Coverage Gaps"}
          </h2>
          <p className="page-desc">
            Time-space simulation of all processions every 5 minutes using PostGIS line interpolation, plus uncovered sensitive red-zone detection against live police units.
          </p>
        </div>
        <div className="btn-row">
          <button type="button" className={`btn btn-sm ${tab === "clash" ? "btn-primary" : "btn-outline"}`} onClick={() => setTab("clash")}>
            <Icon name="route" size={14} /> 4D Clash Simulator ({data.clash_count || 0})
          </button>
          <button type="button" className={`btn btn-sm ${tab === "gaps" ? "btn-primary" : "btn-outline"}`} onClick={() => setTab("gaps")}>
            <Icon name="shield" size={14} /> Force Coverage Gaps ({gapData.gap_count || 0})
          </button>
        </div>
      </div>

      {msg && <div className="banner banner-success">{msg}</div>}
      {error && <div className="banner banner-error">{error}</div>}

      {tab === "clash" && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card blue">
              <div className="kpi-top"><span className="kpi-label">Active / Planned Routes</span></div>
              <div className="kpi-value">{data.procession_count || 0}</div>
            </div>
            <div className={`kpi-card ${(data.clash_count || 0) > 0 ? "red" : "green"}`}>
              <div className="kpi-top"><span className="kpi-label">Time-Space Clashes</span></div>
              <div className="kpi-value">{data.clash_count || 0}</div>
            </div>
            <div className={`kpi-card ${(data.post_10pm_overruns?.length || 0) > 0 ? "amber" : "green"}`}>
              <div className="kpi-top"><span className="kpi-label">Post-10 PM Overruns</span></div>
              <div className="kpi-value">{data.post_10pm_overruns?.length || 0}</div>
            </div>
          </div>

          <div className="card">
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 10 }}>
              <div className="btn-row">
                <button type="button" className="btn btn-primary btn-sm" disabled={!data.frames?.length} onClick={() => setPlaying((p) => !p)}>
                  {playing ? "Pause Simulation" : "Play Timeline"}
                </button>
                <span className="pill pill-blue mono" style={{ fontSize: 13 }}>
                  Clock: {currentFrame?.time || "—"}
                </span>
              </div>
              <div className="btn-row" style={{ fontSize: 12.5 }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  Speed (km/h)
                  <input type="number" step="0.5" min="1" max="8" value={speedKmh} onChange={(e) => setSpeedKmh(Number(e.target.value) || 3)} style={{ width: 64, padding: "2px 6px", border: "1px solid #94a3b8", borderRadius: 5 }} />
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  Clash Radius (m)
                  <input type="number" step="25" min="50" max="500" value={clashDistM} onChange={(e) => setClashDistM(Number(e.target.value) || 150)} style={{ width: 72, padding: "2px 6px", border: "1px solid #94a3b8", borderRadius: 5 }} />
                </label>
                <button type="button" className="btn btn-outline btn-sm" onClick={loadClash}>Re-run</button>
              </div>
            </div>

            {data.frames?.length > 0 && (
              <div style={{ marginBottom: 12 }}>
                <input
                  type="range"
                  aria-label="Procession simulation time slider"
                  min={0}
                  max={Math.max(0, data.frames.length - 1)}
                  value={frameIdx}
                  onChange={(e) => {
                    setPlaying(false);
                    setFrameIdx(Number(e.target.value));
                  }}
                  style={{ width: "100%" }}
                />
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5 }} className="muted tabular">
                  <span>{data.frames[0]?.time}</span>
                  <span>Step: {data.step_min} min · Red marker = clash within {clashDistM} m</span>
                  <span>{data.frames[data.frames.length - 1]?.time}</span>
                </div>
              </div>
            )}

            <MapPanel features={clashFeatures} routes={clashRoutes} redZoneCircles={redZones} language={language} />
          </div>

          <div className="card">
            <h3>Detected Time-Space Clashes ({data.clashes?.length || 0})</h3>
            {(data.clashes || []).length === 0 ? (
              <div className="banner banner-success" style={{ margin: 0 }}>
                No inter-procession clashes detected within {clashDistM} m at {speedKmh} km/h.
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Time</th><th>Procession A</th><th>Procession B</th><th>Min Dist</th><th>Suggested Stagger</th><th /></tr>
                  </thead>
                  <tbody>
                    {data.clashes.map((c, idx) => (
                      <tr key={idx}>
                        <td className="mono"><strong>{c.time}</strong></td>
                        <td>{c.procession_a.official_number} · {c.procession_a.pandal_name}</td>
                        <td>{c.procession_b.official_number} · {c.procession_b.pandal_name}</td>
                        <td className="tabular"><span className="pill pill-red">{c.min_distance_m} m</span></td>
                        <td className="mono">{c.recommended_stagger_start || "Manual review"}</td>
                        <td>
                          {isStaff && c.recommended_stagger_start && (
                            <button
                              type="button"
                              className="btn btn-amber btn-sm"
                              onClick={() => applyStagger(c.stagger_target_id, c.recommended_stagger_start, c.procession_b.official_number)}
                            >
                              Apply {c.recommended_stagger_start}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {tab === "gaps" && (
        <>
          <div className="kpi-grid">
            <div className={`kpi-card ${(gapData.gap_count || 0) > 0 ? "red" : "green"}`}>
              <div className="kpi-top"><span className="kpi-label">Uncovered Red Zones</span></div>
              <div className="kpi-value">{gapData.gap_count || 0}</div>
            </div>
            <div className="kpi-card green">
              <div className="kpi-top"><span className="kpi-label">Covered Zones</span></div>
              <div className="kpi-value">{gapData.covered_count || 0}</div>
            </div>
            <div className="kpi-card blue">
              <div className="kpi-top"><span className="kpi-label">Standby Units Available</span></div>
              <div className="kpi-value">{gapData.standby_count || 0} / {gapData.total_forces || 0}</div>
            </div>
          </div>

          <div className="card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Sensitive Zone Coverage Map ({gapRadiusM} m threshold)</h3>
              <div className="btn-row" style={{ fontSize: 12.5 }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  Coverage Radius (m)
                  <input type="number" step="100" min="100" max="2000" value={gapRadiusM} onChange={(e) => setGapRadiusM(Number(e.target.value) || 500)} style={{ width: 80, padding: "2px 6px", border: "1px solid #94a3b8", borderRadius: 5 }} />
                </label>
                <button type="button" className="btn btn-outline btn-sm" onClick={loadGaps}>Refresh</button>
              </div>
            </div>
            <MapPanel features={gapFeatures} routes={clashRoutes} redZoneCircles={gapData.gaps || []} language={language} />
          </div>

          <div className="card">
            <h3>Uncovered Sensitive Zones on Active/Planned Routes ({gapData.gaps?.length || 0})</h3>
            {(gapData.gaps || []).length === 0 ? (
              <div className="muted">All mapped red zones touched by current routes are covered within {gapRadiusM} m (or no routes submitted yet).</div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Red Zone</th><th>Category</th><th>Nearest Any Unit</th><th>Recommended Standby &amp; ETA</th></tr>
                  </thead>
                  <tbody>
                    {gapData.gaps.map((g) => (
                      <tr key={g.id}>
                        <td><strong>{g.name}</strong></td>
                        <td><span className={statusClass("critical")}>{prettyStatus(g.category)}</span></td>
                        <td>{g.nearest_unit ? `${g.nearest_unit.unit_name} (${g.nearest_unit.distance_m} m)` : "None deployed"}</td>
                        <td>
                          {g.recommended_standby
                            ? `${g.recommended_standby.unit_name} (${g.recommended_standby.type}) — ${g.recommended_standby.distance_m} m (~${g.recommended_standby.est_eta_min} min)`
                            : "No standby units in database"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
