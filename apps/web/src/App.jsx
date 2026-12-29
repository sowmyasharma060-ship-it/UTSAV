import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapPanel } from "./components/MapPanel.jsx";
import { VoiceAssist } from "./components/VoiceAssist.jsx";
import { VoiceToText } from "./components/VoiceToText.jsx";
import { TrackingAdmin } from "./components/TrackingAdmin.jsx";
import { TrackingPage } from "./components/TrackingPage.jsx";
import { FieldOperationsPanel } from "./components/FieldOperationsPanel.jsx";
import { apiFetch } from "./lib/api.js";

const SERVICE_AREA = {
  south: 13.88,
  west: 75.52,
  north: 13.98,
  east: 75.63,
};

const EMPTY_COORDINATE = { lat: "", lon: "" };

function getTrackingToken() {
  const match = window.location.hash.match(/^#\/track\/([A-Za-z0-9_-]{40,})$/);
  return match?.[1] || null;
}

const UI_COPY = {
  en: {
    skip: "Skip to main content",
    nav: "Main navigation",
    brand: "Shivamogga Event Safety",
    liveMap: "Live map",
    routeSimulation: "Route simulation",
    apiDocs: "API documentation",
    development: "LOCAL DEVELOPMENT · SIMULATION ONLY",
    title: "Plan an event route",
    intro:
      "Explore real map data, check a road-snapped route, and run a clearly labelled simulation. This is a development tool, not a live emergency service.",
    safety: "Safety notice",
    safetyText:
      "A route is not certified safe unless verified hazard data is available and an authorised officer reviews it.",
    mapEyebrow: "LIVE GIS DATA",
    mapTitle: "Shivamogga map",
    refresh: "Refresh map places",
    loadingPlaces: "Loading live OpenStreetMap places.",
    cachedPlaces: "Showing cached OpenStreetMap places. They may be out of date.",
    livePlaces: "Showing live OpenStreetMap places.",
    mapUnavailable: "OpenStreetMap places are unavailable.",
    loadingMap: "Loading places from OpenStreetMap.",
    socketFailed: "A live simulation update could not be read.",
    socketUnavailable: "Live alert connection is unavailable. Simulation API results remain available.",
    cached: "Cached data",
    live: "Live API data",
    liveSource: "Live response",
    cachedSource: "Cached response",
    routeEyebrow: "REAL STREET ROUTING",
    routeTitle: "Choose a start and destination",
    routeHelp:
      "Select a pin on the map or enter coordinates. The route request is sent to OSRM; if it is unavailable, no straight-line route is substituted.",
    required: "required",
    coordinatesMissing: "Choose both route locations before continuing.",
    invalidCoordinates:
      "Choose both locations on the map or enter valid coordinates within the Shivamogga service area.",
    invalidRun:
      "Choose both locations on the map or enter valid coordinates before running a simulation.",
    invalidRoute:
      "Choose both locations on the map or enter valid coordinates before checking a route.",
    requiredFields: "Check the highlighted required fields before continuing.",
    eventName: "Event or pandal name",
    idolHeight: "Idol height (metres)",
    trailerHeight: "Trailer height (metres)",
    heightHelp:
      "Heights are recorded for the simulation only. They do not replace a measured clearance assessment.",
    start: "Start",
    destination: "Destination",
    startLocation: "Start location",
    destinationLocation: "Destination location",
    selectStart: "Select start on map",
    selectDestination: "Select destination on map",
    pickStart: "Select the start location on the map, or enter its coordinates in the fields.",
    pickDestination: "Select the destination location on the map, or enter its coordinates in the fields.",
    selectStartPrompt: "Select the start on the map.",
    selectDestinationPrompt: "Select the destination on the map.",
    latitude: "Latitude",
    longitude: "Longitude",
    coordHelp: "Use a map pin or enter a location within the Shivamogga service area.",
    checkRoute: "Check street route",
    runSimulation: "Run live-data simulation",
    confirmReplacePandalName: "Replace the existing pandal name with the selected voice text?",
    pandalNameTarget: "Pandal name",
    working: "Working…",
    reset: "Reset simulation data",
    routeRequested: "Requesting a street route from OSRM.",
    routeLoaded: (distance) => `Street route loaded from OSRM. Distance ${distance} metres.`,
    routeFailed: "The street route could not be loaded.",
    simulationRunning: "Running the route simulation with OSRM, OpenStreetMap, and PostGIS.",
    simulationSaved: (distance, places, hazard) =>
      `Simulation saved. OSRM route is ${distance} metres. ${places} mapped places are within 150 metres. Hazard assessment: ${hazard}.`,
    simulationFailed: "The simulation did not complete.",
    resetConfirm:
      "Reset simulation data? This permanently removes simulation runs and test GPS pings only. Live and cached OpenStreetMap data is kept. This cannot be undone.",
    resetCancelled: "Simulation reset cancelled.",
    resetDone: (runs, features, changed) =>
      `Reset complete. Removed ${runs} simulation runs and ${features} temporary reference features. Operational records changed: ${changed}.`,
    resetFailed: "Simulation data could not be reset.",
    run: "SIMULATED RUN",
    isolated: "ISOLATED FROM OPERATIONAL RECORDS",
    simulationBadge: "SIMULATION · Live OSM / OSRM · PostGIS",
    event: "Event",
    routeLength: "Route length",
    driveTime: "Estimated drive time",
    osmLayer: "OSM layer",
    nearbyPlaces: "Nearby listed places",
    fromRoute: "from route",
    hazardAssessment: "Hazard assessment",
    hazardsFoundLabel: "Verified hazards found",
    hazardUnknownLabel: "Unknown; not certified safe",
    hazardsFound: "Verified hazards found; an officer must review the route.",
    hazardUnknown: "No verified MESCOM hazard data is available; this route is not certified safe.",
    mappedWithin: "Mapped places within 150 metres of this route",
    testOffRoute: "Test simulated GPS point 70 m off route",
    routeSummary: "OSRM street route",
    distance: "Distance",
    estimate: "Estimated drive time",
    routeDisclaimer:
      "This is a route estimate, not an officer-approved procession plan.",
    mapLegend: "Map feature legend",
    legendStart: "A · Start",
    legendDestination: "B · Destination",
    legendHospital: "H · Hospital",
    legendSchool: "S · School",
    legendWater: "W · Water",
    legendRiver: "R · River",
    legendOther: "? · Other place",
    legendRoute: "OSRM street route",
    readMap: (count) => `Read map places as a text list (${count})`,
    noPlaces: "No OpenStreetMap place data is currently available.",
    unnamed: "Unnamed place",
    otherPlace: "Other place",
    showMore: (shown, total) => `Show more places (${shown} of ${total})`,
    attribution: "Map tiles and mapped features: © OpenStreetMap contributors.",
    footer:
      "Local demo only. Field reports, SOS, and force assignments are prototypes; this system is not authenticated for live dispatch.",
    sensitiveZoneAlert:
      "ENTERING SENSITIVE RELIGIOUS ZONE — DJ/SOUND MUST BE OFF",
    sensitiveZoneUnavailable:
      "Sensitive-religious GIS data is unavailable. An officer must manually verify this route.",
    sensitiveZoneClear:
      "No mapped sensitive religious site is within 100 m of this route; OpenStreetMap coverage is not exhaustive.",
    exploreApi: "Explore the API",
    offRouteAlert: (distance, threshold) =>
      `Off-route alert: simulated GPS point is ${distance} metres from the route, beyond the ${threshold} metre limit.`,
    pingSaved: (distance) =>
      `Simulated GPS ping saved. PostGIS measured ${distance} metres from route.`,
    gpsFailed: "The simulated GPS check failed.",
    technicalDetails: "Technical details",
    statusReady: "Ready.",
  },
  kn: {
    skip: "ಮುಖ್ಯ ವಿಷಯಕ್ಕೆ ಹೋಗಿ",
    nav: "ಮುಖ್ಯ ನ್ಯಾವಿಗೇಶನ್",
    brand: "ಶಿವಮೊಗ್ಗ ಉತ್ಸವ ಸುರಕ್ಷತೆ",
    liveMap: "ನೇರ ನಕ್ಷೆ",
    routeSimulation: "ಮಾರ್ಗ ಸಿಮ್ಯುಲೇಶನ್",
    apiDocs: "API ದಾಖಲೆಗಳು",
    development: "ಸ್ಥಳೀಯ ಅಭಿವೃದ್ಧಿ · ಸಿಮ್ಯುಲೇಶನ್ ಮಾತ್ರ",
    title: "ಉತ್ಸವದ ಮಾರ್ಗ ಯೋಜಿಸಿ",
    intro:
      "ನೈಜ ನಕ್ಷೆ ನೋಡಿ, ರಸ್ತೆ ಮಾರ್ಗ ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಗುರುತಿಸಿದ ಸಿಮ್ಯುಲೇಶನ್ ನಡೆಸಿ. ಇದು ಅಭಿವೃದ್ಧಿ ಸಾಧನ; ತುರ್ತು ಸೇವೆಯಲ್ಲ.",
    safety: "ಸುರಕ್ಷತಾ ಸೂಚನೆ",
    safetyText:
      "ಪರಿಶೀಲಿಸಿದ ಅಪಾಯದ ಮಾಹಿತಿ ಮತ್ತು ಅಧಿಕೃತ ಅಧಿಕಾರಿಯ ಪರಿಶೀಲನೆ ಇಲ್ಲದೆ ಈ ಮಾರ್ಗ ಸುರಕ್ಷಿತವೆಂದು ಪ್ರಮಾಣೀಕರಿಸಲಾಗುವುದಿಲ್ಲ.",
    mapEyebrow: "ನೇರ GIS ಮಾಹಿತಿ",
    mapTitle: "ಶಿವಮೊಗ್ಗ ನಕ್ಷೆ",
    refresh: "ನಕ್ಷೆಯ ಸ್ಥಳಗಳನ್ನು ಮರುಲೋಡ್ ಮಾಡಿ",
    loadingPlaces: "ನೇರ OpenStreetMap ಸ್ಥಳಗಳನ್ನು ಲೋಡ್ ಮಾಡಲಾಗುತ್ತಿದೆ.",
    cachedPlaces: "ಸಂಗ್ರಹಿಸಿದ OpenStreetMap ಸ್ಥಳಗಳು ತೋರಿಸಲಾಗಿದೆ. ಮಾಹಿತಿ ಹಳೆಯದಾಗಿರಬಹುದು.",
    livePlaces: "ನೇರ OpenStreetMap ಸ್ಥಳಗಳು ತೋರಿಸಲಾಗಿದೆ.",
    mapUnavailable: "OpenStreetMap ಸ್ಥಳಗಳು ಲಭ್ಯವಿಲ್ಲ.",
    loadingMap: "OpenStreetMap ಸ್ಥಳಗಳನ್ನು ಲೋಡ್ ಮಾಡಲಾಗುತ್ತಿದೆ.",
    socketFailed: "ನೇರ ಸಿಮ್ಯುಲೇಶನ್ ಮಾಹಿತಿ ಓದಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.",
    socketUnavailable: "ನೇರ ಎಚ್ಚರಿಕೆ ಸಂಪರ್ಕ ಲಭ್ಯವಿಲ್ಲ. ಸಿಮ್ಯುಲೇಶನ್ API ಫಲಿತಾಂಶಗಳು ಲಭ್ಯವಿವೆ.",
    cached: "ಸಂಗ್ರಹಿಸಿದ ಮಾಹಿತಿ",
    live: "ನೇರ API ಮಾಹಿತಿ",
    liveSource: "ನೇರ ಮಾಹಿತಿ",
    cachedSource: "ಸಂಗ್ರಹಿಸಿದ ಮಾಹಿತಿ",
    routeEyebrow: "ನೈಜ ರಸ್ತೆ ಮಾರ್ಗ",
    routeTitle: "ಆರಂಭ ಮತ್ತು ಗಮ್ಯಸ್ಥಾನ ಆಯ್ಕೆಮಾಡಿ",
    routeHelp:
      "ನಕ್ಷೆಯಲ್ಲಿ ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಿ ಅಥವಾ ನಿರ್ದೇಶಾಂಕ ನಮೂದಿಸಿ. ಮಾರ್ಗಕ್ಕಾಗಿ OSRM ಬಳಸಲಾಗುತ್ತದೆ; ಅದು ಲಭ್ಯವಿಲ್ಲದಿದ್ದರೆ ನೇರ ರೇಖೆ ತೋರಿಸುವುದಿಲ್ಲ.",
    required: "ಅಗತ್ಯ",
    coordinatesMissing: "ಮುಂದುವರಿಯಲು ಆರಂಭ ಮತ್ತು ಗಮ್ಯಸ್ಥಾನ ಆಯ್ಕೆಮಾಡಿ.",
    invalidCoordinates:
      "ನಕ್ಷೆಯಲ್ಲಿ ಆರಂಭ ಮತ್ತು ಗಮ್ಯಸ್ಥಾನ ಆಯ್ಕೆಮಾಡಿ ಅಥವಾ ಶಿವಮೊಗ್ಗ ವ್ಯಾಪ್ತಿಯ ಸರಿಯಾದ ನಿರ್ದೇಶಾಂಕ ನಮೂದಿಸಿ.",
    invalidRun:
      "ಸಿಮ್ಯುಲೇಶನ್‌ಗಾಗಿ ನಕ್ಷೆಯಲ್ಲಿ ಎರಡೂ ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಿ ಅಥವಾ ಸರಿಯಾದ ನಿರ್ದೇಶಾಂಕ ನಮೂದಿಸಿ.",
    invalidRoute:
      "ಮಾರ್ಗ ಪರಿಶೀಲಿಸಲು ನಕ್ಷೆಯಲ್ಲಿ ಎರಡೂ ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಿ ಅಥವಾ ಸರಿಯಾದ ನಿರ್ದೇಶಾಂಕ ನಮೂದಿಸಿ.",
    requiredFields: "ಗುರುತಿಸಿದ ಅಗತ್ಯ ನಮೂದುಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.",
    eventName: "ಉತ್ಸವ ಅಥವಾ ಪಂಡಾಲ್ ಹೆಸರು",
    idolHeight: "ವಿಗ್ರಹದ ಎತ್ತರ (ಮೀಟರ್)",
    trailerHeight: "ಟ್ರೇಲರ್ ಎತ್ತರ (ಮೀಟರ್)",
    heightHelp:
      "ಎತ್ತರಗಳು ಸಿಮ್ಯುಲೇಶನ್‌ಗಾಗಿ ಮಾತ್ರ. ಸ್ಥಳದಲ್ಲಿನ ತೆರವು ಅಳತೆಯ ಬದಲಿಯಾಗುವುದಿಲ್ಲ.",
    start: "ಆರಂಭ",
    destination: "ಗಮ್ಯಸ್ಥಾನ",
    startLocation: "ಆರಂಭದ ಸ್ಥಳ",
    destinationLocation: "ಗಮ್ಯಸ್ಥಾನ",
    selectStart: "ನಕ್ಷೆಯಲ್ಲಿ ಆರಂಭ ಆಯ್ಕೆಮಾಡಿ",
    selectDestination: "ನಕ್ಷೆಯಲ್ಲಿ ಗಮ್ಯಸ್ಥಾನ ಆಯ್ಕೆಮಾಡಿ",
    pickStart: "ನಕ್ಷೆಯಲ್ಲಿ ಆರಂಭದ ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಿ ಅಥವಾ ನಿರ್ದೇಶಾಂಕ ನಮೂದಿಸಿ.",
    pickDestination: "ನಕ್ಷೆಯಲ್ಲಿ ಗಮ್ಯಸ್ಥಾನ ಆಯ್ಕೆಮಾಡಿ ಅಥವಾ ನಿರ್ದೇಶಾಂಕ ನಮೂದಿಸಿ.",
    selectStartPrompt: "ನಕ್ಷೆಯಲ್ಲಿ ಆರಂಭದ ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಿ.",
    selectDestinationPrompt: "ನಕ್ಷೆಯಲ್ಲಿ ಗಮ್ಯಸ್ಥಾನ ಆಯ್ಕೆಮಾಡಿ.",
    latitude: "ಅಕ್ಷಾಂಶ",
    longitude: "ರೇಖಾಂಶ",
    coordHelp: "ನಕ್ಷೆ ಪಿನ್ ಬಳಸಿ ಅಥವಾ ಶಿವಮೊಗ್ಗ ಸೇವಾ ವ್ಯಾಪ್ತಿಯ ಸ್ಥಳ ನಮೂದಿಸಿ.",
    checkRoute: "ರಸ್ತೆ ಮಾರ್ಗ ಪರಿಶೀಲಿಸಿ",
    runSimulation: "ನೇರ ಮಾಹಿತಿ ಸಿಮ್ಯುಲೇಶನ್ ನಡೆಸಿ",
    confirmReplacePandalName: "ಆಯ್ಕೆ ಮಾಡಿದ ಧ್ವನಿ ಪಠ್ಯದಿಂದ ಈಗಿರುವ ಪಂಡಾಲ್ ಹೆಸರನ್ನು ಬದಲಾಯಿಸಬೇಕೆ?",
    pandalNameTarget: "ಪಂಡಾಲ್ ಹೆಸರು",
    working: "ಕೆಲಸ ನಡೆಯುತ್ತಿದೆ…",
    reset: "ಸಿಮ್ಯುಲೇಶನ್ ಮಾಹಿತಿಯನ್ನು ಅಳಿಸಿ",
    routeRequested: "OSRM ನಿಂದ ರಸ್ತೆ ಮಾರ್ಗ ಕೇಳಲಾಗುತ್ತಿದೆ.",
    routeLoaded: (distance) => `OSRM ರಸ್ತೆ ಮಾರ್ಗ ಸಿದ್ಧವಾಗಿದೆ. ದೂರ ${distance} ಮೀಟರ್.`,
    routeFailed: "ರಸ್ತೆ ಮಾರ್ಗ ಲೋಡ್ ಆಗಲಿಲ್ಲ.",
    simulationRunning: "OSRM, OpenStreetMap ಮತ್ತು PostGIS ಬಳಸಿ ಮಾರ್ಗ ಸಿಮ್ಯುಲೇಶನ್ ನಡೆಯುತ್ತಿದೆ.",
    simulationSaved: (distance, places, hazard) =>
      `ಸಿಮ್ಯುಲೇಶನ್ ಉಳಿಸಲಾಗಿದೆ. ಮಾರ್ಗ ${distance} ಮೀಟರ್. 150 ಮೀಟರ್ ವ್ಯಾಪ್ತಿಯಲ್ಲಿ ${places} ನಕ್ಷೆ ಸ್ಥಳಗಳಿವೆ. ಅಪಾಯ ಪರಿಶೀಲನೆ: ${hazard}.`,
    simulationFailed: "ಸಿಮ್ಯುಲೇಶನ್ ಪೂರ್ಣಗೊಳ್ಳಲಿಲ್ಲ.",
    resetConfirm:
      "ಸಿಮ್ಯುಲೇಶನ್ ಮಾಹಿತಿ ಅಳಿಸಬೇಕೇ? ಸಿಮ್ಯುಲೇಶನ್ ಮತ್ತು ಪರೀಕ್ಷಾ GPS ಪಿಂಗ್‌ಗಳು ಮಾತ್ರ ಶಾಶ್ವತವಾಗಿ ಅಳಿಯುತ್ತವೆ. ನೇರ ಮತ್ತು ಸಂಗ್ರಹಿತ OpenStreetMap ಮಾಹಿತಿ ಉಳಿಯುತ್ತದೆ. ಇದನ್ನು ಹಿಂದಕ್ಕೆ ಪಡೆಯಲಾಗುವುದಿಲ್ಲ.",
    resetCancelled: "ಸಿಮ್ಯುಲೇಶನ್ ಅಳಿಸುವಿಕೆ ರದ್ದಾಗಿದೆ.",
    resetDone: (runs, features, changed) =>
      `ಅಳಿಸುವಿಕೆ ಪೂರ್ಣ. ${runs} ಸಿಮ್ಯುಲೇಶನ್ ಮತ್ತು ${features} ತಾತ್ಕಾಲಿಕ ನಕ್ಷೆ ಸ್ಥಳಗಳು ಅಳಿಸಲ್ಪಟ್ಟಿವೆ. ಕಾರ್ಯಾಚರಣೆಯ ದಾಖಲೆ ಬದಲಾವಣೆ: ${changed}.`,
    resetFailed: "ಸಿಮ್ಯುಲೇಶನ್ ಮಾಹಿತಿ ಅಳಿಸಲಾಗಲಿಲ್ಲ.",
    run: "ಸಿಮ್ಯುಲೇಶನ್ ಚಾಲನೆ",
    isolated: "ಕಾರ್ಯಾಚರಣೆಯ ದಾಖಲೆಗಳಿಂದ ಪ್ರತ್ಯೇಕವಾಗಿದೆ",
    simulationBadge: "ಸಿಮ್ಯುಲೇಶನ್ · ನೇರ OSM / OSRM · PostGIS",
    event: "ಉತ್ಸವ",
    routeLength: "ಮಾರ್ಗದ ಉದ್ದ",
    driveTime: "ಅಂದಾಜು ಪ್ರಯಾಣ ಸಮಯ",
    osmLayer: "OSM ಮಾಹಿತಿ",
    cachedParen: " (ಸಂಗ್ರಹಿತ)",
    liveParen: " (ನೇರ ಪ್ರತಿಕ್ರಿಯೆ)",
    nearbyPlaces: "ಹತ್ತಿರದ ಸ್ಥಳಗಳ ಸಂಖ್ಯೆ",
    fromRoute: "ಮಾರ್ಗದಿಂದ",
    hazardAssessment: "ಅಪಾಯ ಪರಿಶೀಲನೆ",
    hazardsFoundLabel: "ಪರಿಶೀಲಿಸಿದ ಅಪಾಯಗಳು ಕಂಡುಬಂದಿವೆ",
    hazardUnknownLabel: "ತಿಳಿದಿಲ್ಲ; ಸುರಕ್ಷಿತವೆಂದು ಪ್ರಮಾಣೀಕರಿಸಿಲ್ಲ",
    hazardsFound: "ಪರಿಶೀಲಿಸಿದ ಅಪಾಯಗಳಿವೆ; ಅಧಿಕಾರಿಯು ಮಾರ್ಗ ಪರಿಶೀಲಿಸಬೇಕು.",
    hazardUnknown: "ಪರಿಶೀಲಿಸಿದ MESCOM ಅಪಾಯ ಮಾಹಿತಿ ಇಲ್ಲ; ಈ ಮಾರ್ಗ ಸುರಕ್ಷಿತವೆಂದು ಪ್ರಮಾಣೀಕರಿಸಿಲ್ಲ.",
    mappedWithin: "ಮಾರ್ಗದ 150 ಮೀಟರ್ ವ್ಯಾಪ್ತಿಯ ನಕ್ಷೆ ಸ್ಥಳಗಳು",
    testOffRoute: "ಮಾರ್ಗದಿಂದ 70 ಮೀ ದೂರದ ಕೃತಕ GPS ಪರೀಕ್ಷೆ",
    routeSummary: "OSRM ರಸ್ತೆ ಮಾರ್ಗ",
    distance: "ದೂರ",
    estimate: "ಅಂದಾಜು ಪ್ರಯಾಣ ಸಮಯ",
    routeDisclaimer:
      "ಇದು ಮಾರ್ಗದ ಅಂದಾಜು ಮಾತ್ರ; ಅಧಿಕಾರಿ ಅನುಮೋದಿಸಿದ ಮೆರವಣಿಗೆ ಯೋಜನೆಯಲ್ಲ.",
    mapLegend: "ನಕ್ಷೆಯ ಗುರುತುಗಳ ವಿವರಣೆ",
    legendStart: "A · ಆರಂಭ",
    legendDestination: "B · ಗಮ್ಯಸ್ಥಾನ",
    legendHospital: "H · ಆಸ್ಪತ್ರೆ",
    legendSchool: "S · ಶಾಲೆ",
    legendWater: "W · ನೀರು",
    legendRiver: "R · ನದಿ",
    legendOther: "? · ಇತರೆ ಸ್ಥಳ",
    legendRoute: "OSRM ರಸ್ತೆ ಮಾರ್ಗ",
    readMap: (count) => `ನಕ್ಷೆ ಸ್ಥಳಗಳನ್ನು ಪಟ್ಟಿ ರೂಪದಲ್ಲಿ ಓದಿ (${count})`,
    noPlaces: "OpenStreetMap ಸ್ಥಳ ಮಾಹಿತಿ ಈಗ ಲಭ್ಯವಿಲ್ಲ.",
    unnamed: "ಹೆಸರಿಲ್ಲದ ಸ್ಥಳ",
    otherPlace: "ಇತರೆ ಸ್ಥಳ",
    showMore: (shown, total) => `ಇನ್ನಷ್ಟು ಸ್ಥಳ ತೋರಿಸಿ (${shown} / ${total})`,
    attribution: "ನಕ್ಷೆ ಮತ್ತು ಸ್ಥಳಗಳ ಮಾಹಿತಿ: © OpenStreetMap ಕೊಡುಗೆದಾರರು.",
    footer:
      "ಸ್ಥಳೀಯ ಡೆಮೊ ಮಾತ್ರ. ಕ್ಷೇತ್ರ ವರದಿ, SOS ಮತ್ತು ಪಡೆ ನಿಯೋಜನೆ ಮಾದರಿ ಕಾರ್ಯಪ್ರವಾಹಗಳು; ನೇರ ನಿಯೋಜನೆಗೆ ದೃಢೀಕೃತ ವ್ಯವಸ್ಥೆಯಲ್ಲ.",
    sensitiveZoneAlert:
      "ಸಂವೇದನಾಶೀಲ ಧಾರ್ಮಿಕ ವಲಯ ಪ್ರವೇಶ — DJ/ಧ್ವನಿ ನಿಲ್ಲಿಸಿ",
    sensitiveZoneUnavailable:
      "ಸಂವೇದನಾಶೀಲ ಧಾರ್ಮಿಕ GIS ಮಾಹಿತಿ ಲಭ್ಯವಿಲ್ಲ. ಅಧಿಕಾರಿಯು ಮಾರ್ಗವನ್ನು ಕೈಯಾರೆ ಪರಿಶೀಲಿಸಬೇಕು.",
    sensitiveZoneClear:
      "ಈ ಮಾರ್ಗದ 100 ಮೀಟರ್ ಒಳಗೆ ಮ್ಯಾಪ್ ಮಾಡಿದ ಧಾರ್ಮಿಕ ಸ್ಥಳ ಕಂಡಿಲ್ಲ; OpenStreetMap ಮಾಹಿತಿ ಸಂಪೂರ್ಣವಲ್ಲ.",
    exploreApi: "API ನೋಡಿ",
    offRouteAlert: (distance, threshold) =>
      `ಮಾರ್ಗ ತಪ್ಪಿದ ಎಚ್ಚರಿಕೆ: ಕೃತಕ GPS ಸ್ಥಳ ಮಾರ್ಗದಿಂದ ${distance} ಮೀಟರ್ ದೂರದಲ್ಲಿದೆ; ಮಿತಿ ${threshold} ಮೀಟರ್.`,
    pingSaved: (distance) =>
      `ಕೃತಕ GPS ಪಿಂಗ್ ಉಳಿಸಲಾಗಿದೆ. PostGIS ಮಾರ್ಗದಿಂದ ${distance} ಮೀಟರ್ ಅಂತರ ಅಳೆಯಿತು.`,
    gpsFailed: "ಕೃತಕ GPS ಪರಿಶೀಲನೆ ವಿಫಲವಾಯಿತು.",
    technicalDetails: "ತಾಂತ್ರಿಕ ವಿವರಗಳು",
    statusReady: "ಸಿದ್ಧ.",
  },
};

function isValidCoordinate(point) {
  const lat = Number(point.lat);
  const lon = Number(point.lon);
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= SERVICE_AREA.south &&
    lat <= SERVICE_AREA.north &&
    lon >= SERVICE_AREA.west &&
    lon <= SERVICE_AREA.east
  );
}

