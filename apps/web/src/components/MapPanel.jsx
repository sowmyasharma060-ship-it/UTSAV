import { useId, useMemo } from "react";
import L from "leaflet";
import { GeoJSON, MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";

const CENTER = [13.9299, 75.5681];

const categoryStyles = {
  hospital: { color: "#075985", fillColor: "#38bdf8" },
  school: { color: "#713f12", fillColor: "#facc15" },
  water: { color: "#164e63", fillColor: "#67e8f9" },
  river: { color: "#164e63", fillColor: "#67e8f9" },
  mosque: { color: "#7f1d1d", fillColor: "#fecaca" },
  religious_site: { color: "#7f1d1d", fillColor: "#fed7aa" },
  sensitive_zone_buffer: { color: "#b91c1c", fillColor: "#fca5a5" },
  pandal: { color: "#7c2d12", fillColor: "#fdba74" },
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
  unregistered_field_spot: { label: "!", className: "incident-marker" },
  police_force: { label: "F", className: "force-marker" },
  incident: { label: "!", className: "incident-marker" },
  live_procession: { label: ">", className: "procession-marker" },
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
    unregistered_field_spot: "ನೋಂದಣಿಯಿಲ್ಲದ ಕ್ಷೇತ್ರ ಸ್ಥಳ",
    police_force: "ಪೊಲೀಸ್ ಪಡೆ ಘಟಕ",
    incident: "ಘಟನೆ",
    live_procession: "ಸಕ್ರಿಯ ಮೆರವಣಿಗೆ",
  },
};

