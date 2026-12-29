export const ADMIN_NAV_GROUPS = [
  {
    id: "command",
    label: { en: "Police Command", kn: "ಪೊಲೀಸ್ ನಿಯಂತ್ರಣ" },
    items: [
      { id: "dashboard", icon: "map", label: { en: "Command Dashboard", kn: "ನಿಯಂತ್ರಣ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್" } },
      { id: "all-mandals", icon: "layers", label: { en: "All Mandals (Live)", kn: "ಎಲ್ಲಾ ಮಂಡಲಿಗಳು" } },
      { id: "alerts", icon: "bell", label: { en: "Live Alerts", kn: "ನೇರ ಎಚ್ಚರಿಕೆಗಳು" } },
      { id: "incidents", icon: "alertTriangle", label: { en: "Incidents & Forces", kn: "ಘಟನೆ ಮತ್ತು ಪಡೆಗಳು" } },
      { id: "reports", icon: "chart", label: { en: "Reports & Analytics", kn: "ವರದಿ ಮತ್ತು ವಿಶ್ಲೇಷಣೆ" } },
    ],
  },
  {
    id: "reviews",
    label: { en: "Approvals & Field", kn: "ಅನುಮತಿ ಮತ್ತು ಕ್ಷೇತ್ರ" },
    items: [
      { id: "permissions", icon: "checkCircle", label: { en: "Permission Review", kn: "ಅನುಮತಿ ಪರಿಶೀಲನೆ" } },
      { id: "verification", icon: "mapPin", label: { en: "Location Verification", kn: "ಸ್ಥಳ ಪರಿಶೀಲನೆ" } },
      { id: "rapid-log", icon: "alertTriangle", label: { en: "Rapid Log Spot", kn: "ತ್ವರಿತ ಸ್ಥಳ ದಾಖಲೆ" } },
      { id: "register-pandal", icon: "filePlus", label: { en: "Officer Pandal Entry", kn: "ಪಂಡಾಲ್ ನೋಂದಣಿ" } },
      { id: "kannada-wizard", icon: "mic", label: { en: "Kannada Voice Wizard", kn: "ಕನ್ನಡ ಧ್ವನಿ ಅರ್ಜಿ" } },
    ],
  },
  {
    id: "routes-safety",
    label: { en: "Routes & Safety", kn: "ಮಾರ್ಗ ಮತ್ತು ಸುರಕ್ಷತೆ" },
    items: [
      { id: "processions", icon: "route", label: { en: "Procession Routes", kn: "ಮೆರವಣಿಗೆ ಮಾರ್ಗಗಳು" } },
      { id: "clash-sim", icon: "compass", label: { en: "4D Clash & Force Gaps", kn: "4D ಸಂಘರ್ಷ ಮತ್ತು ಪಡೆ" } },
      { id: "immersion", icon: "waves", label: { en: "Immersion Management", kn: "ವಿಸರ್ಜನೆ ನಿರ್ವಹಣೆ" } },
      { id: "inspections", icon: "shield", label: { en: "Safety Inspection", kn: "ಸುರಕ್ಷತಾ ತಪಾಸಣೆ" } },
      { id: "compliance", icon: "clipboard", label: { en: "Compliance Tracking", kn: "ಅನುಸರಣೆ ಟ್ರ್ಯಾಕಿಂಗ್" } },
      { id: "offline-field", icon: "qr", label: { en: "Offline QR & Sync", kn: "ಆಫ್‌ಲೈನ್ QR ಮತ್ತು ಸಿಂಕ್" } },
    ],
  },
  {
    id: "system",
    label: { en: "Public & System", kn: "ಸಾರ್ವಜನಿಕ ಮತ್ತು ವ್ಯವಸ್ಥೆ" },
    items: [
      { id: "grievances", icon: "megaphone", label: { en: "Grievance Triage", kn: "ದೂರು ನಿರ್ವಹಣೆ" } },
      { id: "admin", icon: "settings", label: { en: "Administration", kn: "ಆಡಳಿತ" } },
      { id: "tools", icon: "mic", label: { en: "Voice & Tracking", kn: "ಧ್ವನಿ ಮತ್ತು ಟ್ರ್ಯಾಕಿಂಗ್" } },
    ],
  },
];

export const ORGANISER_NAV_GROUPS = [
  {
    id: "my-festival",
    label: { en: "Organiser Portal", kn: "ಸಂಘಟಕರ ಪೋರ್ಟಲ್" },
    items: [
      { id: "organiser-dashboard", icon: "chart", label: { en: "My Dashboard", kn: "ನನ್ನ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್" } },
      { id: "permissions", icon: "checkCircle", label: { en: "My Applications & QR", kn: "ನನ್ನ ಅರ್ಜಿ ಮತ್ತು QR" } },
    ],
  },
];

export const PUBLIC_NAV_GROUPS = [
  {
    id: "public",
    label: { en: "Public Portal", kn: "ಸಾರ್ವಜನಿಕ ಪೋರ್ಟಲ್" },
    items: [
      { id: "dashboard", icon: "map", label: { en: "Public Festival Map", kn: "ಸಾರ್ವಜನಿಕ ಉತ್ಸವ ನಕ್ಷೆ" } },
      { id: "grievances", icon: "megaphone", label: { en: "Public Grievance Portal", kn: "ಸಾರ್ವಜನಿಕ ದೂರು ಪೋರ್ಟಲ್" } },
      { id: "immersion", icon: "waves", label: { en: "Immersion Points", kn: "ವಿಸರ್ಜನೆ ಸ್ಥಳಗಳು" } },
    ],
  },
  {
    id: "access",
    label: { en: "Portals & Access", kn: "ಲಾಗಿನ್ ಮತ್ತು ನೋಂದಣಿ" },
    items: [
      { id: "login", icon: "key", label: { en: "Sign In (Admin / Organiser)", kn: "ಲಾಗಿನ್" } },
      { id: "public-register", icon: "userPlus", label: { en: "Organiser Registration", kn: "ಸಂಘಟಕರ ನೋಂದಣಿ" } },
    ],
  },
];

// Keep backwards-compatible default export for GlobalSearch
export const NAV_GROUPS = ADMIN_NAV_GROUPS;

export function getNavGroupsForRole(role) {
  if (role === "admin") return ADMIN_NAV_GROUPS;
  if (role === "officer") {
    return ADMIN_NAV_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter((item) => item.id !== "admin"),
    }));
  }
  if (role === "organiser") return ORGANISER_NAV_GROUPS;
  return PUBLIC_NAV_GROUPS;
}

export const SHIVAMOGGA_CENTER = { lat: 13.9299, lon: 75.5681 };

export const WAVE_LABELS = {
  day_1: "Day 1",
  day_3: "Day 3",
  day_5: "Day 5",
  day_7: "Day 7",
  day_11: "Day 11",
  day_21: "Day 21",
  day_40_50_custom: "Custom (Day 40–50)",
};

export const DEPT_LABELS = {
  police: "Police",
  electricity_mescom: "MESCOM",
  fire: "Fire & Emergency",
  municipal: "Municipal Corp",
};
