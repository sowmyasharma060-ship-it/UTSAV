import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/api.js";

const COPY = {
  en: {
    title: "Organizer live-tracking links",
    intro:
      "Create a short-lived private link for an organizer. They need no app or account; location is shared only after they consent, grant browser permission, and start.",
    adminKey: "Tracking administrator key",
    connect: "Connect",
    eventName: "Procession or pandal name",
    expiration: "Link lifetime",
    hours: "hours",
    create: "Create private tracking link",
    shareTitle: "Private organizer link",
    privateWarning:
      "Anyone with this link can start or stop this event's sharing. Send it privately; the link expires automatically.",
    copyLink: "Copy link",
    whatsApp: "Share with WhatsApp",
    sessionTitle: "Current tracking links",
    refresh: "Refresh",
    noSessions: "No unexpired tracking links.",
    active: "Sharing",
    waiting: "Waiting for organizer",
    completed: "Stopped",
    noRecent: "No recent GPS point (last points expire after 90 seconds).",
    location: (lat, lon, accuracy) =>
      `Current location: ${lat.toFixed(5)}, ${lon.toFixed(5)}; accuracy ${Math.round(accuracy)} m.`,
    lastSeen: (time) => `Received ${time}.`,
    revoke: "Revoke link and delete location",
    revokeConfirm: "Revoke this link and delete its current location?",
    created: "Private tracking link created. Share it directly with the organizer.",
    copied: "Link copied.",
    connected: "Connected to the live tracking list.",
    authError: "Could not connect. Check the tracking administrator key.",
    createError: "Could not create the tracking link.",
    listError: "Could not refresh tracking sessions.",
    revokeError: "Could not revoke the link. Try again.",
    revoked: "Link revoked and current location deleted.",
    stopped: "Sharing stopped by participant.",
    eventRequired: "Enter the event or pandal name.",
    tokenNote:
      "The administrator key is kept only in this page's memory and is never included in the organizer link. Configure TRACKING_ADMIN_TOKEN on the API server.",
    security: "Demo control only; production requires officer accounts and role-based access.",
    statusTitle: "Tracking status",
  },
  kn: {
    title: "ಆಯೋಜಕರ ನೇರ ಸ್ಥಳ ಲಿಂಕ್",
    intro:
      "ಆಯೋಜಕರಿಗಾಗಿ ಸ್ವಲ್ಪಾವಧಿಯ ಖಾಸಗಿ ಲಿಂಕ್ ರಚಿಸಿ. ಆಪ್ ಅಥವಾ ಖಾತೆ ಬೇಡ; ಒಪ್ಪಿಗೆ, ಬ್ರೌಸರ್ ಅನುಮತಿ ಮತ್ತು ಪ್ರಾರಂಭದ ನಂತರ ಮಾತ್ರ ಸ್ಥಳ ಹಂಚಿಕೆ.",
    adminKey: "ಟ್ರ್ಯಾಕಿಂಗ್ ನಿರ್ವಾಹಕ ಕೀ",
    connect: "ಸಂಪರ್ಕಿಸಿ",
    eventName: "ಮೆರವಣಿಗೆ ಅಥವಾ ಪಂಡಾಲ್ ಹೆಸರು",
    expiration: "ಲಿಂಕ್ ಅವಧಿ",
    hours: "ಗಂಟೆ",
    create: "ಖಾಸಗಿ ಟ್ರ್ಯಾಕಿಂಗ್ ಲಿಂಕ್ ರಚಿಸಿ",
    shareTitle: "ಆಯೋಜಕರ ಖಾಸಗಿ ಲಿಂಕ್",
    privateWarning:
      "ಈ ಲಿಂಕ್ ಹೊಂದಿರುವವರು ಹಂಚಿಕೆಯನ್ನು ಪ್ರಾರಂಭಿಸಬಹುದು ಅಥವಾ ನಿಲ್ಲಿಸಬಹುದು. ಖಾಸಗಿಯಾಗಿ ಕಳುಹಿಸಿ; ಲಿಂಕ್ ಸ್ವಯಂ ಅವಧಿ ಮುಗಿಯುತ್ತದೆ.",
    copyLink: "ಲಿಂಕ್ ನಕಲಿಸಿ",
    whatsApp: "WhatsApp ಮೂಲಕ ಹಂಚಿ",
    sessionTitle: "ಪ್ರಸ್ತುತ ಟ್ರ್ಯಾಕಿಂಗ್ ಲಿಂಕ್‌ಗಳು",
    refresh: "ಮರುಲೋಡ್",
    noSessions: "ಅವಧಿ ಮುಗಿಯದ ಟ್ರ್ಯಾಕಿಂಗ್ ಲಿಂಕ್‌ಗಳಿಲ್ಲ.",
    active: "ಸ್ಥಳ ಹಂಚಿಕೆ ನಡೆಯುತ್ತಿದೆ",
    waiting: "ಆಯೋಜಕರಿಗಾಗಿ ಕಾಯುತ್ತಿದೆ",
    completed: "ನಿಲ್ಲಿಸಲಾಗಿದೆ",
    noRecent: "ಇತ್ತೀಚಿನ GPS ಸ್ಥಳವಿಲ್ಲ (ಕೊನೆಯ ಸ್ಥಳ 90 ಸೆಕೆಂಡುಗಳಲ್ಲಿ ಅಳಿಯುತ್ತದೆ).",
    location: (lat, lon, accuracy) =>
      `ಪ್ರಸ್ತುತ ಸ್ಥಳ: ${lat.toFixed(5)}, ${lon.toFixed(5)}; ನಿಖರತೆ ${Math.round(accuracy)} ಮೀ.`,
    lastSeen: (time) => `${time} ಸ್ವೀಕರಿಸಲಾಗಿದೆ.`,
    revoke: "ಲಿಂಕ್ ರದ್ದು ಮಾಡಿ ಸ್ಥಳ ಅಳಿಸಿ",
    revokeConfirm: "ಈ ಲಿಂಕ್ ರದ್ದು ಮಾಡಿ ಪ್ರಸ್ತುತ ಸ್ಥಳ ಅಳಿಸಬೇಕೆ?",
    created: "ಖಾಸಗಿ ಟ್ರ್ಯಾಕಿಂಗ್ ಲಿಂಕ್ ಸಿದ್ಧವಾಗಿದೆ. ಆಯೋಜಕರಿಗೆ ಖಾಸಗಿಯಾಗಿ ಕಳುಹಿಸಿ.",
    copied: "ಲಿಂಕ್ ನಕಲಿಸಲಾಗಿದೆ.",
    connected: "ನೇರ ಟ್ರ್ಯಾಕಿಂಗ್ ಪಟ್ಟಿಗೆ ಸಂಪರ್ಕವಾಗಿದೆ.",
    authError: "ಸಂಪರ್ಕಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ನಿರ್ವಾಹಕ ಕೀ ಪರಿಶೀಲಿಸಿ.",
    createError: "ಟ್ರ್ಯಾಕಿಂಗ್ ಲಿಂಕ್ ರಚಿಸಲಾಗಲಿಲ್ಲ.",
    listError: "ಟ್ರ್ಯಾಕಿಂಗ್ ಪಟ್ಟಿಯನ್ನು ಮರುಲೋಡ್ ಮಾಡಲಾಗಲಿಲ್ಲ.",
    revokeError: "ಲಿಂಕ್ ರದ್ದು ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    revoked: "ಲಿಂಕ್ ರದ್ದು ಮಾಡಿ ಪ್ರಸ್ತುತ ಸ್ಥಳ ಅಳಿಸಲಾಗಿದೆ.",
    stopped: "ಭಾಗವಹಿಸಿದವರು ಹಂಚಿಕೆ ನಿಲ್ಲಿಸಿದ್ದಾರೆ.",
    eventRequired: "ಕಾರ್ಯಕ್ರಮ ಅಥವಾ ಪಂಡಾಲ್ ಹೆಸರು ನಮೂದಿಸಿ.",
    tokenNote:
      "ನಿರ್ವಾಹಕ ಕೀ ಈ ಪುಟದ ಸ್ಮರಣೆಯಲ್ಲಿ ಮಾತ್ರ ಇರುತ್ತದೆ; ಆಯೋಜಕರ ಲಿಂಕ್‌ನಲ್ಲಿ ಇರುವುದಿಲ್ಲ. API ಸರ್ವರ್‌ನಲ್ಲಿ TRACKING_ADMIN_TOKEN ಹೊಂದಿಸಿ.",
    security: "ಡೆಮೊ ನಿಯಂತ್ರಣ ಮಾತ್ರ; ನೈಜ ಬಳಕೆಗೆ ಅಧಿಕಾರಿ ಖಾತೆ ಮತ್ತು ಪಾತ್ರ ಆಧಾರಿತ ಪ್ರವೇಶ ಬೇಕು.",
    statusTitle: "ಟ್ರ್ಯಾಕಿಂಗ್ ಸ್ಥಿತಿ",
  },
};

