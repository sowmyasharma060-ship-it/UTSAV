import { useCallback, useEffect, useState } from "react";
import { apiFetch, prettyStatus } from "../lib/api.js";
import { Icon } from "./Icons.jsx";

const DB_NAME = "utsav_offline_db";
const DB_VERSION = 1;
const STORE_META = "meta";
const STORE_QUEUE = "inspections_queue";

function openOfflineDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META);
      if (!db.objectStoreNames.contains(STORE_QUEUE)) db.createObjectStore(STORE_QUEUE, { keyPath: "local_id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(store, key) {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const r = tx.objectStore(store).get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function idbPut(store, value, key) {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    const r = key !== undefined ? tx.objectStore(store).put(value, key) : tx.objectStore(store).put(value);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function idbGetAll(store) {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const r = tx.objectStore(store).getAll();
    r.onsuccess = () => resolve(r.result || []);
    r.onerror = () => reject(r.error);
  });
}

async function idbDelete(store, key) {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    const r = tx.objectStore(store).delete(key);
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
  });
}

function b64ToBytes(b64) {
  const bin = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Innovation #5 (Brief C & E):
 * True Offline-Verifiable Ed25519 QR Verifier + IndexedDB Offline Inspection Sync Queue.
 */
export function OfflineFieldView({ user, onNavigate }) {
  const isStaff = Boolean(user && ["admin", "officer"].includes(user.role));
  const [cacheMeta, setCacheMeta] = useState(null);
  const [tokenInput, setTokenInput] = useState("");
  const [verifyResult, setVerifyResult] = useState(null);
  const [pandals, setPandals] = useState([]);
  const [queue, setQueue] = useState([]);
  const [inspForm, setInspForm] = useState({
    pandal_id: "",
    electrical_status: "pass",
    fire_status: "pass",
    structural_status: "pass",
    crowd_status: "pass",
    observations: "",
  });
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const refreshLocal = useCallback(async () => {
    try {
      const meta = await idbGet(STORE_META, "ed25519_bundle");
      const items = await idbGetAll(STORE_QUEUE);
      setCacheMeta(meta || null);
      setQueue(items);
    } catch {
      // IndexedDB unavailable in private sandbox
    }
  }, []);

  useEffect(() => {
    refreshLocal();
    apiFetch("/platform/pandals")
      .then((res) => setPandals(res.pandals || []))
      .catch(() => {});
  }, [refreshLocal]);

  async function syncKeyBundle() {
    setError("");
    setMsg("");
    try {
      const bundle = await apiFetch("/platform/certificates/public-key");
      await idbPut(STORE_META, bundle, "ed25519_bundle");
      setCacheMeta(bundle);
      setMsg(`Synced Ed25519 public key & ${bundle.revoked_certificate_ids.length} revoked ID(s) to offline storage.`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function verifyOffline(e) {
    e.preventDefault();
    setVerifyResult(null);
    setError("");
    const trimmed = tokenInput.trim();
    const parts = trimmed.split(".");
    if (parts.length !== 3 || parts[0] !== "UTS1") {
      setVerifyResult({ valid: false, mode: "format", reason: "Expected Ed25519 token starting with UTS1.<payload>.<sig>" });
      return;
    }

    // Attempt 100% offline verification using Web Crypto Ed25519
    if (cacheMeta?.public_key_b64 && window.crypto?.subtle) {
      try {
        const pubBytes = b64ToBytes(cacheMeta.public_key_b64);
        const sigBytes = b64ToBytes(parts[2]);
        const msgBytes = b64ToBytes(parts[1]);
        const key = await window.crypto.subtle.importKey("raw", pubBytes, { name: "Ed25519" }, false, ["verify"]);
        const ok = await window.crypto.subtle.verify({ name: "Ed25519" }, key, sigBytes, msgBytes);
        if (!ok) {
          setVerifyResult({ valid: false, mode: "offline_webcrypto", reason: "Ed25519 signature invalid — token tampered or forged." });
          return;
        }
        const payload = JSON.parse(new TextDecoder().decode(msgBytes));
        const isRevoked = (cacheMeta.revoked_certificate_ids || []).includes(payload.certificate_id);
        setVerifyResult({
          valid: !isRevoked,
          mode: "offline_webcrypto",
          reason: isRevoked
            ? "REVOKED certificate (found in synced local revocation list)."
            : "VALID offline Ed25519 signature (verified with zero network).",
          payload,
          last_synced_at: cacheMeta.last_synced_at,
        });
        return;
      } catch {
        // Fall through to server verification if browser WebCrypto lacks Ed25519
      }
    }

    // Fallback: verify via server endpoint
    try {
      const res = await apiFetch("/platform/certificates/verify-ed25519", {
        method: "POST",
        body: JSON.stringify({ token: trimmed }),
      });
      setVerifyResult({ ...res, mode: "server_ed25519" });
    } catch (err) {
      setError(err.message);
    }
  }

  async function queueInspectionOffline(e) {
    e.preventDefault();
    if (!inspForm.pandal_id) {
      setError("Select a pandal first.");
      return;
    }
    const item = {
      ...inspForm,
      local_id: `offline-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      queued_at: new Date().toISOString(),
    };
    await idbPut(STORE_QUEUE, item);
    setInspForm((f) => ({ ...f, observations: "" }));
    setMsg("Saved inspection locally to IndexedDB. Click Sync Now when online.");
    await refreshLocal();
  }

  async function syncQueueNow() {
    setError("");
    setMsg("");
    let synced = 0;
    for (const item of queue) {
      try {
        const fd = new FormData();
        fd.append("pandal_id", item.pandal_id);
        fd.append("electrical_status", item.electrical_status);
        fd.append("fire_status", item.fire_status);
        fd.append("structural_status", item.structural_status);
        fd.append("crowd_status", item.crowd_status);
        fd.append("observations", `[Offline queued ${item.queued_at}] ${item.observations || ""}`);
        await apiFetch("/platform/inspections", { method: "POST", body: fd });
        await idbDelete(STORE_QUEUE, item.local_id);
        synced += 1;
      } catch (err) {
        setError(`Failed syncing ${item.local_id}: ${err.message}`);
        break;
      }
    }
    await refreshLocal();
    if (synced > 0) setMsg(`Synced ${synced} queued inspection(s) to server.`);
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <p className="page-eyebrow">Zero-Network Field Mode · Ed25519 &amp; IndexedDB</p>
          <h2 className="page-title">Offline QR Verifier &amp; Inspection Sync</h2>
          <p className="page-desc">
            Cache the police Ed25519 public key and revocation list before entering dense crowds. Verify permits with zero internet and queue field inspections locally until signal returns.
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={syncKeyBundle}>
          <Icon name="refresh" size={14} /> Sync Key &amp; Revocation List
        </button>
      </div>

      {msg && <div className="banner banner-success">{msg}</div>}
      {error && <div className="banner banner-error">{error}</div>}

      <div className="grid-2">
        <div className="card">
          <h3><Icon name="qr" size={16} /> Offline Ed25519 Permit Verifier</h3>
          <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
            {cacheMeta ? (
              <>
                Public key cached · Revoked IDs: <strong>{cacheMeta.revoked_certificate_ids.length}</strong> · Last synced:{" "}
                <span className="mono">{cacheMeta.last_synced_at}</span>
              </>
            ) : (
              "Not cached yet — click Sync Key & Revocation List while online."
            )}
          </div>
          <form onSubmit={verifyOffline} style={{ display: "grid", gap: 8 }}>
            <textarea
              rows={3}
              required
              placeholder="Paste Ed25519 offline token (UTS1.<payload>.<signature>)"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
            />
            <button type="submit" className="btn btn-amber">Verify Offline Signature</button>
          </form>
          {verifyResult && (
            <div className={`banner ${verifyResult.valid ? "banner-success" : "banner-error"}`} style={{ marginTop: 10, display: "grid", gap: 4 }}>
              <div>
                <strong>{verifyResult.valid ? "VALID PERMIT" : "INVALID / REVOKED"}</strong>{" "}
                <span className="pill pill-slate" style={{ marginLeft: 6 }}>{verifyResult.mode}</span>
              </div>
              <div>{verifyResult.reason}</div>
              {verifyResult.payload?.official_number && (
                <div className="mono" style={{ fontSize: 12 }}>
                  {verifyResult.payload.official_number} · {verifyResult.payload.pandal_name} · Class {verifyResult.payload.sensitivity_category}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}><Icon name="shield" size={16} /> Offline Inspection Queue ({queue.length})</h3>
            {isStaff && queue.length > 0 && (
              <button type="button" className="btn btn-success btn-sm" onClick={syncQueueNow}>
                Sync Now ({queue.length})
              </button>
            )}
          </div>
          {!isStaff ? (
            <div className="muted">Officer/Admin sign-in required to queue &amp; sync safety inspections. <button type="button" className="btn btn-sm btn-primary" onClick={() => onNavigate("login")}>Sign In</button></div>
          ) : (
            <form onSubmit={queueInspectionOffline} style={{ display: "grid", gap: 8 }}>
              <label className="field">
                Pandal
                <select required value={inspForm.pandal_id} onChange={(e) => setInspForm({ ...inspForm, pandal_id: e.target.value })}>
                  <option value="">Select pandal…</option>
                  {pandals.map((p) => (
                    <option key={p.id} value={p.id}>{p.official_number} — {p.name}</option>
                  ))}
                </select>
              </label>
              <div className="form-grid" style={{ marginBottom: 0 }}>
                {["electrical_status", "fire_status", "structural_status", "crowd_status"].map((k) => (
                  <label key={k} className="field">
                    {prettyStatus(k.replace("_status", ""))}
                    <select value={inspForm[k]} onChange={(e) => setInspForm({ ...inspForm, [k]: e.target.value })}>
                      <option value="pass">Pass</option>
                      <option value="warn">Warn</option>
                      <option value="fail">Fail</option>
                    </select>
                  </label>
                ))}
              </div>
              <label className="field">
                Field Notes
                <input value={inspForm.observations} onChange={(e) => setInspForm({ ...inspForm, observations: e.target.value })} placeholder="Saved in IndexedDB if offline" />
              </label>
              <button type="submit" className="btn btn-outline">Save Inspection to Local Queue</button>
            </form>
          )}
          {queue.length > 0 && (
            <div style={{ marginTop: 10, display: "grid", gap: 6 }}>
              {queue.map((q) => (
                <div key={q.local_id} className="record-card" style={{ padding: "6px 10px", fontSize: 12 }}>
                  <strong>{q.pandal_id.slice(0, 8)}</strong> · {q.electrical_status}/{q.fire_status}/{q.structural_status}/{q.crowd_status}
                  <div className="muted">Queued: {q.queued_at}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
