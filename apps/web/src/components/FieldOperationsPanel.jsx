import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { apiFetch } from "../lib/api.js";
import { MapPanel } from "./MapPanel.jsx";

const COPY = {
  en: {
    title: "Police field operations",
    intro:
      "Demo operations dashboard. Unit locations and station codes must be entered by staff; mapped religious sites come from OpenStreetMap and are not an authoritative boundary dataset.",
    refresh: "Refresh field data",
    refreshing: "Refreshing field data.",
    refreshDone: "Field data refreshed.",
    loading: "Loading field operations.",
    error: "Field operations could not be loaded.",
    mapTitle: "Operational GIS layers",
    mapKeyTitle: "Map symbols",
    mapKey: [
      ["P", "Registered or surveyed pandal"],
      ["!", "Unregistered field spot or incident"],
      ["F", "Police force unit"],
      [">", "Active procession"],
      ["100 m", "Sensitive religious-site buffer"],
    ],
    mapEmpty: "No operational pandals, field spots, force units, or incidents are registered yet.",
    waveTitle: "Immersion wave plan",
    waveEmpty: "No immersion schedules are registered yet.",
    registrationTitle: "Register or survey a pandal",
    register: "Save pandal and open NOC application",
    pandalName: "Pandal name",
    committee: "Committee name",
    stationCode: "Police station code",
    stationNote: "Use the code supplied by the responsible station; no jurisdiction boundaries are configured here.",
    crowd: "Expected crowd",
    pastIncidents: "Past incidents at this location/committee",
    pastFights: "Past fights / bandobast notes",
    troops: "Historical troops needed",
    installDate: "Installation date",
    immersionDate: "Immersion date",
    wave: "Immersion day wave",
    customWave: "Custom immersion wave label",
    land: "Land status",
    government: "Government",
    road: "Public road",
    private: "Private",
    disputed: "Land is disputed",
    ownerNoc: "Landowner NOC has been received and checked",
    dj: "Pandal uses a DJ / amplified sound system",
    location: "GPS location",
    captureGps: "Use current GPS",
    latitude: "Latitude",
    longitude: "Longitude",
    classify: "Suggest sensitivity category",
    suggestion: (category) => `Automatic suggestion: Category ${category}. Officer confirmation is required.`,
    category: "Officer-confirmed category",
    categoryA: "A · Hyper-Sensitive",
    categoryB: "B · Sensitive",
    categoryC: "C · Normal",
    categoryConfirmed: "I confirm this category as an officer",
    overrideNote: "Officer reason if overriding the suggestion",
    classifyFirst: "Request the automatic suggestion before registering.",
    overrideRequired: "Add an officer note to override the suggestion.",
    registerDone: (number) => `Pandal saved as ${number}; four clearance lanes are pending.`,
    registrationFailed: "Pandal registration failed.",
    gpsFailed: "GPS location could not be read. Grant permission and retry outdoors.",
    applicationsTitle: "Consolidated department clearances",
    noApplications: "No permission applications are waiting.",
    categoryHistory: "Category suggestion / past history",
    troopsLabel: "Historical troops needed",
    clearanceCount: (done, waiting) => `${done}/4 clearances done — waiting on ${waiting}.`,
    allClear: "4/4 department clearances approved.",
    disputedBlock: "DISPUTED LAND — approval blocked.",
    nocBlock: "Private-land approval is blocked until landowner NOC is checked.",
    approveCertificate: "Issue final NOC & signed QR",
    certificateError: "Certificate could not be issued. Check clearances and NOC_SIGNING_SECRET.",
    certificateTitle: "Consolidated Festival NOC & Permission QR",
    signedBy: "HMAC-SHA256 signed; verify against the platform API.",
    fieldSpotTitle: "🚩 Report sudden / unregistered pandal",
    fieldSpotHelp: "Capture a field photo and GPS pin. The report creates an official number and alerts the control-room feed.",
    photo: "Field photo (JPEG, PNG, or WebP; max 5 MiB)",
    description: "Field observation",
    report: "Report unregistered pandal",
    photoRequired: "Choose a field photo and GPS location.",
    reportDone: (number) => `Unregistered field spot reported as ${number}; control room alerted.`,
    reportFailed: "The field spot could not be reported or its photo could not be stored.",
    routeTitle: "Procession route and live watchdog",
    routeMissing: "Plan or check a street-snapped route in the route planner first.",
    routeZone: "Sensitive-zone check",
    createProcession: "Create live procession watch",
    processionCreated: (number) => `Watch created for ${number}. Start GPS sharing explicitly.`,
    processionsEmpty: "No active procession watches.",
    startWatch: "Start consent-based GPS watchdog",
    stopWatch: "Stop this device's GPS updates",
    finishProcession: "Mark procession complete",
    gpsConsent: "Share this device's live GPS with the control room for this procession? Updates stop when you press Stop.",
    locationSent: "GPS watchdog updated.",
    locationSharing: "GPS sharing started for this procession. Keep this page open; select Stop to end sharing.",
    locationStopped: "GPS sharing stopped.",
    liveGpsError: "GPS watchdog update failed. Check your connection and keep the page open.",
    processionCompleted: "Procession marked complete.",
    forcesTitle: "Force deployment",
    forceName: "Unit name",
    forceType: "Force type",
    forceLocation: "Unit location",
    addForce: "Add standby unit",
    forceDone: (name) => `${name} added as a standby unit.`,
    forceFailed: "Force unit could not be saved.",
    forceEmpty: "No force units have been entered.",
    incidentsTitle: "Control-room incidents",
    incidentsEmpty: "No open incidents.",
    critical: "CRITICAL",
    dispatch: "Dispatch nearest standby force",
    dispatchDone: (name) => `${name} dispatched.`,
    dispatchFailed: "No standby unit could be dispatched.",
    sosTitle: "SOS Emergency",
    sosPandal: "Pandal number",
    sosHelp: "SOS sends this phone's current GPS only after your confirmation and browser permission.",
    sosButton: "🚨 SOS — send my location",
    sosConsent: (number) => `Send an emergency SOS with your current GPS location linked to ${number}?`,
    sosDone: (number) => `Critical SOS sent for ${number}. Control room alerted.`,
    sosFailed: "SOS could not be sent. Check the pandal number, GPS permission, and connection.",
    sosNoPandal: "Register or report a pandal before sending a linked SOS.",
    liveAlert: "LIVE CONTROL-ROOM ALERT",
    dismiss: "Dismiss alert",
    noiseTitle: "DJ / sound cutoff monitor",
    noiseStatus: "The automated monitor checks active DJ pandals/processions against 10:00 PM Asia/Kolkata time.",
    simulateLate: "Simulate a past-10:00-PM check (demo only)",
    checkNow: "Run cutoff check now",
    noiseDone: (count) => `${count} active DJ item(s) flagged by the cutoff check.`,
    noiseFailed: "Noise cutoff check failed.",
    stationMissing: "Enter the station code first.",
    clearanceUpdated: (department, clearance) => `${department} clearance updated: ${clearance}.`,
  },
  kn: {
    title: "ಪೊಲೀಸ್ ಕ್ಷೇತ್ರ ಕಾರ್ಯಾಚರಣೆ",
    intro:
      "ಡೆಮೊ ಕಾರ್ಯಾಚರಣೆ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್. ಘಟಕದ ಸ್ಥಳ ಮತ್ತು ಠಾಣೆ ಕೋಡ್‌ಗಳನ್ನು ಸಿಬ್ಬಂದಿ ನಮೂದಿಸಬೇಕು; ಧಾರ್ಮಿಕ ಸ್ಥಳಗಳು OpenStreetMap ನಿಂದ ಬರುತ್ತವೆ, ಅಧಿಕೃತ ಗಡಿ ಮಾಹಿತಿ ಅಲ್ಲ.",
    refresh: "ಕ್ಷೇತ್ರ ಮಾಹಿತಿ ಮರುಲೋಡ್",
    refreshing: "ಕ್ಷೇತ್ರ ಮಾಹಿತಿ ಮರುಲೋಡ್ ಆಗುತ್ತಿದೆ.",
    refreshDone: "ಕ್ಷೇತ್ರ ಮಾಹಿತಿ ಮರುಲೋಡ್ ಆಗಿದೆ.",
    loading: "ಕ್ಷೇತ್ರ ಕಾರ್ಯಾಚರಣೆ ಲೋಡ್ ಆಗುತ್ತಿದೆ.",
    error: "ಕ್ಷೇತ್ರ ಕಾರ್ಯಾಚರಣೆ ಲೋಡ್ ಆಗಲಿಲ್ಲ.",
    mapTitle: "ಕಾರ್ಯಾಚರಣೆ GIS ಪದರಗಳು",
    mapKeyTitle: "ನಕ್ಷೆಯ ಚಿಹ್ನೆಗಳು",
    mapKey: [
      ["P", "ನೋಂದಾಯಿತ ಅಥವಾ ಸಮೀಕ್ಷಿತ ಪಂಡಾಲ್"],
      ["!", "ನೋಂದಣಿಯಿಲ್ಲದ ಕ್ಷೇತ್ರ ಸ್ಥಳ ಅಥವಾ ಘಟನೆ"],
      ["F", "ಪೊಲೀಸ್ ಪಡೆ ಘಟಕ"],
      [">", "ಸಕ್ರಿಯ ಮೆರವಣಿಗೆ"],
      ["100 ಮೀ", "ಸಂವೇದನಾಶೀಲ ಧಾರ್ಮಿಕ ಸ್ಥಳದ ವ್ಯಾಪ್ತಿ"],
    ],
    mapEmpty: "ಇನ್ನೂ ಪಂಡಾಲ್, ಕ್ಷೇತ್ರ ವರದಿ, ಪಡೆ ಅಥವಾ ಘಟನೆ ನೋಂದಾಯಿಸಿಲ್ಲ.",
    waveTitle: "ವಿಸರ್ಜನೆ ದಿನ-ಅಲೆ ಯೋಜನೆ",
    waveEmpty: "ವಿಸರ್ಜನೆ ವೇಳಾಪಟ್ಟಿ ಇನ್ನೂ ಇಲ್ಲ.",
    registrationTitle: "ಪಂಡಾಲ್ ನೋಂದಣಿ ಅಥವಾ ಸಮೀಕ್ಷೆ",
    register: "ಪಂಡಾಲ್ ಉಳಿಸಿ ಮತ್ತು NOC ಅರ್ಜಿ ತೆರೆಯಿರಿ",
    pandalName: "ಪಂಡಾಲ್ ಹೆಸರು",
    committee: "ಸಮಿತಿ ಹೆಸರು",
    stationCode: "ಪೊಲೀಸ್ ಠಾಣೆ ಕೋಡ್",
    stationNote: "ಸಂಬಂಧಪಟ್ಟ ಠಾಣೆ ನೀಡಿದ ಕೋಡ್ ಬಳಸಿ; ಇಲ್ಲಿ ಠಾಣಾ ಗಡಿಗಳನ್ನು ಹೊಂದಿಸಲಾಗಿಲ್ಲ.",
    crowd: "ನಿರೀಕ್ಷಿತ ಜನಸಂದಣಿ",
    pastIncidents: "ಈ ಸ್ಥಳ/ಸಮಿತಿಯ ಹಿಂದಿನ ಘಟನೆಗಳು",
    pastFights: "ಹಿಂದಿನ ಜಗಳ / ಬಂದೋಬಸ್ತ್ ಟಿಪ್ಪಣಿ",
    troops: "ಹಿಂದೆ ಅಗತ್ಯವಿದ್ದ ಪಡೆ",
    installDate: "ಸ್ಥಾಪನೆ ದಿನಾಂಕ",
    immersionDate: "ವಿಸರ್ಜನೆ ದಿನಾಂಕ",
    wave: "ವಿಸರ್ಜನೆ ದಿನ-ಅಲೆ",
    customWave: "ಕಸ್ಟಮ್ ವಿಸರ್ಜನೆ ಅಲೆ",
    land: "ಭೂಮಿ ಸ್ಥಿತಿ",
    government: "ಸರ್ಕಾರಿ",
    road: "ಸಾರ್ವಜನಿಕ ರಸ್ತೆ",
    private: "ಖಾಸಗಿ",
    disputed: "ಭೂ ವಿವಾದವಿದೆ",
    ownerNoc: "ಭೂಮಾಲೀಕರ NOC ಸ್ವೀಕರಿಸಿ ಪರಿಶೀಲಿಸಲಾಗಿದೆ",
    dj: "DJ / ಜೋರಾದ ಧ್ವನಿ ವ್ಯವಸ್ಥೆ ಇದೆ",
    location: "GPS ಸ್ಥಳ",
    captureGps: "ಪ್ರಸ್ತುತ GPS ಬಳಸಿ",
    latitude: "ಅಕ್ಷಾಂಶ",
    longitude: "ರೇಖಾಂಶ",
    classify: "ಸಂವೇದನಾಶೀಲತೆ ವರ್ಗ ಸೂಚಿಸಿ",
    suggestion: (category) => `ಸ್ವಯಂ ಸಲಹೆ: ವರ್ಗ ${category}. ಅಧಿಕಾರಿಯ ದೃಢೀಕರಣ ಅಗತ್ಯ.`,
    category: "ಅಧಿಕಾರಿ ದೃಢೀಕರಿಸಿದ ವರ್ಗ",
    categoryA: "A · ಅತಿ ಸಂವೇದನಾಶೀಲ",
    categoryB: "B · ಸಂವೇದನಾಶೀಲ",
    categoryC: "C · ಸಾಮಾನ್ಯ",
    categoryConfirmed: "ಅಧಿಕಾರಿಯಾಗಿ ಈ ವರ್ಗವನ್ನು ದೃಢೀಕರಿಸುತ್ತೇನೆ",
    overrideNote: "ಸಲಹೆ ಬದಲಿಸಿದರೆ ಅಧಿಕಾರಿಯ ಕಾರಣ",
    classifyFirst: "ನೋಂದಣಿಗೆ ಮೊದಲು ಸ್ವಯಂ ಸಲಹೆ ಪಡೆಯಿರಿ.",
    overrideRequired: "ಸಲಹೆ ಬದಲಿಸಲು ಅಧಿಕಾರಿಯ ಟಿಪ್ಪಣಿ ಸೇರಿಸಿ.",
    registerDone: (number) => `${number} ಸಂಖ್ಯೆಯ ಪಂಡಾಲ್ ಉಳಿಸಲಾಗಿದೆ; ನಾಲ್ಕು ಅನುಮತಿ ಸಾಲುಗಳು ಬಾಕಿ.`,
    registrationFailed: "ಪಂಡಾಲ್ ನೋಂದಣಿ ವಿಫಲವಾಯಿತು.",
    gpsFailed: "GPS ಓದಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಅನುಮತಿ ನೀಡಿ ಹೊರಾಂಗಣದಲ್ಲಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    applicationsTitle: "ಸಂಯುಕ್ತ ಇಲಾಖಾ ಅನುಮತಿಗಳು",
    noApplications: "ಬಾಕಿ ಅನುಮತಿ ಅರ್ಜಿಗಳಿಲ್ಲ.",
    categoryHistory: "ವರ್ಗ ಸಲಹೆ / ಹಿಂದಿನ ಇತಿಹಾಸ",
    troopsLabel: "ಹಿಂದೆ ಅಗತ್ಯವಿದ್ದ ಪಡೆ",
    clearanceCount: (done, waiting) => `${done}/4 ಅನುಮತಿ ಪೂರ್ಣ — ${waiting} ಬಾಕಿ.`,
    allClear: "4/4 ಇಲಾಖಾ ಅನುಮತಿಗಳು ಮಂಜೂರಾಗಿವೆ.",
    disputedBlock: "ಭೂ ವಿವಾದ — ಅನುಮತಿ ತಡೆಹಿಡಿಯಲಾಗಿದೆ.",
    nocBlock: "ಖಾಸಗಿ ಭೂಮಿಗೆ ಮಾಲೀಕರ NOC ಪರಿಶೀಲನೆ ಆಗುವವರೆಗೆ ತಡೆ.",
    approveCertificate: "ಅಂತಿಮ NOC ಮತ್ತು ಸಹಿ QR ನೀಡಿ",
    certificateError: "ಪ್ರಮಾಣಪತ್ರ ನೀಡಲಾಗಲಿಲ್ಲ. ಅನುಮತಿಗಳು ಮತ್ತು NOC_SIGNING_SECRET ಪರಿಶೀಲಿಸಿ.",
    certificateTitle: "ಸಂಯುಕ್ತ ಉತ್ಸವ NOC ಮತ್ತು ಅನುಮತಿ QR",
    signedBy: "HMAC-SHA256 ಸಹಿ; ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ API ಮೂಲಕ ಪರಿಶೀಲಿಸಿ.",
    fieldSpotTitle: "🚩 ಹೊಸ / ನೋಂದಣಿಯಿಲ್ಲದ ಪಂಡಾಲ್ ವರದಿ",
    fieldSpotHelp: "ಕ್ಷೇತ್ರದ ಫೋಟೋ ಮತ್ತು GPS ಪಿನ್ ಸೇರಿಸಿ. ಅಧಿಕೃತ ಸಂಖ್ಯೆ ಸೃಷ್ಟಿಯಾಗಿ ನಿಯಂತ್ರಣ ಕೊಠಡಿಗೆ ಎಚ್ಚರಿಕೆ ಹೋಗುತ್ತದೆ.",
    photo: "ಕ್ಷೇತ್ರ ಫೋಟೋ (JPEG, PNG, WebP; ಗರಿಷ್ಠ 5 MiB)",
    description: "ಕ್ಷೇತ್ರ ಗಮನಿಕೆ",
    report: "ನೋಂದಣಿಯಿಲ್ಲದ ಪಂಡಾಲ್ ವರದಿ",
    photoRequired: "ಕ್ಷೇತ್ರ ಫೋಟೋ ಮತ್ತು GPS ಸ್ಥಳ ಆಯ್ಕೆಮಾಡಿ.",
    reportDone: (number) => `${number} ಸಂಖ್ಯೆಯ ಕ್ಷೇತ್ರ ಪಂಡಾಲ್ ವರದಿಯಾಗಿದೆ; ನಿಯಂತ್ರಣ ಕೊಠಡಿಗೆ ತಿಳಿಸಲಾಗಿದೆ.`,
    reportFailed: "ಕ್ಷೇತ್ರ ವರದಿ ಅಥವಾ ಫೋಟೋ ಉಳಿಸಲಾಗಲಿಲ್ಲ.",
    routeTitle: "ಮೆರವಣಿಗೆ ಮಾರ್ಗ ಮತ್ತು ನೇರ ವೀಕ್ಷಣೆ",
    routeMissing: "ಮೊದಲು ಮಾರ್ಗ ಯೋಜಕದಲ್ಲಿ ರಸ್ತೆ ಮಾರ್ಗ ಪರಿಶೀಲಿಸಿ.",
    routeZone: "ಸಂವೇದನಾಶೀಲ ವಲಯ ಪರಿಶೀಲನೆ",
    createProcession: "ನೇರ ಮೆರವಣಿಗೆ ವೀಕ್ಷಣೆ ಆರಂಭಿಸಿ",
    processionCreated: (number) => `${number} ಗಾಗಿ ವೀಕ್ಷಣೆ ಸಿದ್ಧ. GPS ಹಂಚಿಕೆಯನ್ನು ನೀವೇ ಪ್ರಾರಂಭಿಸಿ.`,
    processionsEmpty: "ಸಕ್ರಿಯ ಮೆರವಣಿಗೆ ವೀಕ್ಷಣೆಗಳಿಲ್ಲ.",
    startWatch: "ಒಪ್ಪಿಗೆಯೊಂದಿಗೆ GPS ವೀಕ್ಷಣೆ ಪ್ರಾರಂಭಿಸಿ",
    stopWatch: "ಈ ಸಾಧನದ GPS ನವೀಕರಣ ನಿಲ್ಲಿಸಿ",
    finishProcession: "ಮೆರವಣಿಗೆ ಪೂರ್ಣಗೊಳಿಸಿ",
    gpsConsent: "ಈ ಮೆರವಣಿಗೆಗಾಗಿ ಈ ಫೋನ್‌ನ GPS ಅನ್ನು ನಿಯಂತ್ರಣ ಕೊಠಡಿಯೊಂದಿಗೆ ಹಂಚಬೇಕೆ? ನಿಲ್ಲಿಸಿದಾಗ ನವೀಕರಣ ನಿಲ್ಲುತ್ತದೆ.",
    locationSent: "GPS ವೀಕ್ಷಣೆ ನವೀಕರಿಸಲಾಗಿದೆ.",
    locationSharing: "ಈ ಮೆರವಣಿಗೆಗೆ GPS ಹಂಚಿಕೆ ಪ್ರಾರಂಭವಾಗಿದೆ. ಪುಟ ತೆರೆದಿಡಿ; ನಿಲ್ಲಿಸಲು GPS ನಿಲ್ಲಿಸಿ ಒತ್ತಿ.",
    locationStopped: "GPS ಹಂಚಿಕೆ ನಿಂತಿದೆ.",
    liveGpsError: "GPS ವೀಕ್ಷಣೆ ವಿಫಲವಾಗಿದೆ. ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ, ಪುಟ ತೆರೆದಿಡಿ.",
    processionCompleted: "ಮೆರವಣಿಗೆ ಪೂರ್ಣಗೊಂಡಿದೆ.",
    forcesTitle: "ಪೊಲೀಸ್ ಪಡೆ ನಿಯೋಜನೆ",
    forceName: "ಘಟಕದ ಹೆಸರು",
    forceType: "ಪಡೆ ಪ್ರಕಾರ",
    forceLocation: "ಘಟಕದ ಸ್ಥಳ",
    addForce: "ಕಾಯ್ದಿರಿಸಿದ ಘಟಕ ಸೇರಿಸಿ",
    forceDone: (name) => `${name} ಕಾಯ್ದಿರಿಸಿದ ಘಟಕವಾಗಿ ಸೇರಿದೆ.`,
    forceFailed: "ಪಡೆ ಘಟಕ ಉಳಿಸಲಾಗಲಿಲ್ಲ.",
    forceEmpty: "ಪಡೆ ಘಟಕಗಳನ್ನು ನಮೂದಿಸಿಲ್ಲ.",
    incidentsTitle: "ನಿಯಂತ್ರಣ ಕೊಠಡಿ ಘಟನೆಗಳು",
    incidentsEmpty: "ತೆರೆದ ಘಟನೆಗಳಿಲ್ಲ.",
    critical: "ತುರ್ತು",
    dispatch: "ಹತ್ತಿರದ ಕಾಯ್ದಿರಿಸಿದ ಪಡೆ ಕಳುಹಿಸಿ",
    dispatchDone: (name) => `${name} ನಿಯೋಜಿಸಲಾಗಿದೆ.`,
    dispatchFailed: "ಕಾಯ್ದಿರಿಸಿದ ಪಡೆಯನ್ನು ಕಳುಹಿಸಲಾಗಲಿಲ್ಲ.",
    sosTitle: "SOS ತುರ್ತು",
    sosPandal: "ಪಂಡಾಲ್ ಸಂಖ್ಯೆ",
    sosHelp: "ನಿಮ್ಮ ದೃಢೀಕರಣ ಮತ್ತು ಬ್ರೌಸರ್ ಅನುಮತಿಯ ನಂತರ ಮಾತ್ರ ಪ್ರಸ್ತುತ GPS ಕಳುಹಿಸಲಾಗುತ್ತದೆ.",
    sosButton: "🚨 SOS — ನನ್ನ ಸ್ಥಳ ಕಳುಹಿಸಿ",
    sosConsent: (number) => `${number} ಸಂಖ್ಯೆಗೆ ಸಂಬಂಧಿಸಿದ ತುರ್ತು SOS ಜೊತೆಗೆ ಪ್ರಸ್ತುತ GPS ಕಳುಹಿಸಬೇಕೆ?`,
    sosDone: (number) => `${number} ಗಾಗಿ ತುರ್ತು SOS ಕಳುಹಿಸಲಾಗಿದೆ; ನಿಯಂತ್ರಣ ಕೊಠಡಿಗೆ ಎಚ್ಚರಿಕೆ.`,
    sosFailed: "SOS ಕಳುಹಿಸಲಾಗಲಿಲ್ಲ. ಪಂಡಾಲ್ ಸಂಖ್ಯೆ, GPS ಅನುಮತಿ ಮತ್ತು ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ.",
    sosNoPandal: "ಸಂಬಂಧಿತ SOS ಕಳುಹಿಸುವ ಮೊದಲು ಪಂಡಾಲ್ ನೋಂದಣಿ ಅಥವಾ ವರದಿ ಮಾಡಿ.",
    liveAlert: "ನೇರ ನಿಯಂತ್ರಣ ಕೊಠಡಿ ಎಚ್ಚರಿಕೆ",
    dismiss: "ಎಚ್ಚರಿಕೆ ಮುಚ್ಚಿ",
    noiseTitle: "DJ / ಧ್ವನಿ ಸಮಯ ಮಿತಿ ವೀಕ್ಷಣೆ",
    noiseStatus: "ಸ್ವಯಂ ವೀಕ್ಷಣೆ ಸಕ್ರಿಯ DJ ಪಂಡಾಲ್/ಮೆರವಣಿಗೆಗಳನ್ನು ಭಾರತೀಯ ಸಮಯದ ರಾತ್ರಿ 10 ಗಂಟೆಯೊಂದಿಗೆ ಪರಿಶೀಲಿಸುತ್ತದೆ.",
    simulateLate: "ರಾತ್ರಿ 10 ನಂತರದ ಪರೀಕ್ಷೆ ಸಿಮ್ಯುಲೇಟ್ ಮಾಡಿ (ಡೆಮೊ ಮಾತ್ರ)",
    checkNow: "ಸಮಯ ಮಿತಿ ಈಗ ಪರಿಶೀಲಿಸಿ",
    noiseDone: (count) => `${count} ಸಕ್ರಿಯ DJ ಘಟಕ(ಗಳು) ಸಮಯ ಮಿತಿಯಲ್ಲಿ ಗುರುತಿಸಲ್ಪಟ್ಟಿವೆ.`,
    noiseFailed: "ಧ್ವನಿ ಸಮಯ ಮಿತಿ ಪರಿಶೀಲನೆ ವಿಫಲವಾಗಿದೆ.",
    stationMissing: "ಮೊದಲು ಠಾಣೆ ಕೋಡ್ ನಮೂದಿಸಿ.",
    clearanceUpdated: (department, clearance) => `${department} ಅನುಮತಿ ಸ್ಥಿತಿ: ${clearance}.`,
  },
};