export function TrackingAdmin({ language = "kn" }) {
  const text = COPY[language];
  const [adminToken, setAdminToken] = useState("");
  const [eventName, setEventName] = useState("");
  const [expiresInHours, setExpiresInHours] = useState("12");
  const [sessions, setSessions] = useState([]);
  const [invitation, setInvitation] = useState(null);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const trackingLink = useMemo(
    () =>
      invitation
        ? new URL(invitation.tracking_path, window.location.origin).href
        : "",
    [invitation],
  );

  async function loadSessions(token = adminToken, signal) {
    const result = await apiFetch("/tracking/sessions", {
      signal,
      headers: { Authorization: `Bearer ${token}` },
    });
    setSessions(result.sessions);
    setError("");
  }

  useEffect(() => {
    if (!connected || !adminToken) return undefined;
    const controller = new AbortController();
    const refresh = () => {
      loadSessions(adminToken, controller.signal).catch(() => {
        if (!controller.signal.aborted) {
          setError(text.listError);
        }
      });
    };
    refresh();
    const intervalId = window.setInterval(refresh, 10000);
    return () => {
      controller.abort();
      window.clearInterval(intervalId);
    };
  }, [adminToken, connected, text.listError]);

  async function connect(event) {
    event.preventDefault();
    if (!adminToken.trim()) {
      setError(text.authError);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await loadSessions(adminToken.trim());
      setAdminToken(adminToken.trim());
      setConnected(true);
      setStatus(text.connected);
    } catch {
      setConnected(false);
      setError(text.authError);
    } finally {
      setBusy(false);
    }
  }

  async function createLink(event) {
    event.preventDefault();
    if (!eventName.trim()) {
      setError(text.eventRequired);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await apiFetch("/tracking/sessions", {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          event_name: eventName.trim(),
          expires_in_hours: Number(expiresInHours),
        }),
      });
      setInvitation(result);
      setStatus(text.created);
      try {
        await loadSessions();
      } catch {
        setError(text.listError);
      }
    } catch {
      setError(text.createError);
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(trackingLink);
      setStatus(text.copied);
    } catch {
      window.prompt(text.copyLink, trackingLink);
    }
  }

  async function revoke(sessionId) {
    if (!window.confirm(text.revokeConfirm)) return;
    try {
      await apiFetch(`/tracking/sessions/${sessionId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      setStatus(text.revoked);
      try {
        await loadSessions();
      } catch {
        setError(text.listError);
      }
    } catch {
      setError(text.revokeError);
    }
  }

  return (
    <details className="tracking-admin" id="tracking-admin">
      <summary>{text.title}</summary>
      <p>{text.intro}</p>
      <p className="tracking-security-note">{text.security}</p>
      <form className="tracking-admin-connect" onSubmit={connect}>
        <label htmlFor="tracking-admin-token">{text.adminKey}</label>
        <input
          id="tracking-admin-token"
          type="password"
          autoComplete="off"
          value={adminToken}
          onChange={(event) => {
            setConnected(false);
            setAdminToken(event.target.value);
          }}
        />
        <button type="submit" className="secondary-button" disabled={busy}>
          {text.connect}
        </button>
      </form>
      <p className="field-help">{text.tokenNote}</p>
      {connected && (
        <>
          <form className="tracking-admin-create" onSubmit={createLink}>
            <label htmlFor="tracking-event-name">{text.eventName}</label>
            <input
              id="tracking-event-name"
              type="text"
              maxLength={120}
              required
              value={eventName}
              onChange={(event) => setEventName(event.target.value)}
            />
            <label htmlFor="tracking-expires">{text.expiration}</label>
            <select
              id="tracking-expires"
              value={expiresInHours}
              onChange={(event) => setExpiresInHours(event.target.value)}
            >
              {[1, 2, 4, 8, 12, 24].map((hours) => (
                <option key={hours} value={hours}>
                  {hours} {text.hours}
                </option>
              ))}
            </select>
            <button type="submit" className="primary-button" disabled={busy}>
              {text.create}
            </button>
          </form>
          {invitation && (
            <section className="tracking-invitation" aria-labelledby="tracking-invitation-title">
              <h3 id="tracking-invitation-title">{text.shareTitle}</h3>
              <label htmlFor="tracking-link">{text.shareTitle}</label>
              <input id="tracking-link" type="url" readOnly value={trackingLink} />
              <p>{text.privateWarning}</p>
              <div className="tracking-actions">
                <button type="button" className="secondary-button" onClick={copyLink}>
                  {text.copyLink}
                </button>
                <a
                  className="secondary-button tracking-whatsapp"
                  href={`https://wa.me/?text=${encodeURIComponent(`${invitation.event_name}: ${trackingLink}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {text.whatsApp}
                </a>
              </div>
            </section>
          )}
          <section aria-labelledby="tracking-sessions-title">
            <div className="tracking-admin-heading">
              <h3 id="tracking-sessions-title">{text.sessionTitle}</h3>
              <button
                type="button"
                className="secondary-button"
                onClick={() => loadSessions().catch(() => setError(text.listError))}
              >
                {text.refresh}
              </button>
            </div>
            {sessions.length === 0 ? (
              <p>{text.noSessions}</p>
            ) : (
              <ul className="tracking-session-list">
                {sessions.map((session) => (
                  <li key={session.session_id}>
                    <strong>{session.event_name}</strong>
                    <p>{session.completed ? text.completed : session.active ? text.active : text.waiting}</p>
                    {session.location ? (
                      <p>
                        {text.location(
                          session.location.latitude,
                          session.location.longitude,
                          session.location.accuracy_m,
                        )}{" "}
                        {text.lastSeen(new Date(session.location.received_at).toLocaleTimeString(language))}
                      </p>
                    ) : session.active ? (
                      <p>{text.noRecent}</p>
                    ) : null}
                    {!session.completed && (
                      <button
                        type="button"
                        className="danger-button"
                        onClick={() => revoke(session.session_id)}
                      >
                        {text.revoke}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      {error && <p className="tracking-error" role="alert">{error}</p>}
      <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {status}
      </p>
    </details>
  );
}