function textIcon(label, className) {
  return L.divIcon({
    className: `map-marker ${className}`,
    html: `<span aria-hidden="true">${label}</span>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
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

function ZoomControls({ language }) {
  const map = useMap();
  const zoomIn = language === "kn" ? "ನಕ್ಷೆಯನ್ನು ಹತ್ತಿರ ಮಾಡಿ" : "Zoom in";
  const zoomOut = language === "kn" ? "ನಕ್ಷೆಯನ್ನು ದೂರ ಮಾಡಿ" : "Zoom out";

  return (
    <div
      className="map-zoom-controls"
      role="group"
      aria-label={language === "kn" ? "ನಕ್ಷೆ ಗಾತ್ರ ನಿಯಂತ್ರಣ" : "Map zoom controls"}
    >
      <button type="button" onClick={() => map.zoomIn()}>
        <span className="map-zoom-glyph plus" aria-hidden="true" />
        <span className="visually-hidden">{zoomIn}</span>
      </button>
      <button type="button" onClick={() => map.zoomOut()}>
        <span className="map-zoom-glyph minus" aria-hidden="true" />
        <span className="visually-hidden">{zoomOut}</span>
      </button>
    </div>
  );
}

function featureStyle(feature) {
  const category = feature?.properties?.category;
  const style = categoryStyles[category] || { color: "#334155", fillColor: "#94a3b8" };
  return {
    color: style.color,
    fillColor: style.fillColor,
    fillOpacity: 0.42,
    opacity: 0.9,
    weight: 2,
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
  return L.marker(latlng, {
    icon: textIcon(symbol.label, symbol.className),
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
    properties.radius_m
      ? language === "kn"
        ? `${properties.radius_m} ಮೀ ಸಂವೇದನಾಶೀಲ ವಲಯದ ವ್ಯಾಪ್ತಿ`
        : `${properties.radius_m} m sensitive-zone buffer`
      : "",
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

function coordinateText(point, label, language) {
  if (!point) {
    return language === "kn" ? `${label}: ಆಯ್ಕೆ ಆಗಿಲ್ಲ` : `${label}: not selected`;
  }
  return `${label}: ${Number(point.lat).toFixed(5)}, ${Number(point.lon).toFixed(5)}`;
}

function routeDescription(route, start, end, language) {
  if (!route) {
    return language === "kn"
      ? `ರಸ್ತೆ ಮಾರ್ಗವನ್ನು ಇನ್ನೂ ಲೆಕ್ಕಿಸಲಾಗಿಲ್ಲ. ${coordinateText(start, "ಆರಂಭ", language)} · ${coordinateText(end, "ಗಮ್ಯಸ್ಥಾನ", language)}.`
      : `No street route has been calculated. ${coordinateText(start, "Start", language)} · ${coordinateText(end, "Destination", language)}.`;
  }
  const roads = route.step_names?.length
    ? route.step_names.join(language === "kn" ? ", ನಂತರ " : ", then ")
    : language === "kn"
      ? "ರಸ್ತೆ ಹೆಸರುಗಳನ್ನು ಸೇವೆ ನೀಡಿಲ್ಲ"
      : "Street names were not supplied by the routing service";
  return language === "kn"
    ? `${coordinateText(start, "ಆರಂಭ", language)} · ${coordinateText(end, "ಗಮ್ಯಸ್ಥಾನ", language)}. ಮಾರ್ಗ ${Math.round(route.distance_m)} ಮೀಟರ್. ರಸ್ತೆ ಹೆಸರುಗಳು: ${roads}.`
    : `${coordinateText(start, "Start", language)} · ${coordinateText(end, "Destination", language)}. Road route ${Math.round(route.distance_m)} metres. Named roads in order: ${roads}.`;
}

export function MapPanel({ features, route, start, end, onChooseLocation, language }) {
  const mapId = useId();
  const instructionsId = `${mapId}-map-instructions`;
  const routeDescriptionId = `${mapId}-map-route-description`;
  const featureCollection = useMemo(
    () => ({ type: "FeatureCollection", features: features || [] }),
    [features],
  );
  const featureKey = useMemo(
    () =>
      (features || [])
        .map(
          (feature) =>
            `${feature.id}:${JSON.stringify(feature.geometry?.coordinates)}:${JSON.stringify(feature.properties)}`,
        )
        .join("|"),
    [features],
  );

  return (
    <div className="map-frame">
      <MapContainer
        center={CENTER}
        zoom={13}
        minZoom={11}
        maxZoom={18}
        scrollWheelZoom
        keyboard
        zoomControl={false}
        role="region"
        aria-label={
          language === "kn"
            ? "ಶಿವಮೊಗ್ಗದ ಓಪನ್‌ಸ್ಟ್ರೀಟ್‌ಮ್ಯಾಪ್"
            : "OpenStreetMap of Shivamogga and nearby places"
        }
        aria-describedby={`${instructionsId} ${routeDescriptionId}`}
        className="map-canvas"
      >
        <ZoomControls language={language} />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
        />
        <MapClickHandler onChooseLocation={onChooseLocation} />
        {features?.length > 0 && (
          <GeoJSON
            key={`features-${featureKey}`}
            data={featureCollection}
            style={featureStyle}
            pointToLayer={(feature, latlng) => pointToLayer(feature, latlng, language)}
            onEachFeature={(feature, layer) => bindFeatureDescription(feature, layer, language)}
          />
        )}
        {route?.geometry && (
          <GeoJSON
            key={`route-${route.geometry.coordinates.length}`}
            data={{
              type: "Feature",
              properties: { category: "snapped_route" },
              geometry: route.geometry,
            }}
            style={() => ({
              color: "#6d28d9",
              opacity: 0.95,
              weight: 5,
            })}
          />
        )}
        {start && (
          <Marker
            position={[Number(start.lat), Number(start.lon)]}
            icon={textIcon("A", "start-marker")}
            keyboard={false}
            interactive={false}
          />
        )}
        {end && (
          <Marker
            position={[Number(end.lat), Number(end.lon)]}
            icon={textIcon("B", "end-marker")}
            keyboard={false}
            interactive={false}
          />
        )}
      </MapContainer>
      <p id={instructionsId} className="map-instructions">
        {language === "kn"
          ? "ನಕ್ಷೆಯನ್ನು ನೋಡಲು ಕೀಬೋರ್ಡ್ ನಿಯಂತ್ರಣಗಳನ್ನು ಬಳಸಿ. ಸ್ಥಳ ಆಯ್ಕೆ ಮಾಡಲು ಕೆಳಗಿನ ಆರಂಭ ಅಥವಾ ಗಮ್ಯಸ್ಥಾನ ಬಟನ್ ಒತ್ತಿ ನಕ್ಷೆಯನ್ನು ಕ್ಲಿಕ್ ಮಾಡಿ; ಅಥವಾ ಅಕ್ಷಾಂಶ ಮತ್ತು ರೇಖಾಂಶವನ್ನು ನಮೂದಿಸಿ."
          : "Use the map controls to explore. To set a route location, choose “Select start on map” or “Select destination on map,” then click the map. You can also enter coordinates in the labelled fields below."}
      </p>
      <p id={routeDescriptionId} className="map-instructions">
        {routeDescription(route, start, end, language)}
      </p>
    </div>
  );
}
