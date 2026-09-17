# Native discovery, replay and capture

The native stage runs against an explicitly selected app. It combines native source, semantic observations and screenshots, preserving what each source can actually establish. A capture is evidence; it is not a fidelity acceptance decision.

## Quick start: a real native app

The public sample is an offline SwiftUI app with macOS and iOS targets. It does not use accounts, network requests, stored documents, permissions or production data.

```sh
cd examples/native
xcodegen generate --spec project.yml
xcodebuild build -project NativeFixtures.xcodeproj -scheme NativeFixtureMac -configuration Debug -derivedDataPath "$(pwd)/DerivedData" CODE_SIGNING_ALLOWED=NO
open DerivedData/Build/Products/Debug/NativeFixtureMac.app
cd ../..
node scripts/native.mjs build-helper
node scripts/native.mjs preflight --operator examples/native/operator.macos.json
node scripts/native.mjs discover --source examples/native/Shared --output /tmp/native-source-inventory.json
node scripts/native.mjs replay --operator examples/native/operator.macos.json --journey examples/native/journeys/macos-edit-save.json --output examples/native/captures/mac-run-001
```

Use a new output directory for every run. Existing evidence is never overwritten by replay. macOS Accessibility and Screen Recording permission must already be granted to the invoking tool. Preflight reports missing grants; the helper neither prompts nor resets permission settings. After building, open the actual built sample before asking an agent to inspect it.

ScreenCaptureKit captures a selected native window at its native point-to-pixel scale in sRGB. The standard policy excludes the cursor, OS window shadow and child windows. Shadows **inside** the app surface remain in the full image. Capture popovers, menus, sheets and other windows as separate declared surfaces; a parent window capture does not imply coverage of its children. A window title/ID selector must resolve to one window, including when macOS shows its screen-sharing control.

The source inventory records token expressions, accessibility IDs, component/surface declarations, symbol identities and original asset hashes. These are **inferred** until reconciled with runtime observations. It intentionally does not equate a Swift syntax match with a reachable UI state or use AX as a complete scene graph.

## iOS and iPadOS

Create a dedicated simulator using an available device type/runtime; do not target the ambiguous `booted` alias. Keep the printed UDID for all later commands.

```sh
xcrun simctl list devices available
xcrun simctl list devicetypes
xcrun simctl list runtimes
xcrun simctl create "Native UI Fixture" <device-type-id> <runtime-id>
xcrun simctl boot <dedicated-udid>
node scripts/native.mjs ios-replay --project examples/native/NativeFixtures.xcodeproj --scheme NativeFixtureIOS --device <dedicated-udid> --journey examples/native/journeys/ios-edit-save.json --output examples/native/captures/ios-run-001
```

`ios-replay` builds the UI-test target, writes the journey into a derived `.xctestrun` environment, runs XCTest, and exports screenshots and observations from the `.xcresult`. Each action uses a semantic identifier or role/label. Supported interactions are tap, text entry, long press and directional swipe. Unknown gestures fail. Original device screenshots come from `XCUIScreen.main.screenshot()`, not a scaled Simulator window. XCTest performs semantic readiness assertions followed by bounded stability checks (full-screen by default; an explicit target is described below). This establishes a stable still, not arbitrary control of OS animation phase. The runner writes a generic manifest for every captured step at `OUTPUT/states/STEP/native-manifest.json`; `OUTPUT/native-manifest.json` indexes those files.

For another app, add `native/ios/NativeJourneyDriver.swift` to its UI-test target and call `replay` with the selected journey. The driver launches only the configured bundle ID. Physical iOS devices can use the same driver through a signed XCTest target and a device destination; the bundled Node runner currently automates **simulator** destinations. Device signing and device test execution have not been validated by this repository's simulator test.