const WAVES = [
  ["day_1", "Day 1"],
  ["day_3", "Day 3"],
  ["day_5", "Day 5"],
  ["day_7", "Day 7"],
  ["day_11", "Day 11"],
  ["day_21", "Day 21"],
  ["day_40_50_custom", "Day 40–50 / Custom"],
];
const DEPARTMENTS = ["police", "electricity_mescom", "fire", "municipal"];
const DEPARTMENT_LABELS = {
  en: { police: "Police", electricity_mescom: "MESCOM", fire: "Fire", municipal: "Municipal" },
  kn: { police: "ಪೊಲೀಸ್", electricity_mescom: "MESCOM", fire: "ಅಗ್ನಿಶಾಮಕ", municipal: "ನಗರಸಭೆ" },
};

function readGpsPosition() {
  if (!navigator.geolocation) {
    return Promise.reject(new Error("unsupported"));
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      maximumAge: 5000,
      timeout: 20000,
    });
  });
}

function coordinates(position) {
  return {
    lat: position.coords.latitude,
    lon: position.coords.longitude,
  };
}

export function FieldOperationsPanel({ language = "kn", route }) {
  const text = COPY[language] || COPY.en;
  const [dashboard, setDashboard] = useState(null);
  const [pandals, setPandals] = useState([]);
  const [applications, setApplications] = useState([]);
  const [forces, setForces] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [processions, setProcessions] = useState([]);
  const [mapFeatures, setMapFeatures] = useState([]);
  const [registration, setRegistration] = useState({
    name: "",
    committee_name: "",
    station_code: "",
    expected_crowd: "1000",
    past_incidents_count: "0",
    past_fights_notes: "",
    historical_troops_needed: "0",
    land_type: "Government",
    is_disputed: false,
    landowner_noc_uploaded: false,
    installation_date: "",
    immersion_day_wave: "day_11",
    custom_wave_label: "",
    immersion_date: "",
    has_dj: false,
    registration_type: "registered",
    category: "C",
    category_confirmed: false,
    category_override_note: "",
    lat: "",
    lon: "",
  });
  const [suggestion, setSuggestion] = useState(null);
  const [fieldSpot, setFieldSpot] = useState({ station_code: "", description: "" });
  const [fieldPhoto, setFieldPhoto] = useState(null);
  const [forceForm, setForceForm] = useState({
    unit_name: "",
    type: "KSRP",
    lat: "",
    lon: "",
  });
  const [selectedPandalNumber, setSelectedPandalNumber] = useState("");
  const [watchedProcession, setWatchedProcession] = useState("");
  const [simulatePast10, setSimulatePast10] = useState(false);
  const [certificateByApplication, setCertificateByApplication] = useState({});
  const [alert, setAlert] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const watchIdRef = useRef(null);
  const lastPingAtRef = useRef(0);

  const refresh = useCallback(async (announce = false) => {
    if (announce) setStatus(text.refreshing);
    const [dashboardData, pandalData, applicationData, forceData, incidentData, processionData, mapData] =
      await Promise.all([
        apiFetch("/operations/dashboard"),
        apiFetch("/operations/pandals"),
        apiFetch("/operations/applications"),
        apiFetch("/operations/forces"),
        apiFetch("/incidents"),
        apiFetch("/operations/processions"),
        apiFetch("/operations/map-layers"),
      ]);
    setDashboard(dashboardData);
    setPandals(pandalData.pandals);
    setApplications(applicationData.applications);
    setForces(forceData.forces);
    setIncidents(incidentData.incidents);
    setProcessions(processionData.processions);
    setMapFeatures(mapData.features);
    setSelectedPandalNumber((current) => current || pandalData.pandals[0]?.official_number || "");
    if (announce) setStatus(text.refreshDone);
  }, [text.refreshDone, text.refreshing]);

  useEffect(() => {
    let active = true;
    const load = (announce = false) => {
      refresh(announce).catch((requestError) => {
        if (active) setError(`${text.error} ${requestError.message}`);
      });
    };
    load(true);
    const intervalId = window.setInterval(() => load(false), 30000);
    const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(`${scheme}//${window.location.host}/api/operations/events`);
    socket.onmessage = (message) => {
      try {
        const event = JSON.parse(message.data);
        const alertMessage =
          event.message ||
          `${event.type}: ${event.official_number || event.incident_id || ""}`;
        if (
          ["SOS_CRITICAL", "SENSITIVE_ZONE_ENTRY", "SENSITIVE_ZONE_ROUTE_ALERT", "DJ_NOISE_VIOLATION"].includes(event.type)
        ) {
          setAlert(alertMessage);
        } else {
          setStatus(alertMessage);
        }
        refresh().catch((requestError) => setError(requestError.message));
      } catch {
        setError(text.error);
      }
    };
    return () => {
      active = false;
      window.clearInterval(intervalId);
      socket.close();
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, [refresh, text.error]);

  function updateRegistration(field, value) {
    setRegistration((current) => ({ ...current, [field]: value }));
    if (["lat", "lon", "expected_crowd", "past_incidents_count"].includes(field)) {
      setSuggestion(null);
    }
  }

  async function captureGps(setCoordinates) {
    setError("");
    try {
      const position = await readGpsPosition();
      setCoordinates(coordinates(position));
    } catch {
      setError(text.gpsFailed);
    }
  }

  async function classifyPandal() {
    if (!registration.station_code.trim()) {
      setError(text.stationMissing);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await apiFetch("/operations/pandals/classify", {
        method: "POST",
        body: JSON.stringify({
          location: { lat: Number(registration.lat), lon: Number(registration.lon) },
          expected_crowd: Number(registration.expected_crowd),
          past_incidents_count: Number(registration.past_incidents_count),
        }),
      });
      setSuggestion(result);
      setRegistration((current) => ({
        ...current,
        category: result.suggested_category,
        category_confirmed: false,
      }));
      setStatus(text.suggestion(result.suggested_category));
    } catch (requestError) {
      setError(requestError.message || text.error);
    } finally {
      setBusy(false);
    }
  }

  async function submitRegistration(event) {
    event.preventDefault();
    if (!suggestion) {
      setError(text.classifyFirst);
      return;
    }
    if (registration.category !== suggestion.suggested_category && !registration.category_override_note.trim()) {
      setError(text.overrideRequired);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { lat, lon, ...registrationData } = registration;
      const result = await apiFetch("/operations/pandals", {
        method: "POST",
        body: JSON.stringify({
          ...registrationData,
          location: { lat: Number(lat), lon: Number(lon) },
          expected_crowd: Number(registrationData.expected_crowd),
          past_incidents_count: Number(registrationData.past_incidents_count),
          historical_troops_needed: Number(registrationData.historical_troops_needed),
        }),
      });
      setStatus(text.registerDone(result.official_number));
      setRegistration((current) => ({
        ...current,
        name: "",
        committee_name: "",
        category_confirmed: false,
      }));
      setSuggestion(null);
      await refresh();
    } catch (requestError) {
      setError(`${text.registrationFailed} ${requestError.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function updateClearance(applicationId, department, statusValue) {
    setError("");
    try {
      await apiFetch(`/operations/applications/${applicationId}/clearances/${department}`, {
        method: "PATCH",
        body: JSON.stringify({ status: statusValue }),
      });
      setStatus(
        text.clearanceUpdated(
          DEPARTMENT_LABELS[language]?.[department] || department,
          statusValue,
        ),
      );
      await refresh();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function issueCertificate(applicationId) {
    setError("");
    try {
      const certificate = await apiFetch(`/operations/applications/${applicationId}/issue`, {
        method: "POST",
      });
      setCertificateByApplication((current) => ({
        ...current,
        [applicationId]: certificate,
      }));
      setStatus(`${certificate.title} · ${certificate.pandal_number}`);
      await refresh();
    } catch (requestError) {
      setError(`${text.certificateError} ${requestError.message}`);
    }
  }

  async function reportFieldSpot(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!fieldPhoto || !fieldSpot.station_code) {
      setError(text.photoRequired);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const position = await readGpsPosition();
      const location = coordinates(position);
      const body = new FormData();
      body.append("station_code", fieldSpot.station_code.trim().toUpperCase());
      body.append("lat", String(location.lat));
      body.append("lon", String(location.lon));
      body.append("description", fieldSpot.description.trim());
      body.append("photo", fieldPhoto);
      const result = await apiFetch("/operations/field-spots", {
        method: "POST",
        body,
      });
      setStatus(text.reportDone(result.official_number));
      setFieldPhoto(null);
      form.reset();
      await refresh();
    } catch (requestError) {
      setError(`${text.reportFailed} ${requestError.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function addForce(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await apiFetch("/operations/forces", {
        method: "POST",
        body: JSON.stringify({
          unit_name: forceForm.unit_name,
          type: forceForm.type,
          location: { lat: Number(forceForm.lat), lon: Number(forceForm.lon) },
        }),
      });
      setStatus(text.forceDone(result.unit_name));
      setForceForm((current) => ({ ...current, unit_name: "" }));
      await refresh();
    } catch (requestError) {
      setError(`${text.forceFailed} ${requestError.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function createProcession(event) {
    event.preventDefault();
    if (!route?.geometry) {
      setError(text.routeMissing);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const pandal = pandals.find((item) => item.id === event.currentTarget.pandal_id.value);
      const result = await apiFetch("/processions", {
        method: "POST",
        body: JSON.stringify({
          pandal_id: event.currentTarget.pandal_id.value,
          route_geom: route.geometry,
          has_dj: Boolean(pandal?.has_dj),
        }),
      });
      setStatus(text.processionCreated(pandal?.official_number || ""));
      await refresh();
    } catch (requestError) {
      setError(requestError.message || text.error);
    } finally {
      setBusy(false);
    }
  }

  function stopGpsWatch() {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setWatchedProcession("");
    setStatus(text.locationStopped);
  }

  function startGpsWatch(processionId) {
    if (!window.confirm(text.gpsConsent)) return;
    if (!navigator.geolocation) {
      setError(text.gpsFailed);
      return;
    }
    stopGpsWatch();
    setError("");
    lastPingAtRef.current = 0;
    watchIdRef.current = navigator.geolocation.watchPosition(
      async (position) => {
        if (Date.now() - lastPingAtRef.current < 5000) return;
        lastPingAtRef.current = Date.now();
        try {
          const result = await apiFetch(`/processions/${processionId}/ping`, {
            method: "POST",
            body: JSON.stringify(coordinates(position)),
          });
          if (result.entered_sensitive_zone) {
            setAlert(result.sensitive_zone.message);
          }
          if (result.noise_violation) {
            setAlert("DJ/SOUND SYSTEM ACTIVE AFTER 10:00 PM CUTOFF.");
          }
        } catch (requestError) {
          setError(`${text.liveGpsError} ${requestError.message}`);
        }
      },
      () => setError(text.gpsFailed),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
    setWatchedProcession(processionId);
    setStatus(text.locationSharing);
  }

  async function completeProcession(processionId) {
    try {
      await apiFetch(`/processions/${processionId}/complete`, { method: "PATCH" });
      if (watchedProcession === processionId) stopGpsWatch();
      setStatus(text.processionCompleted);
      await refresh();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function runNoiseCheck() {
    setError("");
    try {
      const result = await apiFetch("/operations/noise-monitor", {
        method: "POST",
        body: JSON.stringify({ simulate_past_10pm: simulatePast10 }),
      });
      setStatus(text.noiseDone(result.violations.length));
      if (result.violations.length) {
        setAlert("DJ/SOUND SYSTEM ACTIVE AFTER 10:00 PM CUTOFF.");
      }
      await refresh();
    } catch (requestError) {
      setError(`${text.noiseFailed} ${requestError.message}`);
    }
  }

  async function sendSos() {
    if (!selectedPandalNumber) {
      setError(text.sosNoPandal);
      return;
    }
    if (!window.confirm(text.sosConsent(selectedPandalNumber))) return;
    setBusy(true);
    setError("");
    try {
      const position = await readGpsPosition();
      const result = await apiFetch("/sos", {
        method: "POST",
        body: JSON.stringify({
          official_number: selectedPandalNumber,
          location: coordinates(position),
          description: "SOS emergency alert",
        }),
      });
      const nearest = result.nearest_unit
        ? ` ${result.nearest_unit.unit_name} · ${Math.round(result.nearest_unit.distance_m)} m`
        : "";
      setStatus(`${text.sosDone(result.official_number)}${nearest}`);
      await refresh();
    } catch (requestError) {
      setError(`${text.sosFailed} ${requestError.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function dispatchIncident(incidentId) {
    try {
      const result = await apiFetch(`/incidents/${incidentId}/dispatch`, {
        method: "POST",
      });
      setStatus(text.dispatchDone(result.unit.unit_name));
      await refresh();
    } catch (requestError) {
      setError(`${text.dispatchFailed} ${requestError.message}`);
    }
  }

  const waveLabel = (wave) =>
    WAVES.find(([value]) => value === wave)?.[1] || wave;

  return (
    <section className="field-operations content-section" aria-labelledby="field-operations-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">PS-03 · FIELD DEMONSTRATION</p>
          <h2 id="field-operations-title">{text.title}</h2>
        </div>
        <button type="button" className="secondary-button" onClick={() => refresh(true).catch((e) => setError(e.message))}>
          {text.refresh}
        </button>
      </div>
      <p>{text.intro}</p>
      <p className="error-message" role="alert" aria-atomic="true">{error}</p>
      <div
        className={alert ? "field-live-alert" : "visually-hidden"}
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
      >
        {alert && (
          <strong>{text.liveAlert}</strong>
        )}
        {alert && (
          <span>{alert}</span>
        )}
        {alert && (
          <button type="button" className="secondary-button" onClick={() => setAlert("")}>
            {text.dismiss}
          </button>
        )}
      </div>
      <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{status}</p>

      <div className="field-kpis">
        <div><strong>{dashboard?.pending_applications ?? "—"}</strong><span>{text.applicationsTitle}</span></div>
        <div><strong>{dashboard?.open_incidents ?? "—"}</strong><span>{text.incidentsTitle}</span></div>
        <div><strong>{pandals.length}</strong><span>{text.registrationTitle}</span></div>
        <div><strong>{forces.filter((force) => force.status === "standby").length}</strong><span>{text.forcesTitle}</span></div>
      </div>

      <section aria-labelledby="field-map-title">
        <h3 id="field-map-title">{text.mapTitle}</h3>
        <div className="field-map-key">
          <h4>{text.mapKeyTitle}</h4>
          <ul>
            {text.mapKey.map(([symbol, description]) => (
              <li key={description}>
                <strong>{symbol}</strong> {description}
              </li>
            ))}
          </ul>
        </div>
        <MapPanel
          features={mapFeatures}
          route={route}
          start={null}
          end={null}
          language={language}
        />
        {mapFeatures.length === 0 && <p>{text.mapEmpty}</p>}
      </section>

      <section className="immersion-summary" aria-labelledby="immersion-summary-title">
        <h3 id="immersion-summary-title">{text.waveTitle}</h3>
        {dashboard?.immersion_waves?.length ? (
          <ul>
            {dashboard.immersion_waves.map((item) => (
              <li key={`${item.wave}-${item.custom_label}`}>
                <strong>{item.custom_label || waveLabel(item.wave)}</strong>: {item.count}
              </li>
            ))}
          </ul>
        ) : <p>{text.waveEmpty}</p>}
      </section>

      <section aria-labelledby="pandal-register-title">
        <h3 id="pandal-register-title">{text.registrationTitle}</h3>
        <form className="field-form-grid" onSubmit={submitRegistration}>
          <label>{text.pandalName}
            <input required maxLength={160} value={registration.name} onChange={(e) => updateRegistration("name", e.target.value)} />
          </label>
          <label>{text.committee}
            <input maxLength={160} value={registration.committee_name} onChange={(e) => updateRegistration("committee_name", e.target.value)} />
          </label>
          <label>{text.stationCode}
            <input required pattern="[A-Z0-9]{2,8}" maxLength={8} value={registration.station_code} onChange={(e) => updateRegistration("station_code", e.target.value.toUpperCase())} />
          </label>
          <label>{text.crowd}
            <input required type="number" min="0" max="500000" value={registration.expected_crowd} onChange={(e) => updateRegistration("expected_crowd", e.target.value)} />
          </label>
          <label>{text.pastIncidents}
            <input required type="number" min="0" max="10000" value={registration.past_incidents_count} onChange={(e) => updateRegistration("past_incidents_count", e.target.value)} />
          </label>
          <label>{text.troops}
            <input required type="number" min="0" max="10000" value={registration.historical_troops_needed} onChange={(e) => updateRegistration("historical_troops_needed", e.target.value)} />
          </label>
          <label>{text.pastFights}
            <textarea maxLength={3000} value={registration.past_fights_notes} onChange={(e) => updateRegistration("past_fights_notes", e.target.value)} />
          </label>
          <label>{text.installDate}
            <input required type="date" value={registration.installation_date} onChange={(e) => updateRegistration("installation_date", e.target.value)} />
          </label>
          <label>{text.immersionDate}
            <input required type="date" value={registration.immersion_date} onChange={(e) => updateRegistration("immersion_date", e.target.value)} />
          </label>
          <label>{text.wave}
            <select value={registration.immersion_day_wave} onChange={(e) => updateRegistration("immersion_day_wave", e.target.value)}>
              {WAVES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {registration.immersion_day_wave === "day_40_50_custom" && (
            <label>{text.customWave}
              <input required maxLength={80} value={registration.custom_wave_label} onChange={(e) => updateRegistration("custom_wave_label", e.target.value)} />
            </label>
          )}
          <label>{text.land}
            <select value={registration.land_type} onChange={(e) => updateRegistration("land_type", e.target.value)}>
              <option value="Government">{text.government}</option>
              <option value="Public_Road">{text.road}</option>
              <option value="Private">{text.private}</option>
            </select>
          </label>
          <label>{text.latitude}
            <input required type="number" step="any" min="13.88" max="13.98" value={registration.lat} onChange={(e) => updateRegistration("lat", e.target.value)} />
          </label>
          <label>{text.longitude}
            <input required type="number" step="any" min="75.52" max="75.63" value={registration.lon} onChange={(e) => updateRegistration("lon", e.target.value)} />
          </label>
          <div className="field-form-actions">
            <button type="button" className="secondary-button" onClick={() => captureGps((point) => setRegistration((current) => ({ ...current, lat: String(point.lat), lon: String(point.lon) })))}>
              {text.captureGps}
            </button>
            <button type="button" className="secondary-button" onClick={classifyPandal} disabled={busy}>
              {text.classify}
            </button>
          </div>
          {suggestion && (
            <div className="classification-box">
              <p>{text.suggestion(suggestion.suggested_category)}</p>
              <label>{text.category}
                <select value={registration.category} onChange={(e) => updateRegistration("category", e.target.value)}>
                  <option value="A">{text.categoryA}</option>
                  <option value="B">{text.categoryB}</option>
                  <option value="C">{text.categoryC}</option>
                </select>
              </label>
              {registration.category !== suggestion.suggested_category && (
                <label>{text.overrideNote}
                  <textarea required maxLength={500} value={registration.category_override_note} onChange={(e) => updateRegistration("category_override_note", e.target.value)} />
                </label>
              )}
              <label className="field-checkbox">
                <input type="checkbox" checked={registration.category_confirmed} onChange={(e) => updateRegistration("category_confirmed", e.target.checked)} />
                <span>{text.categoryConfirmed}</span>
              </label>
            </div>
          )}
          <label className="field-checkbox">
            <input type="checkbox" checked={registration.is_disputed} onChange={(e) => updateRegistration("is_disputed", e.target.checked)} />
            <span>{text.disputed}</span>
          </label>
          <label className="field-checkbox">
            <input type="checkbox" checked={registration.landowner_noc_uploaded} onChange={(e) => updateRegistration("landowner_noc_uploaded", e.target.checked)} />
            <span>{text.ownerNoc}</span>
          </label>
          <label className="field-checkbox">
            <input type="checkbox" checked={registration.has_dj} onChange={(e) => updateRegistration("has_dj", e.target.checked)} />
            <span>{text.dj}</span>
          </label>
          <button type="submit" className="primary-button" disabled={busy || !suggestion}>
            {text.register}
          </button>
        </form>
        <p className="field-help">{text.stationNote}</p>
      </section>

      <section aria-labelledby="applications-title">
        <h3 id="applications-title">{text.applicationsTitle}</h3>
        {applications.length === 0 ? <p>{text.noApplications}</p> : (
          <ul className="field-record-list">
            {applications.map((application) => {
              const { pandal } = application;
              const clearances = application.clearances || {};
              const cleared = DEPARTMENTS.filter((department) => clearances[department]?.status === "approved").length;
              const waiting = DEPARTMENTS.filter((department) => clearances[department]?.status !== "approved");
              const blocked = pandal.is_disputed || (pandal.land_type === "Private" && !pandal.landowner_noc_uploaded);
              const certificate = certificateByApplication[application.id];
              return (
                <li key={application.id} className={pandal.is_disputed ? "field-record disputed-record" : "field-record"}>
                  <h4>{pandal.official_number} · {pandal.name}</h4>
                  <p>{text.categoryHistory}: {pandal.category_suggested} → {pandal.category}. {pandal.past_incidents_count} · {pandal.past_fights_notes || "—"}</p>
                  <p>{text.troopsLabel}: {pandal.historical_troops_needed}. {pandal.land_type}{pandal.is_disputed ? ` · ${text.disputedBlock}` : ""}</p>
                  {pandal.land_type === "Private" && !pandal.landowner_noc_uploaded && <p className="disputed-text">{text.nocBlock}</p>}
                  <p>{cleared === 4 ? text.allClear : text.clearanceCount(cleared, waiting.map((item) => DEPARTMENT_LABELS[language]?.[item] || item).join(", "))}</p>
                  <div className="clearance-grid">
                    {DEPARTMENTS.map((department) => (
                      <label key={department}>
                        {DEPARTMENT_LABELS[language]?.[department] || department}
                        <select
                          value={clearances[department]?.status || "pending"}
                          disabled={application.status !== "pending"}
                          onChange={(e) => updateClearance(application.id, department, e.target.value)}
                        >
                          <option value="pending">Pending</option>
                          <option value="approved">Approved</option>
                          <option value="rejected">Rejected</option>
                        </select>
                      </label>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="primary-button"
                    disabled={busy || cleared !== 4 || blocked || application.status !== "pending"}
                    onClick={() => issueCertificate(application.id)}
                  >
                    {text.approveCertificate}
                  </button>
                  {certificate && (
                    <div className="permission-certificate">
                      <h4>{certificate.title}</h4>
                      <p><strong>{certificate.pandal_number}</strong> · {text.signedBy}</p>
                      <QRCodeSVG value={certificate.qr_data} size={192} includeMargin aria-label={`${certificate.title} QR for ${certificate.pandal_number}`} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="field-spot-title">
        <h3 id="field-spot-title">{text.fieldSpotTitle}</h3>
        <p>{text.fieldSpotHelp}</p>
        <form className="field-form-grid" onSubmit={reportFieldSpot}>
          <label>{text.stationCode}
            <input required pattern="[A-Z0-9]{2,8}" maxLength={8} value={fieldSpot.station_code} onChange={(e) => setFieldSpot((current) => ({ ...current, station_code: e.target.value.toUpperCase() }))} />
          </label>
          <label>{text.photo}
            <input required type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(e) => setFieldPhoto(e.target.files?.[0] || null)} />
          </label>
          <label>{text.description}
            <textarea maxLength={1000} value={fieldSpot.description} onChange={(e) => setFieldSpot((current) => ({ ...current, description: e.target.value }))} />
          </label>
          <button type="submit" className="primary-button" disabled={busy}>{text.report}</button>
        </form>
      </section>

      <section aria-labelledby="procession-title">
        <h3 id="procession-title">{text.routeTitle}</h3>
        {route?.sensitive_zone_check && (
          <p className={route.sensitive_zone_check.status === "alert" ? "field-zone-alert" : "field-zone-note"} role={route.sensitive_zone_check.status === "alert" ? "alert" : undefined}>
            {route.sensitive_zone_check.message}
          </p>
        )}
        {!route?.geometry && <p>{text.routeMissing}</p>}
        {route?.geometry && pandals.length > 0 && (
          <form className="field-form-grid" onSubmit={createProcession}>
            <label>{text.sosPandal}
              <select name="pandal_id" required>
                {pandals.map((pandal) => <option key={pandal.id} value={pandal.id}>{pandal.official_number} · {pandal.name}</option>)}
              </select>
            </label>
            <button type="submit" className="primary-button" disabled={busy}>{text.createProcession}</button>
          </form>
        )}
        <ul className="field-record-list">
          {processions.map((procession) => (
            <li key={procession.id} className="field-record">
              <h4>{procession.official_number} · {procession.pandal_name}</h4>
              <p>{procession.status}{procession.has_dj ? " · DJ enabled" : ""}</p>
              {watchedProcession === procession.id ? (
                <button type="button" className="danger-button" onClick={stopGpsWatch}>{text.stopWatch}</button>
              ) : (
                <button type="button" className="secondary-button" onClick={() => startGpsWatch(procession.id)}>{text.startWatch}</button>
              )}
              <button type="button" className="secondary-button" onClick={() => completeProcession(procession.id)}>{text.finishProcession}</button>
            </li>
          ))}
        </ul>
        {processions.length === 0 && <p>{text.processionsEmpty}</p>}
      </section>

      <section aria-labelledby="noise-monitor-title">
        <h3 id="noise-monitor-title">{text.noiseTitle}</h3>
        <p>{text.noiseStatus}</p>
        <label className="field-checkbox">
          <input type="checkbox" checked={simulatePast10} onChange={(e) => setSimulatePast10(e.target.checked)} />
          <span>{text.simulateLate}</span>
        </label>
        <button type="button" className="secondary-button" onClick={runNoiseCheck}>{text.checkNow}</button>
      </section>

      <section aria-labelledby="forces-title">
        <h3 id="forces-title">{text.forcesTitle}</h3>
        <form className="field-form-grid" onSubmit={addForce}>
          <label>{text.forceName}
            <input required maxLength={120} value={forceForm.unit_name} onChange={(e) => setForceForm((current) => ({ ...current, unit_name: e.target.value }))} />
          </label>
          <label>{text.forceType}
            <select value={forceForm.type} onChange={(e) => setForceForm((current) => ({ ...current, type: e.target.value }))}>
              <option value="KSRP">KSRP</option><option value="DAR">DAR</option><option value="Civil">Civil</option>
            </select>
          </label>
          <label>{text.latitude}
            <input required type="number" step="any" min="13.88" max="13.98" value={forceForm.lat} onChange={(e) => setForceForm((current) => ({ ...current, lat: e.target.value }))} />
          </label>
          <label>{text.longitude}
            <input required type="number" step="any" min="75.52" max="75.63" value={forceForm.lon} onChange={(e) => setForceForm((current) => ({ ...current, lon: e.target.value }))} />
          </label>
          <button type="button" className="secondary-button" onClick={() => captureGps((point) => setForceForm((current) => ({ ...current, lat: String(point.lat), lon: String(point.lon) })))}>{text.captureGps}</button>
          <button type="submit" className="primary-button" disabled={busy}>{text.addForce}</button>
        </form>
        <ul className="field-record-list">
          {forces.map((force) => <li key={force.id} className="field-record"><strong>{force.unit_name}</strong> · {force.type} · {force.status}{force.official_number ? ` · ${force.official_number}` : ""}</li>)}
        </ul>
        {forces.length === 0 && <p>{text.forceEmpty}</p>}
      </section>

      <section aria-labelledby="incidents-title">
        <h3 id="incidents-title">{text.incidentsTitle}</h3>
        <ul className="field-record-list">
          {incidents.map((incident) => (
            <li key={incident.id} className={incident.severity === "critical" ? "field-record critical-record" : "field-record"}>
              <h4>{incident.severity === "critical" ? `${text.critical} · ` : ""}{incident.official_number} · {incident.incident_type}</h4>
              <p>{incident.description} · {incident.status}</p>
              <button type="button" className="primary-button" onClick={() => dispatchIncident(incident.id)}>{text.dispatch}</button>
            </li>
          ))}
        </ul>
        {incidents.length === 0 && <p>{text.incidentsEmpty}</p>}
      </section>
      <button
        type="button"
        className="sos-floating-button"
        aria-describedby="sos-help"
        onClick={sendSos}
        disabled={busy || !selectedPandalNumber}
      >
        {text.sosButton} · {selectedPandalNumber}
      </button>

      <section className="sos-panel" aria-labelledby="sos-title">
        <h3 id="sos-title">{text.sosTitle}</h3>
        <label>{text.sosPandal}
          <select value={selectedPandalNumber} onChange={(e) => setSelectedPandalNumber(e.target.value)}>
            <option value="">{text.sosNoPandal}</option>
            {pandals.map((pandal) => <option key={pandal.official_number} value={pandal.official_number}>{pandal.official_number} · {pandal.name}</option>)}
          </select>
        </label>
        <p id="sos-help">{text.sosHelp}</p>
        <button type="button" className="sos-button" disabled={busy || pandals.length === 0} onClick={sendSos}>{text.sosButton}</button>
      </section>
      <button
        type="button"
        className="sos-floating-button"
        disabled={busy || pandals.length === 0}
        onClick={sendSos}
      >
        {text.sosButton}
      </button>
    </section>
  );
}
