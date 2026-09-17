# Export an identified asset revision

Export operates on an exact candidate. A release export is refused unless its native runs, stored batch acceptance, accepted verification, recomputed acceptance, source snapshot and config hashes agree. A large similarity score or a completed experiment is insufficient.

## Accepted export

```sh
node scripts/export.mjs --config ui-research.config.json --run RUN_ID --output artifacts/exports/revision-1
```

Run `node scripts/verify.mjs --config ui-research.config.json --batch BATCH_ID` after required human decisions are imported. Export requires the resulting accepted verification record.

The explicit run selects its candidate batch. The export includes that complete batch so missing required states or parent guardrails cannot be hidden by selecting only a passing card. All selected runs must share one candidate fingerprint and batch. Their immutable config defines the historical scope.

Accepted exports copy the captured `source-bundle`, not current workspace files. A newer local implementation may coexist without being substituted for the accepted code. Changed or missing captured files fail export. Existing output directories are never overwritten.

A batch with demo/context-only references, missing vision, rejected geometry, missing coverage, unresolved material contexts or any other required failed gate is not an accepted export. Human decision records remain separate from machine acceptance.

## Explicit smoke export

```sh
node scripts/export.mjs --config ui-research.config.json --draft --output artifacts/exports/demo-draft
```

With no run ID, a draft snapshots the current implementation roots. With a run ID, it copies that run's source snapshot. Both are visibly marked draft, have no validated native states and retain limitations. Draft is a useful way to test packaging before native evidence is ready; it never promotes browser-generated references.

## Bundle contents

- Editable runtime, styles, manifests and configured implementation files.
- Exact website and video consumer code captured with the candidate.
- Portable local server and a package manifest with the installed Playwright version.
- Run/config/source/reference/metrics/review records and captured visual evidence.
- `export-manifest.json` with per-file hashes, candidate fingerprint, batch, validated state/environment scope, fonts, material dependencies and limitations.

The default snapshot roots include `runtime`, `web`, `examples/website` and `examples/video`. If you customize `sourceRoots` or `research.implementationRoots`, include the consumers and runtime. An accepted source snapshot missing those files is refused. An adopter may configure `export.runtimeRoot` and `export.manifest`, but the consumer imports must already refer to that exact runtime.

The exported HTML and JavaScript work without a framework. From inside a bundle:

```sh
npm install
npm run serve
```

The server listens only on loopback. Open its printed website URL, or `/examples/video/index.html`. HTTP is required for browser modules; opening an HTML file directly does not provide a supported module-loading environment. No native app, website deployment, or external publishing occurs during export.

## Manifest-declared output

Version-2 asset manifests declare project-relative `files`, `surfaces` and optional `consumers`; see [ASSETS.md](ASSETS.md). Generic exports include those files, the manifest, evaluation evidence and the exact historical scope. They do not require example website/video directories, a packaged player, Node server or Playwright dependency. A surface may be a single module.

The version-1 notice-card manifest remains supported. Its helper server/player files are packaged only when present in that legacy source revision. Acceptance never depends on copying unrelated example files.

## Consumer verification

Review the exported modules in the intended website/video environment. Embedding can change fonts, scale, clipping, backdrop and stacking. A selected asset's acceptance cannot establish full-app completeness or certify arbitrary downstream uses.

The export tests include both legacy consumers and an independent generic surface, actual browser rendering and repeated/backward/random time samples. Synthetic acceptance fixtures in those tests are temporary gate tests, not native reference evidence.
