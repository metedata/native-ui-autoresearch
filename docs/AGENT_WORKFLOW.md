# Agent workflow: native app to reusable HTML

Use this guide when a person asks an agent to recreate a native interface. The deliverable is editable components with evidence for a declared scope: elements, states, surfaces, environments and transitions. Treat website/video assets as consumers of the same implementation.

This toolkit is an experiment harness. A running agent supplies native exploration and implementation judgment. The included fixtures are examples with known mismatches, not a finished conversion of an arbitrary app. Read the current validation record before repeating any example fidelity claim.

## 1. Recover context and select the task

Read the active project's `AGENTS.md`, `CONTEXT.md`, selected JSON config and any `HANDOFF.md` before asking intake questions. Keep known decisions, inferred facts and proposals separate. Only request missing app access, required scope or fixture details that cannot be recovered. Continue independent inspection while a necessary answer is pending.

| Situation | Start here |
| --- | --- |
| Learn the harness | The eight-state browser demo; its evidence is always `demo-seed` |
| Recreate another app | A separate initialized project with source-assisted or binary-only scope |
| Continue reconstruction | Exact config/profile, native revision, candidate and checkpoint in the handoff |
| Improve toolkit code | An isolated toolkit worktree; relevant tests and demo/native contract checks |
| Consume existing assets | An identified export and its manifest; website/video consumers |

Distinguish the **toolkit checkout** containing scripts/dependencies from the **reconstruction project** containing config, references and HTML. They can be different directories. In an initialized project, `agent-context/TOOLKIT.md` records the toolkit location and version; update that locator after moving machines. Copied agent context is a snapshot: compare its version with the executing toolkit when resuming after an upgrade.

Use resolved absolute paths in commands. The following variables are placeholders to fill from observed project locations, not commands to run with the literal sample paths:

```sh
NATIVE_UI_TOOLKIT='/absolute/path/to/native-ui-autoresearch'
NATIVE_UI_PROJECT='/absolute/path/to/reconstruction'
node "$NATIVE_UI_TOOLKIT/scripts/doctor.mjs" --config "$NATIVE_UI_PROJECT/ui-research.config.json"
node "$NATIVE_UI_TOOLKIT/scripts/validate.mjs" --config "$NATIVE_UI_PROJECT/ui-research.config.json"
```

Install dependencies with `npm ci` in the toolkit checkout if needed. Do not assume an initialized reconstruction has its own `package.json`. The browser demo uses installed Chrome by default; a new discovery project uses bundled Chromium unless configured otherwise. Install the selected browser explicitly. Use `NATIVE_UI_BROWSER_CHANNEL=chromium` with bundled Chromium; `PLAYWRIGHT_CHANNEL=bundled` selects it in the consumer test suite.

For a new project, run from the toolkit checkout:

```sh
npm run init -- --directory /absolute/path/to/reconstruction \
  --name 'Example app' --platform macos \
  --source /absolute/path/to/native/source --app /absolute/path/to/Example.app
```

Use `--platform ios` for iOS and `--binary-only` when source is unavailable; omit the source argument in that case. Initialization does not build, launch or inspect the app. Discovery starts with zero invented screenshot states.

## 2. Establish native scope before polishing pixels

Read native source for component ownership, state semantics, layout constants, icons and original assets. Generate a source inventory:

```sh
node "$NATIVE_UI_TOOLKIT/scripts/inventory.mjs" \
  --config "$NATIVE_UI_PROJECT/ui-research.config.json" \
  --source /absolute/path/to/native/source
```

Source matches are inferred obligations, not proof of reachable screens. Explore the selected app with actual computer-use tools. Include menus, sheets, panels, popovers, focus/hover, scroll and relevant loading/error/empty states. For iOS, account for navigation, keyboard/safe-area changes and any required system-hosted surfaces. Use boundary fixtures for long content, many items, themes, accessibility and backgrounds. Do not blindly multiply every dimension.

Record the graph described in [COVERAGE.md](COVERAGE.md): surfaces/components/elements, state-to-journey mappings, dependencies, transitions, contexts, tokens and assets. Keep source-only, blocked and unknown items visible. An exclusion records a real scope decision with reason and approver; do not invent an approval to make the denominator smaller. No new discoveries within a time budget is not exhaustive coverage.

Map the complete surface structure first. Then calibrate tokens, atoms, components and parent composition. This preserves layout relationships while allowing focused visual experiments.

## 3. Operate the real native app

