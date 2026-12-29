import { useEffect, useId, useMemo, useState } from "react";
import L from "leaflet";
import { Circle, GeoJSON, MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { Icon } from "./Icons.jsx";
import DISTRICT_DATA from "../lib/shivamoggaDistrict.json";

const CENTER = [13.9299, 75.5681];
const DEFAULT_ZOOM = 13;
const DISTRICT_BOUNDS = [
  [DISTRICT_DATA.bbox.south, DISTRICT_DATA.bbox.west],
  [DISTRICT_DATA.bbox.north, DISTRICT_DATA.bbox.east],
];
// Inverse world polygon with Shivamogga District cut out as a hole to mask outside areas
const OUTSIDE_MASK_GEOJSON = {
  type: "Feature",
  properties: {},
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [-180, -85],
        [180, -85],
        [180, 85],
        [-180, 85],
        [-180, -85],
      ],
      DISTRICT_DATA.polygon.coordinates[0],
    ],
  },
};

const categoryStyles = {
  hospital: { color: "#075985", fillColor: "#38bdf8" },
  school: { color: "#713f12", fillColor: "#facc15" },
  water: { color: "#164e63", fillColor: "#67e8f9" },
  river: { color: "#164e63", fillColor: "#67e8f9" },
  mosque: { color: "#7f1d1d", fillColor: "#fecaca" },
  religious_site: { color: "#7f1d1d", fillColor: "#fed7aa" },
  sensitive_zone_buffer: { color: "#b91c1c", fillColor: "#fca5a5" },
  pandal: { color: "#7c2d12", fillColor: "#fdba74" },
  pandal_approved: { color: "#166534", fillColor: "#86efac" },
  pandal_pending: { color: "#b45309", fillColor: "#fde68a" },
  pandal_rejected: { color: "#991b1b", fillColor: "#fca5a5" },
  immersion_point: { color: "#0369a1", fillColor: "#7dd3fc" },
  road_restriction: { color: "#dc2626", fillColor: "#fca5a5" },
  grievance: { color: "#9d174d", fillColor: "#fbcfe8" },
  unregistered_field_spot: { color: "#991b1b", fillColor: "#f87171" },
  police_force: { color: "#1d4ed8", fillColor: "#93c5fd" },
  incident: { color: "#991b1b", fillColor: "#fca5a5" },
  live_procession: { color: "#6b21a8", fillColor: "#d8b4fe" },
};

const markerSymbols = {
  hospital: { label: "H", className: "hospital-marker" },
  school: { label: "S", className: "school-marker" },
  water: { label: "W", className: "water-marker" },
  river: { label: "R", className: "river-marker" },
  mosque: { label: "M", className: "sensitive-marker" },
  religious_site: { label: "R", className: "sensitive-marker" },
  pandal: { label: "P", className: "pandal-marker" },
  pandal_approved: { label: "P", className: "pandal-approved-marker" },
  pandal_pending: { label: "P", className: "pandal-pending-marker" },
  pandal_rejected: { label: "!", className: "pandal-rejected-marker" },
  immersion_point: { label: "I", className: "immersion-marker" },
  road_restriction: { label: "X", className: "incident-marker" },
  grievance: { label: "G", className: "end-marker" },
  unregistered_field_spot: { label: "!", className: "incident-marker" },
  police_force: { label: "F", className: "force-marker" },
  incident: { label: "!", className: "incident-marker pulse-ring-red" },
  live_procession: { label: ">", className: "procession-marker pulse-ring-purple" },
};

