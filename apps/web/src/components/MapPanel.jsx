import { useMemo } from "react";
import L from "leaflet";
import { GeoJSON, MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";

const CENTER = [13.9299, 75.5681];

const categoryStyles = {
  hospital: { color: "#075985", fillColor: "#38bdf8" },
  school: { color: "#713f12", fillColor: "#facc15" },
  water: { color: "#164e63", fillColor: "#67e8f9" },
  river: { color: "#164e63", fillColor: "#67e8f9" },
};

const markerSymbols = {
  hospital: { label: "H", className: "hospital-marker" },
  school: { label: "S", className: "school-marker" },
  water: { label: "W", className: "water-marker" },
  river: { label: "R", className: "river-marker" },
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

function pointToLayer(feature, latlng) {
  const category = feature?.properties?.category;
  const symbol = markerSymbols[category] || {
    label: "?",
    className: "other-marker",
  };
  return L.marker(latlng, {
    icon: textIcon(symbol.label, symbol.className),
    keyboard: false,
    interactive: false,
  });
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
  const featureCollection = useMemo(
    () => ({ type: "FeatureCollection", features: features || [] }),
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
        aria-describedby="map-instructions map-route-description"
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
            key={`osm-${features.length}-${features[0]?.id || "features"}`}
            data={featureCollection}
            style={featureStyle}
            pointToLayer={pointToLayer}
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
      <p id="map-instructions" className="map-instructions">
        {language === "kn"
          ? "ನಕ್ಷೆಯನ್ನು ನೋಡಲು ಕೀಬೋರ್ಡ್ ನಿಯಂತ್ರಣಗಳನ್ನು ಬಳಸಿ. ಸ್ಥಳ ಆಯ್ಕೆ ಮಾಡಲು ಕೆಳಗಿನ ಆರಂಭ ಅಥವಾ ಗಮ್ಯಸ್ಥಾನ ಬಟನ್ ಒತ್ತಿ ನಕ್ಷೆಯನ್ನು ಕ್ಲಿಕ್ ಮಾಡಿ; ಅಥವಾ ಅಕ್ಷಾಂಶ ಮತ್ತು ರೇಖಾಂಶವನ್ನು ನಮೂದಿಸಿ."
          : "Use the map controls to explore. To set a route location, choose “Select start on map” or “Select destination on map,” then click the map. You can also enter coordinates in the labelled fields below."}
      </p>
      <p id="map-route-description" className="map-instructions">
        {routeDescription(route, start, end, language)}
      </p>
    </div>
  );
}