A reusable UI-test runner can also inspect an app already installed on the dedicated simulator. Set `environment.bundleId` to that app, and use binary-only scope when its source is unavailable. The Node runner resolves that bundle's installed executable and records its actual hash separately from the built fixture target. It never uses the fixture binary as the inspected app's build identity. The [one-screen Settings example](VALIDATION-0.3.md#one-full-screen-ios-example) exercises this route without claiming other Settings states or behaviors.

The standalone `simulator-capture` adapter captures native pixels and can install/relaunch an explicitly configured disposable app. It truthfully reports that `simctl` does not expose semantic observation, tapping, hovering or native readiness. Use XCTest or a host computer-use adapter for those operations.

## Fixtures and source-assisted control

`NoticeFixtureApp.swift` owns the fixture protocol:

| Argument | Meaning |
| --- | --- |
| `--fixture launch-demo` | Known offline content fixture |
| `--state rest\|hover\|editing\|error\|saved` | Initial native branch |
| `--theme light\|dark` | App appearance; does not change system settings |
| `--backdrop canvas-a\|canvas-b\|canvas-c\|heldout` | Gradient, dark, contrast pattern, or withheld material background |
| `--time 0` | Recorded explicit fixture time |
| `--seed 42` | Recorded deterministic seed |

The sample has no random or wall-clock content. Its time argument is a fixture input, **not** an implementation of arbitrary seeking through Apple system animations. Adopters must implement a time-driven rendering path to claim phase-controlled native motion. A press, hover, keyboard animation or operating-system sheet animation is not frozen just because an argument was supplied.

Clicking the title enters editing; Save enters saved; Retry from error enters saved; Dismiss hides the card. The context menu exposes editing, an error fixture and a details sheet. The text field and details sheet add real native surfaces/interactions to explore. The card clamps to the device width minus 48 points on smaller iPhones; dimensions and line breaks are therefore platform-specific.

Source-assisted journeys may reset only when `environment.disposable` is true. Binary-only journeys preserve their reachable scope and unknowns. Sending, purchases, deletion, permission changes and external effects require explicit effect authorization; a visual match does not authorize any of them.

## Evidence and reproducibility

Replay saves the exact journey, before/after semantic observations, every action outcome, original full captures, image hashes, native platform/build metadata when supplied, and stabilization samples. Native foreground access is serialized by a platform/session lock. Failures leave their traces and release the lock. A stale lock after a killed process is an explicit operator-recovery step; it is not silently taken over.

The still-capture loop requires multiple stable samples in a bounded interval. By default it checks the full capture. An explicit `stabilization.target` may select a semantic locator or capture-local logical bounds; readiness then checks that region and stable target bounds while retaining the untouched full screenshots. This does not mask differences during fidelity comparison. An adapter's decoded-pixel hash can avoid PNG metadata noise; without one, a byte hash is deliberately conservative. Do not resize, align, mask or recapture a different native target merely to improve a score.

`native-manifest.json` is capture provenance, distinct from the validated version-2 reference sidecar. Use `node scripts/ui.mjs capture --config PROJECT_CONFIG --manifest NATIVE_MANIFEST --intent STATE_INTENT` to generate the reference sidecar/state record from the actual capture. The intent names `id`, HTML `url`/`selector`, surface/family and any source-observed theme/backdrop/fixture facts missing in the capture. Optional `target:{locator}` or `target:{bounds}` chooses a crop and `padding` preserves effects. A `needs-context` intake record lists missing facts and retains originals without declaring a reference. Conflicting identity or hashes fail. A derived component crop must keep its origin and safe padding. AX bounds describe accessibility elements; they can exclude decoration or represent merged children and should never silently replace measured painted bounds.

For a complete screen, omit `target` and padding. For example, an intent file can contain:

```json
{
  "id": "settings.main.light",
  "family": "settings",
  "level": "screen",
  "url": "?state=settings.main.light",
  "selector": "[data-capture-id=settings-screen]",
  "readySelector": "body[data-ready=true]"
}
```

```sh
node scripts/ui.mjs capture --config /path/to/project/ui-research.config.json --manifest /path/to/native-output/states/main/native-manifest.json --intent /path/to/state-intent.json
```

The manifest's observed state ID must agree with the intent. Recording derives the viewport, scale, capture coordinates, fixture identity and reference sidecar from the native evidence; it preserves explicit unknowns. A native locator crop additionally requires the corresponding HTML selector. If context facts are missing, the command exits with a `needs-context` record and leaves the configuration unchanged. Use `--image` only to locate the original screenshot when its recorded location moved, and `--force` only to create a new immutable replacement revision. Existing revisions are retained.

Recording saves portable copies of the original manifest, accessibility observation, journey when available, and untouched original PNG under the project's `references/.records/`. Current reference metadata uses project-relative pointers. Absolute locations in the retained original manifest are historical capture locations, not dependencies that an adopter must recreate. The runtime/OS and inspected binary identity remain inspectable through that retained manifest. An unsupported color space or missing build identity stays explicit rather than being assigned a convenient value. The specialized `import-example.mjs` remains only for the old fixture sample.

## Compatibility and claims

| Adapter | Observe | Act | Native pixels | Reset | Limitations |
| --- | --- | --- | --- | --- | --- |
| macOS AX + ScreenCaptureKit | Target windows, opt-in app menus | AX press/value, semantic hover, bounded keys/scroll | Selected window, original scale | Explicit disposable app | macOS 14+, permissions; no multitouch; global Apple menu excluded |
| XCTest iOS driver | Device element snapshot | Tap, text, long press, swipe | Original device screen | Fixture launch args | Batch session; app must implement fixtures; OS animations not frozen |
| `simctl` capture | Unsupported | Unsupported | Original simulator screen | Explicit disposable app | No semantic readiness or input API |
| Computer-use mailbox | Host-declared | Host-declared | Only if host actually provides it | Host-declared | Requires a running agent/operator host; cannot impersonate Codex from Node |
| Command adapter | Adapter-declared | Adapter-declared | Adapter-declared | Adapter-declared | Explicit JSON protocol; unknown capabilities fail |

Useful primary references: [ScreenCaptureKit filter geometry](https://developer.apple.com/documentation/screencapturekit/sccontentfilter), [single-frame capture](https://developer.apple.com/documentation/screencapturekit/scscreenshotmanager), [capture configuration](https://developer.apple.com/documentation/screencapturekit/scstreamconfiguration), [XCTest application launch](https://developer.apple.com/documentation/xcuiautomation/xcuiapplication), [native screenshots](https://developer.apple.com/documentation/xcuiautomation/xcuiscreenshot), [SwiftUI accessibility grouping](https://developer.apple.com/documentation/swiftui/view/accessibilityelement(children:)). Current ScreenCaptureKit APIs were cross-checked with Apple's headers and Context7 before implementation.

## Generic native assertions

Journeys use semantic `present`/`absent` locators and `assertions:[{locator,property,equals}]`. Property names are `value`, `label`, `enabled`, `hittable` and `selected`; an unavailable property fails instead of being assumed false. Values compare exactly, including their type. Ancestor locators disambiguate repeated controls and can themselves contain an ancestor. The same locator rules apply to actions, presence, absence and property assertions. XCTest no longer treats `expected.state` as a notice-card-specific shortcut; use a real locator/property assertion. Existing fixture journeys use that generic path.
