# Native UI Autoresearch

Turn a native iOS or macOS interface into editable HTML components, verify them against original native captures, and use the same components on a website or in a video.

This toolkit connects discovery, computer use, repeatable native journeys, visual evaluation, a bounded repair loop, and asset export. Native source explains the interface; native screenshots establish its rendered appearance. Every fidelity claim belongs to a specific implementation, native build, fixture, state set and rendering environment.

It grew out of a practical prerequisite for making a launch video: first, the app's interface needed to exist as individually controllable pieces in HTML. The video could then animate those pieces without changing their internal layout.

## The workflow

```text
native source + computer use
            ↓
surfaces, elements, states and replayable journeys
            ↓
original native captures + immutable evidence
            ↓
editable HTML/SVG components with explicit state and time
            ↓
visual, semantic, motion and coverage verification
            ↓
versioned website/video bundle
```

A coding agent can propose a scoped implementation change. The controller evaluates it against fixed evidence, retains an improvement or reverts it, and records the decision. Export requires a complete accepted batch; draft exports remain visibly unverified.

## Use it with an agent

Give Codex, Claude or another coding agent this repository and the native app/source location. Ask it to read [AGENTS.md](AGENTS.md) and follow the [agent workflow](docs/AGENT_WORKFLOW.md). [CLAUDE.md](CLAUDE.md) points to the same shared instructions; no separate policy needs to be kept in sync.

A ready-to-use starting prompt is in [AGENT_BOOTSTRAP.md](prompts/AGENT_BOOTSTRAP.md). The workflow explains source-assisted/binary-only discovery, actual computer-use tools, capture/replay, the optional coding-agent provider, exact-batch verification, website/video export and handoff between sessions. `init` copies this context into new reconstruction projects so it is available where the agent is working.

## Start with the browser demo

Requirements: Node.js 20+ and stable Chrome. The dependency lock pins the evaluated toolkit. macOS native capture additionally needs Xcode, Accessibility and Screen Recording access. iOS journeys use a dedicated simulator and XCTest.

```sh
npm ci
npm run doctor
npm run validate -- --strict
npm run experiment -- --all --no-vision --label first-smoke
npm run report
```

Open `runs/index.html`. The included browser references are marked `demo-seed`: high scores prove the comparison pipeline works, and **cannot establish native fidelity**. A successful experiment exit means capture/evaluation completed. `npm run verify -- --batch BATCH_ID` is the separate fidelity gate and exits nonzero unless the full batch is accepted.

The default browser is installed Chrome. To use Playwright's pinned Chromium, install it explicitly with `npx playwright install chromium`, then set `NATIVE_UI_BROWSER_CHANNEL=chromium`. Firefox/WebKit and separate video/web environments use [validation profiles](docs/PROFILES.md). Results record browser version, operating system, scale, fonts, locale, color space and fixture inputs; matching one environment does not validate another.

`npm run demo:references` explicitly regenerates browser-only seeds and archives previous revisions. It refuses to overwrite a native reference, even with `--force`. CI evaluates versioned references without regenerating them first.

## Try the real native examples

[The native examples](examples/native/README.md) contain a shared SwiftUI fixture, separate macOS/iOS targets, original native screenshots, captured accessibility observations and repeatable edit/save journeys. They include translucent material, text entry, a context menu and a details sheet. Capture evidence does not imply that every branch or the HTML recreation already passes.

```sh
npm run validate -- --config native-macos.config.json --strict
npm run experiment -- --config native-macos.config.json --all --no-vision --label native-mac
npm run validate -- --config native-ios.config.json --strict
npm run experiment -- --config native-ios.config.json --all --no-vision --label native-ios
```

To rebuild, explore and recapture the apps, follow [Native workflow](docs/NATIVE_WORKFLOW.md). The macOS adapter uses Accessibility and ScreenCaptureKit; iOS uses original device-resolution XCTest screenshots. The [computer-use operator](docs/NATIVE_COMPUTER_USE.md) connects a running agent's actual UI tools through an explicit request/response protocol. It does not pretend that a standalone Node process can access Codex's in-session tools.

## Bring your own app

```sh
npm run init -- --directory /absolute/path/to/my-ui-project
npm run doctor -- --config /absolute/path/to/my-ui-project/ui-research.config.json
```

Start in discovery mode with an empty state inventory. Fill in `CONTEXT.md`, declare native source roots, inspect the actual app, and preserve source-only or inaccessible branches as unknowns. Add fixture controls in an app-owned test build where source is available. In binary-only mode, document the reachable scope and limits instead.

Record semantic interaction routes, reset a disposable fixture, and replay those routes independently. Import original captures with their complete version-2 sidecars:

