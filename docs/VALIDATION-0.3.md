# 0.3 validation record

Recorded on 2026-09-17. Native execution, reference validity, and HTML fidelity are separate results. The checks below cover the toolkit, actual native capture, and the full-screen HTML example.

## Native protocol and ingestion

`node --test tests/native-protocol.test.mjs tests/native-recording.test.mjs` passed **17/17 tests**. The focused checks cover:

- Identifier and role/label locators, nested ancestors, ambiguous matches, generic property assertions, and absence checks.
- Fresh coordinate grounding and explicit effect authorization.
- Actual external computer-use mailbox responses and missing-host timeouts.
- Full-image instability, declared-target stability with changing surroundings, target bounds changing during capture, and preservation of original full pixels.
- Immutable replay records, same-device session locking and failure cleanup.
- Recording a non-sample state into a project whose path contains spaces, deriving the point-to-pixel crop, preserving full context, and validating the imported native reference.
- Missing capture facts producing a `needs-context` intake record without changing the project config; image tampering, browser provenance and out-of-scope recording rejected.
- XCTest attachment ingestion using arbitrary adopter step names rather than the sample's three state names.

Tests use synthetic protocol fixtures where a physical native app is unnecessary. Those fixtures are not distributed as native fidelity references. Real native execution was also performed below.

## Builds and native execution

| Check | Observed result |
| --- | --- |
| Standalone macOS AX/ScreenCaptureKit helper | Swift compilation succeeded against macOS 14 deployment target. Accessibility and Screen Recording preflight were granted. |
| `NativeFixtureMac` | Xcode build succeeded. Actual AX replay completed rest, editing and saved with original window screenshots. |
| `NativeFixtureIOS` UI-test target | `build-for-testing` succeeded. Actual XCTest replay on the dedicated fixture simulator completed rest, editing and saved. |
| Generic native assertions | Both real sample journeys used role/label/identifier and enabled-value assertions; the saved state used a generic role/label absence assertion. |
| XCTest target-scoped stability | A separate still replay stabilized the `edit-notice` locator with two matching samples and stable bounds while retaining the full device screenshot. |
| Generic recording | The three real iOS sample capture manifests were imported through `recordNativeState`, without the specialized sample importer. All returned `recorded` with no missing required fields. |
| Full iOS Settings screen | A fresh dedicated simulator produced one original native Settings screen, native accessibility observation and validated reference. Details follow. |

The sample build/replay outputs were local validation artifacts; they did not overwrite the earlier checked-in sample references. Physical-device execution was not tested. The replay checks establish driver operation, not HTML fidelity or exhaustive app coverage.

## One full-screen iOS example

The agreed example is **one light-mode Settings main screen**, including the status bar, account card, visible rows, floating search surface and partially obscured next row. Its state ID is `settings.main.light`; its scope is a still asset. No navigation, scrolling, transitions, editing behavior, other Settings pages or whole-app completeness are claimed.

The target was `com.apple.Preferences`, observed on a newly created, dedicated iPhone 17 Pro simulator. No account was signed in. The status bar was explicitly set to 9:41, full cellular/Wi-Fi indicators and a charged 100% battery. These fixture values are recorded in the retained journey. The screen was captured at **1206 × 2622 original pixels**, corresponding to **402 × 874 points at 3×**, with no crop or resizing.

| Capture fact | Recorded value |
| --- | --- |
| Capture timestamp | `2026-09-17T15:16:19Z` |
| Native platform | iOS 26.5, runtime build `23F77`, Simulator |
| Toolchain | Xcode 27.0, build `27A266a` |
| Locale and color space | `en-US`, sRGB |
| Accessibility settings | Reduce Motion, Reduce Transparency and Increase Contrast observed false |
| Native fixture | `clean-settings-root` |
| Original PNG SHA-256 | `a4ae597978d71db7d60330c791913ebef14e51c2d942122c6d4d74877ad0da0e` |
| Inspected Settings binary SHA-256 | `9916b2d3e58ff38ac805174a923576e00d5021141162a44926d6e0d8bc6fcae9` |
| Selected reference revision | `2026-09-17T15-17-59-338Z-045005a9` |