const featureLabels = {
  en: {
    hospital: "Hospital",
    school: "School",
    water: "Water body",
    river: "River",
    mosque: "Mosque",
    religious_site: "Sensitive religious site",
    sensitive_zone_buffer: "Sensitive religious-site buffer",
    pandal: "Pandal",
    pandal_approved: "Approved Pandal",
    pandal_pending: "Pending Pandal",
    pandal_rejected: "Rejected / Flagged Pandal",
    immersion_point: "Immersion Point",
    road_restriction: "Road Closure / Restriction",
    grievance: "Public Grievance",
    unregistered_field_spot: "Unregistered field spot",
    police_force: "Police force unit",
    incident: "Incident",
    live_procession: "Active procession",
  },
  kn: {
    hospital: "ಆಸ್ಪತ್ರೆ",
    school: "ಶಾಲೆ",
    water: "ಜಲಮೂಲ",
    river: "ನದಿ",
    mosque: "ಮಸೀದಿ",
    religious_site: "ಸಂವೇದನಾಶೀಲ ಧಾರ್ಮಿಕ ಸ್ಥಳ",
    sensitive_zone_buffer: "ಸಂವೇದನಾಶೀಲ ಧಾರ್ಮಿಕ ಸ್ಥಳದ ವ್ಯಾಪ್ತಿ",
    pandal: "ಪಂಡಾಲ್",
    pandal_approved: "ಅನುಮೋದಿತ ಪಂಡಾಲ್",
    pandal_pending: "ಬಾಕಿ ಪಂಡಾಲ್",
    pandal_rejected: "ತಿರಸ್ಕೃತ ಪಂಡಾಲ್",
    immersion_point: "ವಿಸರ್ಜನೆ ಸ್ಥಳ",
    road_restriction: "ರಸ್ತೆ ನಿರ್ಬಂಧ",
    grievance: "ಸಾರ್ವಜನಿಕ ದೂರು",
    unregistered_field_spot: "ನೋಂದಣಿಯಿಲ್ಲದ ಕ್ಷೇತ್ರ ಸ್ಥಳ",
    police_force: "ಪೊಲೀಸ್ ಪಡೆ ಘಟಕ",
    incident: "ಘಟನೆ",
    live_procession: "ಸಕ್ರಿಯ ಮೆರವಣಿಗೆ",
  },
};

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

function textIcon(label, className, size = 26) {
  const half = Math.round(size / 2);
  return L.divIcon({
    className: `map-marker ${className}`,
    html: `<span aria-hidden="true">${label}</span>`,
    iconSize: [size, size],
    iconAnchor: [half, half],
  });
}

function MapClickHandler({ onChooseLocation }) {
  useMapEvents({
    click(event) {
      onChooseLocation?.(event.latlng);
    },
  });
  return null;
}

function ZoomTracker({ onZoomChange }) {
  const map = useMapEvents({
    zoomend() {
      onZoomChange(map.getZoom());
    },
  });
  useEffect(() => {
    onZoomChange(map.getZoom());
  }, [map, onZoomChange]);
  return null;
}

function MapCameraController({ focusTarget, route, userLocation, followUser, fitBoundsKey, fitPoints }) {
  const map = useMap();

  useEffect(() => {
    if (!focusTarget || !Number.isFinite(Number(focusTarget.lat)) || !Number.isFinite(Number(focusTarget.lon))) {
      return;
    }
    const target = [Number(focusTarget.lat), Number(focusTarget.lon)];
    const zoom = Number(focusTarget.zoom || 15);
    if (prefersReducedMotion()) {
      map.setView(target, zoom, { animate: false });
    } else {
      map.flyTo(target, zoom, { duration: 0.75, easeLinearity: 0.25 });
    }
  }, [map, focusTarget?.lat, focusTarget?.lon, focusTarget?.zoom, focusTarget?.ts]);

  useEffect(() => {
    if (!followUser || !userLocation) return;
    const target = [userLocation.lat, userLocation.lon];
    if (prefersReducedMotion()) {
      map.setView(target, Math.max(map.getZoom(), 16), { animate: false });
    } else {
      map.flyTo(target, Math.max(map.getZoom(), 16), { duration: 0.6 });
    }
  }, [map, followUser, userLocation?.lat, userLocation?.lon]);

  useEffect(() => {
    if (!fitBoundsKey || !Array.isArray(fitPoints) || fitPoints.length === 0) return;
    const bounds = L.latLngBounds(fitPoints);
    if (bounds.isValid()) {
      if (prefersReducedMotion()) {
        map.fitBounds(bounds, { padding: [44, 44], maxZoom: 15, animate: false });
      } else {
        map.flyToBounds(bounds, { padding: [44, 44], maxZoom: 15, duration: 0.7 });
      }
    }
  }, [map, fitBoundsKey, fitPoints]);

  useEffect(() => {
    const coords = route?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return;
    const latlngs = coords.map(([lon, lat]) => [lat, lon]);
    const bounds = L.latLngBounds(latlngs);
    if (bounds.isValid()) {
      if (prefersReducedMotion()) {
        map.fitBounds(bounds, { padding: [48, 48], animate: false });
      } else {
        map.flyToBounds(bounds, { padding: [48, 48], duration: 0.75 });
      }
    }
  }, [map, route]);

  return null;
}

