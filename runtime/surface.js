/** Framework-neutral, deterministic UI assets. No animation clock or global state. */
export const runtimeVersion = "1.0.0";
const registeredSurfaces = new Map();
/** Register another app-owned surface factory without changing the consumer API. */
export function registerSurface(id, factory) {
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]*$/.test(id) || id === "notice-card") throw new Error("Invalid or reserved surface ID");
  if (typeof factory !== "function" || registeredSurfaces.has(id)) throw new Error("Surface factory must be unique and callable");
  registeredSurfaces.set(id, factory);
  return () => registeredSurfaces.delete(id);
}
export const states = Object.freeze(["rest", "hover", "editing", "error", "saved"]);
export const defaultSlots = Object.freeze({
  label: "Design review",
  title: "Native UI, measured carefully.",
  savedTitle: "Changes saved.",
  message: "Compare the same component across real states before changing shared tokens."
});
const themes = ["light", "dark"];
const backdrops = ["canvas-a", "canvas-b", "canvas-c", "transparent"];
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export function resolveFrame({ state = "rest", timeline = [], transition = null } = {}, seconds = 0) {
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error("seek time must be a finite nonnegative number");
  if (!states.includes(state)) throw new Error(`Unknown notice-card state: ${state}`);
  if (transition && (!Number.isFinite(transition.duration) || transition.duration < 0)) throw new Error("Invalid transition duration");
  let selected = { at: 0, state, duration: 0 };
  for (const cue of [...timeline].sort((a, b) => a.at - b.at)) {
    if (!Number.isFinite(cue.at) || cue.at < 0 || !states.includes(cue.state) || (cue.duration != null && (!Number.isFinite(cue.duration) || cue.duration < 0))) throw new Error("Invalid timeline cue");
    if (cue.at <= seconds) selected = cue;
  }
  const duration = selected.duration ?? (timeline.length ? 0 : transition?.duration ?? 0);
  const rawProgress = duration > 0 ? clamp((seconds - selected.at) / duration, 0, 1) : 1;
  const progress = rawProgress > 1 - 1e-12 ? 1 : rawProgress;
  return Object.freeze({ state: selected.state, seconds, progress, contentOpacity: 0.65 + progress * 0.35, contentOffset: (1 - progress) * 3 });
}

