# Native UI Autoresearch

A small, auditable framework for taking a native app's UI, capturing its real visual states, and recreating those states in HTML/CSS/JS through repeated screenshot comparison.

The central idea is simple: treat UI replication like an experiment loop, not a one-shot screenshot-to-code prompt.

1. Map the real states that exist in the native app.
2. Capture trustworthy native references with stable fixtures.
3. Recreate one atomic element across its states.
4. Render the matching web state deterministically.
5. Evaluate it with both image metrics and an LLM vision reviewer.
6. Make the smallest useful change, rerun related states, and keep every result.
7. Zoom out from atoms to components, stacks, and full windows.

The framework is intentionally app-agnostic. Native source code remains a source of implementation intent; native screenshots remain the source of rendered truth.

## What is included

- A state-map format with stable state IDs and valid-combination rules.
- Playwright capture for HTML states and element-level crops.
- Apples-to-apples validation before anything receives a score.
- Pixel, SSIM, edge, dimensions, and low-frequency material/color-field metrics.
- Optional LLM vision review through a logged-in Codex CLI or the OpenAI Responses API.
- Immutable run folders containing native, HTML, diff, metrics, source context, and reviewer feedback.
- A static monitor at `runs/index.html` that indexes the entire experiment history.
- A generic glass notification-card demo so the pipeline works immediately.
- Agent context and methodology documents that can be copied into a real project.

No native app code or screenshots from the project that inspired this template are included.

## Quick start

Requirements: Node.js 20+ and a locally installed stable Chrome by default.

```bash
npm install
npm run setup
npm run validate
npm run audit
npm run demo:references
npm run experiment -- --all --no-vision --label first-run
```

Open `runs/index.html` to inspect the history. The demo references are generated from the demo page only to prove that the harness works; replace them with real native captures for actual research.

The sample config uses Playwright to automate the already-installed system Chrome (`browserChannel: "chrome"`). It does not download a separate browser binary. Set another installed Playwright channel if needed. Removing `browserChannel` opts into Playwright's bundled browser workflow, which may require a separate `playwright install` and should be an explicit local decision.

Run one state with vision review:

```bash
npm run experiment -- --state notice-card.rest.light.canvas-a --vision
```

Run every state related to one component after changing a shared token:

```bash
npm run experiment -- --family notice-card --vision --label radius-pass
```

## Bring your own app

1. Fill in [CONTEXT.md](CONTEXT.md) with the app, platforms, native source locations, and fidelity requirements.
2. Replace the demo states in [ui-research.config.json](ui-research.config.json).
3. Put native reference PNGs in `references/` and record their exact state, theme, background, scale, and capture bounds.
4. Point each state at a deterministic web URL and capture selector.
5. Implement the same states in `web/`, your existing web app, Storybook, or another local target.
6. Start with one atom across all relevant states. Only then expand the crop to its parent component and full window.

Import a native capture without losing provenance:

```bash
npm run reference:import -- \
  --state comment-card.hover.dark.wallpaper-a \
  --image /absolute/path/to/native-crop.png \
  --native-commit <sha> \
  --fixture design-system-v3 \
  --scale 2
```

Then run `npm run audit`. The generated `references/AUDIT.md` is the coding agent's capture backlog and prevents demo, context-only, or missing references from being treated as finished evidence.

A state should describe a real, reproducible native condition, for example:

```text
comment-card.hover.dark.blue-backdrop
comment-writer.recording.light.desktop
popover.empty.dark.wallpaper-a
```

Do not create a Cartesian product of every possible dimension. Record only combinations that exist and matter in the native app.

## Native references

High-quality source material is a prerequisite, not cleanup work for later. Each reference should have:

- A stable state ID.
- The native build/commit and fixture used.
- Light/dark appearance and accessibility settings.
- Window scale, display scale, and crop bounds.
- Interaction state: rest, hover, focused, pressed, editing, recording, processing, empty, error, and so on.
- The backdrop behind translucent or blurred material.
- A full-context screenshot plus atomic crops when possible.

For glass, blur, vibrancy, or translucent surfaces, capture the same element over at least three materially different backdrops. A single screenshot cannot reveal a material model.

See [docs/STATE_CAPTURE_PLAYBOOK.md](docs/STATE_CAPTURE_PLAYBOOK.md).

## The experiment contract

The harness refuses to treat a comparison as valid when the reference and HTML capture have different dimensions. It also stores the selected state definition in every run. This prevents a surprisingly common failure mode: comparing two different elements, crops, or states and then optimizing against a meaningless score.

Each run contains:

```text
runs/<timestamp>-<state-id>/
  native.png
  html.png
  diff.png
  metrics.json
  vision.json
  run.json
  review.md
  source.json
```

The run is immutable. A new attempt creates a new folder, even when it is worse. Failed experiments are evidence about both the UI and the methodology.

## Scores

The aggregate score is useful for ordering work, but it is not the sole judge. The report keeps separate dimensions visible:

- Dimensions: exact capture geometry.
- Pixel similarity: perceptual pixel mismatch with anti-alias handling.
- SSIM: structural similarity.
- Edge similarity: alignment, borders, glyph shape, and icon geometry.
- Material field: low-frequency color and brightness behavior.
- Vision: concrete visible differences and state-to-state consistency.

Do not declare success because one average exceeds a threshold. A component is ready when every required state passes its minimum, the vision reviewer finds no material issue, and broader composition states have not regressed.

## Vision providers

Vision is enabled by default in the sample config because deterministic metrics routinely miss typography weight, incorrect glyph identity, subtle glass tint, edge refraction, and implausible hover behavior.

### Codex CLI

If the user is already logged into Codex, the harness can call `codex exec` with the three images and a strict JSON schema. It does not read or copy OAuth credentials.

```json
{
  "vision": {
    "enabled": true,
    "provider": "codex-cli",
    "command": "codex",
    "model": null
  }
}
```

### OpenAI API

Set `OPENAI_API_KEY` and explicitly choose a vision-capable model through `VISION_MODEL` or the config. The template intentionally does not hardcode a supposedly current model.

```json
{
  "vision": {
    "enabled": true,
    "provider": "openai",
    "apiKeyEnv": "OPENAI_API_KEY",
    "modelEnv": "VISION_MODEL"
  }
}
```

Use `--no-vision` only for pipeline smoke tests or while references are incomplete. It should not be used for a fidelity claim.

## Suggested working rhythm

```text
tokens and glyphs
  -> atomic element across states
  -> component across states
  -> local stack / parent layout
  -> full window
  -> cross-theme and cross-backdrop regression
```

After each run, review two things independently:

1. What should change in the web recreation?
2. What did this run reveal about the quality of the reference, crop, metric, prompt, or state map?

That second question is what turns the loop into autoresearch rather than repeated screenshot tweaking.

## Repository map

```text
AGENTS.md                       instructions for a coding agent
CONTEXT.md                      project-specific source-of-truth template
ui-research.config.json         executable state map and evaluator config
state-map.schema.json           editor/validation schema
web/                            replaceable demo web target
references/                     native reference PNGs and capture notes
native-source/                  source-code anchors or exported tokens/assets
scripts/                        capture, compare, vision, report, validation
docs/                           methodology and capture playbook
runs/                           generated experiment history and monitor
```

## Further reading

- [Methodology](docs/METHODOLOGY.md)
- [State capture playbook](docs/STATE_CAPTURE_PLAYBOOK.md)
- [Run and audit format](docs/RUN_ARTIFACTS.md)
- [Project context template](CONTEXT.md)