The inspected binary path was resolved for `com.apple.Preferences` on that simulator, its bundle identifier was checked, and its actual executable was hashed. The fixture UI-test target is recorded separately; its binary is **not** used as Settings' build identity. This is binary-only observation, with no claim to Apple's source or a source-to-build mapping.

XCTest retained a native hierarchical accessibility snapshot and the original full-screen screenshot. Three consecutive full-image hashes matched, with samples at approximately 61, 276 and 492 ms. There was no stabilization crop or fidelity mask. The readiness assertion identified the Settings application; the retained pixels and accessibility labels establish which visible screen was recorded.

The authoritative checked-in entry is [the native reference sidecar](../examples/ios-settings/references/settings.main.light.png.json), alongside [the comparison PNG](../examples/ios-settings/references/settings.main.light.png). The comparison PNG is encoded from the same unscaled pixels. Its `contextImage` attachment preserves the original exported PNG bytes and original hash. The sidecar points to project-relative copies of the original capture manifest, observation, journey and image in `references/.records/`. Original temporary attachment/result-bundle paths are labeled historical locations; the XCTest `.xcresult` bundle itself is not distributed. Earlier immutable revisions remain archived.

Generic recording and `inspectReference` both passed with no missing required capture fields. That means the input is eligible native evidence. It does not mean the HTML reconstruction has passed comparison.

## HTML reconstruction and comparison

The full Settings screen is implemented as editable HTML/CSS with separately attributed small native icon artworks. The original full-screen PNG is never used to render the asset. A [side-by-side preview](../examples/ios-settings/preview.html) compares the unchanged native pixels and live HTML.

Final batch: `2026-09-17T15-32-32-522Z-ad1651fc`. Candidate: `587b3a18a776d41f059b6b850ef00bafe4b0743b4a4c01756459c365f97980af`.

| Check | Result |
| --- | --- |
| Capture contract | Identical 1206 × 2622 dimensions, original full context, no masks |
| Geometry and semantic checks | Passed; 26 checks with no findings |
| Pixel metric | 99.877% at the configured pixel tolerance |
| Structural similarity | 99.195% |
| Composite metric | 92.746%, below the unchanged 98% gate |
| Independent visual review | `gpt-5.6-sol`: pass, minor rasterization findings, no methodology blockers |
| Actual browser preview | Full side-by-side screen inspected; Compare/HTML-only controls verified |
| Export | Explicit draft; exported screen reproduced the evaluated PNG exactly |
| Overall fidelity acceptance | **Rejected at the strict composite gate. No accepted-native claim.** |

The composite includes an edge measurement, which remains sensitive to fine native/browser rasterization differences. It is not a percentage of the app recreated. The lower translucent overlay and partly hidden Screen Time artwork remain approximations of this fixed frame. General Liquid Glass behavior, other backdrops and interactions were not tested.

The [recorded result](../examples/ios-settings/validation/result.json), [metrics](../examples/ios-settings/validation/metrics.json), [visual review](../examples/ios-settings/validation/vision.json), [verification decision](../examples/ios-settings/validation/verification.json) and [HTML capture](../examples/ios-settings/validation/html.png) preserve this outcome. Re-run the example to generate a complete local report and evidence archive.

## Toolkit regression and portability checks

`npm test` passed **123/123** tests. All four strict configs passed: browser fixture (8 states), native Mac (3), native iOS (3), and this Settings screen (1).

Coverage includes selected/full-app scope, parent guards, current-status invalidation, correctness-first research decisions, native recording, immutable evidence, generic runtime/export, sampled visual transitions and paired native/browser behavior. The paired-behavior positive path uses a clearly synthetic native operator and a real browser; its accepted export was re-verified after the original replay folder was removed. It demonstrates proof plumbing, not a newly captured real-app interaction.

Project-relative original manifest/image/journey attachments are included in evaluation archives. Historical machine paths are retained only as provenance, not followed as portable dependencies. Generated status re-evaluates current evidence and exact-candidate human decisions rather than copying old acceptance.
