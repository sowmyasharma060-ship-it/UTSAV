export async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  if (options.body && !isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`/api${path}`, {
    ...options,
    headers,
    credentials: "include",
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof payload?.detail === "string"
        ? payload.detail
        : Array.isArray(payload?.detail)
          ? payload.detail.map((item) => item?.msg || "").filter(Boolean).join("; ") ||
            `Request failed (${response.status}).`
          : `Request failed (${response.status}).`;
    const err = new Error(message);
    err.status = response.status;
    throw err;
  }
  return payload;
}

export function formatDateTime(value) {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return String(value);
  }
}

export function statusClass(status) {
  const s = String(status || "").toLowerCase();
  if (["approved", "verified", "pass", "resolved", "closed", "immersed", "active", "completed", "standby"].includes(s)) {
    return "pill pill-green";
  }
  if (["rejected", "fail", "flagged", "critical", "high", "disputed"].includes(s)) {
    return "pill pill-red";
  }
  if (["on_hold"].includes(s)) {
    return "pill pill-purple";
  }
  if (["modification_requested", "deficiencies_found", "warn", "warning", "pending", "submitted", "acknowledged", "in_progress", "scheduled", "open", "medium", "in_transit", "deployed"].includes(s)) {
    return "pill pill-amber";
  }
  return "pill pill-slate";
}

export function prettyStatus(status) {
  return String(status || "unknown")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

export async function readCurrentGps() {
  if (!navigator.geolocation) {
    throw new Error("Geolocation is not supported by this browser.");
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lon: Number(pos.coords.longitude.toFixed(6)),
        }),
      () => reject(new Error("Could not read GPS location. Check browser permission.")),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    );
  });
}