function MapControls({ language, onFitAll }) {
  const map = useMap();
  const zoomIn = language === "kn" ? "ನಕ್ಷೆಯನ್ನು ಹತ್ತಿರ ಮಾಡಿ" : "Zoom in";
  const zoomOut = language === "kn" ? "ನಕ್ಷೆಯನ್ನು ದೂರ ಮಾಡಿ" : "Zoom out";
  const resetLabel = language === "kn" ? "ನಕ್ಷೆ ಮರುಹೊಂದಿಸಿ" : "Reset city view";

  const handleReset = () => {
    if (prefersReducedMotion()) {
      map.setView(CENTER, DEFAULT_ZOOM, { animate: false });
    } else {
      map.flyTo(CENTER, DEFAULT_ZOOM, { duration: 0.7 });
    }
  };

  return (
    <div
      className="map-zoom-controls"
      role="group"
      aria-label={language === "kn" ? "ನಕ್ಷೆ ನಿಯಂತ್ರಣಗಳು" : "Map controls"}
    >
      <button type="button" onClick={() => map.zoomIn()} title={zoomIn} aria-label={zoomIn}>
        <span className="map-zoom-glyph plus" aria-hidden="true" />
      </button>
      <button type="button" onClick={() => map.zoomOut()} title={zoomOut} aria-label={zoomOut}>
        <span className="map-zoom-glyph minus" aria-hidden="true" />
      </button>
      <button type="button" onClick={handleReset} title={resetLabel} aria-label={resetLabel}>
        <Icon name="compass" size={16} />
      </button>
      {onFitAll && (
        <button type="button" onClick={onFitAll} title="Fit visible markers" aria-label="Fit visible markers">
          <Icon name="crosshair" size={15} />
        </button>
      )}
    </div>
  );
}

function featureStyle(feature) {
  const category = feature?.properties?.category;
  const style = categoryStyles[category] || { color: "#334155", fillColor: "#94a3b8" };
  return {
    color: style.color,
    fillColor: style.fillColor,
    fillOpacity: category === "sensitive_zone_buffer" ? 0.18 : 0.38,
    opacity: 0.9,
    weight: category === "sensitive_zone_buffer" ? 1.5 : 2,
  };
}

function pointToLayer(feature, latlng, language) {
  const category = feature?.properties?.category;
  const symbol =
    category === "police_force"
      ? {
          label: feature.properties?.force_type?.[0] || "F",
          className: "force-marker",
        }
      : markerSymbols[category] || {
          label: "?",
          className: "other-marker",
        };
  const categoryLabel = featureLabels[language]?.[category] || "Mapped feature";
  const accessibleName = [
    categoryLabel,
    feature.properties?.force_type,
    feature.properties?.official_number,
    feature.properties?.name,
    feature.properties?.status,
  ]
    .filter(Boolean)
    .join(" · ");
  const markerName = accessibleName || `${categoryLabel} ${feature.id || ""}`.trim();
  const isMinor = ["hospital", "school", "water", "river", "mosque", "religious_site"].includes(category);
  const size = isMinor ? 22 : category === "incident" ? 28 : 26;
  return L.marker(latlng, {
    icon: textIcon(symbol.label, symbol.className, size),
    title: markerName,
    alt: markerName,
    keyboard: true,
    interactive: true,
  });
}