function geometryExtent(geometry, language) {
  const points = [];
  function collect(value) {
    if (
      Array.isArray(value) &&
      value.length >= 2 &&
      typeof value[0] === "number" &&
      typeof value[1] === "number"
    ) {
      points.push(value);
      return;
    }
    if (Array.isArray(value)) value.forEach(collect);
  }
  collect(geometry?.coordinates);
  if (!points.length) {
    return language === "kn" ? "ನಕ್ಷೆ ಸ್ಥಳ" : `${geometry?.type || "Map"} feature`;
  }
  if (geometry.type === "Point") {
    return language === "kn"
      ? `ಸ್ಥಳ ${Number(points[0][1]).toFixed(5)}, ${Number(points[0][0]).toFixed(5)}`
      : `Point at ${Number(points[0][1]).toFixed(5)}, ${Number(points[0][0]).toFixed(5)}`;
  }
  const bounds = points.reduce(
    ([south, west, north, east], point) => [
      Math.min(south, point[1]),
      Math.min(west, point[0]),
      Math.max(north, point[1]),
      Math.max(east, point[0]),
    ],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
  const sample = points
    .slice(0, 3)
    .map((point) => `${Number(point[1]).toFixed(5)}, ${Number(point[0]).toFixed(5)}`)
    .join(" → ");
  return language === "kn"
    ? `${geometry.type} · ${points.length} ಬಿಂದುಗಳು. ಮೊದಲ ಬಿಂದುಗಳು: ${sample}. ವ್ಯಾಪ್ತಿ: ${bounds[0].toFixed(5)}–${bounds[2].toFixed(5)} ಅಕ್ಷಾಂಶ, ${bounds[1].toFixed(5)}–${bounds[3].toFixed(5)} ರೇಖಾಂಶ.`
    : `${geometry.type} · ${points.length} vertices. First coordinates: ${sample}. Bounds: latitudes ${bounds[0].toFixed(5)}–${bounds[2].toFixed(5)}, longitudes ${bounds[1].toFixed(5)}–${bounds[3].toFixed(5)}.`;
}

function distanceFromRoutePoint(routeCoordinates) {
  if (routeCoordinates.length < 2) {
    throw new Error("Run a route simulation before testing the GPS alert.");
  }
  const index = Math.floor(routeCoordinates.length / 2);
  const point = routeCoordinates[index];
  const previous = routeCoordinates[Math.max(0, index - 1)];
  const next = routeCoordinates[Math.min(routeCoordinates.length - 1, index + 1)];
  const latitude = point[1];
  const metersPerDegree = 111_320;
  const eastMeters =
    (next[0] - previous[0]) *
    metersPerDegree *
    Math.cos((latitude * Math.PI) / 180);
  const northMeters = (next[1] - previous[1]) * metersPerDegree;
  const length = Math.hypot(eastMeters, northMeters);
  if (!length) {
    throw new Error("The road route is too short to calculate an off-route test.");
  }

  for (const direction of [1, -1]) {
    const offsetEast = (-northMeters / length) * 70 * direction;
    const offsetNorth = (eastMeters / length) * 70 * direction;
    const candidate = {
      lon:
        point[0] +
        offsetEast / (metersPerDegree * Math.cos((latitude * Math.PI) / 180)),
      lat: latitude + offsetNorth / metersPerDegree,
    };
    if (isValidCoordinate(candidate)) return candidate;
  }
  throw new Error("This route is too close to the map edge for a 70 m test point.");
}

function CoordinateFields({ prefix, label, value, onChange, copy }) {
  return (
    <fieldset className="coordinate-fields">
      <legend>{label}</legend>
      <div className="coordinate-grid">
        <label htmlFor={`${prefix}-latitude`}>
          {copy.latitude} <span className="required-label">({copy.required})</span>
          <input
            id={`${prefix}-latitude`}
            type="number"
            inputMode="decimal"
            step="any"
            min={SERVICE_AREA.south}
            max={SERVICE_AREA.north}
            required
            value={value.lat}
            onChange={(event) => onChange({ ...value, lat: event.target.value })}
            aria-describedby={`${prefix}-help`}
          />
        </label>
        <label htmlFor={`${prefix}-longitude`}>
          {copy.longitude} <span className="required-label">({copy.required})</span>
          <input
            id={`${prefix}-longitude`}
            type="number"
            inputMode="decimal"
            step="any"
            min={SERVICE_AREA.west}
            max={SERVICE_AREA.east}
            required
            value={value.lon}
            onChange={(event) => onChange({ ...value, lon: event.target.value })}
            aria-describedby={`${prefix}-help`}
          />
        </label>
      </div>
      <p id={`${prefix}-help`} className="field-help">
        {copy.coordHelp}
      </p>
    </fieldset>
  );
}

function App() {
  const [language, setLanguage] = useState("kn");
  const copy = UI_COPY[language];
  const [trackingToken, setTrackingToken] = useState(getTrackingToken);
  const [features, setFeatures] = useState([]);
  const [osmStatus, setOsmStatus] = useState(UI_COPY.kn.loadingPlaces);
  const [osmSource, setOsmSource] = useState("");
  const [osmLoading, setOsmLoading] = useState(true);
  const [start, setStart] = useState(EMPTY_COORDINATE);
  const [end, setEnd] = useState(EMPTY_COORDINATE);
  const [pandalName, setPandalName] = useState("");
  const [idolHeight, setIdolHeight] = useState("3.5");
  const [trailerHeight, setTrailerHeight] = useState("1.5");
  const [pinTarget, setPinTarget] = useState(null);
  const [route, setRoute] = useState(null);
  const [simulation, setSimulation] = useState(null);
  const [simulationAlert, setSimulationAlert] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [technicalError, setTechnicalError] = useState("");
  const [announcement, setAnnouncement] = useState(UI_COPY.kn.statusReady);
  const [featureLimit, setFeatureLimit] = useState(80);
  const pandalNameInputRef = useRef(null);
  const osmRequestRef = useRef(null);
  const announcedAlertRef = useRef("");
  const copyRef = useRef(copy);
  const languageRef = useRef(language);
  copyRef.current = copy;
  languageRef.current = language;

  const announceOffRouteAlert = useCallback((distance, threshold) => {
    const alertText = copyRef.current.offRouteAlert(distance, threshold);
    if (announcedAlertRef.current === alertText) return;
    announcedAlertRef.current = alertText;
    setSimulationAlert(alertText);
    setAnnouncement(alertText);
  }, []);

  const mapFeatures = useMemo(
    () =>
      features.map((feature) => ({
        ...feature,
        properties: {
          ...feature.properties,
          category: feature.properties?.category || "place",
        },
      })),
    [features],
  );

  const loadOsm = useCallback(async (force = false) => {
    if (osmRequestRef.current && !force) return;
    const activeCopy = copyRef.current;
    setOsmLoading(true);
    setOsmStatus(activeCopy.loadingMap);
    const request = apiFetch("/gis/live-osm");
    osmRequestRef.current = request;
    try {
      const response = await request;
      setFeatures(response.features || []);
      setOsmSource(response.data_source);
      const label =
        response.data_source === "cached_osm"
          ? activeCopy.cachedPlaces
          : activeCopy.livePlaces;
      setOsmStatus(label);
      setAnnouncement(
        languageRef.current === "kn"
          ? `${label} ${response.features.length} ಸ್ಥಳಗಳು ಲೋಡ್ ಆಗಿವೆ.`
          : `${label} ${response.features.length} places loaded.`,
      );
      setError("");
      setTechnicalError("");
    } catch (requestError) {
      setOsmStatus(activeCopy.mapUnavailable);
      setError(activeCopy.mapUnavailable);
      setTechnicalError(requestError.message);
      setAnnouncement(activeCopy.mapUnavailable);
    } finally {
      if (osmRequestRef.current === request) osmRequestRef.current = null;
      setOsmLoading(false);
    }
  }, []);

  useEffect(() => {
    function syncTrackingRoute() {
      setTrackingToken(getTrackingToken());
    }
    window.addEventListener("hashchange", syncTrackingRoute);
    return () => window.removeEventListener("hashchange", syncTrackingRoute);
  }, []);

  useEffect(() => {
    if (trackingToken) return undefined;
    loadOsm();
    return undefined;
  }, [loadOsm, trackingToken]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    if (!simulation?.run_id || !("WebSocket" in window)) return undefined;
    const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(
      `${scheme}//${window.location.host}/api/simulation/runs/${simulation.run_id}/events`,
    );
    socket.onmessage = (message) => {
      try {
        const event = JSON.parse(message.data);
        if (event.type === "OFF_ROUTE_ALERT") {
          announceOffRouteAlert(
            event.distance_from_route_m,
            event.threshold_m,
          );
        }
      } catch {
        setAnnouncement(copyRef.current.socketFailed);
      }
    };
    socket.onerror = () => {
      setAnnouncement(copyRef.current.socketUnavailable);
    };
    return () => socket.close();
  }, [announceOffRouteAlert, simulation?.run_id]);

  function announce(text) {
    setAnnouncement(text);
  }

  function applyVoiceText(value) {
    if (
      pandalName.trim() &&
      pandalName.trim() !== value.trim() &&
      !window.confirm(copy.confirmReplacePandalName)
    ) {
      return false;
    }
    setPandalName(value);
    window.requestAnimationFrame(() => pandalNameInputRef.current?.focus());
    return true;
  }

  function clearError() {
    setError("");
    setTechnicalError("");
  }

  function chooseOnMap(latlng) {
    if (!pinTarget) return;
    const value = {
      lat: latlng.lat.toFixed(6),
      lon: latlng.lng.toFixed(6),
    };
    if (pinTarget === "start") setStart(value);
    else setEnd(value);
    const message = language === "kn"
      ? `${pinTarget === "start" ? copy.start : copy.destination} ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಲಾಗಿದೆ.`
      : `${pinTarget === "start" ? copy.start : copy.destination} location selected.`;
    setAnnouncement(message);
    setPinTarget(null);
  }

  function handleVoiceCommand(command) {
    if (command === "choose-start" || command === "choose-end") {
      const target = command === "choose-start" ? "start" : "end";
      setPinTarget(target);
      const prompt = target === "start" ? copy.pickStart : copy.pickDestination;
      setAnnouncement(prompt);
      return;
    }
    if (command === "run") {
      const form = document.getElementById("route-form");
      if (form && !form.reportValidity()) {
        setAnnouncement(copy.requiredFields);
        return;
      }
      if (!isValidCoordinate(start) || !isValidCoordinate(end)) {
        const invalidPoint = !isValidCoordinate(start) ? "start" : "end";
        document.getElementById(`${invalidPoint}-location-latitude`)?.focus();
        clearError();
        setError(copy.invalidRun);
        setAnnouncement(copy.invalidRun);
        return;
      }
      document.getElementById("route-form")?.requestSubmit();
      return;
    }
    if (command === "check-route") {
      if (!isValidCoordinate(start) || !isValidCoordinate(end)) {
        const invalidPoint = !isValidCoordinate(start) ? "start" : "end";
        document.getElementById(`${invalidPoint}-location-latitude`)?.focus();
        clearError();
        setError(copy.invalidRoute);
        setAnnouncement(copy.invalidRoute);
        return;
      }
      document.getElementById("preview-route")?.click();
      return;
    }
  }

  function validatedCoordinates() {
    if (!isValidCoordinate(start) || !isValidCoordinate(end)) {
      throw new Error(copy.invalidCoordinates);
    }
    return {
      start: { lat: Number(start.lat), lon: Number(start.lon) },
      end: { lat: Number(end.lat), lon: Number(end.lon) },
    };
  }

  async function previewRoute(event) {
    event.preventDefault();
    clearError();
    setSimulationAlert("");
    try {
      const coordinates = validatedCoordinates();
      setLoading(true);
      setAnnouncement(copy.routeRequested);
      const result = await apiFetch("/gis/snap-route", {
        method: "POST",
        body: JSON.stringify(coordinates),
      });
      setRoute(result);
      setSimulation(null);
      setAnnouncement(copy.routeLoaded(Math.round(result.distance_m)));
    } catch (requestError) {
      setError(copy.routeFailed);
      setTechnicalError(requestError.message);
      setAnnouncement(copy.routeFailed);
    } finally {
      setLoading(false);
    }
  }

  async function runSimulation(event) {
    event.preventDefault();
    clearError();
    setSimulationAlert("");
    announcedAlertRef.current = "";
    try {
      const coordinates = validatedCoordinates();
      setLoading(true);
      setAnnouncement(copy.simulationRunning);
      const result = await apiFetch("/simulation/runs", {
        method: "POST",
        body: JSON.stringify({
          pandal_name: pandalName,
          idol_height_m: Number(idolHeight),
          trailer_height_m: Number(trailerHeight),
          ...coordinates,
        }),
      });
      setSimulation(result);
      setRoute(result.route);
      setAnnouncement(
        copy.simulationSaved(
          Math.round(result.route.distance_m),
          result.nearby_osm_features.length,
          hazardLabel(result),
        ),
      );
    } catch (requestError) {
      setError(copy.simulationFailed);
      setTechnicalError(requestError.message);
      setAnnouncement(copy.simulationFailed);
    } finally {
      setLoading(false);
    }
  }

  async function resetSimulation() {
    const confirmed = window.confirm(
      copy.resetConfirm,
    );
    if (!confirmed) {
      setAnnouncement(copy.resetCancelled);
      return;
    }
    clearError();
    setLoading(true);
    try {
      const result = await apiFetch("/simulation/reset", { method: "POST" });
      setSimulation(null);
      setRoute(null);
      setSimulationAlert("");
      announcedAlertRef.current = "";
      setAnnouncement(
        copy.resetDone(
          result.deleted_simulation_runs,
          result.deleted_simulation_reference_features,
          result.operational_records_changed,
        ),
      );
    } catch (requestError) {
      setError(copy.resetFailed);
      setTechnicalError(requestError.message);
      setAnnouncement(copy.resetFailed);
    } finally {
      setLoading(false);
    }
  }

  async function testOffRoute() {
    if (!simulation || !route?.geometry?.coordinates) return;
    clearError();
    try {
      const point = distanceFromRoutePoint(route.geometry.coordinates);
      const result = await apiFetch(`/simulation/runs/${simulation.run_id}/pings`, {
        method: "POST",
        body: JSON.stringify(point),
      });
      if (result.off_route) {
        announceOffRouteAlert(result.distance_from_route_m, result.threshold_m);
      } else {
        setAnnouncement(copy.pingSaved(result.distance_from_route_m));
      }
    } catch (requestError) {
      setError(copy.gpsFailed);
      setTechnicalError(requestError.message);
      setAnnouncement(copy.gpsFailed);
    }
  }

  function requestPin(target) {
    setPinTarget(target);
    setAnnouncement(
      target === "start" ? copy.selectStartPrompt : copy.selectDestinationPrompt,
    );
  }

  function featureLocation(feature) {
    return geometryExtent(feature.geometry, language);
  }

  function showMoreFeatures() {
    const nextLimit = Math.min(featureLimit + 80, features.length);
    setFeatureLimit(nextLimit);
    setAnnouncement(copy.showMore(nextLimit, features.length));
  }

  function categoryLabel(category) {
    if (language !== "kn") return category || copy.otherPlace;
    return {
      hospital: "ಆಸ್ಪತ್ರೆ",
      school: "ಶಾಲೆ",
      water: "ಜಲಾಶಯ",
      river: "ನದಿ",
    }[category] || copy.otherPlace;
  }

  function hazardLabel(result = simulation) {
    return result?.verified_hazards?.length
      ? copy.hazardsFoundLabel
      : copy.hazardUnknownLabel;
  }

  const visibleOsmStatus = osmLoading
    ? copy.loadingMap
    : osmSource === "cached_osm"
      ? copy.cachedPlaces
      : osmSource
        ? copy.livePlaces
        : error
          ? copy.mapUnavailable
          : osmStatus;

  if (trackingToken) {
    return <TrackingPage token={trackingToken} />;
  }

  return (
    <div lang={language === "kn" ? "kn" : "en"}>
      <a className="skip-link" href="#main-content">
        {copy.skip}
      </a>
      <header className="site-header">
        <a className="brand" href="/">
          <span className="brand-mark" aria-hidden="true">
            SE
          </span>
          <span>{copy.brand}</span>
        </a>
        <nav aria-label={copy.nav}>
          <a href="#live-map">{copy.liveMap}</a>
          <a href="#route-planner">{copy.routeSimulation}</a>
          <a href="/docs">{copy.apiDocs}</a>
        </nav>
      </header>

      <main id="main-content" tabIndex="-1">
        <section className="intro" aria-labelledby="page-title">
          <p className="eyebrow">{copy.development}</p>
          <h1 id="page-title">{copy.title}</h1>
          <p className="intro-copy">{copy.intro}</p>
          <div className="notice">
            <strong>{copy.safety}</strong>
            <span>{copy.safetyText}</span>
          </div>
        </section>

        <VoiceAssist
          language={language}
          onLanguageChange={setLanguage}
          onCommand={handleVoiceCommand}
          onAnnouncement={announce}
          latestUpdate={announcement}
        />

        <TrackingAdmin language={language} />

        <section id="live-map" className="content-section" aria-labelledby="map-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow">{copy.mapEyebrow}</p>
              <h2 id="map-title">{copy.mapTitle}</h2>
            </div>
            <button
              type="button"
              className="secondary-button"
              onClick={() => loadOsm(true)}
              disabled={loading || osmLoading}
            >
              {copy.refresh}
            </button>
          </div>
          <p className="map-source">
            {visibleOsmStatus}
            {osmSource && (
              <span className={osmSource === "cached_osm" ? "source-tag cached" : "source-tag"}>
                {osmSource === "cached_osm" ? "Cached data" : "Live API data"}
              </span>
            )}
          </p>
          <MapPanel
            features={mapFeatures}
            route={route}
            start={isValidCoordinate(start) ? start : null}
            end={isValidCoordinate(end) ? end : null}
            onChooseLocation={chooseOnMap}
            language={language}
          />
          {route && !simulation && (
            <div className="route-summary">
              <h3>{copy.routeSummary}</h3>
              <p>
                {copy.distance}: <strong>{Math.round(route.distance_m)} {language === "kn" ? "ಮೀಟರ್" : "metres"}</strong>.
                {" "}{copy.estimate}:{" "}
                <strong>{Math.round(route.duration_s / 60)} {language === "kn" ? "ನಿಮಿಷ" : "minutes"}</strong>.
                {" "}{copy.routeDisclaimer}
              </p>
            </div>
          )}
          {route?.sensitive_zone_check && (
            <p
              className={
                route.sensitive_zone_check.status === "alert"
                  ? "field-zone-alert"
                  : "field-zone-note"
              }
              role={route.sensitive_zone_check.status === "alert" ? "alert" : undefined}
            >
              {route.sensitive_zone_check.status === "alert"
                ? copy.sensitiveZoneAlert
                : route.sensitive_zone_check.status === "unavailable"
                  ? copy.sensitiveZoneUnavailable
                  : copy.sensitiveZoneClear}
            </p>
          )}
          <ul className="map-legend" aria-label={copy.mapLegend}>
            <li><span className="legend-symbol start-marker" aria-hidden="true">A</span>{copy.legendStart}</li>
            <li><span className="legend-symbol end-marker" aria-hidden="true">B</span>{copy.legendDestination}</li>
            <li><span className="legend-symbol hospital-marker" aria-hidden="true">H</span>{copy.legendHospital}</li>
            <li><span className="legend-symbol school-marker" aria-hidden="true">S</span>{copy.legendSchool}</li>
            <li><span className="legend-symbol water-marker" aria-hidden="true">W</span>{copy.legendWater}</li>
            <li><span className="legend-symbol river-marker" aria-hidden="true">R</span>{copy.legendRiver}</li>
            <li><span className="legend-symbol other-marker" aria-hidden="true">?</span>{copy.legendOther}</li>
            <li><i className="legend-line" aria-hidden="true" /> {copy.legendRoute}</li>
          </ul>
          <details className="map-data-list">
            <summary>{copy.readMap(features.length)}</summary>
            {features.length === 0 ? (
              <p>{copy.noPlaces}</p>
            ) : (
              <>
                <ul>
                  {features.slice(0, featureLimit).map((feature) => (
                    <li key={feature.id}>
                      <strong>{feature.properties?.name || copy.unnamed}</strong>
                      <span>
                        {categoryLabel(feature.properties?.category)} ·{" "}
                        {featureLocation(feature)}
                      </span>
                    </li>
                  ))}
                </ul>
                {featureLimit < features.length && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={showMoreFeatures}
                  >
                    {copy.showMore(Math.min(featureLimit, features.length), features.length)}
                  </button>
                )}
              </>
            )}
          </details>
          <p className="attribution">{copy.attribution}</p>
        </section>

        <section
          id="route-planner"
          className="content-section"
          aria-labelledby="route-title"
        >
          <div className="section-heading">
            <div>
            <p className="eyebrow">{copy.routeEyebrow}</p>
            <h2 id="route-title">{copy.routeTitle}</h2>
            </div>
          </div>
          <p>{copy.routeHelp}</p>
          <form id="route-form" onSubmit={runSimulation}>
            <div className="form-grid">
              <div className="pandal-name-field">
                <label htmlFor="pandal-name">
                  {copy.eventName} <span className="required-label">({copy.required})</span>
                </label>
                <div className="input-with-action">
                  <input
                    id="pandal-name"
                    ref={pandalNameInputRef}
                    name="pandal-name"
                    type="text"
                    autoComplete="off"
                    maxLength="120"
                    required
                    value={pandalName}
                    onChange={(event) => setPandalName(event.target.value)}
                  />
                  <VoiceToText
                    uiLanguage={language}
                    targetLabel={copy.pandalNameTarget}
                    onApply={applyVoiceText}
                    onAnnouncement={announce}
                  />
                </div>
              </div>
              <label htmlFor="idol-height">
                {copy.idolHeight} <span className="required-label">({copy.required})</span>
                <input
                  id="idol-height"
                  type="number"
                  inputMode="decimal"
                  min="0.1"
                  max="30"
                  step="0.1"
                  required
                  value={idolHeight}
                  onChange={(event) => setIdolHeight(event.target.value)}
                  aria-describedby="height-help"
                />
              </label>
              <label htmlFor="trailer-height">
                {copy.trailerHeight} <span className="required-label">({copy.required})</span>
                <input
                  id="trailer-height"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max="15"
                  step="0.1"
                  required
                  value={trailerHeight}
                  onChange={(event) => setTrailerHeight(event.target.value)}
                  aria-describedby="height-help"
                />
              </label>
            </div>
            <p id="height-help" className="field-help">
              {copy.heightHelp}
            </p>
            <div className="pin-actions">
              <button type="button" className="secondary-button" onClick={() => requestPin("start")}>
                {copy.selectStart}
              </button>
              <button type="button" className="secondary-button" onClick={() => requestPin("end")}>
                {copy.selectDestination}
              </button>
              {pinTarget && (
                <span className="pin-prompt">
                  {pinTarget === "start" ? copy.selectStartPrompt : copy.selectDestinationPrompt}
                </span>
              )}
            </div>
            <div className="form-grid coordinate-grid-wrap">
              <CoordinateFields
                prefix="start-location"
                label={copy.startLocation}
                value={start}
                onChange={setStart}
                copy={copy}
              />
              <CoordinateFields
                prefix="destination-location"
                label={copy.destinationLocation}
                value={end}
                onChange={setEnd}
                copy={copy}
              />
            </div>
            <div className="form-actions">
              <button
                type="button"
                id="preview-route"
                className="secondary-button"
                disabled={loading || !isValidCoordinate(start) || !isValidCoordinate(end)}
                onClick={previewRoute}
              >
                {copy.checkRoute}
              </button>
              <button type="submit" className="primary-button" disabled={loading}>
                {loading ? copy.working : copy.runSimulation}
              </button>
              <button
                type="button"
                className="danger-button"
                onClick={resetSimulation}
                disabled={loading}
              >
                {copy.reset}
              </button>
            </div>
          </form>
        </section>

        {simulation && (
          <section className="simulation-panel" aria-labelledby="simulation-title">
            <div className="simulation-heading">
              <div>
                <p className="eyebrow">{copy.isolated}</p>
                <h2 id="simulation-title">{copy.run}</h2>
              </div>
              <span className="simulation-badge">
                {copy.simulationBadge}
              </span>
            </div>
            <p>
              {copy.event}: <strong>{simulation.label ? pandalName : copy.run}</strong>.
              {" "}{copy.routeLength}:{" "}
              <strong>{Math.round(simulation.route.distance_m)} {language === "kn" ? "ಮೀಟರ್" : "metres"}</strong>;
              {" "}{copy.driveTime}:{" "}
              <strong>{Math.round(simulation.route.duration_s / 60)} {language === "kn" ? "ನಿಮಿಷ" : "minutes"}</strong>.
            </p>
            <p>
              {copy.osmLayer}: <strong>{simulation.osm_cached ? copy.cached : copy.live}</strong>.
              {" "}{copy.nearbyPlaces}:{" "}
              <strong>{simulation.nearby_osm_features.length}</strong>.
            </p>
            <p className="safety-result">
              {copy.hazardAssessment}: <strong>{hazardLabel()}</strong>.{" "}
              {simulation.verified_hazards.length ? copy.hazardsFound : copy.hazardUnknown}
            </p>
            {simulation.verified_hazards.length > 0 && (
              <ul>
                {simulation.verified_hazards.map((hazard) => (
                  <li key={hazard.id}>
                    {hazard.name}: {hazard.distance_m} m from route; clearance{" "}
                    {hazard.clearance_m ?? "not recorded"} m.
                  </li>
                ))}
              </ul>
            )}
            {simulation.nearby_osm_features.length > 0 && (
              <div>
                <h3>{copy.mappedWithin}</h3>
                <ul>
                  {simulation.nearby_osm_features.map((feature) => (
                    <li key={feature.id}>
                      {feature.name} ({categoryLabel(feature.category)}), {feature.distance_m} m{" "}
                      {copy.fromRoute}.
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button type="button" className="secondary-button" onClick={testOffRoute}>
              {copy.testOffRoute}
            </button>
            {simulationAlert && <p className="alert-message">{simulationAlert}</p>}
          </section>
        )}

        <FieldOperationsPanel language={language} route={route} />

        {error && (
          <div className="error-message">
            <p>{error}</p>
            {technicalError && (
              <details>
                <summary>{copy.technicalDetails}</summary>
                <p>{technicalError}</p>
              </details>
            )}
          </div>
        )}
      </main>

      <footer className="site-footer">
        <p>{copy.footer}</p>
        <a href="/docs">{copy.exploreApi}</a>
      </footer>
      <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
    </div>
  );
}

export default App;