Use the host agent's actual available computer-use tools. Discover their capabilities and follow their own operating instructions. Never copy a guessed `cua`, Playwright or simulator API into a standalone script and claim it ran.

1. Resolve the exact app/bundle/window or dedicated simulator.
2. Obtain fresh accessibility state and screenshots. Prefer semantic identifiers, then disambiguated role/label targets.
3. Perform one grounded action, observe the result, and record it. Accessibility may merge or omit painted elements; combine it with source and screenshots.
4. Preserve a resettable route, assert the destination, then replay independently from the controlled fixture.
5. Capture original native pixels. A screenshot of a scaled Simulator window is not an original device reference.

Use `native.mjs preflight --operator operator.json` before relying on an adapter. macOS AX/ScreenCaptureKit and iOS XCTest provide repeatable specialized operations. See [NATIVE_WORKFLOW.md](NATIVE_WORKFLOW.md) for the tested build/replay commands.

The computer-use mailbox in [NATIVE_COMPUTER_USE.md](NATIVE_COMPUTER_USE.md) lets the toolkit and host agent cooperate. Start replay without blocking the host's ability to service requests. Read pending request IDs, call the real UI tools, and atomically write matching responses. Report unsupported capabilities explicitly. Do not start a mailbox journey and then wait for completion without servicing it. Never answer with fabricated observations or actions.

Native access is serialized. Parallel agents may inspect source, write disjoint components or inspect completed images; only one operator controls a given native session. The built-in replay sessions acquire native locks; standalone observe/capture/reset calls do not. Coordinate foreground ownership for every standalone or host UI operation as well.

Use app-owned disposable fixtures for reset or state injection. App build/launch arguments do not magically implement frozen time, seeded data, simulated networking or controlled system animations. Respect the user's existing authorization and the host's action boundaries for external effects; use fixture substitutes for sending, purchases, deletion or permission changes when those actions are outside scope.

## 4. Establish reference identity

Store original full context and padded element crops with their native build/source, fixture, OS/device, scale, theme, backdrop, accessibility, logical/pixel bounds, color space, cursor, readiness and phase. Add the observed state and its capture contract to `config.states` first; initialization creates an empty list and import refuses unknown state IDs. Import with version-2 metadata:

```sh
node "$NATIVE_UI_TOOLKIT/scripts/import-reference.mjs" \
  --config "$NATIVE_UI_PROJECT/ui-research.config.json" \
  --state component.rest.light.canvas-a \
  --image /absolute/path/to/original-native.png \
  --metadata /absolute/path/to/original-native.metadata.json
node "$NATIVE_UI_TOOLKIT/scripts/validate.mjs" \
  --config "$NATIVE_UI_PROJECT/ui-research.config.json" --strict
node "$NATIVE_UI_TOOLKIT/scripts/audit.mjs" \
  --config "$NATIVE_UI_PROJECT/ui-research.config.json"
```

A capture manifest and a reference sidecar are different contracts. Do not relabel a capture result as a valid sidecar or make up missing metadata. Native capture success establishes pixels, not HTML fidelity. Invalid contracts are prerequisites to fix before editing CSS. Native reference changes create new immutable revisions and a new research baseline.

## 5. Reconstruct with one explicit hypothesis

Use editable HTML/CSS/JS and SVG where appropriate, original owned assets, shared tokens and reusable components. Record media, font requirements and approximations in the component manifest. A screenshot behind a matching rectangle is not editable UI.

Make state, content and time explicit. Support `ready`, `setState`, `setProps`, `seek`, `reset`, semantic element handles and repeatable backward/random seeks. Keep film choreography outside native component layout. See [ASSETS.md](ASSETS.md) and [VIDEO.md](VIDEO.md).

Use the experiment template in `prompts/NEW_EXPERIMENT.md`. Name the visible delta, the owning file/component, the scoped change and the expected signal. Freeze the candidate before concurrent browser comparisons; editing shared inputs during capture invalidates the batch.

```sh
node "$NATIVE_UI_TOOLKIT/scripts/experiment.mjs" \
  --config "$NATIVE_UI_PROJECT/ui-research.config.json" \
  --state component.rest.light.canvas-a --vision --label title-baseline
node "$NATIVE_UI_TOOLKIT/scripts/experiment.mjs" \
  --config "$NATIVE_UI_PROJECT/ui-research.config.json" \
  --all --vision --label complete-candidate
```

Set an available vision model explicitly through `VISION_MODEL` or config. Use the host's configured model inventory instead of assuming the author's model name is supported elsewhere. A failed provider is recorded as an error; it must not become a visual pass. `--no-vision` only supplies smoke/diagnostic evidence when vision is required.

