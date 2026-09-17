# Separate validation environments

A portable website and a controlled video renderer can require different browser engines, viewport/scale, font inventories and references. Declare named profiles rather than combining their scores:

```json
{
  "profiles": {
    "video": {
      "description": "Controlled video renderer",
      "target": { "browserEngine": "chromium", "viewport": { "width": 900, "height": 700, "deviceScaleFactor": 2 } }
    },
    "website-webkit": {
      "description": "WebKit website validation",
      "target": { "browserEngine": "webkit", "browserChannel": null },
      "stateIds": ["notice-card.rest.light.canvas-a"]
    }
  }
}
```

Install each selected browser explicitly. `NATIVE_UI_BROWSER_CHANNEL=chromium` selects bundled Chromium instead of installed Chrome. A channel override does not change the configured engine.

```sh
npm run experiment -- --profile video --all --vision
npm run verify -- --profile video --batch BATCH_ID
npm run export -- --profile video --run RUN_IDS --output exports/video-v1
```

Profile runs live under `outputDir/profiles/PROFILE`, and the selected profile and merged environment are part of the configuration/compatibility fingerprints. A profile can narrow its declared state set with `stateIds`; that accepted scope never expands to the whole app. Parent guards must still resolve inside that set. All inherited fidelity requirements remain in force.

`stateOverrides` maps existing state IDs to explicit `url`, `reference`, `fixture`, `fixtureHash`, `capture`, `expected`, `assertions` or `environment` values. This supports a platform-specific native reference or rendering route. Overrides replace that property as a whole. Unknown IDs/fields fail. Profiles cannot alter thresholds, source ownership or acceptance rules.

The browser records resolved font families per semantic element plus `document.fonts` entries. `target.fontInventory` lists required bundled font families; capture fails unless matching FontFace entries are loaded. Use `target.expectedEnvironment` to pin exact recorded `os`, `browser`, `arch`, `node`, `displayScale`, `locale` or `colorSpace` values. Runtime-reported fixture fields can be asserted with `target.expectedRuntime`. System fonts remain platform dependent; a matching family name alone does not prove identical outlines. Owned bundled font files and exact hashes belong in the asset manifest. Validate real website/video consumers in their eventual environment; never assume macOS and Linux screenshots are interchangeable.
