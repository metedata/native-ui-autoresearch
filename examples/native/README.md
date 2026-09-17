# Real native fixtures

`NativeFixtures.xcodeproj` contains a macOS app, an iOS/iPadOS app and a real XCTest target. Both apps share `Shared/NoticeFixtureApp.swift`. `project.yml` regenerates the checked-in Xcode project with XcodeGen.

The app is disposable and offline. It owns the `notice-card` component's rest, hover, editing, error, saved and dismissed states; light/dark appearance; gradient, dark, patterned and withheld backdrops; context-menu actions; and a secondary details sheet. The editable message, Save/Retry and Dismiss are actual native controls.

Use the [native workflow](../../docs/NATIVE_WORKFLOW.md) for build/capture instructions and [computer-use protocol](../../docs/NATIVE_COMPUTER_USE.md) to connect an agent operator. All native commands work through `node scripts/native.mjs` from the repository root.

## Checked evidence

On September 17, 2026, with Xcode 27.0:

- The macOS app built and was visibly explored with computer use: rest → Edit → Save.
- The implemented macOS AX operator independently reset the fixture and replayed rest → Edit → Save. ScreenCaptureKit captured three identical frames per state at 1800 × 1400 pixels from a 900 × 700-point window, scale 2.
- The iOS app and XCTest target built. Both a direct XCTest run and the Node `ios-replay` orchestration passed rest → Edit → Save on a dedicated iPhone 17 Pro simulator running iOS 26.5. Screenshots are 1206 × 2622 native pixels, scale 3. A further real XCTest run passed bounded three-frame pixel stabilization in all three states.
- Six resulting references were imported through the version-2 evidence validator with native origin, executable and source hashes, state/fixture identity, point-to-pixel geometry and preserved full context. Both native configs pass schema validation and reference inspection.
- Ten portable Node tests cover semantic ambiguity, stale coordinate anchors, action boundaries, the real-host mailbox, source/runtime reconciliation, stabilization failure, immutable replay, journey validation and explicitly unsupported simulator input.

These facts establish native capture and interaction operation. They **do not certify HTML fidelity**, every supported fixture combination, physical-device behavior, OS animation timing, or every possible native surface. The per-platform configs deliberately run the real mismatches through the main evaluator.

`references/` contains native images, immutable revisions and full context. `evidence/` contains the replay journeys, traces and observed semantic trees. Native captures can contain system-owned pixels: the macOS full window includes its screen-sharing control, and iOS full-device captures include system safe areas/status UI. These are visible scope differences, not pixels to silently erase from evidence.

## Portable evidence and historical archives

Use the six current canonical references selected by `native-macos.config.json` and `native-ios.config.json` as the authoritative native captures for their declared states and environments. Validate their sidecars and attachments before use; native authority does not establish that an HTML recreation has passed fidelity review.

[The portability index](evidence/portability.json) documents 26 broken attachment paths in early archived sidecars, including the browser demo archives. Each entry identifies an existing tracked companion image and its measured SHA-256, which matches the original sidecar's recorded hash. The index also pins each original sidecar's hash. Original images and metadata remain unchanged. Some companions are alongside the archived sidecar; others are in the original revision that the archive references.

Those old sidecars are **not eligible as-is**. An agent may use the index to inspect a verified companion, but must not silently reinterpret a path during evaluation, promote an archive, or treat the index as an acceptance decision. A deliberate new reference import requires a valid new sidecar and the normal validation gates.

The index also classifies 80 absolute stabilization sample paths across 24 sidecars as **original capture locations**. These raw frame files are not distributed in this repository. Their recorded hashes are historical observations, not independently verified portable attachments. The current main reference images and full context are distributed separately and remain hash-validated. No missing native frame is reconstructed or invented.

## Reimport a new capture revision

After reproducing the native journeys with the documented commands:

```sh
node scripts/native/import-example.mjs macos examples/native/captures/mac-run-001
node scripts/native/import-example.mjs ios examples/native/captures/ios-run-001
node scripts/experiment.mjs --config native-macos.config.json --all --no-vision --label native-smoke
node scripts/experiment.mjs --config native-ios.config.json --all --no-vision --label native-smoke
```

The import command creates `native-macos.config.json` or `native-ios.config.json` in the repository root so the reference pipeline and browser runtime share one safe serving root. It requires the actual built sample executable to pin build identity. Use `--replace` only when deliberately advancing reference metadata; earlier images and sidecars are archived as immutable revisions. `--no-vision` is a smoke comparison, never a fidelity acceptance pass.

The macOS reference crop uses source-declared width, padding and minimum height with runtime AX label/content bounds because SwiftUI merges the card's accessibility container. This provenance is recorded in each sidecar. The full context remains available for geometry review. The iOS examples compare the complete device frame to keep all context and avoid cutting off a shadow on a narrow screen.
