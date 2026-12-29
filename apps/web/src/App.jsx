import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "./lib/api.js";
import { getNavGroupsForRole } from "./lib/i18n.js";
import { Icon } from "./components/Icons.jsx";
import { GlobalSearch } from "./components/GlobalSearch.jsx";
import { TrackingPage } from "./components/TrackingPage.jsx";
import { ScanReportPage } from "./components/ScanReportPage.jsx";
import { OrganiserDashboardView } from "./components/OrganiserDashboardView.jsx";
import { ClashSimulatorView } from "./components/ClashSimulatorView.jsx";
import { KannadaWizardView } from "./components/KannadaWizardView.jsx";
import { RapidLogView } from "./components/RapidLogView.jsx";
import { OfflineFieldView } from "./components/OfflineFieldView.jsx";
import { AllMandalsView } from "./components/AllMandalsView.jsx";
import {
  DashboardView,
  LocationVerificationView,
  LoginView,
  PandalRegistrationView,
  PermissionManagementView,
  PublicRegisterView,
} from "./components/PlatformViews.jsx";
import {
  AdminView,
  AlertsView,
  ComplianceTrackingView,
  GrievancePortalView,
  ImmersionManagementView,
  IncidentManagementView,
  ReportsAnalyticsView,
  SafetyInspectionView,
} from "./components/OperationsViews.jsx";
import { ProcessionFullView } from "./components/ProcessionFullView.jsx";
import { LegacyToolsView } from "./components/LegacyToolsView.jsx";
import "./platform.css";

