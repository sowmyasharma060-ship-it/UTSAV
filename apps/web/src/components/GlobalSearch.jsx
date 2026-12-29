import { useEffect, useMemo, useRef, useState } from "react";
import { NAV_GROUPS } from "../lib/i18n.js";
import { Icon } from "./Icons.jsx";

/**
 * Expanding topbar global search with Cmd/Ctrl+K and "/" shortcuts,
 * searching screens, pandals, police stations, processions, and grievances.
 */
export function GlobalSearch({
  language,
  navGroups = NAV_GROUPS,
  pandals = [],
  stations = [],
  processions = [],
  onNavigate,
  onFocusMap,
}) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const wrapRef = useRef(null);
  const inputRef = useRef(null);

  const allScreens = useMemo(
    () =>
      navGroups.flatMap((group) =>
        group.items.map((item) => ({
          id: `screen-${item.id}`,
          kind: "Screen",
          icon: item.icon,
          title: item.label[language] || item.label.en,
          subtitle: group.label[language] || group.label.en,
          action: () => onNavigate(item.id),
        })),
      ),
    [navGroups, language, onNavigate],
  );

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return allScreens.slice(0, 6);
    }

    const screenHits = allScreens.filter(
      (s) => s.title.toLowerCase().includes(q) || s.subtitle.toLowerCase().includes(q),
    );
    const pandalHits = pandals
      .filter(
        (p) =>
          p.name?.toLowerCase().includes(q) ||
          p.official_number?.toLowerCase().includes(q) ||
          p.station_code?.toLowerCase().includes(q) ||
          p.committee_name?.toLowerCase().includes(q),
      )
      .slice(0, 5)
      .map((p) => ({
        id: `pandal-${p.id}`,
        kind: "Pandal",
        icon: "mapPin",
        title: `${p.official_number} · ${p.name}`,
        subtitle: `Station ${p.station_code} · Cat ${p.category} · ${p.application_status}`,
        action: () => {
          onNavigate("dashboard");
          onFocusMap({
            lat: p.location.lat,
            lon: p.location.lon,
            zoom: 16,
            label: `${p.official_number} · ${p.name}`,
          });
        },
      }));
    const stationHits = stations
      .filter(
        (st) => st.code?.toLowerCase().includes(q) || st.name?.toLowerCase().includes(q),
      )
      .slice(0, 4)
      .map((st) => ({
        id: `station-${st.code}`,
        kind: "Station",
        icon: "shield",
        title: `${st.code} · ${st.name}`,
        subtitle: st.contact_number || st.division,
        action: () => {
          onNavigate("dashboard");
          onFocusMap({
            lat: st.lat,
            lon: st.lon,
            zoom: 15,
            label: `${st.code} · ${st.name}`,
          });
        },
      }));
    const procHits = processions
      .filter(
        (pr) =>
          pr.pandal_name?.toLowerCase().includes(q) ||
          pr.official_number?.toLowerCase().includes(q) ||
          pr.start_name?.toLowerCase().includes(q) ||
          pr.end_name?.toLowerCase().includes(q),
      )
      .slice(0, 3)
      .map((pr) => ({
        id: `proc-${pr.id}`,
        kind: "Route",
        icon: "route",
        title: `${pr.official_number} · ${pr.pandal_name}`,
        subtitle: `${pr.start_name} -> ${pr.end_name}`,
        action: () => onNavigate("processions"),
      }));

    return [...pandalHits, ...stationHits, ...procHits, ...screenHits].slice(0, 10);
  }, [query, allScreens, pandals, stations, processions, onNavigate, onFocusMap]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    function onKey(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setExpanded(true);
        window.requestAnimationFrame(() => inputRef.current?.focus());
      } else if (
        e.key === "/" &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName || "")
      ) {
        e.preventDefault();
        setExpanded(true);
        window.requestAnimationFrame(() => inputRef.current?.focus());
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    function onOutside(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setExpanded(false);
      }
    }
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  function runResult(item) {
    if (!item) return;
    item.action();
    setExpanded(false);
    setQuery("");
  }

  function handleInputKeyDown(e) {
    if (e.key === "Escape") {
      setExpanded(false);
      inputRef.current?.blur();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" && results[activeIndex]) {
      e.preventDefault();
      runResult(results[activeIndex]);
    }
  }

  return (
    <div ref={wrapRef} className={`search-expand${expanded ? " open" : ""}`}>
      <button
        type="button"
        className="search-trigger"
        aria-label={expanded ? "Search active" : "Open global search (Ctrl+K)"}
        aria-expanded={expanded}
        onClick={() => {
          setExpanded(true);
          window.requestAnimationFrame(() => inputRef.current?.focus());
        }}
      >
        <Icon name="search" size={16} />
      </button>
      <input
        ref={inputRef}
        type="search"
        className="search-input"
        value={query}
        onFocus={() => setExpanded(true)}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={handleInputKeyDown}
        placeholder={
          language === "kn"
            ? "ಪಂಡಾಲ್, ಠಾಣೆ ಅಥವಾ ಪುಟ ಹುಡುಕಿ..."
            : "Search pandals, stations, routes..."
        }
        aria-label="Global search"
      />
      {expanded && (
        <kbd className="search-kbd" aria-hidden="true">
          Esc
        </kbd>
      )}

      {expanded && (
        <div className="search-dropdown" role="listbox" aria-label="Search results">
          <div className="search-dropdown-head">
            <span>{query.trim() ? `Results (${results.length})` : "Quick Jump"}</span>
            <span className="muted">Arrow keys + Enter</span>
          </div>
          {results.length === 0 ? (
            <div className="search-empty">No matching pandals, stations, or screens found.</div>
          ) : (
            results.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                className={`search-result${idx === activeIndex ? " active" : ""}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => runResult(item)}
              >
                <span className="search-result-icon">
                  <Icon name={item.icon} size={15} />
                </span>
                <span className="search-result-body">
                  <strong>{item.title}</strong>
                  <span>{item.subtitle}</span>
                </span>
                <span className="search-result-kind">{item.kind}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
