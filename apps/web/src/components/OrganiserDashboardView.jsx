import { useCallback, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { apiFetch, prettyStatus, statusClass } from "../lib/api.js";
import { Icon } from "./Icons.jsx";
import { MapPanel } from "./MapPanel.jsx";
import { LiveProcessionTracker } from "./LiveProcessionTracker.jsx";

/**
 * Clean, single-focus Organiser Dashboard — removes duplicate cards & noisy gradients.
 * Shows one crisp header, compact stat pills, each approved pandal's route/slot/live tracker,
 * and only unapproved pending rows below.
 */
export function OrganiserDashboardView({ user, liveVersion = 0, onNavigate, language }) {
  const [applications, setApplications] = useState([]);
  const [approvedPlans, setApprovedPlans] = useState([]);
  const [redZones, setRedZones] = useState([]);
  const [qrModal, setQrModal] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const [appRes, planRes, rzRes] = await Promise.all([
        apiFetch("/platform/applications").catch(() => ({ applications: [] })),
        apiFetch("/platform/my-approved-plans").catch(() => ({ plans: [] })),
        apiFetch("/platform/red-zones").catch(() => ({ zones: [] })),
      ]);
      setApplications(appRes.applications || []);
      setApprovedPlans(planRes.plans || []);
      setRedZones(rzRes.zones || []);
    } catch (err) {
      setError(err.message);
    }
  }, [user]);

  useEffect(() => {
    load();
  }, [load, liveVersion]);

  useEffect(() => {
    if (!qrModal) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setQrModal(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [qrModal]);

  const approvedIds = new Set(approvedPlans.map((p) => p.pandal_id));
  const pendingApps = applications.filter((a) => !approvedIds.has(a.pandal_id));
  const approvedCount = applications.filter((a) => a.status === "approved").length;
  const pendingCount = applications.filter((a) => a.status !== "approved").length;

  return (
    <div className="org-portal">
      {/* Clean Header Bar */}
      <header className="org-header">
        <div>
          <div className="org-eyebrow">
            <span className="org-dot" aria-hidden="true" />
            <span>{language === "kn" ? "ಸಂಘಟಕರ ಪೋರ್ಟಲ್" : "Organiser Portal"}</span>
            {user?.committee_name && <span>· {user.committee_name}</span>}
          </div>
          <h2 className="org-title">
            {language === "kn" ? `ಸ್ವಾಗತ, ${user?.full_name}` : `Welcome, ${user?.full_name}`}
          </h2>
          <p className="org-sub">
            Your approved procession route, immersion time slot, live GPS sharing, and QR pass in one clean place.
          </p>
        </div>
        <button type="button" className="org-qr-btn" onClick={() => onNavigate("permissions")}>
          <Icon name="qr" size={15} /> My Applications &amp; QR
        </button>
      </header>

      {/* Compact Stat Pills */}
      <div className="org-stats">
        <div className="org-stat">
          <Icon name="mapPin" size={14} /> Pandals <strong>{applications.length}</strong>
        </div>
        <div className="org-stat accent">
          <Icon name="checkCircle" size={14} /> Approved <strong>{approvedCount}</strong>
        </div>
        {pendingCount > 0 && (
          <div className="org-stat warm">
            <Icon name="clipboard" size={14} /> Pending / Action <strong>{pendingCount}</strong>
          </div>
        )}
      </div>

      {error && <div className="banner banner-error">{error}</div>}

      {/* Approved Route Plans + Live GPS Tracker (Single Source of Truth — No Duplicate Cards) */}
      {approvedPlans.length > 0 ? (
        approvedPlans.map((plan) => (
          <section key={plan.pandal_id} className="org-plan-card">
            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10, alignItems: "flex-start" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span className="mono" style={{ fontWeight: 800, color: "#c2410c", fontSize: 13 }}>{plan.official_number}</span>
                  <span className="pill pill-green">Approved</span>
                  <span className={statusClass(plan.category === "A" ? "critical" : plan.category === "B" ? "warning" : "pass")}>
                    Class {plan.category}
                  </span>
                </div>
                <h3 style={{ margin: "4px 0 2px", fontSize: 19 }}>{plan.pandal_name}</h3>
                <div className="muted" style={{ fontSize: 12.5 }}>
                  Station {plan.station_code} · Approved by {plan.decided_by || "Police Authority"}
                </div>
              </div>
              {plan.qr_data && (
                <button
                  type="button"
                  className="org-qr-btn"
                  onClick={() => setQrModal({ title: `${plan.official_number} · Official NOC QR`, qr_data: plan.qr_data })}
                >
                  <Icon name="qr" size={14} /> Show QR Pass
                </button>
              )}
            </div>

            <div className="org-stepper" aria-label="Approval and procession progress">
              <span className="org-step done"><Icon name="checkCircle" size={13} /> Registered</span>
              <span className="org-step done"><Icon name="shield" size={13} /> Approved</span>
              <span className={plan.procession && plan.slot ? "org-step done" : "org-step active"}>
                <Icon name="route" size={13} /> Route &amp; Slot
              </span>
              <span className="org-step active"><Icon name="crosshair" size={13} /> Live Procession</span>
            </div>

            <div className="grid-2" style={{ gap: 14 }}>
              <MapPanel
                compact
                language={language}
                features={[]}
                route={
                  plan.procession?.route_geometry
                    ? { id: `org-plan-${plan.pandal_id}`, geometry: plan.procession.route_geometry }
                    : null
                }
                redZoneCircles={redZones}
                start={plan.location ? { lat: plan.location.lat, lon: plan.location.lon } : null}
                end={plan.slot?.lat != null ? { lat: plan.slot.lat, lon: plan.slot.lon } : null}
              />

              <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
                <div className="org-meta-card">
                  <div className="org-meta-label"><Icon name="route" size={12} /> Assigned Route</div>
                  {plan.procession ? (
                    <>
                      <div><strong>{plan.procession.start_name}</strong> → <strong>{plan.procession.end_name}</strong></div>
                      <div className="muted tabular" style={{ marginTop: 2 }}>
                        {plan.procession.distance_m ? `${plan.procession.distance_m.toLocaleString("en-IN")} m` : "—"} ·{" "}
                        {plan.procession.estimated_duration_min ? `~${plan.procession.estimated_duration_min} min` : "—"}
                      </div>
                    </>
                  ) : (
                    <div className="muted">Pending route assignment.</div>
                  )}
                </div>

                <div className="org-meta-card">
                  <div className="org-meta-label"><Icon name="waves" size={12} /> Immersion Slot</div>
                  {plan.slot ? (
                    <>
                      <div><strong>{plan.slot.immersion_point_name || "Assigned Ghat"}</strong></div>
                      <div className="tabular" style={{ marginTop: 2 }}>
                        {plan.slot.slot_date} · <strong>{plan.slot.start_time} – {plan.slot.end_time}</strong>
                      </div>
                    </>
                  ) : (
                    <div className="muted">Pending time slot.</div>
                  )}
                </div>

                <div className={`org-meta-card${plan.red_zones_crossed?.length ? " warn" : ""}`}>
                  <div className="org-meta-label">
                    <Icon name="alertTriangle" size={12} /> Quiet / Sensitive Zones ({plan.red_zones_crossed?.length || 0})
                  </div>
                  {(plan.red_zones_crossed || []).length === 0 ? (
                    <div className="muted">No sensitive buffers crossed on this route.</div>
                  ) : (
                    <ul style={{ margin: "2px 0 0", paddingLeft: 16 }}>
                      {plan.red_zones_crossed.slice(0, 5).map((z) => (
                        <li key={z.id}>
                          <strong>{z.name}</strong> <span className="muted">({prettyStatus(z.category)}, {z.buffer_m} m)</span>
                        </li>
                      ))}
                      {plan.red_zones_crossed.length > 5 && (
                        <li className="muted">+{plan.red_zones_crossed.length - 5} more zone(s)</li>
                      )}
                    </ul>
                  )}
                </div>

                {plan.officer_remarks && (
                  <div className="org-meta-card">
                    <div className="org-meta-label"><Icon name="info" size={12} /> Police Conditions</div>
                    <div>{plan.officer_remarks}</div>
                  </div>
                )}
              </div>
            </div>

            {plan.procession?.id && (
              <LiveProcessionTracker
                processionId={plan.procession.id}
                officialNumber={plan.official_number}
                pandalName={plan.pandal_name}
                fallbackLocation={plan.location}
                onActivity={load}
              />
            )}
          </section>
        ))
      ) : applications.length === 0 ? (
        <div className="org-plan-card">
          <div className="empty-state">
            <Icon name="clipboard" size={24} />
            <div>No pandal applications linked to this account yet.</div>
          </div>
        </div>
      ) : null}

      {/* Only show unapproved / pending applications below — zero duplicates */}
      {pendingApps.length > 0 && (
        <div style={{ display: "grid", gap: 8 }}>
          {pendingApps.map((app) => (
            <div key={app.id} className="org-pending-row">
              <div>
                <span className="mono" style={{ fontWeight: 700, marginRight: 8 }}>{app.official_number}</span>
                <strong>{app.name}</strong>
                <span className={statusClass(app.status)} style={{ marginLeft: 8 }}>{prettyStatus(app.status)}</span>
                {app.officer_remarks && <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{app.officer_remarks}</div>}
              </div>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate("permissions")}>
                {app.status === "modification_requested" ? "Edit & Resubmit" : "View Details"}
              </button>
            </div>
          ))}
        </div>
      )}

      {qrModal && (
        <div className="modal-backdrop" onClick={() => setQrModal(null)}>
          <div className="modal-card org-modal-pop" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <p className="page-eyebrow">Official Permission QR Pass</p>
            <h3 style={{ marginBottom: 10 }}>{qrModal.title}</h3>
            <div className="qr-pass-frame">
              <QRCodeSVG value={qrModal.qr_data} size={204} includeMargin={false} />
            </div>
            <div className="qr-code-text">{qrModal.qr_data}</div>
            <div className="btn-row" style={{ justifyContent: "center", marginTop: 12 }}>
              <button type="button" className="org-qr-btn" onClick={() => setQrModal(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
