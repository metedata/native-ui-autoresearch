# Set up a native reconstruction project

Install the toolkit’s locked dependencies first, then create a project outside its checkout:

```sh
npm ci
npx playwright install chromium
node scripts/init.mjs --directory /path/to/reconstruction --name "My app" --platform macos --source /path/to/native/source --app /path/to/MyApp.app
node scripts/doctor.mjs --config /path/to/reconstruction/ui-research.config.json
```

For an iOS app, use `--platform ios` and its source directory. For an app without source access, use `--binary-only` and document the observed native scope. `init` never overwrites an existing project file and does not build or launch the app. It creates a configuration, editable HTML starter, fixture contract, setup guide, `CONTEXT.md` with supplied paths, `AGENTS.md`/`CLAUDE.md` entry points, copied agent workflow/prompts under `agent-context/`, and source inventory when source is supplied. `agent-context/TOOLKIT.md` records the executing toolkit path and version; update it when moving machines. Existing agent instruction files are never overwritten. It starts with zero capture states in `mode:"discovery"`; native state combinations are not invented to make setup look complete.

The doctor checks Node, Playwright/browser availability, web target/source/app paths, native tooling, reference availability and readable metadata. It writes or prints clear pending setup items. It does not launch the native app, take screenshots, install packages, change permissions, or treat the presence of a metadata file as native verification. Use `--json --output doctor.json` for a machine-readable report. `--strict` returns failure while setup items remain.

## First complete native-to-HTML comparison

1. Read `inventory.json`. Review the inferred surfaces, component/element declarations, state variables, native tokens, symbol names and source assets. The source scanner records uncertainty and cannot establish exhaustive coverage.
2. Build and launch your native app using its normal project process. Select a capture operator and run its native preflight. Use original native pixels: a screenshot of a scaled Simulator window is not an iOS reference.
3. Explore one difficult surface and record a resettable journey. Observe both appearance and accessibility. Add the app-owned fixture bridge so the same content, service responses, clock, seed, account state, scroll and animation phase can be restored.
4. Add the observed state to `config.states`, preserve the full native context and crop, and import the reference with its source/build/fixture/environment provenance. Follow the native capture guide for the adapter’s concrete commands.
5. Reconstruct it as editable HTML/CSS/SVG using native source tokens and original assets. Give meaningful elements stable semantic handles. Keep real native references separate from browser smoke seeds.
6. Run `experiment --all`, then `verify --batch BATCH_ID`. Inspect native/HTML/diff images, parent context, deterministic dimensions, vision findings and coverage gaps. A completed process is not accepted fidelity.
7. Check related states and contexts, including keyboard/focus and native material backgrounds. Validate the accepted bundle inside both a website embed and a deterministic video consumer before claiming those output capabilities.

All relative project paths resolve from the configuration directory. The toolkit may live elsewhere. Source inventory supports multiple `native.sourceRoots`; each source/asset entry retains its origin, hash and distribution status.

## Fixtures are app behavior

`templates/fixtures/default.json` declares a protocol: fixed clock, seed, locale, text direction, demo account, service responses, content, scroll and animation time. The app must implement those controls. Setting environment variables or adding the JSON file alone does not freeze time, intercept networking or simulate permissions.

Use disposable fixture data and explicit substitutes for actions that send messages, buy items, change production data or affect real permissions. The native adapter should report unsupported actions rather than silently skip them. Accessibility reveals semantics but may merge or omit visual elements; capture screenshots and inspect source alongside it.

## Browser-only smoke demo

```sh
node scripts/init.mjs --directory /path/to/smoke-demo --demo
node scripts/experiment.mjs --config /path/to/smoke-demo/ui-research.config.json --all --no-vision
```

The demo uses `demo-seed` references and remains ineligible for native fidelity acceptance even if its pixels match exactly. It verifies that the browser comparison machinery runs. The real native examples and their capture/fixture recipes establish the native path separately.