function bindFeatureDescription(feature, layer, language) {
  const properties = feature?.properties || {};
  const categoryLabel = featureLabels[language]?.[properties.category] || "Mapped feature";
  const content = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = properties.official_number || properties.name || categoryLabel;
  content.appendChild(title);
  if (properties.name && properties.name !== title.textContent) {
    const name = document.createElement("div");
    name.textContent = properties.name;
    content.appendChild(name);
  }
  const details = [
    categoryLabel,
    properties.sensitivity ? `Category ${properties.sensitivity}` : "",
    properties.force_type || "",
    properties.severity || "",
    properties.status || "",
  ]
    .filter(Boolean)
    .join(" · ");
  if (details) {
    const detailText = document.createElement("div");
    detailText.textContent = details;
    content.appendChild(detailText);
  }
  layer.bindPopup(content);
}

export function MapPanel({
  features,
  route,
  routes,
  restrictionCircles = [],
  hotspotCircles = [],
  redZoneCircles = [],
  trafficTileUrl = null,
  start,
  end,
  focusTarget,
  userLocation = null,
  followUser = false,
  onChooseLocation,
  language,
  compact = false,
  allowOutsideBounds = false,
}) {
  const mapId = useId();
  const instructionsId = `${mapId}-map-instructions`;
  const [zoomLevel, setZoomLevel] = useState(DEFAULT_ZOOM);
  const [fitBoundsKey, setFitBoundsKey] = useState(0);

  const { visibleFeatures, hiddenOsmCount } = useMemo(() => {
    const list = features || [];
    if (zoomLevel >= 14) {
      return { visibleFeatures: list, hiddenOsmCount: 0 };
    }
    const osmMinor = new Set(["hospital", "school", "water", "river", "mosque", "religious_site"]);
    const kept = [];
    let hidden = 0;
    for (const f of list) {
      if (osmMinor.has(f?.properties?.category) && f?.geometry?.type === "Point") {
        hidden += 1;
      } else {
        kept.push(f);
      }
    }
    return { visibleFeatures: kept, hiddenOsmCount: hidden };
  }, [features, zoomLevel]);

  const fitPoints = useMemo(() => {
    const pts = [];
    for (const f of visibleFeatures) {
      if (f?.geometry?.type === "Point" && Array.isArray(f.geometry.coordinates)) {
        const [lon, lat] = f.geometry.coordinates;
        if (Number.isFinite(lat) && Number.isFinite(lon)) pts.push([lat, lon]);
      }
    }
    return pts;
  }, [visibleFeatures]);

  const featureCollection = useMemo(
    () => ({ type: "FeatureCollection", features: visibleFeatures }),
    [visibleFeatures],
  );
  const featureKey = useMemo(
    () =>
      `z${zoomLevel >= 14 ? "hi" : "lo"}-` +
      visibleFeatures.map((f) => `${f.id}:${f.properties?.category || ""}`).join("|"),
    [visibleFeatures, zoomLevel],
  );

  return (
    <div className="map-frame">
      {focusTarget?.label && (
        <div className="map-focus-pill" role="status" aria-live="polite">
          <Icon name="mapPin" size={13} />
          <span>{focusTarget.label}</span>
        </div>
      )}
      {hiddenOsmCount > 0 && (
        <div className="map-zoom-hint" role="status">
          <Icon name="search" size={12} />
          <span>Zoom in to reveal {hiddenOsmCount} nearby OSM places</span>
        </div>
      )}
      <MapContainer
        key={allowOutsideBounds ? "map-unlocked" : "map-district"}
        center={
          allowOutsideBounds && focusTarget && Number.isFinite(Number(focusTarget.lat)) && Number.isFinite(Number(focusTarget.lon))
            ? [Number(focusTarget.lat), Number(focusTarget.lon)]
            : CENTER
        }
        zoom={allowOutsideBounds ? 13 : DEFAULT_ZOOM}
        minZoom={allowOutsideBounds ? 5 : 9}
        maxZoom={19}
        maxBounds={allowOutsideBounds ? undefined : DISTRICT_BOUNDS}
        maxBoundsViscosity={allowOutsideBounds ? 0.0 : 1.0}
        scrollWheelZoom
        keyboard
        zoomControl={false}
        role="region"
        aria-label={language === "kn" ? "ಶಿವಮೊಗ್ಗ ಜಿಲ್ಲೆ ನಕ್ಷೆ" : "Shivamogga District interactive navigation map"}
        aria-describedby={instructionsId}
        className={`map-canvas${compact ? " compact" : ""}`}
      >
        <ZoomTracker onZoomChange={setZoomLevel} />
        <MapControls
          language={language}
          onFitAll={fitPoints.length > 0 ? () => setFitBoundsKey((k) => k + 1) : null}
        />
        <MapCameraController
          focusTarget={focusTarget}
          route={route}
          userLocation={userLocation}
          followUser={followUser}
          fitBoundsKey={fitBoundsKey}
          fitPoints={fitPoints}
        />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
        />
        {/* Mask areas outside real Shivamogga District boundary */}
        <GeoJSON
          key="district-outside-mask"
          data={OUTSIDE_MASK_GEOJSON}
          interactive={false}
          style={() => ({
            stroke: false,
            fillColor: "#0f172a",
            fillOpacity: 0.34,
          })}
        />
        {/* Real OpenStreetMap Shivamogga District border */}
        <GeoJSON
          key="district-border-line"
          data={DISTRICT_DATA.polygon}
          interactive={false}
          style={() => ({
            color: "#0f172a",
            weight: 2.5,
            opacity: 0.85,
            fill: false,
            dashArray: "6 4",
          })}
        />
        {trafficTileUrl && (
          <TileLayer url={trafficTileUrl} opacity={0.78} maxZoom={19} />
        )}
        <MapClickHandler onChooseLocation={onChooseLocation} />

        {/* Real PostGIS road closure / restriction danger radii */}
        {restrictionCircles.map((rc) => (
          <Circle
            key={`rc-${rc.id}`}
            center={[rc.lat, rc.lon]}
            radius={rc.radius_m || 80}
            pathOptions={{
              color: "#dc2626",
              fillColor: "#ef4444",
              fillOpacity: 0.2,
              weight: 2,
              dashArray: "6 4",
            }}
          />
        ))}

        {/* High-density pandal overlap / cluster hotspot circles */}
        {hotspotCircles.map((hc, idx) => (
          <Circle
            key={`hc-${hc.id || idx}`}
            center={[hc.lat, hc.lon]}
            radius={hc.radius_m || 120}
            pathOptions={{
              color: "#d97706",
              fillColor: "#f59e0b",
              fillOpacity: 0.16,
              weight: 1.5,
              dashArray: "4 4",
            }}
          />
        ))}

        {/* Real Shivamogga OSM Red Zones (hospitals, nursing homes, clinics, mosques, schools) */}
        {redZoneCircles.map((rz) => {
          const isHealthOrMosque = ["hospital", "nursing_home", "clinic", "mosque"].includes(rz.category);
          const visualRadius = Math.round(Math.max(26, Math.min(48, (rz.buffer_m || 100) * 0.32)));
          return (
            <Circle
              key={`rz-${rz.id}`}
              center={[rz.lat, rz.lon]}
              radius={visualRadius}
              pathOptions={{
                color: isHealthOrMosque ? "#dc2626" : "#ea580c",
                fillColor: isHealthOrMosque ? "#ef4444" : "#fb923c",
                fillOpacity: 0.22,
                weight: 1.2,
              }}
            >
              <Popup>
                <strong>{rz.name}</strong>
                <div>Red Zone: {String(rz.category || "").replace(/_/g, " ")}</div>
                <div>Quiet/Exclusion Radius: {rz.buffer_m} m</div>
              </Popup>
            </Circle>
          );
        })}

        {visibleFeatures.length > 0 && (
          <GeoJSON
            key={`features-${featureKey}`}
            data={featureCollection}
            style={featureStyle}
            pointToLayer={(feature, latlng) => pointToLayer(feature, latlng, language)}
            onEachFeature={(feature, layer) => bindFeatureDescription(feature, layer, language)}
          />
        )}

        {/* Secondary / alternative routes (drawn beneath active route) */}
        {Array.isArray(routes) &&
          routes
            .filter((r) => r?.geometry && r.id !== route?.id)
            .map((r, idx) => (
              <GeoJSON
                key={`alt-${r.id || idx}-${r.geometry.coordinates?.length || 0}`}
                data={{
                  type: "Feature",
                  properties: r.properties || {},
                  geometry: r.geometry,
                }}
                style={() => ({
                  color: r.color || "#64748b",
                  opacity: r.opacity ?? 0.65,
                  weight: r.weight || 4,
                  dashArray: r.dashed ? "8 6" : undefined,
                })}
              />
            ))}

        {/* Active road-snapped navigation route with crisp casing */}
        {route?.geometry && (
          <>
            <GeoJSON
              key={`route-casing-${route.id || "main"}-${route.geometry.coordinates.length}`}
              data={{ type: "Feature", properties: {}, geometry: route.geometry }}
              style={() => ({ color: "#ffffff", opacity: 0.95, weight: 9 })}
            />
            <GeoJSON
              key={`route-line-${route.id || "main"}-${route.geometry.coordinates.length}`}
              data={{ type: "Feature", properties: {}, geometry: route.geometry }}
              style={() => ({ color: "#0284c7", opacity: 0.98, weight: 5.5 })}
            />
          </>
        )}

        {userLocation && (
          <>
            <Circle
              center={[userLocation.lat, userLocation.lon]}
              radius={Math.max(12, Math.min(userLocation.accuracy_m || 25, 150))}
              pathOptions={{ color: "#2563eb", fillColor: "#3b82f6", fillOpacity: 0.16, weight: 1 }}
            />
            <Marker
              position={[userLocation.lat, userLocation.lon]}
              icon={L.divIcon({
                className: "gps-blue-dot",
                html: `<span aria-hidden="true"></span>`,
                iconSize: [16, 16],
                iconAnchor: [8, 8],
              })}
              keyboard={false}
              interactive={false}
            />
          </>
        )}

        {focusTarget && Number.isFinite(Number(focusTarget.lat)) && Number.isFinite(Number(focusTarget.lon)) && (
          <Marker
            position={[Number(focusTarget.lat), Number(focusTarget.lon)]}
            icon={L.divIcon({
              className: "focus-beacon",
              html: `<span aria-hidden="true"></span>`,
              iconSize: [28, 28],
              iconAnchor: [14, 14],
            })}
            keyboard={false}
            interactive={false}
          />
        )}
        {start && Number.isFinite(Number(start.lat)) && Number.isFinite(Number(start.lon)) && (
          <Marker
            position={[Number(start.lat), Number(start.lon)]}
            icon={textIcon("A", "start-marker", 28)}
            keyboard={false}
            interactive={false}
          />
        )}
        {end && Number.isFinite(Number(end.lat)) && Number.isFinite(Number(end.lon)) && (
          <Marker
            position={[Number(end.lat), Number(end.lon)]}
            icon={textIcon("B", "end-marker", 28)}
            keyboard={false}
            interactive={false}
          />
        )}
      </MapContainer>
      <p id={instructionsId} className="visually-hidden">
        Interactive Leaflet OpenStreetMap of Shivamogga. Click any marker for details.
      </p>
    </div>
  );
}
