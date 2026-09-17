import { mountSurface } from "../../runtime/surface.js";
const surface = mountSurface(document.getElementById("asset"), { surface: "notice-card", state: "rest", fixture: "launch-demo", theme: "light", backdrop: "canvas-a", interactive: true, dismissible: false, manageBackdrop: true });
document.getElementById("reset").onclick = () => surface.reset();
document.getElementById("theme").onclick = () => surface.setProps({ theme: surface.snapshot().theme === "light" ? "dark" : "light" });
try { const response = await fetch("../../export-manifest.json"); if(response.ok) {const exported = await response.json(); document.getElementById("evidence").textContent = exported.releaseStatus === "accepted" ? "Accepted revision "+exported.candidateFingerprint.slice(0,12)+". Validation applies to the states and environments in the export manifest; this embed needs its own contextual checks." : "Draft export. Native fidelity has not been verified.";} } catch {}
window.surface = surface; await surface.ready(); window.captureReady = true;