function getTrackingToken() {
  const match = window.location.hash.match(/^#\/track\/([A-Za-z0-9_-]{40,})$/);
  return match?.[1] || null;
}

function getScanReportPandalRef() {
  const params = new URLSearchParams(window.location.search);
  if (window.location.pathname === "/report" && params.get("pandal")) {
    return params.get("pandal");
  }
  const hashMatch = window.location.hash.match(/^#\/report\?pandal=([^&]+)$/);
  return hashMatch ? decodeURIComponent(hashMatch[1]) : null;
}

export default function App() {
  const [trackingToken, setTrackingToken] = useState(getTrackingToken);
  const [scanPandalRef, setScanPandalRef] = useState(getScanReportPandalRef);
  const [activeScreen, setActiveScreen] = useState("dashboard");
  const [language, setLanguage] = useState("en");
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem("utsav_sidebar_collapsed") === "1";
    } catch {
      return false;
    }
  });
  const [closedGroups, setClosedGroups] = useState({});
  const [user, setUser] = useState(null);
  const [stations, setStations] = useState([]);
  const [pandalsIndex, setPandalsIndex] = useState([]);
  const [processionsIndex, setProcessionsIndex] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [liveOsmFeatures, setLiveOsmFeatures] = useState([]);
  const [focusTarget, setFocusTarget] = useState(null);
  const [wsOnline, setWsOnline] = useState(false);
  const [liveVersion, setLiveVersion] = useState(0);
  const [toast, setToast] = useState(null);

  const loadReference = useCallback(async () => {
    const [meRes, stRes, anRes, alRes, pdRes, prRes] = await Promise.all([
      apiFetch("/auth/me").catch(() => ({ authenticated: false, user: null })),
      apiFetch("/platform/stations").catch(() => ({ stations: [] })),
      apiFetch("/platform/analytics/summary").catch(() => null),
      apiFetch("/platform/alerts?limit=80").catch(() => ({ alerts: [] })),
      apiFetch("/platform/pandals").catch(() => ({ pandals: [] })),
      apiFetch("/platform/processions").catch(() => ({ processions: [] })),
    ]);
    setUser(meRes.user || null);
    if (meRes.user?.role === "organiser") {
      setActiveScreen((cur) => (cur === "dashboard" ? "organiser-dashboard" : cur));
    }
    setStations(stRes.stations || []);
    setAnalytics(anRes);
    setAlerts(alRes.alerts || []);
    setPandalsIndex(pdRes.pandals || []);
    setProcessionsIndex(prRes.processions || []);
  }, []);

  const refreshAnalytics = useCallback(async () => {
    const [anRes, alRes, stRes, pdRes, prRes] = await Promise.all([
      apiFetch("/platform/analytics/summary").catch(() => null),
      apiFetch("/platform/alerts?limit=80").catch(() => ({ alerts: [] })),
      apiFetch("/platform/stations").catch(() => ({ stations: [] })),
      apiFetch("/platform/pandals").catch(() => ({ pandals: [] })),
      apiFetch("/platform/processions").catch(() => ({ processions: [] })),
    ]);
    if (anRes) setAnalytics(anRes);
    setAlerts(alRes.alerts || []);
    if (stRes.stations?.length) setStations(stRes.stations);
    setPandalsIndex(pdRes.pandals || []);
    setProcessionsIndex(prRes.processions || []);
  }, []);

  useEffect(() => {
    const syncHash = () => {
      setTrackingToken(getTrackingToken());
      setScanPandalRef(getScanReportPandalRef());
    };
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  useEffect(() => {
    if (trackingToken) return;
    loadReference();
    apiFetch("/gis/live-osm")
      .then((res) => setLiveOsmFeatures(res.features || []))
      .catch(() => setLiveOsmFeatures([]));
  }, [loadReference, trackingToken]);

  useEffect(() => {
    if (trackingToken) return undefined;
    const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
    let socket;
    let reconnectTimer;
    let cancelled = false;
    let attempt = 0;

    function connect() {
      if (cancelled) return;
      try {
        socket = new WebSocket(`${scheme}//${window.location.host}/api/operations/events`);
        socket.onopen = () => {
          attempt = 0;
          setWsOnline(true);
        };
        socket.onclose = () => {
          setWsOnline(false);
          if (!cancelled) {
            attempt += 1;
            const delay = Math.min(15000, 1000 * 2 ** Math.min(attempt, 4));
            reconnectTimer = window.setTimeout(connect, delay);
          }
        };
        socket.onerror = () => setWsOnline(false);
        socket.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            setLiveVersion((v) => v + 1);
            if (data.type !== "PROCESSION_LOCATION") {
              setToast({
                title: data.title || data.type || "Live Alert",
                message: data.message || `${data.official_number || ""} event received.`,
                severity: data.severity || "warning",
              });
              refreshAnalytics();
            }
          } catch {
            // Ignore malformed frame
          }
        };
      } catch {
        setWsOnline(false);
      }
    }
    connect();
    return () => {
      cancelled = true;
      window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [refreshAnalytics, trackingToken]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    try {
      window.localStorage.setItem("utsav_sidebar_collapsed", sidebarCollapsed ? "1" : "0");
    } catch {
      // Ignore storage failures
    }
  }, [sidebarCollapsed]);

  async function handleLogout() {
    await apiFetch("/auth/logout", { method: "POST" }).catch(() => {});
    setUser(null);
    setActiveScreen("login");
  }

  const handleNavigate = useCallback((screenId) => {
    setActiveScreen(screenId);
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const handleFocusMap = useCallback((target) => {
    setFocusTarget(target ? { ...target, ts: Date.now() } : null);
  }, []);

  function handleAuthSuccess(loggedInUser, redirectTo = null) {
    setUser(loggedInUser);
    refreshAnalytics();
    if (redirectTo) {
      handleNavigate(redirectTo);
    } else if (loggedInUser?.role === "organiser") {
      handleNavigate("organiser-dashboard");
    } else {
      handleNavigate("dashboard");
    }
  }

  if (scanPandalRef) {
    return <ScanReportPage pandalRef={scanPandalRef} />;
  }

  if (trackingToken) {
    return <TrackingPage token={trackingToken} />;
  }

  const isStaff = Boolean(user && ["admin", "officer"].includes(user.role));
  const isOrganiser = user?.role === "organiser";
  const roleNavGroups = getNavGroupsForRole(user?.role);
  const unackedCount = isStaff ? alerts.filter((a) => !a.acknowledged).length : 0;

  // Hard screen separation so roles never see the other portal's screens
  const ADMIN_ONLY_SCREENS = new Set(["admin"]);
  const STAFF_ONLY_SCREENS = new Set(["all-mandals", "alerts", "incidents", "reports", "verification", "inspections", "rapid-log", "clash-sim"]);

  function renderScreen() {
    if (activeScreen === "organiser-dashboard") {
      if (!isOrganiser && !isStaff) {
        return <LoginView onAuthSuccess={handleAuthSuccess} onNavigate={handleNavigate} language={language} />;
      }
      return <OrganiserDashboardView user={user} liveVersion={liveVersion} onNavigate={handleNavigate} language={language} />;
    }
    if (ADMIN_ONLY_SCREENS.has(activeScreen) && user?.role !== "admin") {
      return isOrganiser
        ? <OrganiserDashboardView user={user} liveVersion={liveVersion} onNavigate={handleNavigate} language={language} />
        : <DashboardView analytics={analytics} stations={stations} alerts={alerts} liveOsmFeatures={liveOsmFeatures} liveVersion={liveVersion} focusTarget={focusTarget} onFocusMap={handleFocusMap} onNavigate={handleNavigate} language={language} user={user} />;
    }
    if (STAFF_ONLY_SCREENS.has(activeScreen) && !isStaff) {
      return isOrganiser
        ? <OrganiserDashboardView user={user} liveVersion={liveVersion} onNavigate={handleNavigate} language={language} />
        : <LoginView onAuthSuccess={handleAuthSuccess} onNavigate={handleNavigate} language={language} />;
    }
    if (activeScreen === "dashboard" && isOrganiser) {
      return <OrganiserDashboardView user={user} liveVersion={liveVersion} onNavigate={handleNavigate} language={language} />;
    }

    switch (activeScreen) {
      case "dashboard":
        return (
          <DashboardView
            analytics={analytics}
            stations={stations}
            alerts={alerts}
            liveOsmFeatures={liveOsmFeatures}
            liveVersion={liveVersion}
            focusTarget={focusTarget}
            onFocusMap={handleFocusMap}
            onNavigate={handleNavigate}
            language={language}
            user={user}
          />
        );
      case "login":
        return <LoginView onAuthSuccess={handleAuthSuccess} onNavigate={handleNavigate} language={language} />;
      case "public-register":
        return <PublicRegisterView stations={stations} onAuthSuccess={handleAuthSuccess} onNavigate={handleNavigate} language={language} />;
      case "register-pandal":
        return <PandalRegistrationView user={user} stations={stations} liveVersion={liveVersion} onNavigate={handleNavigate} onRefreshAll={refreshAnalytics} language={language} />;
      case "permissions":
        return <PermissionManagementView user={user} liveVersion={liveVersion} onNavigate={handleNavigate} onRefreshAll={refreshAnalytics} language={language} />;
      case "verification":
        return <LocationVerificationView user={user} liveVersion={liveVersion} onNavigate={handleNavigate} onRefreshAll={refreshAnalytics} language={language} />;
      case "processions":
        return <ProcessionFullView user={user} liveVersion={liveVersion} onNavigate={handleNavigate} onRefreshAll={refreshAnalytics} language={language} />;
      case "clash-sim":
        return <ClashSimulatorView user={user} liveVersion={liveVersion} language={language} />;
      case "kannada-wizard":
        return <KannadaWizardView user={user} onNavigate={handleNavigate} onRefreshAll={refreshAnalytics} />;
      case "rapid-log":
        return <RapidLogView user={user} onNavigate={handleNavigate} onRefreshAll={refreshAnalytics} />;
      case "offline-field":
        return <OfflineFieldView user={user} onNavigate={handleNavigate} />;
      case "all-mandals":
        return <AllMandalsView user={user} liveVersion={liveVersion} onNavigate={handleNavigate} language={language} />;
      case "immersion":
        return <ImmersionManagementView user={user} stations={stations} liveVersion={liveVersion} onNavigate={handleNavigate} language={language} />;
      case "inspections":
        return <SafetyInspectionView user={user} liveVersion={liveVersion} onNavigate={handleNavigate} onRefreshAll={refreshAnalytics} language={language} />;
      case "compliance":
        return <ComplianceTrackingView user={user} liveVersion={liveVersion} onNavigate={handleNavigate} onRefreshAll={refreshAnalytics} language={language} />;
      case "grievances":
        return <GrievancePortalView user={user} liveVersion={liveVersion} onRefreshAll={refreshAnalytics} language={language} />;
      case "incidents":
        return <IncidentManagementView liveVersion={liveVersion} onRefreshAll={refreshAnalytics} language={language} />;
      case "alerts":
        return <AlertsView user={user} alerts={alerts} onRefreshAlerts={refreshAnalytics} onNavigate={handleNavigate} language={language} />;
      case "reports":
        return <ReportsAnalyticsView analytics={analytics} user={user} onNavigate={handleNavigate} language={language} />;
      case "admin":
        return <AdminView user={user} stations={stations} onNavigate={handleNavigate} onRefreshAll={refreshAnalytics} language={language} />;
      case "tools":
        return <LegacyToolsView language={language} liveOsmFeatures={liveOsmFeatures} />;
      default:
        return (
          <DashboardView
            analytics={analytics}
            stations={stations}
            alerts={alerts}
            liveOsmFeatures={liveOsmFeatures}
            focusTarget={focusTarget}
            onFocusMap={handleFocusMap}
            onNavigate={handleNavigate}
            language={language}
          />
        );
    }
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <header className="topbar">
        <div className="topbar-brand">
          <button
            type="button"
            className="menu-toggle"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={menuOpen}
            aria-controls="primary-sidebar"
          >
            <Icon name={menuOpen ? "close" : "menu"} size={20} />
          </button>
          <div className="brand-crest" aria-hidden="true">
            <Icon name="shield" size={18} strokeWidth={2} />
          </div>
          <div className="brand-text">
            <h1 className="topbar-title">
              {language === "kn" ? "ಉತ್ಸವ" : "Utsav"}
            </h1>
            <p className="topbar-subtitle">
              {isStaff
                ? (language === "kn" ? "ಶಿವಮೊಗ್ಗ ಜಿಲ್ಲಾ ಪೊಲೀಸ್ · ನಿಯಂತ್ರಣ" : "Shivamogga District Police · Admin Command")
                : isOrganiser
                  ? (language === "kn" ? "ಸಂಘಟಕರ ಪೋರ್ಟಲ್" : `Organiser Portal · ${user?.committee_name || user?.full_name}`)
                  : (language === "kn" ? "ಶಿವಮೊಗ್ಗ ಜಿಲ್ಲಾ ಪೊಲೀಸ್" : "Shivamogga District Police")}
            </p>
          </div>
        </div>

        <div className="topbar-actions">
          <GlobalSearch
            language={language}
            navGroups={roleNavGroups}
            pandals={pandalsIndex}
            stations={stations}
            processions={isStaff ? processionsIndex : []}
            onNavigate={handleNavigate}
            onFocusMap={handleFocusMap}
          />

          {isStaff && (
            <span className="live-indicator" aria-live="polite">
              <span className={`live-dot${wsOnline ? "" : " offline"}`} aria-hidden="true" />
              {wsOnline ? "Live" : "Standby"}
            </span>
          )}

          <button
            type="button"
            className="topbar-btn"
            onClick={() => setLanguage((l) => (l === "en" ? "kn" : "en"))}
            aria-label={language === "en" ? "Switch language to Kannada" : "Switch language to English"}
          >
            <Icon name="globe" size={15} />
            <span>{language === "en" ? "ಕನ್ನಡ" : "EN"}</span>
          </button>

          {isStaff && (
            <button
              type="button"
              className="topbar-btn"
              onClick={() => handleNavigate("alerts")}
              aria-label={`Alerts and notifications, ${unackedCount} unacknowledged`}
            >
              <Icon name="bell" size={15} />
              {unackedCount > 0 && <span className="topbar-badge">{unackedCount}</span>}
            </button>
          )}

          {user ? (
            <>
              <span className="role-chip">
                <strong>{user.role}</strong>
                <span>{user.full_name}</span>
              </span>
              <button type="button" className="topbar-btn" onClick={handleLogout}>
                <Icon name="logout" size={15} />
                <span>Sign Out</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              className="topbar-btn topbar-btn-accent"
              onClick={() => handleNavigate("login")}
            >
              <Icon name="key" size={15} />
              <span>Sign In</span>
            </button>
          )}
        </div>
      </header>

      <div className={`app-body${sidebarCollapsed ? " sidebar-collapsed" : ""}`}>
        <div
          className={`sidebar-scrim${menuOpen ? " open" : ""}`}
          aria-hidden="true"
          onClick={() => setMenuOpen(false)}
        />
        <nav
          id="primary-sidebar"
          className={`sidebar${menuOpen ? " open" : ""}${sidebarCollapsed ? " collapsed" : ""}`}
          aria-label="Platform modules"
        >
          <div className="sidebar-top-row">
            <span className="sidebar-brand-label">Modules</span>
            <button
              type="button"
              className="sidebar-collapse-btn"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? "Expand navigation sidebar" : "Collapse navigation sidebar"}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              <span className={`collapse-chevron${sidebarCollapsed ? " flipped" : ""}`}>
                <Icon name="chevronLeft" size={16} />
              </span>
            </button>
          </div>

          {roleNavGroups.map((group, groupIdx) => {
            const isGroupClosed = Boolean(closedGroups[group.id]) && !sidebarCollapsed;
            return (
              <div
                key={group.id}
                className={`nav-group${isGroupClosed ? " group-closed" : ""}`}
                style={{ "--group-idx": groupIdx }}
              >
                <button
                  type="button"
                  className="nav-group-toggle"
                  onClick={() =>
                    setClosedGroups((prev) => ({
                      ...prev,
                      [group.id]: !prev[group.id],
                    }))
                  }
                  aria-expanded={!isGroupClosed}
                >
                  <span className="nav-group-label">{group.label[language] || group.label.en}</span>
                  <span className={`group-chevron${isGroupClosed ? " rotated" : ""}`} aria-hidden="true">
                    <Icon name="chevronRight" size={12} />
                  </span>
                </button>
                <div className="nav-group-items">
                  <div className="nav-group-inner">
                    {group.items.map((item, itemIdx) => {
                      const isActive = activeScreen === item.id;
                      const textLabel = item.label[language] || item.label.en;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`nav-item${isActive ? " active" : ""}`}
                          style={{ "--item-idx": itemIdx }}
                          aria-current={isActive ? "page" : undefined}
                          aria-label={textLabel}
                          title={sidebarCollapsed ? textLabel : undefined}
                          onClick={() => handleNavigate(item.id)}
                        >
                          <span className="nav-item-icon">
                            <Icon name={item.icon} size={17} />
                          </span>
                          <span className="nav-item-label">{textLabel}</span>
                          {item.id === "alerts" && unackedCount > 0 && (
                            <span
                              className="nav-badge badge-pulse"
                              aria-label={`${unackedCount} unacknowledged`}
                            >
                              {unackedCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}

          <div className="sidebar-footer">
            <strong>Shivamogga District Police</strong>
            <div>Code for the District 2026 · PS-03</div>
          </div>
        </nav>

        <main id="main-content" className="workspace" tabIndex={-1}>
          <div key={activeScreen} className="screen-enter">
            {renderScreen()}
          </div>
        </main>
      </div>

      {toast && (
        <div
          className={`live-toast${toast.severity === "critical" ? " critical" : ""}`}
          role="alert"
          aria-live="assertive"
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700, fontSize: 13 }}>
              <Icon name={toast.severity === "critical" ? "alertTriangle" : "bell"} size={16} />
              {toast.title}
            </span>
            <button
              type="button"
              style={{
                display: "inline-grid",
                placeItems: "center",
                width: 28,
                height: 28,
                padding: 0,
                border: "1px solid rgb(255 255 255 / 26%)",
                borderRadius: 6,
                background: "rgb(255 255 255 / 12%)",
                color: "#ffffff",
                cursor: "pointer",
              }}
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
            >
              <Icon name="close" size={14} />
            </button>
          </div>
          <div style={{ fontSize: 12.5, color: "#e2e8f0" }}>{toast.message}</div>
        </div>
      )}
    </div>
  );
}
