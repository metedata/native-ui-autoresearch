# From native app to scoped HTML assets

The running agent explores and implements. The toolkit records evidence, compares the result and packages the declared assets. The included native fixture is a test case with known mismatches; see [the implementation record](IMPLEMENTATION.md).

## Agree the deliverable

Read existing project decisions before asking questions. Establish the purpose, exact surfaces/states, required motion or interaction, environments and omissions. A video can need only its pictured states. A website can need a static frame, selected interactive flow or all reachable state classes. The medium does not decide the scope. See [SCOPE.md](SCOPE.md).

Use a compact confirmed scope in the project config. A new project starts with a draft scope and zero invented capture states. Capture/comparison waits for confirmed intent. Source inspection may proceed while the user answers.

## Locate the toolkit

In a separate project, `toolkit.json` records the installed checkout, version and commit. `AGENTS.md` is the entry point; `CONTEXT.md` stores human decisions. `STATUS.md` is generated from current evidence. Read detailed toolkit docs on demand; do not copy or maintain a second instruction library.

```sh
NATIVE_UI_TOOLKIT='/absolute/path/to/native-ui-autoresearch'
NATIVE_UI_PROJECT='/absolute/path/to/reconstruction'
node "$NATIVE_UI_TOOLKIT/scripts/ui.mjs" discover \
  --directory "$NATIVE_UI_PROJECT" --name 'Example app' --platform macos \
  --source '/absolute/path/to/native/source' --scope '/absolute/path/to/scope.json'
```

Use `--platform ios` for iOS or `--binary-only` without source. Install dependencies with `npm ci` in the toolkit checkout and install the selected Playwright browser. A discovery project's default is bundled Chromium. `discover` does not launch the app or alter its permissions.

## Record one useful surface

Use the host's actual computer-use tools to inspect the chosen app. Observe accessibility and pixels, perform grounded actions, record the route and destination. Reuse native source for asset identity, tokens, layout and state semantics. Map only meaningful state classes; arbitrary text and continuous animation are not finite enumerations.

Capture original native pixels and context. Require only fixture controls affecting this scope. A stable still does not inherently need a network/clock/account injection bridge. Native replay and mailbox adapters are available when recapture or unattended work needs them; see [NATIVE_WORKFLOW.md](NATIVE_WORKFLOW.md). One operator owns a native session.

The native `capture` operation below ingests an actual native manifest, not a screenshot manufactured by the HTML implementation. Its small intent file identifies the requested state and HTML route. It generates the state entry and reference metadata from observed fields; missing facts produce a needs-context record.

```sh
node "$NATIVE_UI_TOOLKIT/scripts/ui.mjs" capture \
  --config "$NATIVE_UI_PROJECT/ui-research.config.json" \
  --manifest '/absolute/path/to/native-manifest.json' \
  --intent '/absolute/path/to/state-intent.json'
```

## Implement and compare

Use ordinary HTML/CSS/JS/SVG and reusable source assets. The starter exports `mount(container)` returning `ready()`, `render({state, props, time})` and `destroy()`. Keep meaningful DOM handles and deterministic backward/random time rendering. [ASSETS.md](ASSETS.md) explains both the small interface and legacy demo compatibility.

Edit in a worktree. Fix one concrete visible defect at a time. Compare selected states during iteration; inspect native/HTML/diff plus parent context. Use `--no-vision` for diagnostic runs. Final native acceptance still requires the configured vision review, geometry/content checks, relevant material/motion checks and scope coverage.

```sh
node "$NATIVE_UI_TOOLKIT/scripts/ui.mjs" compare \
  --config "$NATIVE_UI_PROJECT/ui-research.config.json" --state 'editor.rest'
node "$NATIVE_UI_TOOLKIT/scripts/ui.mjs" compare \
  --config "$NATIVE_UI_PROJECT/ui-research.config.json" --final
```

For an explicit validation profile, repeat `--profile NAME` across discover/status, compare and export. A final comparison always evaluates the full agreed scope. A complete process, a high score and a kept controller patch are distinct from acceptance. The [controller](RESEARCH.md) remains optional.

## Export and continue

```sh
node "$NATIVE_UI_TOOLKIT/scripts/ui.mjs" export \
  --config "$NATIVE_UI_PROJECT/ui-research.config.json" \
  --run 'RUN_ID' --output '/absolute/path/to/new-export'
```

Export the exact verified revision using its manifest-declared files and optional consumers. `--draft` explicitly produces an unverified export. Review the exported asset in its intended website/video context; approved asset states do not certify arbitrary embedding conditions.

The front-door commands update STATUS.md/JSON with the scope, batch, candidate, freshness, acceptance and next action. Keep user decisions and unexplained findings in CONTEXT.md. Resume from those records with fresh observations. Expand scope only as the user's intent requires; keep deferred discoveries visible.
