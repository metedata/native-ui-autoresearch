# Native UI Autoresearch

Recreate the native iOS or macOS UI you need as editable HTML assets, compare it with original native captures, and use the same assets on a website or in a video.

This grew out of a prerequisite for making a launch video: the app's interface first needed to exist as controllable pieces in HTML. The video could then animate those pieces while preserving their internal layout.

## Start with scope

Agree what needs recreating before mapping the whole app. A video may show three exact states. A website may need a static frame, a selected interactive flow, or every meaningful state within a declared app/platform boundary. The medium does not decide the scope.

Record purpose, selected surfaces/states or full-app boundaries, required stills/transitions/interaction, environments and deliberate omissions. Existing user decisions carry forward. See [scope examples](docs/SCOPE.md).

```text
agree scope → discover → capture → compare → export
```

A running agent supplies computer use and implementation judgment. The toolkit records native evidence, generates reference metadata, compares editable HTML and exports its verified scope. Complete one useful surface end to end, then expand. Outside-scope discoveries remain visible.

## Use it with an agent

Give Codex, Claude or another coding agent this repository and the native app/source location. Start with [AGENTS.md](AGENTS.md), the [short workflow](docs/AGENT_WORKFLOW.md), or this [starting prompt](prompts/AGENT_BOOTSTRAP.md). [CLAUDE.md](CLAUDE.md) routes to the same instructions.

New projects contain a short agent entry point, human decisions in `CONTEXT.md`, and generated evidence/status in `STATUS.md`. `toolkit.json` records the toolkit path/version/revision. Detailed docs are read on demand.

## Bring your own app

Requirements: Node.js 20+, the locked dependencies, and the selected Playwright browser. Native Mac/iOS capture needs a macOS host with the applicable Xcode and UI permissions.

```sh
npm ci
npx playwright install chromium
npm run ui -- discover --directory /absolute/path/to/my-ui \
  --name 'My app' --platform macos --source /absolute/path/to/native/source
```

The new project starts with a draft scope and zero invented states. Apply the user's confirmed [scope JSON](docs/SCOPE.md) with `discover --scope FILE`. Use `--binary-only` without source. Discovery does not launch the app or change permissions.

Use actual computer-use tools to explore the chosen surface. A native adapter records original-resolution screenshots and accessibility observations. Then the small intent file describes the requested state and HTML route:

```sh
npm run ui -- capture --config /absolute/path/to/my-ui/ui-research.config.json \
  --manifest /absolute/path/to/native-manifest.json --intent /absolute/path/to/state-intent.json
npm run ui -- compare --config /absolute/path/to/my-ui/ui-research.config.json --state editor.rest
npm run ui -- compare --config /absolute/path/to/my-ui/ui-research.config.json --final
npm run ui -- export --config /absolute/path/to/my-ui/ui-research.config.json \
  --run RUN_ID --output /absolute/path/to/export
```

Capture generates state/reference records from observed facts. Missing facts remain explicit. Final comparison verifies the whole agreed scope and its required guards. Export uses that exact source revision; `--draft` explicitly produces an unverified bundle. Repeat `--profile NAME` across profile-aware commands.

## Editable output

Each app owns ordinary HTML/CSS/JS/SVG modules. The small interface makes state, content and time explicit:

```js
import { mount } from './assets/surface.js';
const surface = mount(container);
await surface.ready();
surface.render({ state: 'editing', props: { title: 'Design review' }, time: 0.35 });
// Later: surface.destroy();
```

The [asset manifest](docs/ASSETS.md) declares the modules, styles, dependencies and optional website/video consumers. Generic exports need no demo-specific paths or bundled player. Semantic element handles and deterministic time let the same implementation serve both media.

## Evidence and examples

The [iOS Settings example](examples/ios-settings/README.md) recreates one complete native screen as editable HTML. It includes the original simulator capture, a [side-by-side preview](examples/ios-settings/preview.html), portable agent context and recorded comparison results. Its visual review passed; the strict composite threshold remains unmet, so the asset is explicitly a draft. This is one selected state, not a full Settings clone.

The [real native fixtures](examples/native/README.md) include macOS AX/ScreenCaptureKit and iOS XCTest captures with observations and replay traces. Their HTML comparisons still have documented mismatches; they are not an accepted arbitrary-app conversion. [The original validation record](docs/IMPLEMENTATION.md) distinguishes demonstrated behavior from remaining work.

See the [0.3 validation record](docs/VALIDATION-0.3.md) for scoped workflow, generic capture, paired behavior and full-screen example evidence.

For a browser-only tooling smoke test:

```sh
npm run validate -- --strict
npm run ui -- compare --no-vision --label browser-smoke
```

The bundled demo uses installed Chrome. For bundled Chromium, set `NATIVE_UI_BROWSER_CHANNEL=chromium`. Its `demo-seed` references cannot establish native fidelity, even with matching pixels. View the generated `runs/index.html` gallery.

Acceptance requires trustworthy native evidence, matching environments, relevant visual/semantic/behavior checks, the declared scope and configured review. A blended score is diagnostic. Original pixels and failed runs stay available; scope/policy changes create a new comparison identity. Sampled visual motion is distinct from a tested interaction journey.

Use ordinary agent editing by default. The [bounded research controller](docs/RESEARCH.md) is an optional unattended workflow. It protects correctness first, then ranks improvements, while preserving fixed evidence and final scoped verification.

## Detailed contracts

- [Agent workflow](docs/AGENT_WORKFLOW.md), [scope](docs/SCOPE.md), [onboarding](docs/ONBOARDING.md)
- [Native capture](docs/NATIVE_WORKFLOW.md) and [computer use](docs/NATIVE_COMPUTER_USE.md)
- [Coverage](docs/COVERAGE.md), [evaluation](docs/RUN_ARTIFACTS.md), [profiles](docs/PROFILES.md)
- [Assets](docs/ASSETS.md), [export](docs/EXPORT.md), [video](docs/VIDEO.md)

Run `npm test` for contract, mutation, scope, native-protocol and actual browser-consumer tests. CI also compiles the native macOS helper/app; a manually dispatched lane records a real iOS journey without rewriting tracked references.
