# Editable UI assets

The asset layer is real DOM, CSS and JavaScript. It is separate from the native evidence and the presentation that consumes it. The included notice card is an example implementation with five explicit states, editable text slots, light/dark appearance, live CSS backdrop filtering, semantic element handles, and a clock controlled by the caller. Its material and motion are documented approximations until native comparisons are accepted.

## Mount and inspect

Serve the project over HTTP, then import the module:

```js
import { mountSurface } from "./runtime/surface.js";

const surface = mountSurface(document.querySelector("#asset"), {
  surface: "notice-card",
  state: "editing",
  fixture: "launch-demo",
  theme: "light",
  backdrop: "canvas-a",
  slots: {
    label: "Design review",
    title: "The exact native fixture",
    message: "A controlled, editable message."
  }
});
await surface.ready();
surface.setState("saved");
surface.seek(0.35);
const saveButton = surface.element("save-button");
console.log(surface.captureContext());
```

`ready()` waits for the stylesheet, fonts and two rendering frames. Call it after changing state before taking a screenshot. `seek(seconds)` computes state and presentation from the explicit model; it does not accumulate previous frames. Invalid time/state values throw. `reset()` restores the original fixture, theme, state and timeline. `destroy()` removes this instance and its event listeners. Multiple instances have independent models.

Text slots use `textContent` and an actual textarea; they never become HTML markup. `setProps({slots, theme, backdrop})` updates explicit inputs. Stable `data-element-id` handles identify every constituent element. The supplied TypeScript declarations describe the interface.

When `interactive:true`, the website example supports pointer hover, editing, saving, retry and dismissal. These are local fixture interactions; they do not contact a service. Pass `saveOutcome:"error"` to exercise failure and retry. Noninteractive capture uses explicit state controls instead. Internal edit/save UI remains the same component in either mode; the optional Edit action is a consumer affordance and must be included in contextual validation if used in a fidelity claim.

## Add surfaces from another app

The built-in card is one fixture, not an automatic native-to-HTML compiler. Each app contributes its reconstructed surfaces:

```js
import { registerSurface, mountSurface } from "./runtime/surface.js";
import { mountCommentEditor } from "./app/comment-editor.js";

registerSurface("comment-editor", mountCommentEditor);
const editor = mountSurface(host, { surface: "comment-editor", state: "editing" });
await editor.ready();
```

A factory returns `ready, setState, seek, reset, element, snapshot, captureContext, destroy`; these are checked when it mounts. Implement `setProps` when your consumer changes inputs. Duplicate IDs and incomplete factories fail. Preserve source ownership and evidence for every app-owned factory. Discovering native states, reconstructing their DOM and calibrating their appearance remain separate stages; registering a factory does not verify it.

## Component manifest

`runtime/component-manifest.json` and `templates/component-manifest.template.json` record:

- Source owners and implementation classification.
- Props, states, text slots and stable semantic IDs.
- Layout bounds in CSS pixels and safe painted padding.
- Shared tokens, original assets and local-font requirements.
- Material recipe, backdrop dependencies and approximation limits.
- Validated environments and unresolved differences.

Update the manifest with implementation changes. The exporter validates it. An embedded image should declare its role and provenance; a full screenshot is not an editable replacement for the component. Asset and font distribution terms must be preserved with assets you add. The default uses operating-system fonts and redistributes no font.

The frame provides 32 / 80 / 88 / 80 CSS-pixel padding around the card for its shadow. Crop policy must explicitly choose painted padding or parent context; layout bounds and painted bounds differ. The card is 420 CSS pixels wide when space allows. A narrow consumer may change wrapping; validate that environment separately.

## Backdrop ownership

`backdrop` identifies the expected host background and appears in capture metadata. The consumer paints that background; the card applies blur, tint, border and shadow to the content behind it. The gallery offers neutral/varied backdrops and a transparency inspection backdrop. Changing a metadata identifier alone does not paint a new background in an arbitrary host.

CSS backdrop filtering is an explicit approximation of native materials. It does not implement Apple's optical compositor, refraction, merging glass shapes or touch-responsive highlights. A transparent screenshot is already composited over its current shot: use the live component when it must respond to a new backdrop. Keep website and fixed-shot claims separate.

## Regressions and scope

`tests/runtime.test.mjs` runs real browser editing and compares exact rendered PNG hashes after forward, backward and random seeks. `tests/export.test.mjs` executes the same exported code through the frame consumer. These establish runtime behavior and deterministic rendering in the tested browser, not native visual fidelity.
