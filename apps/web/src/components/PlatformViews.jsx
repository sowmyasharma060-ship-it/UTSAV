import { useCallback, useEffect, useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { apiFetch, prettyStatus, readCurrentGps, statusClass } from "../lib/api.js";
import { DEPT_LABELS, SHIVAMOGGA_CENTER, WAVE_LABELS } from "../lib/i18n.js";
import { Icon } from "./Icons.jsx";
import { MapPanel } from "./MapPanel.jsx";
import { TurnByTurnPanel } from "./TurnByTurnPanel.jsx";

function Banner({ kind = "info", icon = "info", children, action }) {
  return (
    <div className={`banner banner-${kind}`} role={kind === "error" ? "alert" : "status"}>
      <div className="banner-content">
        <Icon name={icon} size={16} />
        <div>{children}</div>
      </div>
      {action}
    </div>
  );
}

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
   Screen 1: Login
   ============================================================ */
export function LoginView({ onAuthSuccess, onNavigate, language }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const demoAccounts = [
    { label: "Admin (Control Room)", email: "admin@shivamoggapolice.demo", pw: "Admin@2026!", role: "admin" },
    { label: "Officer (PSI)", email: "officer@shivamoggapolice.demo", pw: "Officer@2026!", role: "officer" },
    { label: "Organiser (Committee)", email: "organiser@ganapathi.demo", pw: "Organiser@2026!", role: "organiser" },
  ];

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await apiFetch("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      onAuthSuccess(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <PageHead
        eyebrow="Screen 1 · Secure RBAC Access"
        title={language === "kn" ? "ಪೋರ್ಟಲ್ ಲಾಗಿನ್" : "Platform Sign In"}
        desc="Role-based access for Shivamogga District Police officers, administrators, and Ganapathi pandal organisers."
      />
      <div className="card">
        {error && <div className="banner banner-error">{error}</div>}
        <form onSubmit={submit} style={{ display: "grid", gap: "0.75rem" }}>
          <label className="field">
            Email Address
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@shivamoggapolice.demo" />
          </label>
          <label className="field">
            Password
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password" />
          </label>
          <div className="btn-row">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Signing in…" : "Sign In"}
            </button>
            <button type="button" className="btn btn-outline" onClick={() => onNavigate("public-register")}>
              New organiser? Register
            </button>
          </div>
        </form>
        <hr style={{ border: 0, borderTop: "1px solid #e2e8f0", margin: "1rem 0" }} />
        <p className="muted" style={{ margin: 0 }}>
          <strong>Local Hackathon Demo Accounts</strong> (click to fill):
        </p>
        <div className="demo-creds-grid">
          {demoAccounts.map((acc) => (
            <button
              key={acc.email}
              type="button"
              className="demo-cred-btn"
              onClick={() => {
                setEmail(acc.email);
                setPassword(acc.pw);
              }}
            >
              <div><strong>{acc.label}</strong></div>
              <div className="muted">{acc.email}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   Screen 2: Public Registration Portal
   ============================================================ */
export function PublicRegisterView({ stations, onAuthSuccess, onNavigate, language }) {
  const [form, setForm] = useState({
    full_name: "",
    committee_name: "",
    email: "",
    phone: "",
    station_code: stations[0]?.code || "SMGT",
    password: "",
  });
  const [trackRef, setTrackRef] = useState("");
  const [trackResult, setTrackResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await apiFetch("/auth/register", {
        method: "POST",
        body: JSON.stringify(form),
      });
      onAuthSuccess(data.user, "register-pandal");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function trackApplication(e) {
    e.preventDefault();
    setTrackResult(null);
    setError("");
    try {
      const data = await apiFetch(`/platform/applications/track/${encodeURIComponent(trackRef.trim())}`);
      setTrackResult(data);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <PageHead
        eyebrow="Screen 2 · Public Registration Portal"
        title={language === "kn" ? "ಸಾರ್ವಜನಿಕ ಸಂಘಟಕರ ನೋಂದಣಿ" : "Organiser Registration & Status Tracker"}
        desc="Create an organiser account to submit Ganapathi pandal applications, upload NOCs, track approvals, and receive QR certificates."
      />
      <div className="grid-2">
        <div className="card">
          <h3>Create Organiser Account</h3>
          {error && <div className="banner banner-error">{error}</div>}
          <form onSubmit={submit} style={{ display: "grid", gap: "0.7rem" }}>
            <div className="form-grid" style={{ marginBottom: 0 }}>
              <label className="field">
                Full Name
                <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
              </label>
              <label className="field">
                Committee / Mandali Name
                <input required value={form.committee_name} onChange={(e) => setForm({ ...form, committee_name: e.target.value })} />
              </label>
              <label className="field">
                Email Address
                <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </label>
              <label className="field">
                Phone Number
                <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="98xxxxxxxx" />
              </label>
              <label className="field">
                Jurisdiction Police Station
                <select value={form.station_code} onChange={(e) => setForm({ ...form, station_code: e.target.value })}>
                  {stations.map((s) => (
                    <option key={s.code} value={s.code}>{s.code} — {s.name}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Password (min 8 chars)
                <input type="password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              </label>
            </div>
            <div className="btn-row">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? "Creating Account…" : "Register as Organiser"}
              </button>
              <button type="button" className="btn btn-outline" onClick={() => onNavigate("login")}>
                Already registered? Sign In
              </button>
            </div>
          </form>
        </div>

        <div className="card">
          <h3>Track Permission Application</h3>
          <p className="muted">Enter an auto-generated pandal number (e.g. <span className="mono">SMG-SMGT-0001</span>) or application ID.</p>
          <form onSubmit={trackApplication} className="btn-row" style={{ marginBottom: "0.75rem" }}>
            <input
              style={{ flex: 1, minHeight: "2.35rem", padding: "0.4rem 0.65rem", border: "1px solid #94a3b8", borderRadius: 6 }}
              placeholder="SMG-SMGT-0001"
              value={trackRef}
              onChange={(e) => setTrackRef(e.target.value)}
              required
            />
            <button type="submit" className="btn btn-amber">Track Status</button>
          </form>
          {trackResult && (
            <div className="banner banner-info" style={{ display: "grid", gap: "0.25rem" }}>
              <div><strong>{trackResult.official_number}</strong> — {trackResult.pandal_name}</div>
              <div>
                Status: <span className={statusClass(trackResult.status)}>{prettyStatus(trackResult.status)}</span>{" "}
                · Location: <span className={statusClass(trackResult.verification_status)}>{prettyStatus(trackResult.verification_status)}</span>
              </div>
              <div>Station: {trackResult.station_code} · Category: {trackResult.category}</div>
              {trackResult.officer_remarks && <div>Remarks: {trackResult.officer_remarks}</div>}
            </div>
          )}
          <hr style={{ border: 0, borderTop: "1px solid #e2e8f0", margin: "1rem 0" }} />
          <h3>Citizen Services</h3>
          <p className="muted">Need to report noise, traffic obstruction, or a safety hazard without logging in?</p>
          <button type="button" className="btn btn-outline" onClick={() => onNavigate("grievances")}>
            Open Public Grievance Portal
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   Screen 3: Pandal Registration
   ============================================================ */
export function PandalRegistrationView({ user, stations, onNavigate, onRefreshAll, language }) {
  const today = new Date().toISOString().slice(0, 10);
  const later = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const [form, setForm] = useState({
    name: "",
    committee_name: user?.committee_name || "",
    organiser_name: user?.full_name || "",
    organiser_phone: user?.phone || "",
    station_code: user?.station_code || stations[0]?.code || "SMGT",
    address: "",
    event_timings: "06:30 AM – 10:00 PM",
    expected_crowd: 1500,
    past_incidents_count: 0,
    past_fights_notes: "",
    historical_troops_needed: 0,
    land_type: "Government",
    is_disputed: false,
    landowner_noc_uploaded: false,
    installation_date: today,
    immersion_day_wave: "day_11",
    custom_wave_label: "",
    immersion_date: later,
    has_dj: false,
    lat: String(SHIVAMOGGA_CENTER.lat),
    lon: String(SHIVAMOGGA_CENTER.lon),
  });
  const [docType, setDocType] = useState("identity_proof");
  const [docFile, setDocFile] = useState(null);
  const [myPandals, setMyPandals] = useState([]);
  const [overlaps, setOverlaps] = useState([]);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [pData, oData] = await Promise.all([
        apiFetch("/platform/pandals"),
        apiFetch("/platform/pandals/overlaps?radius_m=100"),
      ]);
      setMyPandals(pData.pandals || []);
      setOverlaps(oData.overlaps || []);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, user]);

  async function captureGps() {
    setError("");
    try {
      const pos = await readCurrentGps();
      setForm((f) => ({ ...f, lat: String(pos.lat), lon: String(pos.lon) }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitPandal(e) {
    e.preventDefault();
    if (!user) {
      onNavigate("login");
      return;
    }
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const payload = {
        name: form.name,
        committee_name: form.committee_name,
        organiser_name: form.organiser_name,
        organiser_phone: form.organiser_phone,
        station_code: form.station_code,
        address: form.address,
        event_timings: form.event_timings,
        location: { lat: Number(form.lat), lon: Number(form.lon) },
        expected_crowd: Number(form.expected_crowd),
        past_incidents_count: Number(form.past_incidents_count),
        past_fights_notes: form.past_fights_notes,
        historical_troops_needed: Number(form.historical_troops_needed),
        land_type: form.land_type,
        is_disputed: form.is_disputed,
        landowner_noc_uploaded: form.landowner_noc_uploaded,
        installation_date: form.installation_date,
        immersion_day_wave: form.immersion_day_wave,
        custom_wave_label: form.custom_wave_label,
        immersion_date: form.immersion_date,
        has_dj: form.has_dj,
      };
      const res = await apiFetch("/platform/pandals", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (docFile) {
        const fd = new FormData();
        fd.append("doc_type", docType);
        fd.append("file", docFile);
        await apiFetch(`/platform/pandals/${res.pandal_id}/documents`, { method: "POST", body: fd });
      }
      const overlapNote = res.overlaps?.length
        ? ` Warning: ${res.overlaps.length} nearby pandal(s) within overlap radius.`
        : "";
      setMsg(`Registered as ${res.official_number} (Suggested Category ${res.suggested_category}).${overlapNote}`);
      setForm((f) => ({ ...f, name: "", address: "" }));
      setDocFile(null);
      await loadData();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHead
        eyebrow="Screen 3 · Module 1"
        title={language === "kn" ? "ಪಂಡಾಲ್ ನೋಂದಣಿ" : "Pandal Registration & Document Upload"}
        desc="Submit pandal coordinates, expected crowd, committee details, immersion schedule, and supporting documents."
      />
      {!user && (
        <div className="banner banner-warn">
          <span>Please sign in (or register as an organiser) to submit a new pandal application.</span>
          <button className="btn btn-primary btn-sm" onClick={() => onNavigate("login")}>Sign In</button>
        </div>
      )}
      {overlaps.length > 0 && (
        <Banner kind="warn" icon="alertTriangle">
          <strong>Overlap Advisory ({overlaps.length}):</strong>{" "}
          {overlaps[0].pandal_a.official_number} &amp; {overlaps[0].pandal_b.official_number} are {overlaps[0].distance_m} m apart.
        </Banner>
      )}
      {msg && <Banner kind="success" icon="checkCircle">{msg}</Banner>}
      {error && <Banner kind="error" icon="alertTriangle">{error}</Banner>}

      <div className="grid-2">
        <div className="card">
          <h3>New Pandal Permission Application</h3>
          <p className="muted" style={{ marginBottom: 10 }}>
            An official registration &amp; application number (format <span className="mono">SMG-&#123;STATION&#125;-0001</span>) is generated automatically when submitted.
          </p>
          <form onSubmit={submitPandal}>
            <div className="form-grid">
              <label className="field">
                Pandal Name *
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Sri Vinayaka Pandal" />
              </label>
              <label className="field">
                Committee Name
                <input value={form.committee_name} onChange={(e) => setForm({ ...form, committee_name: e.target.value })} />
              </label>
              <label className="field">
                Organiser Name
                <input value={form.organiser_name} onChange={(e) => setForm({ ...form, organiser_name: e.target.value })} />
              </label>
              <label className="field">
                Organiser Phone
                <input value={form.organiser_phone} onChange={(e) => setForm({ ...form, organiser_phone: e.target.value })} />
              </label>
              <label className="field">
                Police Station *
                <select value={form.station_code} onChange={(e) => setForm({ ...form, station_code: e.target.value })}>
                  {stations.map((s) => (
                    <option key={s.code} value={s.code}>{s.code} — {s.name}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Expected Crowd *
                <input type="number" min="0" required value={form.expected_crowd} onChange={(e) => setForm({ ...form, expected_crowd: e.target.value })} />
              </label>
              <label className="field">
                Land Type
                <select value={form.land_type} onChange={(e) => setForm({ ...form, land_type: e.target.value })}>
                  <option value="Government">Government</option>
                  <option value="Public_Road">Public Road</option>
                  <option value="Private">Private</option>
                </select>
              </label>
              <label className="field">
                Immersion Wave
                <select value={form.immersion_day_wave} onChange={(e) => setForm({ ...form, immersion_day_wave: e.target.value })}>
                  {Object.entries(WAVE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Installation Date *
                <input type="date" required value={form.installation_date} onChange={(e) => setForm({ ...form, installation_date: e.target.value })} />
              </label>
              <label className="field">
                Immersion Date *
                <input type="date" required value={form.immersion_date} onChange={(e) => setForm({ ...form, immersion_date: e.target.value })} />
              </label>
              <label className="field">
                Event Timings
                <input value={form.event_timings} onChange={(e) => setForm({ ...form, event_timings: e.target.value })} />
              </label>
              <label className="field">
                Street Address
                <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </label>
              <label className="field">
                Latitude (13.88–13.98)
                <input type="number" step="any" min="13.88" max="13.98" required value={form.lat} onChange={(e) => setForm({ ...form, lat: e.target.value })} />
              </label>
              <label className="field">
                Longitude (75.52–75.63)
                <input type="number" step="any" min="75.52" max="75.63" required value={form.lon} onChange={(e) => setForm({ ...form, lon: e.target.value })} />
              </label>
              <label className="field">
                Supporting Document Type
                <select value={docType} onChange={(e) => setDocType(e.target.value)}>
                  <option value="identity_proof">Identity Proof</option>
                  <option value="committee_details">Committee Details</option>
                  <option value="landowner_noc">Landowner NOC</option>
                  <option value="site_photo">Proposed Site Photo</option>
                  <option value="supporting">Other Supporting Doc</option>
                </select>
              </label>
              <label className="field">
                Upload Document (PDF/JPG/PNG)
                <input type="file" accept=".pdf,image/jpeg,image/png,image/webp" onChange={(e) => setDocFile(e.target.files?.[0] || null)} />
              </label>
            </div>
            <div className="btn-row" style={{ marginBottom: "0.75rem" }}>
              <label className="checkbox-row">
                <input type="checkbox" checked={form.has_dj} onChange={(e) => setForm({ ...form, has_dj: e.target.checked })} />
                Uses DJ / Loudspeaker
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={form.landowner_noc_uploaded} onChange={(e) => setForm({ ...form, landowner_noc_uploaded: e.target.checked })} />
                Landowner NOC Ready
              </label>
              <button type="button" className="btn btn-outline btn-sm" onClick={captureGps}>
                Use Current GPS
              </button>
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy || !user}>
              {busy ? "Submitting…" : "Submit Pandal Application"}
            </button>
          </form>
        </div>

        <div className="card">
          <h3>Pin Location on Shivamogga Map</h3>
          <p className="muted">Click anywhere on the map to set the proposed pandal GPS coordinates.</p>
          <MapPanel
            compact
            language={language}
            features={[]}
            start={form.lat && form.lon ? { lat: form.lat, lon: form.lon } : null}
            end={null}
            onChooseLocation={(ll) =>
              setForm((f) => ({
                ...f,
                lat: ll.lat.toFixed(6),
                lon: ll.lng.toFixed(6),
              }))
            }
          />
          <hr style={{ border: 0, borderTop: "1px solid #e2e8f0", margin: "1rem 0" }} />
          <h3>Registered Pandals ({myPandals.length})</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>ID</th><th>Name</th><th>Status</th><th>Docs</th></tr>
              </thead>
              <tbody>
                {myPandals.slice(0, 8).map((p) => (
                  <tr key={p.id}>
                    <td className="mono">{p.official_number}</td>
                    <td>{p.name}</td>
                    <td><span className={statusClass(p.application_status)}>{prettyStatus(p.application_status)}</span></td>
                    <td>{p.document_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   Screen 4: Permission Management + QR Verification
   ============================================================ */
export function PermissionManagementView({ user, liveVersion = 0, onNavigate, onRefreshAll, language }) {
  const [apps, setApps] = useState([]);
  const [filter, setFilter] = useState("all");
  const [remarksById, setRemarksById] = useState({});
  const [qrModal, setQrModal] = useState(null);
  const [qrVerifyInput, setQrVerifyInput] = useState("");
  const [qrVerifyResult, setQrVerifyResult] = useState(null);
  const [docsByPandal, setDocsByPandal] = useState({});
  const [openDocsAppId, setOpenDocsAppId] = useState(null);
  const [editApp, setEditApp] = useState(null);
  const [complaintQr, setComplaintQr] = useState(null);
  const [riskModal, setRiskModal] = useState(null);
  const [redZones, setRedZones] = useState([]);
  const [approvalPkg, setApprovalPkg] = useState(null);
  const [approvalForm, setApprovalForm] = useState(null);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [routeRecomputing, setRouteRecomputing] = useState(false);
  const [classDraftByPandal, setClassDraftByPandal] = useState({});
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const isStaff = user && ["admin", "officer"].includes(user.role);

  useEffect(() => {
    apiFetch("/platform/red-zones")
      .then((res) => setRedZones(res.zones || []))
      .catch(() => {});
  }, []);

  async function viewRiskScore(pandalId) {
    setError("");
    try {
      const res = await apiFetch(`/platform/pandals/${pandalId}/risk-score`);
      setRiskModal(res);
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleDocs(app) {
    if (openDocsAppId === app.id) {
      setOpenDocsAppId(null);
      return;
    }
    setOpenDocsAppId(app.id);
    if (!docsByPandal[app.pandal_id]) {
      try {
        const res = await apiFetch(`/platform/pandals/${app.pandal_id}/documents`);
        setDocsByPandal((m) => ({ ...m, [app.pandal_id]: res.documents || [] }));
      } catch (err) {
        setError(err.message);
      }
    }
  }

  async function revokeCertificate(certId) {
    if (!certId || !window.confirm("Revoke this QR permission certificate? Field checks will immediately mark it invalid.")) return;
    setError("");
    try {
      await apiFetch(`/platform/certificates/${certId}/revoke`, { method: "POST" });
      setQrModal(null);
      setMsg("QR permission certificate revoked.");
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitResubmit(e) {
    e.preventDefault();
    if (!editApp) return;
    setError("");
    try {
      await apiFetch(`/platform/pandals/${editApp.pandal_id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editApp.name,
          expected_crowd: Number(editApp.expected_crowd),
          has_dj: Boolean(editApp.has_dj),
          landowner_noc_uploaded: Boolean(editApp.landowner_noc_uploaded),
        }),
      });
      setEditApp(null);
      setMsg("Application updated and resubmitted for police review.");
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const qs = filter === "all" ? "" : `?status=${filter}`;
      const data = await apiFetch(`/platform/applications${qs}`);
      setApps(data.applications || []);
    } catch (err) {
      setError(err.message);
    }
  }, [user, filter]);

  useEffect(() => {
    load();
  }, [load, liveVersion]);

  async function finalizeDecision(appId, decision) {
    setError("");
    setMsg("");
    try {
      const res = await apiFetch(`/platform/applications/${appId}/finalize-decision`, {
        method: "POST",
        body: JSON.stringify({ decision, remarks: remarksById[appId] || "" }),
      });
      setMsg(`Application marked ${prettyStatus(decision)}.${res.certificate_id ? " QR certificate issued!" : ""}`);
      if (res.qr_data) {
        setQrModal({ title: "Consolidated Festival NOC & Permission QR", qr_data: res.qr_data, id: res.certificate_id });
      }
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  async function openApprovalPackage(appId) {
    setError("");
    setMsg("");
    setApprovalBusy(true);
    try {
      const pkg = await apiFetch(`/platform/applications/${appId}/suggest-approval-package`, {
        method: "POST",
      });
      setApprovalPkg(pkg);
      setApprovalForm({
        immersion_point_id: pkg.assigned_immersion_point?.id || "",
        slot_date: pkg.recommended_slot?.slot_date || "",
        start_time: pkg.recommended_slot?.start_time || "16:00",
        end_time: pkg.recommended_slot?.end_time || "18:00",
        category: pkg.suggested_category || pkg.current_category || "B",
        category_note: "",
        remarks: remarksById[appId] || "",
        route_geometry: pkg.possible_route?.geometry || null,
        route_distance_m: pkg.possible_route?.distance_m ?? null,
        estimated_duration_min: pkg.possible_route?.estimated_duration_min ?? null,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setApprovalBusy(false);
    }
  }

  async function handleImmersionSiteChange(pointId) {
    if (!approvalPkg || !approvalForm) return;
    const targetPt = (approvalPkg.all_immersion_points || []).find((pt) => pt.id === pointId);
    const startCoords = approvalForm.route_geometry?.coordinates?.[0];
    setApprovalForm((f) => ({ ...f, immersion_point_id: pointId }));
    if (!targetPt || !Array.isArray(startCoords)) return;
    setRouteRecomputing(true);
    setError("");
    try {
      const dir = await apiFetch("/gis/directions", {
        method: "POST",
        body: JSON.stringify({
          start: { lat: startCoords[1], lon: startCoords[0] },
          end: { lat: targetPt.lat, lon: targetPt.lon },
        }),
      });
      const best = dir.routes?.[0];
      if (best?.geometry) {
        setApprovalForm((f) => ({
          ...f,
          route_geometry: best.geometry,
          route_distance_m: best.distance_m,
          estimated_duration_min: Math.max(15, Math.round((best.distance_m || 0) / 50)),
        }));
      }
    } catch {
      // Keep previous route if reroute API unavailable
    } finally {
      setRouteRecomputing(false);
    }
  }

  async function confirmApprovalPackage(e) {
    e.preventDefault();
    if (!approvalPkg || !approvalForm) return;
    setApprovalBusy(true);
    setError("");
    setMsg("");
    try {
      const res = await apiFetch(`/platform/applications/${approvalPkg.application_id}/finalize-decision`, {
        method: "POST",
        body: JSON.stringify({
          decision: "approved",
          remarks: approvalForm.remarks,
          category: approvalForm.category,
          category_note: approvalForm.category_note,
          immersion_point_id: approvalForm.immersion_point_id || null,
          slot_date: approvalForm.slot_date || null,
          start_time: approvalForm.start_time || null,
          end_time: approvalForm.end_time || null,
          route_geometry: approvalForm.route_geometry || null,
          route_distance_m: approvalForm.route_distance_m ?? null,
        }),
      });
      setApprovalPkg(null);
      setApprovalForm(null);
      setMsg(
        `Approved ${approvalPkg.official_number} as Class ${res.assigned_category}` +
          (res.assigned_slot_id ? ` · Slot ${approvalForm.slot_date} ${approvalForm.start_time}–${approvalForm.end_time}` : "") +
          (res.assigned_procession_id ? " · Possible route assigned." : "") +
          (res.certificate_id ? " QR certificate issued!" : ""),
      );
      if (res.qr_data) {
        setQrModal({
          title: `Approved NOC & Permission QR · ${approvalPkg.official_number} (Class ${res.assigned_category})`,
          qr_data: res.qr_data,
          id: res.certificate_id,
        });
      }
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setApprovalBusy(false);
    }
  }

  async function classifyMandal(pandalId, currentCat, officialNumber) {
    const nextCat = classDraftByPandal[pandalId] || currentCat;
    setError("");
    setMsg("");
    try {
      await apiFetch(`/platform/pandals/${pandalId}/classify-final`, {
        method: "PATCH",
        body: JSON.stringify({ category: nextCat, note: "Updated by officer after reviewing mandal procession." }),
      });
      setMsg(`${officialNumber} classified as Category ${nextCat}.`);
      await load();
      onRefreshAll?.();
    } catch (err) {
      setError(err.message);
    }
  }

  async function updateClearance(appId, dept, status) {
    setError("");
    try {
      await apiFetch(`/operations/applications/${appId}/clearances/${dept}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function viewCertificate(certId) {
    setError("");
    try {
      const cert = await apiFetch(`/operations/certificates/${certId}`);
      setQrModal({ title: cert.title, qr_data: cert.qr_data, id: certId, payload: cert.payload });
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    if (!qrModal && !approvalPkg && !complaintQr && !riskModal && !editApp) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setQrModal(null);
        setApprovalPkg(null);
        setApprovalForm(null);
        setComplaintQr(null);
        setRiskModal(null);
        setEditApp(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [qrModal, approvalPkg, complaintQr, riskModal, editApp]);

  async function verifyQr(e) {
    e.preventDefault();
    setQrVerifyResult(null);
    try {
      const res = await apiFetch(`/platform/certificates/verify?qr=${encodeURIComponent(qrVerifyInput.trim())}`);
      setQrVerifyResult(res);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <PageHead
        eyebrow="Screen 4 · Module 1"
        title={language === "kn" ? "ಅನುಮತಿ ನಿರ್ವಹಣೆ ಮತ್ತು QR ಪ್ರಮಾಣಪತ್ರ" : "Permission Management & QR Certificates"}
        desc="Approve (auto-assigns possible route, immersion time slot & Class A/B/C), place On Hold, request changes, or reject applications."
      />
      {!user && (
        <div className="banner banner-warn">
          <span>Sign in as an Officer/Admin to review applications, or as an Organiser to view yours.</span>
          <button className="btn btn-primary btn-sm" onClick={() => onNavigate("login")}>Sign In</button>
        </div>
      )}
      {msg && <div className="banner banner-success">{msg}</div>}
      {error && <div className="banner banner-error">{error}</div>}

      <div className="card">
        <h3>Verify Permission QR / Certificate</h3>
        <form onSubmit={verifyQr} className="btn-row">
          <input
            style={{ flex: 1, minHeight: "2.3rem", padding: "0.35rem 0.65rem", border: "1px solid #94a3b8", borderRadius: 6 }}
            placeholder="Paste NOC1... QR token, certificate ID, or official number (e.g. SMG-SMGT-0001)"
            value={qrVerifyInput}
            onChange={(e) => setQrVerifyInput(e.target.value)}
            required
          />
          <button type="submit" className="btn btn-amber">Verify Authenticity</button>
        </form>
        {qrVerifyResult && (
          <div className={`banner ${qrVerifyResult.valid ? "banner-success" : "banner-error"}`} style={{ marginTop: "0.7rem", marginBottom: 0 }}>
            <span>
              <strong>{qrVerifyResult.valid ? "VALID CERTIFICATE" : "INVALID / UNVERIFIED"}</strong> — {qrVerifyResult.reason}
              {qrVerifyResult.payload?.official_number && ` (${qrVerifyResult.payload.official_number} · ${qrVerifyResult.payload.pandal_name})`}
            </span>
          </div>
        )}
      </div>

      {user && (
        <div className="card">
          <div className="filter-bar">
            <strong>Filter:</strong>
            {["all", "pending", "on_hold", "approved", "modification_requested", "rejected"].map((s) => (
              <button
                key={s}
                type="button"
                className={`btn btn-sm ${filter === s ? "btn-primary" : "btn-outline"}`}
                onClick={() => setFilter(s)}
              >
                {prettyStatus(s)}
              </button>
            ))}
          </div>
          {apps.length === 0 ? (
            <div className="empty-state">No applications match this filter.</div>
          ) : (
            <div style={{ display: "grid", gap: "0.85rem" }}>
              {apps.map((app) => (
                <div key={app.id} style={{ border: "1px solid #cbd5e1", borderRadius: 10, padding: "0.9rem" }}>
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0.5rem" }}>
                    <div>
                      <span className="mono" style={{ fontWeight: 800, marginRight: 8 }}>{app.official_number}</span>
                      <strong>{app.name}</strong>
                      <div className="muted">
                        Station: {app.station_code} · Cat {app.category} · Crowd: {app.expected_crowd} · {app.land_type}
                        {app.is_disputed && <span className="pill pill-red" style={{ marginLeft: 6 }}>Land Disputed</span>}
                      </div>
                    </div>
                    <div className="btn-row">
                      <span className={statusClass(app.status)}>{prettyStatus(app.status)}</span>
                      <span className={statusClass(app.verification_status)}>Loc: {prettyStatus(app.verification_status)}</span>
                    </div>
                  </div>

                  <div className="clearance-lanes">
                    {Object.entries(DEPT_LABELS).map(([dept, label]) => {
                      const st = app.clearances?.[dept]?.status || "pending";
                      return (
                        <div key={dept} className="clearance-chip">
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 4 }}>
                            <strong>{label}</strong>
                            <span className={statusClass(st)}>{prettyStatus(st)}</span>
                          </div>
                          {isStaff && app.status === "pending" && (
                            <div className="btn-row">
                              <button
                                type="button"
                                className="btn btn-sm btn-outline"
                                aria-label={`Approve ${label} clearance for ${app.official_number}`}
                                onClick={() => updateClearance(app.id, dept, "approved")}
                              >
                                <Icon name="check" size={14} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline"
                                aria-label={`Reject ${label} clearance for ${app.official_number}`}
                                onClick={() => updateClearance(app.id, dept, "rejected")}
                              >
                                <Icon name="close" size={14} />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {app.officer_remarks && <p className="muted" style={{ margin: "0.5rem 0 0" }}>Remarks: {app.officer_remarks}</p>}

                  <div className="btn-row" style={{ marginTop: "0.65rem" }}>
                    {isStaff && (
                      <>
                        <input
                          style={{ flex: "1 1 200px", minHeight: "2rem", padding: "0.25rem 0.5rem", border: "1px solid #94a3b8", borderRadius: 6 }}
                          placeholder="Officer review remarks…"
                          value={remarksById[app.id] || ""}
                          onChange={(e) => setRemarksById((m) => ({ ...m, [app.id]: e.target.value }))}
                        />
                        <button
                          type="button"
                          className="btn btn-success btn-sm"
                          disabled={approvalBusy}
                          onClick={() => openApprovalPackage(app.id)}
                        >
                          {approvalBusy ? "Computing…" : "Approve & Assign Route"}
                        </button>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => finalizeDecision(app.id, "on_hold")}>
                          Hold
                        </button>
                        <button type="button" className="btn btn-amber btn-sm" onClick={() => finalizeDecision(app.id, "modification_requested")}>
                          Request Mod
                        </button>
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => finalizeDecision(app.id, "rejected")}>
                          Reject
                        </button>
                        <span className="inline-classify-bar" aria-label={`Classify ${app.official_number}`}>
                          <span className="muted" style={{ fontSize: 11, fontWeight: 600 }}>Class</span>
                          <select
                            aria-label={`Select A/B/C category for ${app.official_number}`}
                            value={classDraftByPandal[app.pandal_id] || app.category || "B"}
                            onChange={(e) =>
                              setClassDraftByPandal((m) => ({ ...m, [app.pandal_id]: e.target.value }))
                            }
                          >
                            <option value="A">A</option>
                            <option value="B">B</option>
                            <option value="C">C</option>
                          </select>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            style={{ minHeight: "1.7rem", padding: "0 8px", fontSize: 11.5 }}
                            onClick={() => classifyMandal(app.pandal_id, app.category || "B", app.official_number)}
                          >
                            Save
                          </button>
                        </span>
                      </>
                    )}
                    {app.certificate_id && (
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => viewCertificate(app.certificate_id)}>
                        View Signed QR Certificate
                      </button>
                    )}
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => toggleDocs(app)}>
                      Docs ({app.document_count || 0})
                    </button>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => viewRiskScore(app.pandal_id)}>
                      Risk Score
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() =>
                        setComplaintQr({
                          official_number: app.official_number,
                          name: app.name,
                          url: `${window.location.origin}/#/report?pandal=${encodeURIComponent(app.official_number)}`,
                        })
                      }
                    >
                      Complaint QR
                    </button>
                    {(app.status === "modification_requested" || (app.status === "pending" && user?.role === "organiser")) && (
                      <button type="button" className="btn btn-amber btn-sm" onClick={() => setEditApp({ ...app })}>
                        Edit &amp; Resubmit
                      </button>
                    )}
                  </div>
                  {openDocsAppId === app.id && (
                    <div className="record-card" style={{ marginTop: 8, background: "#f8fafc" }}>
                      <strong style={{ fontSize: 12 }}>Uploaded Documents</strong>
                      {(docsByPandal[app.pandal_id] || []).length === 0 ? (
                        <div className="muted">No supporting documents uploaded yet.</div>
                      ) : (
                        <div className="btn-row" style={{ marginTop: 6 }}>
                          {(docsByPandal[app.pandal_id] || []).map((d) => (
                            <a
                              key={d.id}
                              href={`/api/platform/documents/${d.id}/download`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-sm btn-outline"
                              style={{ textDecoration: "none" }}
                            >
                              <Icon name="download" size={13} /> {d.original_filename} ({prettyStatus(d.doc_type)})
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {qrModal && (
        <div className="modal-backdrop" onClick={() => setQrModal(null)}>
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="qr-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="page-eyebrow">Shivamogga District Police · Official Pass</p>
            <h3 id="qr-modal-title" style={{ marginBottom: "0.9rem", justifyContent: "center" }}>{qrModal.title}</h3>
            <div className="qr-pass-frame">
              <QRCodeSVG value={qrModal.qr_data} size={204} includeMargin={false} />
            </div>
            <div className="qr-code-text">{qrModal.qr_data}</div>
            <p className="muted" style={{ marginTop: "0.6rem" }}>HMAC-SHA256 signed token. Verifiable via the QR Verification checker.</p>
            <div className="btn-row" style={{ justifyContent: "center", marginTop: "0.85rem" }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  navigator.clipboard?.writeText(qrModal.qr_data);
                  setQrVerifyInput(qrModal.qr_data);
                  setQrModal(null);
                }}
              >
                <Icon name="qr" size={14} /> Copy &amp; Load in Verifier
              </button>
              {qrModal.id && (
                <button
                  type="button"
                  className="btn btn-amber btn-sm"
                  onClick={async () => {
                    try {
                      const res = await apiFetch(`/platform/certificates/${qrModal.id}/ed25519-token`);
                      navigator.clipboard?.writeText(res.offline_token);
                      setQrModal((m) => ({ ...m, qr_data: res.offline_token, title: `${m.title} · Ed25519 Offline Token` }));
                      setMsg("Ed25519 offline token generated and copied! Verifiable with zero network on Offline QR screen.");
                    } catch (err) {
                      setError(err.message);
                    }
                  }}
                >
                  Ed25519 Offline QR
                </button>
              )}
              {isStaff && qrModal.id && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => revokeCertificate(qrModal.id)}
                >
                  Revoke QR
                </button>
              )}
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setQrModal(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {complaintQr && (
        <div className="modal-backdrop" onClick={() => setComplaintQr(null)}>
          <div className="modal-card" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <p className="page-eyebrow">Scan-the-Pandal Public Complaint QR</p>
            <h3 style={{ marginBottom: 6 }}>{complaintQr.official_number} · {complaintQr.name}</h3>
            <p className="muted" style={{ marginBottom: 10 }}>Print and display at the pandal. Citizens scan to report noise, loose wire, or blocked road — zero login required.</p>
            <div className="qr-pass-frame">
              <QRCodeSVG value={complaintQr.url} size={200} includeMargin={false} />
            </div>
            <div className="qr-code-text">{complaintQr.url}</div>
            <div className="btn-row" style={{ justifyContent: "center", marginTop: 12 }}>
              <a href={complaintQr.url} target="_blank" rel="noopener noreferrer" className="btn btn-amber btn-sm" style={{ textDecoration: "none" }}>
                Open Report Page
              </a>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setComplaintQr(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {riskModal && (
        <div className="modal-backdrop" onClick={() => setRiskModal(null)}>
          <div className="modal-card" role="dialog" aria-modal="true" style={{ textAlign: "left" }} onClick={(e) => e.stopPropagation()}>
            <p className="page-eyebrow">Explainable Risk Score · {riskModal.official_number}</p>
            <h3 style={{ marginBottom: 6 }}>{riskModal.pandal_name}</h3>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
              <span className="kpi-value" style={{ fontSize: 32 }}>{riskModal.score}/100</span>
              <span className={statusClass(riskModal.suggested_category === "A" ? "critical" : riskModal.suggested_category === "B" ? "warning" : "pass")}>
                Suggested Cat {riskModal.suggested_category}
              </span>
            </div>
            <div style={{ display: "grid", gap: 6, marginBottom: 10 }}>
              {(riskModal.reasons || []).map((r, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, borderBottom: "1px solid var(--color-border)", paddingBottom: 4 }}>
                  <span><strong>{r.factor}</strong> — <span className="muted">{r.detail}</span></span>
                  <span className="mono" style={{ fontWeight: 700 }}>+{r.points}</span>
                </div>
              ))}
            </div>
            <p className="muted">{riskModal.note}</p>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setRiskModal(null)}>Close</button>
          </div>
        </div>
      )}

      {approvalPkg && approvalForm && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setApprovalPkg(null);
            setApprovalForm(null);
          }}
        >
          <div
            className="modal-card modal-wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="approval-pkg-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 10 }}>
              <div>
                <p className="page-eyebrow">Approval Package · {approvalPkg.official_number}</p>
                <h3 id="approval-pkg-title" style={{ margin: 0 }}>{approvalPkg.pandal_name}</h3>
                <p className="muted" style={{ margin: "2px 0 0" }}>
                  Review the suggested possible procession route, sensitive red zones crossed, immersion time slot, and A/B/C mandal classification before issuing the signed QR NOC.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                aria-label="Close approval modal"
                onClick={() => {
                  setApprovalPkg(null);
                  setApprovalForm(null);
                }}
              >
                <Icon name="close" size={14} />
              </button>
            </div>

            <div style={{ marginBottom: 12 }}>
              <MapPanel
                compact
                language={language}
                features={[]}
                route={
                  approvalForm.route_geometry
                    ? { id: "suggested-approval-route", geometry: approvalForm.route_geometry }
                    : null
                }
                redZoneCircles={redZones}
                start={
                  approvalForm.route_geometry?.coordinates?.[0]
                    ? {
                        lat: approvalForm.route_geometry.coordinates[0][1],
                        lon: approvalForm.route_geometry.coordinates[0][0],
                      }
                    : null
                }
                end={(() => {
                  const pt = (approvalPkg.all_immersion_points || []).find(
                    (x) => x.id === approvalForm.immersion_point_id,
                  );
                  return pt ? { lat: pt.lat, lon: pt.lon } : null;
                })()}
              />
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 8, fontSize: 12.5 }}>
                <span className="pill pill-blue tabular">
                  Route: {approvalForm.route_distance_m != null ? `${Math.round(approvalForm.route_distance_m)} m` : "—"}
                </span>
                <span className="pill pill-slate tabular">
                  Est. Duration: {approvalForm.estimated_duration_min != null ? `~${approvalForm.estimated_duration_min} min` : "—"}
                </span>
                <span className={`pill ${(approvalPkg.red_zones_crossed || []).length > 0 ? "pill-red" : "pill-green"} tabular`}>
                  Red Zones Crossed: {(approvalPkg.red_zones_crossed || []).length}
                </span>
                {routeRecomputing && <span className="muted">Recomputing route…</span>}
              </div>
            </div>

            <div className="grid-2" style={{ gap: 12, marginBottom: 12 }}>
              <div>
                <h4 style={{ margin: "0 0 6px", fontSize: 13 }}>
                  Sensitive Red Zones Along Route ({(approvalPkg.red_zones_crossed || []).length})
                </h4>
                {(approvalPkg.red_zones_crossed || []).length === 0 ? (
                  <div className="muted">No mapped OSM hospital, nursing home, clinic, mosque, or school buffers crossed on the initial route.</div>
                ) : (
                  <div className="red-zone-list">
                    {approvalPkg.red_zones_crossed.map((z) => {
                      const major = ["hospital", "nursing_home", "clinic", "mosque"].includes(z.category);
                      return (
                        <div key={z.id} className={`red-zone-item${major ? "" : " minor"}`}>
                          <div>
                            <strong>{z.name}</strong>
                            <div className="muted">{prettyStatus(z.category)} · Buffer {z.buffer_m} m</div>
                          </div>
                          <span className="mono" style={{ fontWeight: 700 }}>{z.distance_m} m</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <h4 style={{ margin: "0 0 6px", fontSize: 13 }}>
                  Suggested Classification:{" "}
                  <span className={statusClass(approvalPkg.suggested_category === "A" ? "critical" : approvalPkg.suggested_category === "B" ? "warning" : "pass")}>
                    Category {approvalPkg.suggested_category}
                  </span>
                </h4>
                <ul style={{ margin: "0 0 8px", paddingLeft: 18, fontSize: 12.5 }}>
                  {(approvalPkg.classification_reasons || []).map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
                <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
                  You can confirm or override A / B / C below, and re-classify anytime later after observing the mandal procession.
                </p>
              </div>
            </div>

            <form onSubmit={confirmApprovalPackage} style={{ display: "grid", gap: 10 }}>
              <div className="form-grid" style={{ marginBottom: 0 }}>
                <label className="field">
                  Assigned Immersion Point
                  <select
                    value={approvalForm.immersion_point_id}
                    onChange={(e) => handleImmersionSiteChange(e.target.value)}
                  >
                    {(approvalPkg.all_immersion_points || []).map((pt) => (
                      <option key={pt.id} value={pt.id}>
                        {pt.name} (Cap {pt.capacity}/slot)
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Immersion / Procession Date
                  <input
                    type="date"
                    required
                    value={approvalForm.slot_date}
                    onChange={(e) => setApprovalForm((f) => ({ ...f, slot_date: e.target.value }))}
                  />
                </label>
                <label className="field">
                  Start Time (Procession)
                  <input
                    type="time"
                    required
                    value={approvalForm.start_time}
                    onChange={(e) => setApprovalForm((f) => ({ ...f, start_time: e.target.value }))}
                  />
                </label>
                <label className="field">
                  Finish Time (Visarjan)
                  <input
                    type="time"
                    required
                    value={approvalForm.end_time}
                    onChange={(e) => setApprovalForm((f) => ({ ...f, end_time: e.target.value }))}
                  />
                </label>
                <label className="field">
                  Mandal Category (A / B / C)
                  <select
                    value={approvalForm.category}
                    onChange={(e) => setApprovalForm((f) => ({ ...f, category: e.target.value }))}
                  >
                    <option value="A">Category A — High Sensitivity / Major</option>
                    <option value="B">Category B — Moderate Sensitivity</option>
                    <option value="C">Category C — Low Risk / Standard</option>
                  </select>
                </label>
                <label className="field">
                  Category Note / Override Reason
                  <input
                    value={approvalForm.category_note}
                    onChange={(e) => setApprovalForm((f) => ({ ...f, category_note: e.target.value }))}
                    placeholder="Optional justification…"
                  />
                </label>
              </div>
              {approvalForm.end_time > "22:00" && (
                <Banner kind="warn" icon="alertTriangle">
                  Finish time is after the <strong>10:00 PM</strong> sound/DJ cutoff advisory. Confirm officer clearance if proceeding.
                </Banner>
              )}
              <label className="field">
                Approval Remarks (visible to organiser)
                <textarea
                  value={approvalForm.remarks}
                  onChange={(e) => setApprovalForm((f) => ({ ...f, remarks: e.target.value }))}
                  placeholder="Conditions, quiet-zone instructions near hospitals/mosques, escort notes…"
                />
              </label>
              <div className="btn-row" style={{ justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    setApprovalPkg(null);
                    setApprovalForm(null);
                  }}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-success" disabled={approvalBusy}>
                  {approvalBusy ? "Issuing Approval…" : "Confirm Approval, Assign Route & Slot + Issue QR"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editApp && (
        <div className="modal-backdrop" onClick={() => setEditApp(null)}>
          <div className="modal-card" role="dialog" aria-modal="true" style={{ textAlign: "left" }} onClick={(e) => e.stopPropagation()}>
            <p className="page-eyebrow">Edit &amp; Resubmit · {editApp.official_number}</p>
            <h3 style={{ marginBottom: 10 }}>Update Pandal Application</h3>
            <form onSubmit={submitResubmit} style={{ display: "grid", gap: 10 }}>
              <label className="field">Pandal Name
                <input required value={editApp.name} onChange={(e) => setEditApp({ ...editApp, name: e.target.value })} />
              </label>
              <label className="field">Expected Crowd
                <input type="number" min="0" required value={editApp.expected_crowd} onChange={(e) => setEditApp({ ...editApp, expected_crowd: e.target.value })} />
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={Boolean(editApp.has_dj)} onChange={(e) => setEditApp({ ...editApp, has_dj: e.target.checked })} />
                Uses DJ / Sound System
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={Boolean(editApp.landowner_noc_uploaded)} onChange={(e) => setEditApp({ ...editApp, landowner_noc_uploaded: e.target.checked })} />
                Landowner NOC Uploaded
              </label>
              <div className="btn-row">
                <button type="submit" className="btn btn-primary">Resubmit for Review</button>
                <button type="button" className="btn btn-outline" onClick={() => setEditApp(null)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================
   Screen 5: Centralized GIS Map Dashboard
   ============================================================ */
export function DashboardView({
  analytics,
  stations = [],
  alerts = [],
  liveOsmFeatures,
  liveVersion = 0,
  focusTarget,
  onFocusMap,
  onNavigate,
  language,
  user,
}) {
  const isStaff = Boolean(user && ["admin", "officer"].includes(user.role));
  const [pandals, setPandals] = useState([]);
  const [immersionPoints, setImmersionPoints] = useState([]);
  const [processions, setProcessions] = useState([]);
  const [forces, setForces] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [restrictions, setRestrictions] = useState([]);
  const [redZones, setRedZones] = useState([]);
  const [publicRecords, setPublicRecords] = useState([]);
  const [trafficCfg, setTrafficCfg] = useState({ live_flow_enabled: false, tile_url_template: null });
  const [overlaps, setOverlaps] = useState([]);
  const [layers, setLayers] = useState({
    pandals: true,
    redZones: isStaff,
    immersion: true,
    routes: true,
    refCorridors: false,
    traffic: true,
    hotspots: true,
    osm: false,
    forces: false,
    incidents: true,
  });
  const [navTab, setNavTab] = useState("directions");
  const [pandalFilter, setPandalFilter] = useState("all");

  // Real turn-by-turn navigation state
  const [navOrigin, setNavOrigin] = useState({ lat: 13.9308, lon: 75.5688, label: "Gandhi Bazaar Main Road" });
  const [navDest, setNavDest] = useState({ lat: 13.9234, lon: 75.5818, label: "Tunga River — Kote Immersion Ghat" });
  const [navRoutes, setNavRoutes] = useState([]);
  const [activeNavIdx, setActiveNavIdx] = useState(0);
  const [userLocation, setUserLocation] = useState(null);
  const [followUser, setFollowUser] = useState(false);

  const loadDashboardData = useCallback(() => {
    Promise.all([
      apiFetch("/platform/pandals").catch(() => ({ pandals: [] })),
      apiFetch("/platform/immersion-points").catch(() => ({ immersion_points: [] })),
      apiFetch("/platform/processions").catch(() => ({ processions: [] })),
      apiFetch("/operations/forces").catch(() => ({ forces: [] })),
      apiFetch("/incidents").catch(() => ({ incidents: [] })),
      apiFetch("/platform/road-restrictions?active_only=true").catch(() => ({ restrictions: [] })),
      apiFetch("/platform/red-zones").catch(() => ({ zones: [] })),
      apiFetch("/platform/public-records").catch(() => ({ records: [] })),
      apiFetch("/gis/traffic-config").catch(() => ({ live_flow_enabled: false, tile_url_template: null })),
      apiFetch("/platform/pandals/overlaps?radius_m=100").catch(() => ({ overlaps: [] })),
    ]).then(([pd, ip, pr, fr, inc, rst, rz, pub, tcfg, ov]) => {
      setPandals(pd.pandals || []);
      setImmersionPoints(ip.immersion_points || []);
      setProcessions(pr.processions || []);
      setForces(fr.forces || []);
      setIncidents(inc.incidents || []);
      setRestrictions(rst.restrictions || []);
      setRedZones(rz.zones || []);
      setPublicRecords(pub.records || []);
      setTrafficCfg(tcfg || { live_flow_enabled: false, tile_url_template: null });
      setOverlaps(ov.overlaps || []);
    });
  }, []);

  useEffect(() => {
    loadDashboardData();
    const timer = setInterval(loadDashboardData, 15000);
    return () => clearInterval(timer);
  }, [loadDashboardData, liveVersion]);

  useEffect(() => {
    if (!followUser || !navigator.geolocation) return undefined;
    const wid = navigator.geolocation.watchPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracy_m: pos.coords.accuracy,
        });
      },
      () => setFollowUser(false),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 },
    );
    return () => navigator.geolocation.clearWatch(wid);
  }, [followUser]);

  const features = useMemo(() => {
    const list = [];
    if (layers.pandals) {
      pandals.forEach((p) => {
        const cat =
          p.application_status === "approved"
            ? "pandal_approved"
            : p.application_status === "rejected"
              ? "pandal_rejected"
              : "pandal_pending";
        list.push({
          type: "Feature",
          id: p.id,
          geometry: { type: "Point", coordinates: [p.location.lon, p.location.lat] },
          properties: {
            category: cat,
            official_number: p.official_number,
            name: p.name,
            sensitivity: p.category,
            status: prettyStatus(p.application_status),
          },
        });
      });
    }
    if (layers.immersion) {
      immersionPoints.forEach((ip) => {
        list.push({
          type: "Feature",
          id: ip.id,
          geometry: { type: "Point", coordinates: [ip.lon, ip.lat] },
          properties: {
            category: "immersion_point",
            name: ip.name,
            status:
              ip.verification_status === "verified"
                ? `Verified · Cap ${ip.capacity_per_slot}/slot`
                : `OSM Water (Unverified ghat) · Cap ${ip.capacity_per_slot}/slot`,
          },
        });
      });
    }
    if (layers.forces) {
      forces.forEach((f) => {
        list.push({
          type: "Feature",
          id: f.id,
          geometry: { type: "Point", coordinates: [f.location.lon, f.location.lat] },
          properties: { category: "police_force", name: f.unit_name, force_type: f.type, status: f.status },
        });
      });
    }
    if (layers.incidents) {
      incidents.forEach((inc) => {
        list.push({
          type: "Feature",
          id: inc.id,
          geometry: { type: "Point", coordinates: [inc.location.lon, inc.location.lat] },
          properties: { category: "incident", name: inc.description, official_number: inc.official_number, severity: inc.severity },
        });
      });
    }
    if (layers.traffic) {
      restrictions.forEach((rst) => {
        list.push({
          type: "Feature",
          id: rst.id,
          geometry: { type: "Point", coordinates: [rst.lon, rst.lat] },
          properties: {
            category: "road_restriction",
            name: rst.title,
            severity: rst.severity,
            status: prettyStatus(rst.restriction_type),
          },
        });
      });
    }
    if (layers.routes) {
      processions.forEach((p) => {
        if (p.live_lat != null && p.live_lon != null) {
          list.push({
            type: "Feature",
            id: `live-proc-${p.id}`,
            geometry: { type: "Point", coordinates: [p.live_lon, p.live_lat] },
            properties: {
              category: p.off_route_flag ? "incident" : "live_procession",
              official_number: p.official_number,
              name: `${p.pandal_name} (LIVE GPS${p.off_route_flag ? " · OFF ROUTE" : ""})`,
              status: p.last_off_route_m != null ? `${Math.round(p.last_off_route_m)} m from route` : "Live",
            },
          });
        }
      });
    }
    if (layers.osm) {
      liveOsmFeatures.slice(0, 250).forEach((f) => list.push(f));
    }
    return list;
  }, [layers, pandals, immersionPoints, forces, incidents, restrictions, liveOsmFeatures]);

  const mapRoutes = useMemo(() => {
    const list = [];
    if (layers.routes) {
      processions
        .filter((p) => p.route_geometry)
        .forEach((p) => {
          list.push({
            id: p.id,
            geometry: p.route_geometry,
            color: p.approval_status === "approved" ? "#15803d" : "#64748b",
            dashed: p.approval_status !== "approved",
            weight: 3.5,
            opacity: 0.65,
          });
        });
    }
    if (layers.refCorridors) {
      publicRecords
        .filter((r) => r.record_type === "corridor" && r.geometry)
        .forEach((r) => {
          list.push({
            id: r.id,
            geometry: r.geometry,
            color: r.details?.color || "#4f46e5",
            dashed: true,
            weight: r.festival_year === 2025 ? 4.5 : 3.5,
            opacity: r.festival_year === 2025 ? 0.85 : 0.65,
          });
        });
    }
    navRoutes.forEach((nr, idx) => {
      if (idx !== activeNavIdx) {
        list.push({
          id: nr.id,
          geometry: nr.geometry,
          color: "#64748b",
          weight: 4,
          opacity: 0.72,
        });
      }
    });
    return list;
  }, [layers.routes, layers.refCorridors, processions, publicRecords, navRoutes, activeNavIdx]);

  const k = analytics?.kpis || {};
  const totalApps = Math.max(1, (k.approved_applications ?? 0) + (k.pending_applications ?? 0) + (k.modification_requested ?? 0) + (k.rejected_applications ?? 0));

  return (
    <div>
      <PageHead
        eyebrow={isStaff ? "Police Command Center · Admin & Officers" : "Public Festival Portal"}
        title={
          isStaff
            ? (language === "kn" ? "ಕೇಂದ್ರೀಕೃತ GIS ನಿಯಂತ್ರಣ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್" : "Police Command GIS Dashboard")
            : (language === "kn" ? "ಸಾರ್ವಜನಿಕ ಉತ್ಸವ ನಕ್ಷೆ" : "Public Ganapathi Festival Map")
        }
        desc={
          isStaff
            ? "District-wide monitoring of pandals, approvals, road closures, hotspots, forces, incidents, and live turn-by-turn navigation."
            : "Explore approved Ganapathi pandals, immersion water bodies, and live turn-by-turn directions across Shivamogga District."
        }
        actions={
          isStaff ? (
            <>
              <button className="btn btn-primary btn-sm" onClick={() => onNavigate("permissions")}>
                <Icon name="checkCircle" size={14} /> Review Permissions
              </button>
              <button className="btn btn-amber btn-sm" onClick={() => onNavigate("incidents")}>
                <Icon name="alertTriangle" size={14} /> Incidents &amp; Forces
              </button>
            </>
          ) : (
            <>
              <button className="btn btn-primary btn-sm" onClick={() => onNavigate("public-register")}>
                <Icon name="userPlus" size={14} /> Organiser Registration
              </button>
              <button className="btn btn-amber btn-sm" onClick={() => onNavigate("grievances")}>
                <Icon name="megaphone" size={14} /> Report Grievance
              </button>
            </>
          )
        }
      />

      {isStaff && (
        <div className="kpi-grid">
          <div className="kpi-card blue">
            <div className="kpi-top"><span className="kpi-label">Total Pandals</span><span className="kpi-icon"><Icon name="mapPin" size={15} /></span></div>
            <div className="kpi-value">{k.total_pandals ?? "—"}</div>
          </div>
          <div className="kpi-card green">
            <div className="kpi-top"><span className="kpi-label">Approved NOCs</span><span className="kpi-icon"><Icon name="checkCircle" size={15} /></span></div>
            <div className="kpi-value">{k.approved_applications ?? "—"}</div>
          </div>
          <div className="kpi-card amber">
            <div className="kpi-top"><span className="kpi-label">Pending Review</span><span className="kpi-icon"><Icon name="clipboard" size={15} /></span></div>
            <div className="kpi-value">{k.pending_applications ?? "—"}</div>
          </div>
          <div className="kpi-card purple">
            <div className="kpi-top"><span className="kpi-label">GPS Verified</span><span className="kpi-icon"><Icon name="crosshair" size={15} /></span></div>
            <div className="kpi-value">{k.verified_locations ?? "—"}</div>
          </div>
          <div className="kpi-card red">
            <div className="kpi-top"><span className="kpi-label">Open Incidents</span><span className="kpi-icon"><Icon name="alertTriangle" size={15} /></span></div>
            <div className="kpi-value">{k.open_incidents ?? "—"}</div>
          </div>
          <div className="kpi-card amber">
            <div className="kpi-top"><span className="kpi-label">Open Grievances</span><span className="kpi-icon"><Icon name="megaphone" size={15} /></span></div>
            <div className="kpi-value">{(k.total_grievances ?? 0) - (k.resolved_grievances ?? 0)}</div>
          </div>
        </div>
      )}

      {isStaff && (
        <div className="card" style={{ padding: "12px 16px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <strong style={{ fontSize: 13 }}>Permission Lifecycle Breakdown</strong>
            <span className="muted tabular">{k.total_pandals ?? 0} total applications</span>
          </div>
          <div className="segmented-bar" aria-label="Application status breakdown">
            <div className="seg-green" style={{ width: `${((k.approved_applications ?? 0) / totalApps) * 100}%` }} />
            <div className="seg-amber" style={{ width: `${((k.pending_applications ?? 0) / totalApps) * 100}%` }} />
            <div className="seg-purple" style={{ width: `${((k.modification_requested ?? 0) / totalApps) * 100}%` }} />
            <div className="seg-red" style={{ width: `${((k.rejected_applications ?? 0) / totalApps) * 100}%` }} />
          </div>
          <div className="legend-inline tabular">
            <span><i className="swatch seg-green" /> Approved ({k.approved_applications ?? 0})</span>
            <span><i className="swatch seg-amber" /> Pending ({k.pending_applications ?? 0})</span>
            <span><i className="swatch seg-purple" /> Modification ({k.modification_requested ?? 0})</span>
            <span><i className="swatch seg-red" /> Rejected ({k.rejected_applications ?? 0})</span>
          </div>
        </div>
      )}

      {isStaff && processions.some((p) => p.last_seen_at) && (
        <div className="card" style={{ padding: "12px 16px", borderLeft: "4px solid #7c3aed" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
            <strong style={{ fontSize: 13 }}>
              <Icon name="crosshair" size={14} /> Live Tracked Processions ({processions.filter((p) => p.last_seen_at).length})
            </strong>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("all-mandals")}>
              Open All Mandals (Live Map &amp; Photos)
            </button>
          </div>
          <div style={{ display: "grid", gap: 6 }}>
            {processions
              .filter((p) => p.last_seen_at)
              .map((p) => {
                const outside =
                  p.live_lat != null &&
                  (p.live_lat < 13.45 || p.live_lat > 14.66 || p.live_lon < 74.62 || p.live_lon > 75.88);
                return (
                  <div
                    key={p.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 8,
                      padding: "6px 10px",
                      borderRadius: 7,
                      border: `1px solid ${p.off_route_flag ? "#fecaca" : "#e2e8f0"}`,
                      background: p.off_route_flag ? "#fef2f2" : "#f8fafc",
                      fontSize: 12.5,
                    }}
                  >
                    <div>
                      <span className="mono" style={{ fontWeight: 800, marginRight: 6 }}>{p.official_number}</span>
                      <strong>{p.pandal_name}</strong>{" "}
                      <span className={`pill ${p.off_route_flag ? "pill-red" : "pill-green"}`} style={{ fontSize: 10.5, marginLeft: 4 }}>
                        {p.off_route_flag ? `OFF ROUTE (${Math.round(p.last_off_route_m || 0)} m)` : "ON ROUTE"}
                      </span>
                      <div className="muted mono" style={{ fontSize: 11 }}>
                        GPS: {p.live_lat?.toFixed(5)}, {p.live_lon?.toFixed(5)} · {p.track_count} track pts
                        {outside ? " · Outside Shivamogga District bounds — open All Mandals to unlock map" : ""}
                      </div>
                    </div>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate("all-mandals")}>
                      Track Live
                    </button>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {isStaff && overlaps.length > 0 && (
        <Banner
          kind="warn"
          icon="alertTriangle"
          action={<button className="btn btn-sm btn-outline" onClick={() => onNavigate("permissions")}>Review</button>}
        >
          <strong>Overlap / Density Alert:</strong> {overlaps.length} pandal pair(s) within 100 m ({overlaps[0].pandal_a.official_number} and {overlaps[0].pandal_b.official_number}: {overlaps[0].distance_m} m).
        </Banner>
      )}

      <div className="card" style={{ padding: "14px" }}>
        <div className="station-chip-bar" role="group" aria-label="Quick fly to police station">
          <span className="muted" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontWeight: 600 }}>
            <Icon name="compass" size={14} /> Jump:
          </span>
          <button
            type="button"
            className={`station-chip${!focusTarget?.label ? " active" : ""}`}
            onClick={() => onFocusMap?.({ lat: SHIVAMOGGA_CENTER.lat, lon: SHIVAMOGGA_CENTER.lon, zoom: 13, label: "" })}
          >
            City Overview
          </button>
          {stations.map((st) => (
            <button
              key={st.code}
              type="button"
              className={`station-chip${focusTarget?.label?.startsWith(st.code) ? " active" : ""}`}
              onClick={() =>
                onFocusMap?.({
                  lat: st.lat,
                  lon: st.lon,
                  zoom: 15,
                  label: `${st.code} · ${st.name}`,
                })
              }
            >
              {st.code}
            </button>
          ))}
        </div>

        <div className="layer-pill-bar" role="group" aria-label="Toggle map layers">
          {[
            ["pandals", "Pandals", pandals.length, "green", true],
            ["redZones", "Red Zones", redZones.length, "red", true],
            ["traffic", trafficCfg.live_flow_enabled ? "Live Traffic" : "Road Closures", restrictions.length, "red", true],
            ["hotspots", "Hotspots", overlaps.length, "amber", isStaff],
            ["routes", "Routes", processions.length, "blue", true],
            ["refCorridors", "Ref Corridors", publicRecords.filter((r) => r.record_type === "corridor" && r.geometry).length, "blue", true],
            ["immersion", "Immersion", immersionPoints.length, "blue", true],
            ["incidents", "Incidents", incidents.length, "red", isStaff],
            ["forces", "Forces", forces.length, "slate", isStaff],
            ["osm", "OSM Places", liveOsmFeatures.length, "slate", true],
          ].filter(([, , , , show]) => show).map(([key, label, count, tone]) => {
            const on = layers[key];
            return (
              <button
                key={key}
                type="button"
                className={`layer-pill${on ? ` active tone-${tone}` : ""}`}
                aria-pressed={on}
                onClick={() => setLayers((l) => ({ ...l, [key]: !l[key] }))}
              >
                <span className="layer-pill-dot" aria-hidden="true" />
                <span>{label}</span>
                <span className="layer-pill-count tabular">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="map-split">
          <div className="map-split-canvas">
            <MapPanel
              features={features}
              route={navRoutes[activeNavIdx] || null}
              routes={mapRoutes}
              restrictionCircles={layers.traffic ? restrictions : []}
              redZoneCircles={layers.redZones ? redZones : []}
              hotspotCircles={
                layers.hotspots
                  ? overlaps
                      .map((ov) => {
                        const pa = pandals.find((p) => p.id === ov.pandal_a?.id);
                        return pa
                          ? { id: ov.pandal_a.id, lat: pa.location.lat, lon: pa.location.lon, radius_m: 120 }
                          : null;
                      })
                      .filter(Boolean)
                  : []
              }
              trafficTileUrl={layers.traffic && trafficCfg.live_flow_enabled ? trafficCfg.tile_url_template : null}
              start={navRoutes.length > 0 ? navOrigin : null}
              end={navRoutes.length > 0 ? navDest : null}
              focusTarget={focusTarget}
              userLocation={userLocation}
              followUser={followUser}
              language={language}
            />
          </div>

          <aside className="map-navigator" aria-label="Map navigation and explorer">
            <div className="map-nav-tabs" style={{ gridTemplateColumns: `repeat(${isStaff ? 4 : 3}, 1fr)` }} role="tablist">
              {[
                ["directions", "Go", true],
                ["pandals", "Pandals", true],
                ["routes", "Routes", true],
                ["incidents", "Alerts", isStaff],
              ].filter(([, , show]) => show).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={navTab === id}
                  className={`map-nav-tab${navTab === id ? " active" : ""}`}
                  onClick={() => setNavTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            {navTab === "directions" && (
              <TurnByTurnPanel
                pandals={pandals}
                immersionPoints={immersionPoints}
                origin={navOrigin}
                destination={navDest}
                onOriginChange={setNavOrigin}
                onDestinationChange={setNavDest}
                routeOptions={navRoutes}
                activeRouteIdx={activeNavIdx}
                onRoutesLoaded={(opts) => {
                  setNavRoutes(opts);
                  setActiveNavIdx(0);
                }}
                onSelectRouteIdx={setActiveNavIdx}
                onFocusStep={(stepTarget) => onFocusMap?.(stepTarget)}
                followUser={followUser}
                onToggleFollowUser={() => setFollowUser((f) => !f)}
                language={language}
              />
            )}

            {navTab === "pandals" && (
              <>
                <div className="map-nav-filters">
                  {["all", "approved", "pending", "rejected"].map((st) => (
                    <button
                      key={st}
                      type="button"
                      className={`station-chip${pandalFilter === st ? " active" : ""}`}
                      style={{ height: 24, fontSize: 11, padding: "0 8px" }}
                      onClick={() => setPandalFilter(st)}
                    >
                      {prettyStatus(st)}
                    </button>
                  ))}
                </div>
                <div className="map-nav-list">
                  {pandals
                    .filter((p) => pandalFilter === "all" || p.application_status === pandalFilter)
                    .map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={`map-nav-item${focusTarget?.label?.startsWith(p.official_number) ? " active" : ""}`}
                        onClick={() => {
                          setLayers((l) => ({ ...l, pandals: true }));
                          onFocusMap?.({
                            lat: p.location.lat,
                            lon: p.location.lon,
                            zoom: 16,
                            label: `${p.official_number} · ${p.name}`,
                          });
                        }}
                      >
                        <div className="map-nav-item-top">
                          <span className="mono">{p.official_number}</span>
                          <span className={statusClass(p.application_status)}>{prettyStatus(p.application_status)}</span>
                        </div>
                        <div className="map-nav-item-title">{p.name}</div>
                        <div className="muted">Station {p.station_code} · Cat {p.category}</div>
                      </button>
                    ))}
                </div>
              </>
            )}

            {navTab === "routes" && (
              <div className="map-nav-list">
                {processions.length === 0 ? (
                  <div className="muted" style={{ padding: 12 }}>No routes submitted yet.</div>
                ) : (
                  processions.map((pr) => (
                    <button
                      key={pr.id}
                      type="button"
                      className="map-nav-item"
                      onClick={() => {
                        setLayers((l) => ({ ...l, routes: true }));
                        const first = pr.route_geometry?.coordinates?.[0];
                        if (first) {
                          onFocusMap?.({
                            lat: first[1],
                            lon: first[0],
                            zoom: 15,
                            label: `${pr.official_number} · Route`,
                          });
                        }
                      }}
                    >
                      <div className="map-nav-item-top">
                        <span className="mono">{pr.official_number}</span>
                        <span className={statusClass(pr.approval_status)}>{prettyStatus(pr.approval_status)}</span>
                      </div>
                      <div className="map-nav-item-title">{pr.start_name} → {pr.end_name}</div>
                      <div className="muted tabular">{pr.distance_m ? `${Math.round(pr.distance_m)} m` : "—"} · {pr.estimated_duration_min ? `~${pr.estimated_duration_min} min` : ""}</div>
                    </button>
                  ))
                )}
              </div>
            )}

            {navTab === "incidents" && (
              <div className="map-nav-list">
                {incidents.length === 0 ? (
                  <div className="muted" style={{ padding: 12 }}>No open incidents.</div>
                ) : (
                  incidents.map((inc) => (
                    <button
                      key={inc.id}
                      type="button"
                      className="map-nav-item"
                      onClick={() => {
                        setLayers((l) => ({ ...l, incidents: true }));
                        onFocusMap?.({
                          lat: inc.location.lat,
                          lon: inc.location.lon,
                          zoom: 16,
                          label: `${inc.official_number || "INC"} · ${prettyStatus(inc.incident_type)}`,
                        });
                      }}
                    >
                      <div className="map-nav-item-top">
                        <span className="mono">{inc.official_number || "GENERAL"}</span>
                        <span className={statusClass(inc.severity)}>{prettyStatus(inc.severity)}</span>
                      </div>
                      <div className="map-nav-item-title">{prettyStatus(inc.incident_type)}</div>
                      <div className="muted">{inc.description}</div>
                    </button>
                  ))
                )}
              </div>
            )}
          </aside>
        </div>
      </div>

      {isStaff && (
        <div className="grid-2">
          <div className="card">
            <h3><Icon name="chart" size={16} /> Active Pandals by Station</h3>
            <div className="bar-list">
              {(analytics?.by_station || []).map((st) => {
                const stMeta = stations.find((s) => s.code === st.code);
                return (
                  <button
                    key={st.code}
                    type="button"
                    className="bar-row"
                    style={{ border: 0, background: "transparent", padding: "2px 0", cursor: stMeta ? "pointer" : "default", textAlign: "left" }}
                    onClick={() =>
                      stMeta &&
                      onFocusMap?.({
                        lat: stMeta.lat,
                        lon: stMeta.lon,
                        zoom: 15,
                        label: `${stMeta.code} · ${stMeta.name}`,
                      })
                    }
                  >
                    <span><strong className="mono">{st.code}</strong></span>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${Math.min(100, (st.pandals / Math.max(1, k.total_pandals || 1)) * 100)}%` }} />
                    </div>
                    <span className="muted tabular">{st.pandals}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="card">
            <h3><Icon name="bell" size={16} /> Recent Live Alerts</h3>
            {alerts.length === 0 ? (
              <div className="empty-state">No recent alerts.</div>
            ) : (
              <div style={{ display: "grid", gap: 8 }}>
                {alerts.slice(0, 4).map((a) => (
                  <div key={a.id} className="record-card" style={{ padding: "8px 10px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                      <strong style={{ fontSize: 12.5 }}>{a.title}</strong>
                      <span className={statusClass(a.severity)}>{prettyStatus(a.severity)}</span>
                    </div>
                    <div className="muted">{a.message}</div>
                  </div>
                ))}
                <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate("alerts")}>
                  View All Alerts
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================
   Screen 6: Pandal Location Verification
   ============================================================ */
export function LocationVerificationView({ user, liveVersion = 0, onNavigate, onRefreshAll, language }) {
  const [pandals, setPandals] = useState([]);
  const [selected, setSelected] = useState(null);
  const [fieldLat, setFieldLat] = useState("");
  const [fieldLon, setFieldLon] = useState("");
  const [vStatus, setVStatus] = useState("verified");
  const [notes, setNotes] = useState("");
  const [photo, setPhoto] = useState(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const isStaff = user && ["admin", "officer"].includes(user.role);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch("/platform/pandals");
      setPandals(data.pandals || []);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, user, liveVersion]);

  async function submitVerify(e) {
    e.preventDefault();
    if (!selected) return;
    setError("");
    setMsg("");
    try {
      const fd = new FormData();
      fd.append("verification_status", vStatus);
      fd.append("field_lat", fieldLat);
      fd.append("field_lon", fieldLon);
      fd.append("notes", notes);
      if (photo) fd.append("photo", photo);
      const res = await apiFetch(`/platform/pandals/${selected.id}/verify`, { method: "POST", body: fd });
      setMsg(`${res.official_number} marked ${prettyStatus(res.verification_status)}. PostGIS drift: ${res.gps_drift_m} m.`);
      setSelected(null);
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
        eyebrow="Screen 6 · Module 2"
        title={language === "kn" ? "ಪಂಡಾಲ್ ಸ್ಥಳ ಪರಿಶೀಲನೆ" : "Pandal Location Verification"}
        desc="Compare submitted organiser coordinates against authorised officer field GPS measurements and geotagged photos."
      />
      {!isStaff && (
        <div className="banner banner-warn">
          <span>Officer or Admin sign-in is required to record field location verifications.</span>
          <button className="btn btn-primary btn-sm" onClick={() => onNavigate("login")}>Sign In</button>
        </div>
      )}
      {msg && <div className="banner banner-success">{msg}</div>}
      {error && <div className="banner banner-error">{error}</div>}

      <div className="grid-2">
        <div className="card">
          <h3>Submitted Pandal Coordinates</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>ID</th><th>Pandal</th><th>Drift</th><th>Status</th><th /></tr>
              </thead>
              <tbody>
                {pandals.map((p) => (
                  <tr key={p.id}>
                    <td className="mono">{p.official_number}</td>
                    <td>{p.name}<div className="muted">{p.location.lat.toFixed(5)}, {p.location.lon.toFixed(5)}</div></td>
                    <td>{p.gps_drift_m != null ? `${p.gps_drift_m} m` : "—"}</td>
                    <td><span className={statusClass(p.verification_status)}>{prettyStatus(p.verification_status)}</span></td>
                    <td>
                      <div className="btn-row">
                        {p.has_verification_photo && isStaff && (
                          <a
                            href={`/api/platform/pandals/${p.id}/verification-photo`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-sm btn-outline"
                            style={{ textDecoration: "none" }}
                          >
                            Photo
                          </a>
                        )}
                        {isStaff && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={() => {
                              setSelected(p);
                              setFieldLat(String(p.verified_lat ?? p.location.lat));
                              setFieldLon(String(p.verified_lon ?? p.location.lon));
                              setNotes(p.verification_notes || "");
                            }}
                          >
                            Verify
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <h3>Field Inspection Form</h3>
          {!selected ? (
            <div className="empty-state">Select a pandal from the list to verify its on-site GPS coordinates.</div>
          ) : (
            <form onSubmit={submitVerify} style={{ display: "grid", gap: "0.7rem" }}>
              <div><strong>{selected.official_number}</strong> — {selected.name}</div>
              <div className="muted">Submitted pin: {selected.location.lat.toFixed(6)}, {selected.location.lon.toFixed(6)}</div>
              <div className="form-grid" style={{ marginBottom: 0 }}>
                <label className="field">
                  Field GPS Latitude
                  <input type="number" step="any" required value={fieldLat} onChange={(e) => setFieldLat(e.target.value)} />
                </label>
                <label className="field">
                  Field GPS Longitude
                  <input type="number" step="any" required value={fieldLon} onChange={(e) => setFieldLon(e.target.value)} />
                </label>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={async () => {
                  try {
                    const pos = await readCurrentGps();
                    setFieldLat(String(pos.lat));
                    setFieldLon(String(pos.lon));
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              >
                Capture Officer Device GPS
              </button>
              <label className="field">
                Verification Outcome
                <select value={vStatus} onChange={(e) => setVStatus(e.target.value)}>
                  <option value="verified">Verified — Matches Approved Site</option>
                  <option value="flagged">Flagged — Discrepancy / Obstruction</option>
                </select>
              </label>
              <label className="field">
                Field Photo (optional)
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] || null)} />
              </label>
              <label className="field">
                Officer Notes
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Sightlines, road clearance, proximity notes…" />
              </label>
              <button type="submit" className="btn btn-primary">Save Verification</button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
