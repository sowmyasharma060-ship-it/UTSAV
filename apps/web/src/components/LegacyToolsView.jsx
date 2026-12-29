import { useState } from "react";
import { apiFetch } from "../lib/api.js";
import { VoiceAssist } from "./VoiceAssist.jsx";
import { VoiceToText } from "./VoiceToText.jsx";
import { TrackingAdmin } from "./TrackingAdmin.jsx";
import { MapPanel } from "./MapPanel.jsx";

export function LegacyToolsView({ language, liveOsmFeatures }) {
  const [pandalName, setPandalName] = useState("");
  const [start, setStart] = useState({ lat: "13.9308", lon: "75.5688" });
  const [end, setEnd] = useState({ lat: "13.9234", lon: "75.5818" });
  const [idolHeight, setIdolHeight] = useState("3.5");
  const [trailerHeight, setTrailerHeight] = useState("1.5");
  const [pinTarget, setPinTarget] = useState(null);
  const [simResult, setSimResult] = useState(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function runSim(e) {
    e.preventDefault();
    setErr("");
    setMsg("");
    try {
      const res = await apiFetch("/simulation/runs", {
        method: "POST",
        body: JSON.stringify({
          pandal_name: pandalName || "Simulation Test Pandal",
          idol_height_m: Number(idolHeight),
          trailer_height_m: Number(trailerHeight),
          start: { lat: Number(start.lat), lon: Number(start.lon) },
          end: { lat: Number(end.lat), lon: Number(end.lon) },
        }),
      });
      setSimResult(res);
      setMsg(`Simulation run saved (${Math.round(res.route.distance_m)} m, ${res.nearby_osm_features.length} nearby OSM features).`);
    } catch (error) {
      setErr(error.message);
    }
  }

  async function resetSim() {
    if (!window.confirm("Remove isolated simulation runs only? Operational records are untouched.")) return;
    try {
      const res = await apiFetch("/simulation/reset", { method: "POST" });
      setSimResult(null);
      setMsg(`Removed ${res.deleted_simulation_runs} simulation run(s). Operational records changed: ${res.operational_records_changed}.`);
    } catch (error) {
      setErr(error.message);
    }
  }

  return (
    <div className="legacy-tools">
      <div className="page-header">
        <div>
          <p className="page-eyebrow">Accessibility, Simulation &amp; Consent Tracking</p>
          <h2 className="page-title">
            {language === "kn" ? "ಧ್ವನಿ ಸಹಾಯ, ಸಿಮ್ಯುಲೇಶನ್ ಮತ್ತು ಲೈವ್ ಟ್ರ್ಯಾಕಿಂಗ್" : "Voice Assist, Isolated Route Simulation & Tracking Links"}
          </h2>
        </div>
      </div>

      {msg && <div className="banner banner-success">{msg}</div>}
      {err && <div className="banner banner-error">{err}</div>}

      <VoiceAssist
        language={language}
        instructions="Use this panel to read instructions aloud in English or Kannada, or run isolated simulation commands."
        onCommand={() => {}}
      />

      <div className="card">
        <h3>Isolated Route Simulation (OSRM + OSM + PostGIS)</h3>
        <form onSubmit={runSim}>
          <div className="form-grid">
            <label className="field">Pandal Name (or dictate below)
              <input value={pandalName} onChange={(e) => setPandalName(e.target.value)} placeholder="Test Pandal" required />
            </label>
            <label className="field">Idol Height (m)
              <input type="number" step="0.1" value={idolHeight} onChange={(e) => setIdolHeight(e.target.value)} />
            </label>
            <label className="field">Trailer Height (m)
              <input type="number" step="0.1" value={trailerHeight} onChange={(e) => setTrailerHeight(e.target.value)} />
            </label>
          </div>
          <VoiceToText
            language={language}
            targetLabel="Pandal name"
            onApply={(val) => {
              setPandalName(val);
              return true;
            }}
          />
          <div className="btn-row" style={{ margin: "0.75rem 0" }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setPinTarget("start")}>Set Start on Map</button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setPinTarget("end")}>Set End on Map</button>
            <button type="submit" className="btn btn-primary btn-sm">Run Isolated Simulation</button>
            <button type="button" className="btn btn-danger btn-sm" onClick={resetSim}>Reset Simulation Data</button>
          </div>
        </form>
        <MapPanel
          compact
          language={language}
          features={liveOsmFeatures.slice(0, 150)}
          route={simResult?.route}
          start={start}
          end={end}
          onChooseLocation={(ll) => {
            if (pinTarget === "start") setStart({ lat: ll.lat.toFixed(6), lon: ll.lng.toFixed(6) });
            if (pinTarget === "end") setEnd({ lat: ll.lat.toFixed(6), lon: ll.lng.toFixed(6) });
            setPinTarget(null);
          }}
        />
      </div>

      <TrackingAdmin language={language} />
    </div>
  );
}
