# Website and video share one runtime

`examples/website/consumer.js` and `examples/video/composition.js` both import `runtime/surface.js`. The website uses local UI events; the video uses explicit time. There is no second, independently drawn version of the card.

## Time and state

The example composition lasts eight seconds:

| Time | State |
| --- | --- |
| 0.0 | rest |
| 1.5 | hover |
| 3.0 | editing |
| 5.0 | error |
| 6.5 | saved |

Each cue may specify a duration for deterministic content fade/settling. The transition is a declared approximation pending native temporal calibration. State, slots, theme and exact sample time determine the frame. The implementation uses no random values or accumulating spring clock.

`composition.seek(seconds)` updates the surface and the outer presentation wrapper. `surface.seek` controls internal UI state/phase; `choreographyAt` controls the wrapper's reveal, vertical position and scale. Film framing does not rewrite the component's layout constants. The player uses requestAnimationFrame only to choose the explicit time passed to the same seek function used by the frame exporter.

External video tools can mount the composition and call `seek` for each frame:

```js
import { mountComposition } from "./examples/video/composition.js";
const composition = await mountComposition(stage);
composition.seek(3.125);
await composition.ready();
```

After seeking, wait for `ready()` or two rendering frames before recording browser pixels. Backward and random seeks have browser tests that compare exact PNG hashes.

## Render an export

From the source repository, use an identified exported bundle:

```sh
node examples/video/render-frames.mjs \
  --root artifacts/exports/revision-1 \
  --output artifacts/frames/revision-1 \
  --fps 30 --duration 8 --width 1280 --height 720
```

For a draft, include `--draft`. A draft cannot be rendered without that explicit opt-in. Every bundle file is checked against the export manifest before capture; changed files fail. Output directories are immutable.

To test random samples without rendering the whole film:

```sh
node examples/video/render-frames.mjs \
  --root artifacts/exports/demo-draft --draft \
  --output artifacts/frames/random-seek-check \
  --times 3.125,7,0,5.2,3.125
```

The result is numbered PNGs and `frames.json`: source export/candidate, exact timestamps, browser/viewport/scale, state snapshot and hash for each frame. Default full renders sample frame starts at `index / fps`; the final endpoint is not duplicated. This is a frame-sequence artifact, not an encoded video file. A video renderer or encoder can consume the sequence without changing UI assets.

The example render size is 1280 × 720 at scale 1. Set `--scale 2` for double-resolution output. Use `--browser` to select an installed Playwright channel; the default is system Chrome. Runtime tests accept `PLAYWRIGHT_CHANNEL=bundled` for CI with an installed bundled Chromium.

The included glass is live CSS blur/tint over the composition's backdrop. Keep it live for a website or changing scene. A rendered PNG is valid for its fixed background only. Font, color, frame-rate and material calibration belong to the declared native comparison environment.

## Review gallery

`node scripts/report.mjs` produces a static evidence gallery from configured states and immutable runs. Missing states stay visible. Filter by family, evidence tier or acceptance; select a captured revision; compare overlay, wipe, blink or side by side at fit/1:1/2×/4×. Parent/full-context images remain available alongside cropped differences.

History changes are calculated only within the same compatibility fingerprint. Legacy runs without that fingerprint are isolated instead of connected into a misleading trend.

The human review form downloads an exact-run decision JSON. Import it with:

```sh
node scripts/report.mjs --import-decision /path/to/human-decision.json
```

The importer validates candidate and comparison fingerprints and writes a content-addressed immutable record under `runs/human-decisions`. It never modifies source, metrics, run verdicts or reference images. Rebuild the report to see imported records.
