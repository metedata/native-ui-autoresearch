# Editable UI assets

Each app contributes ordinary DOM/CSS/JavaScript or SVG. Native references stay separate from implementation and presentation. A screenshot behind matching rectangles is not an editable reconstruction.

## Small interface

An app-owned module exports `mount(container, options?)` returning:

```js
{
  async ready() {},
  render({ state, props, time }) {},
  destroy() {}
}
```

`ready` waits for required fonts/assets. `render` uses explicit inputs and must support repeated, backward and random time samples without accumulated history. `destroy` removes the instance and listeners. Preserve stable `data-element-id` handles and a `data-capture-id` root. Interaction handlers may update local state; consumers can render exact fixtures for comparison/video.

`runtime/core.js` optionally supplies a small factory registry and method validation. Importing it does not load the notice card or require a specific framework. A surface may implement the three methods directly without this registry.

## Portable manifest

Set `config.export.manifest` to a project-relative manifest. Paths in a version-2 manifest are project-relative and must include every runtime dependency:

```json
{
  "schemaVersion": 2,
  "id": "my-app-assets",
  "files": ["assets/editor.js", "assets/editor.css", "assets/logo.svg"],
  "surfaces": [{
    "id": "editor", "entry": "assets/editor.js", "stylesheet": "assets/editor.css",
    "states": ["rest", "editing", "saved"], "elements": ["title", "save"]
  }],
  "knownMismatches": []
}
```

`stylesheet`, `states` and `elements` are optional declarations. Multiple surfaces may share dependencies. Optional `consumers` entries use `{id, kind:"website"|"video", entry}` and their entry files must be in `files`. Include all declared files in the configured `sourceRoots` so they are captured in the exact source revision. New projects already include `assets` and `web`.

Record original media/font ownership, distribution limits, material approximations and target environments in the manifest. Empty mismatch notes do not establish native acceptance. The exporter independently checks the selected run evidence.

## Existing notice-card example

`runtime/surface.js` remains a compatibility facade for the original examples. The implementation now lives in `examples/website/notice-card.js`. Its older methods (`setState`, `setProps`, `seek`, `reset`, `element`, `snapshot`, `captureContext`) remain usable by existing website/video consumers. New surfaces need only the small generic interface.

The example uses actual text fields and CSS backdrop filtering. Its material/motion are declared approximations until native comparison passes. Keep parent composition, padding, backgrounds and scale in the relevant comparison scope. A component accepted on one backdrop is not certified for every host environment.
