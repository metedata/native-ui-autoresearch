import { mountSurface, states } from "../runtime/surface.js";
const params = new URLSearchParams(location.search);
const stateId = params.get("state") || "notice-card.rest.light.canvas-a";
const [, requestedState = "rest", theme = "light", backdrop = "canvas-a"] = stateId.split(".");
const interaction = states.includes(requestedState) ? requestedState : "rest";
const capture = params.get("capture") === "1";
document.body.classList.toggle("capture", capture);
const stage = document.getElementById("stage");
document.body.dataset.platform = params.get("platform") || "macos";
const surface = mountSurface(stage, { surface: "notice-card", state: interaction, theme, backdrop, interactive: !capture, dismissible: false, manageBackdrop: true });
function sync() {
 const snapshot = surface.snapshot();
 document.body.dataset.state = ["notice-card",snapshot.frame.state,snapshot.theme,snapshot.backdrop].join(".");
 document.body.dataset.theme = snapshot.theme; document.body.dataset.backdrop = snapshot.backdrop;
 document.getElementById("state").value = snapshot.frame.state;
 document.getElementById("theme").value = snapshot.theme;
 document.getElementById("backdrop").value = snapshot.backdrop;
}
document.getElementById("state").addEventListener("change", event => { surface.setState(event.target.value); sync(); });
for (const key of ["theme", "backdrop"]) document.getElementById(key).addEventListener("change", event => { surface.setProps({ [key]: event.target.value }); sync(); });
document.getElementById("reset").addEventListener("click", () => { surface.reset(); sync(); });
stage.addEventListener("surface:state", sync);
window.surface = surface; window.__nativeUI = surface; window.captureReady = false;
sync(); await surface.ready(); window.captureReady = true; document.body.dataset.ready = "true";