function node(doc, tag, id, className, text) {
  const el = doc.createElement(tag);
  if (id) el.dataset.elementId = id;
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

/**
 * Mount real editable HTML. `seek` always derives the frame from explicit inputs.
 * Consumers should transform the frame/container, never the internal UI geometry.
 */
export function mountSurface(container, options = {}) {
  if (!container?.ownerDocument) throw new TypeError("mountSurface requires a DOM container");
  if (options.surface && options.surface !== "notice-card") {
    const factory = registeredSurfaces.get(options.surface);
    if (!factory) throw new Error(`Unsupported surface: ${options.surface}`);
    const api = factory(container, options);
    for (const method of ["ready", "setState", "seek", "reset", "element", "snapshot", "captureContext", "destroy"]) {
      if (typeof api?.[method] !== "function") { api?.destroy?.(); throw new Error(`Surface ${options.surface} is missing ${method}()`); }
    }
    return api;
  }
  const doc = container.ownerDocument;
  const initial = {
    state: options.state || "rest", theme: options.theme || "light", backdrop: options.backdrop || "canvas-a",
    fixture: options.fixture || "launch-demo", slots: { ...defaultSlots, ...options.slots, ...options.props },
    timeline: structuredClone(options.timeline || []), transition: structuredClone(options.transition || null)
  };
  let model = structuredClone(initial);
  let seconds = 0;
  let destroyed = false;
  if (!themes.includes(model.theme) || !backdrops.includes(model.backdrop)) throw new Error("Unsupported theme or backdrop");
  resolveFrame(model, 0);
  if (options.styles !== false) {
    const href = new URL("./surface.css", import.meta.url).href;
    if (![...doc.querySelectorAll('link[rel="stylesheet"]')].some(el => el.href === href)) {
      const link = doc.createElement("link"); link.rel = "stylesheet"; link.href = href; doc.head.append(link);
    }
  }
  const frame = node(doc, "div", "surface-frame", "nui-surface-frame");
  frame.dataset.surface = "notice-card";
  const card = node(doc, "article", "notice-card", "nui-notice-card");
  card.dataset.captureId = "notice-card";
  card.setAttribute("aria-label", "Design review notice");
  const dot = node(doc, "div", "status-dot", "nui-status-dot"); dot.setAttribute("aria-hidden", "true");
  const copy = node(doc, "div", "notice-copy", "nui-notice-copy");
  const label = node(doc, "div", "notice-label", "nui-notice-label");
  const title = node(doc, "button", "edit-notice", "nui-notice-title"); title.type = "button"; title.setAttribute("aria-label", "Edit notice");
  const message = node(doc, "p", "notice-message", "nui-notice-message");
  const editor = node(doc, "textarea", "notice-input", "nui-message-editor");
  editor.setAttribute("aria-label", "Review message"); editor.rows = 2;
  const feedback = node(doc, "p", "notice-error", "nui-feedback"); feedback.setAttribute("role", "status");
  const save = node(doc, "button", "save-notice", "nui-primary", "Save"); save.type = "button";
  const retry = node(doc, "button", "retry-notice", "nui-primary", "Retry"); retry.type = "button";
  const edit = node(doc, "button", "edit-button", "nui-text-button", "Edit review"); edit.type = "button";
  const dismiss = node(doc, "button", "dismiss-notice", "nui-dismiss", "×");
  dismiss.type = "button"; dismiss.setAttribute("aria-label", "Dismiss");
  copy.append(label, title, message, editor, feedback, save, retry, edit);
  card.append(dot, copy, dismiss); frame.append(card); container.append(frame);
  const handles = new Map([...frame.querySelectorAll("[data-element-id]"), frame].map(el => [el.dataset.elementId, el]));
  for (const [alias, native] of Object.entries({ label: "notice-label", title: "edit-notice", message: "notice-message", "message-editor": "notice-input", feedback: "notice-error", "save-button": "save-notice", "retry-button": "retry-notice", "dismiss-button": "dismiss-notice" })) handles.set(alias, handles.get(native));
  const listeners = [];
  function listen(el, type, fn) { el.addEventListener(type, fn); listeners.push([el, type, fn]); }
  function emit(type, detail) { frame.dispatchEvent(new doc.defaultView.CustomEvent(type, { bubbles: true, detail })); }
  function ensureAlive() { if (destroyed) throw new Error("Surface has been destroyed"); }
  function render() {
    ensureAlive();
    const value = resolveFrame(model, seconds);
    frame.dataset.theme = model.theme; frame.dataset.backdrop = model.backdrop; frame.dataset.fixture = model.fixture;
    if (options.manageBackdrop) { container.classList.add("nui-backdrop"); container.dataset.nuiBackdrop = model.backdrop; }
    frame.dataset.state = value.state; frame.dataset.time = String(seconds);
    card.classList.toggle("is-hovered", value.state === "hover");
    label.textContent = model.slots.label; title.textContent = value.state === "saved" ? model.slots.savedTitle : model.slots.title; message.textContent = model.slots.message;
    editor.value = model.slots.message;
    const editing = value.state === "editing", failed = value.state === "error";
    message.hidden = editing; editor.hidden = !editing; save.hidden = !editing; retry.hidden = !failed;
    edit.hidden = !options.interactive || editing || failed;
    feedback.hidden = !failed;
    feedback.textContent = "Could not save changes.";
    copy.style.opacity = String(value.contentOpacity); copy.style.transform = `translateY(${value.contentOffset}px)`;
    return value;
  }
  const api = {
    ready: async () => {
      ensureAlive();
      await doc.fonts?.ready;
      const stylesheet = [...doc.querySelectorAll('link[rel="stylesheet"]')].find(link => link.href === new URL("./surface.css", import.meta.url).href);
      if (stylesheet && !stylesheet.sheet) await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Surface stylesheet did not load")), 10000);
        stylesheet.addEventListener("load", () => { clearTimeout(timer); resolve(); }, { once: true });
        stylesheet.addEventListener("error", () => { clearTimeout(timer); reject(new Error("Surface stylesheet failed to load")); }, { once: true });
      });
      await new Promise(resolve => doc.defaultView.requestAnimationFrame(() => doc.defaultView.requestAnimationFrame(resolve)));
      return api;
    },
    setState: (state, opts = {}) => {
      ensureAlive(); resolveFrame({ state }, 0);
      model.state = state; model.timeline = []; model.transition = opts.transition || null;
      if (opts.slots) model.slots = { ...model.slots, ...opts.slots };
      seconds = 0; const result = render(); emit("surface:state", { state }); return result;
    },
    setProps: (props = {}) => {
      ensureAlive();
      if (Object.hasOwn(props, "theme") && !themes.includes(props.theme)) throw new Error("Unsupported theme");
      if (Object.hasOwn(props, "backdrop") && !backdrops.includes(props.backdrop)) throw new Error("Unsupported backdrop");
      const next = { ...model, ...props, slots: { ...model.slots, ...(props.slots || {}) } };
      resolveFrame(next, seconds);
      model = next;
      return render();
    },
    seek: time => { ensureAlive(); resolveFrame(model, time); seconds = time; return render(); },
    reset: () => { ensureAlive(); model = structuredClone(initial); seconds = 0; frame.hidden = false; return render(); },
    element: id => { ensureAlive(); if (!handles.has(id)) throw new Error(`Unknown semantic element: ${id}`); return handles.get(id); },
    snapshot: () => ({ version: runtimeVersion, surface: "notice-card", ...structuredClone(model), frame: resolveFrame(model, seconds) }),
    captureContext: () => {
      const current = resolveFrame(model, seconds);
      return { stateId: ["notice-card", current.state, model.theme, model.backdrop].join("."), fixture: model.fixture, theme: model.theme, interaction: current.state, backdrop: model.backdrop, time: seconds };
    },
    destroy: () => { for (const [el, type, fn] of listeners) el.removeEventListener(type, fn); frame.remove(); destroyed = true; }
  };
  if (options.interactive) {
    listen(card, "pointerenter", () => { if (model.state === "rest" && !model.timeline.length) api.setState("hover"); });
    listen(card, "pointerleave", () => { if (model.state === "hover" && !model.timeline.length) api.setState("rest"); });
    listen(edit, "click", () => api.setState("editing"));
    listen(title, "click", () => api.setState("editing"));
    listen(save, "click", () => api.setState(options.saveOutcome === "error" ? "error" : "saved", { slots: { message: editor.value } }));
    listen(retry, "click", () => api.setState("saved"));
    listen(dismiss, "click", () => { emit("surface:dismiss", {}); if (options.dismissible !== false) frame.hidden = true; });
  }
  render();
  return api;
}