```sh
npm run reference:import -- \
  --config /absolute/path/to/my-ui-project/ui-research.config.json \
  --state component.rest.light.canvas-a \
  --image /absolute/path/to/original-native.png \
  --metadata /absolute/path/to/original-native.metadata.json \
  --native-commit COMMIT_SHA
```

Use [the metadata template](templates/reference-metadata.template.json) as a field guide; its placeholder hashes are deliberately not valid evidence. Relative paths resolve from the configuration directory. Import checks image hashes, state/fixture/environment identity, capture geometry, source provenance and attachments, then preserves immutable revisions.

Declare coverage over meaningful states and boundary fixtures rather than an unlimited Cartesian product. Surfaces, components, elements, transitions, tokens, assets and environments have separate denominators. Missing, blocked, optional and explicitly excluded items remain visible. See [Coverage](docs/COVERAGE.md) and [Onboarding](docs/ONBOARDING.md).

## Verify and improve

The evaluator measures pixel/structural/edge/material differences, transparency and composites, element position, text/icon identity, assertions, localized regions, parent/full context and paired temporal frames. The aggregate score orders work; required dimensions, parent guards, regressions, coverage and vision have independent gates.

```sh
npm run experiment -- --state STATE_ID --vision --label specific-hypothesis
npm run experiment -- --all --vision --label candidate
npm run verify -- --batch BATCH_ID
npm run coverage -- --batch BATCH_ID --strict
```

Choose the reviewer model explicitly through `vision.model` or `VISION_MODEL`; no unrecorded account default is used. Providers are `codex-cli`, `openai`, and a structured local `command`. The OpenAI provider reads `OPENAI_API_KEY` from the environment. Prompts, image hashes, model identity, structured verdicts, usage where available, deadlines, bounded retries and cache identity are retained. `--no-vision` is useful for smoke tests, but cannot satisfy a policy requiring vision.

For automatic implementation experiments:

```sh
npm run research -- --proposals /absolute/path/to/proposals.json
npm run research -- --session SESSION_ID --resume --proposals /absolute/path/to/proposals.json
```

An external coding-agent provider is an explicit opt-in. It returns a structured patch limited to implementation roots; the controller preserves references, evaluator and fixtures, runs the declared regression batch and keeps checkpoints. `--promote` applies an accepted candidate to the original project. See [Research](docs/RESEARCH.md).

## Use the components

```js
import { mountSurface } from './runtime/surface.js';

const surface = await mountSurface(container, {
  surface: 'notice-card', state: 'editing', fixture: 'launch-demo', theme: 'light'
});
await surface.ready();
surface.setState('saved');
surface.seek(0.35);
const saveButton = surface.element('save-button');
```

The runtime offers explicit props, states, semantic element handles, readiness, reset, snapshots and history-independent seeking. Native UI layout lives in the shared component. Website interactions and video choreography consume that same implementation.

```sh
npm run export -- --run RUN_ID_1,RUN_ID_2 --output exports/accepted-v1
npm run export -- --draft --output exports/draft-v1
```

A verified export checks the full historical batch and its immutable source/evaluation bundles. It includes editable code, a manifest, fixture/state presets, asset/font provenance, bounds/padding, validated environments and known limitations. The website embed and deterministic video/frame renderer are packaged together. See [Assets](docs/ASSETS.md), [Export](docs/EXPORT.md) and [Video](docs/VIDEO.md).

## Evidence and limits

“Accepted” means the declared native state set passes the configured gates on one candidate. It does not prove every theoretically possible state, distribution of proprietary fonts/assets, arbitrary Apple material behavior, or fidelity across untested operating systems and browsers. The sample manifest records material and motion approximations explicitly. Unknowns and rejected samples are useful outputs of the toolkit.

Historical runs preserve exact dirty source, input hashes, reference revisions, full context, native traces, metrics, reviewer results and separate human decisions. The gallery offers overlays, blink/wipe comparison, full-size inspection and missing-state visibility. Human approval records a review decision; it does not execute a patch, publish an export or release an app.

## Documentation

- [Implementation and validation record](docs/IMPLEMENTATION.md)
- [Methodology](docs/METHODOLOGY.md)
- [State capture playbook](docs/STATE_CAPTURE_PLAYBOOK.md)
- [Run artifacts and acceptance](docs/RUN_ARTIFACTS.md)
- [Native workflow](docs/NATIVE_WORKFLOW.md) and [computer use](docs/NATIVE_COMPUTER_USE.md)
- [Coverage](docs/COVERAGE.md), [Research](docs/RESEARCH.md), [Validation profiles](docs/PROFILES.md)
- [Project context template](CONTEXT.md)

Run `npm test` for contract, mutation, controller, native-protocol and actual browser-consumer tests. CI also compiles the native macOS helper/app; the manually dispatched native capture lane records a real iOS journey without rewriting tracked references.