For controller-managed edits, use [RESEARCH.md](RESEARCH.md). Prepared proposals need no external coding provider:

```sh
node "$NATIVE_UI_TOOLKIT/scripts/research.mjs" \
  --config "$NATIVE_UI_PROJECT/ui-research.config.json" \
  --proposals /absolute/path/to/proposals.json --vision
```

The optional Codex proposal adapter is `scripts/automation/codex-provider.mjs`. Configure `research.provider.command` as the Node executable and `research.provider.args` with the adapter's absolute path. `--provider` opts in; `NATIVE_UI_CODEX_MODEL` selects its model. Visual review and code proposal generation are separate roles. The proposal adapter reads evidence and returns structured changes; the controller applies and evaluates them. Other agent CLIs can implement the same request/response contract.

The controller supports isolated project-local HTML. Export/build an existing web framework locally before using it; a shared HTTP development server is not an isolated candidate. Standalone capture can inspect served URLs.

## 6. Inspect the evidence and decide

Read native/HTML/diff images at the intended viewing scale and in parent/full context. Inspect geometry, text/icon assertions, material/shadow regions, alpha, temporal pairs and structured vision findings. Resolve a discrepancy between metrics and vision from evidence; do not automatically follow either a high average or a model's proposed pixel adjustment.

| Result | Meaning and next action |
| --- | --- |
| Invalid reference/contract | Fix identity, capture or evidence; do not optimize a meaningless score |
| Execution error | Repair tooling/readiness/provider failure, preserving the failed run |
| Rejected | A required fidelity/behavior/context gate failed; propose a scoped repair |
| Unverified | Required evidence, review or coverage is missing; retain it as unfinished |
| Accepted | Only the declared state set and environment passed for this exact candidate |
| Controller kept a candidate | Useful starting point for another iteration; not acceptance or publication |

Run the full batch gate, never a collection of historical best screenshots:

```sh
node "$NATIVE_UI_TOOLKIT/scripts/verify.mjs" \
  --config "$NATIVE_UI_PROJECT/ui-research.config.json" --batch BATCH_ID
node "$NATIVE_UI_TOOLKIT/scripts/coverage.mjs" \
  --config "$NATIVE_UI_PROJECT/ui-research.config.json" --batch BATCH_ID --strict
node "$NATIVE_UI_TOOLKIT/scripts/report.mjs" \
  --config "$NATIVE_UI_PROJECT/ui-research.config.json"
```

When a profile is selected, append the same `--profile NAME` to every profile-aware command above or below: doctor, validate, experiment, research, verify, coverage, report and export. Profile outputs are isolated; an unprofiled report or coverage check inspects a different result folder. `experiment` completion and a zero exit code do not themselves mean accepted fidelity; use `--verify` or the dedicated verifier. See [RUN_ARTIFACTS.md](RUN_ARTIFACTS.md).

Do not change references, thresholds, masks, fixture identity, scope or evaluator policy during an implementation experiment to improve its score. A legitimate policy/reference correction is a separately documented experiment with a new baseline. Preserve prior runs. A human decision belongs to an exact run/candidate; never manufacture an approval.

## 7. Export, review and hand off

```sh
node "$NATIVE_UI_TOOLKIT/scripts/export.mjs" \
  --config "$NATIVE_UI_PROJECT/ui-research.config.json" \
  --run RUN_ID --output /absolute/path/to/new-export
```

Verify the exact batch first. Accepted export expands a selected run to its complete candidate batch. A draft keeps the selected run set, requires `--draft` and retains its unverified label. Use the exported website/video consumers and frame renderer, not a separate hand-drawn demo. Review fonts, scaling, clipping, stacking, backdrop behavior, interactive state changes and forward/backward/random time samples in the actual consumer.

Before stopping or changing agents, fill `HANDOFF.md` from `prompts/HANDOFF_TEMPLATE.md`. Preserve exact paths/config/profile, branch/commit, native revisions, batch/run IDs, checkpoint, fixture reset route, changed files, unresolved findings and next bounded action. Treat the handoff as a pointer to evidence, not permission to trust stale state. Re-read current files and validate freshness when resuming.

Report what changed, what was actually tested, current acceptance, missing coverage and the usable artifact. Publication, research promotion, human review and fidelity acceptance are separate actions. Follow the user's authorization for each; do not introduce another approval request where that action is already authorized.
