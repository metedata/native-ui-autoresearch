# Version 0.2 implementation and validation record

Implemented against the original public template at `c247b1bd81e2203666c1431f195e49a575891907`. This is a toolkit implementation record, separate from certification of the included native-to-HTML sample. The sample's remaining mismatches stay visible in its generated report and manifest.

## Improvements delivered

| Area | Executable implementation | Evidence/check |
| --- | --- | --- |
| Trustworthy acceptance | Separate execution/fidelity statuses; per-dimension, parent/context, regression, coverage, vision and optional human gates | Negative score, wrong fixture, bad geometry, missing context, rejected reviewer, empty denominator and mixed-revision tests |
| Schema and import | Real JSON Schema validation, version-2 sidecars, explicit CLI flags, image/source/attachment hashes, immutable revisions, origin preservation | Malformed data, contradictions, traversal, stale inputs and browser-to-native laundering tests |
| Native computer use | Replaceable operator protocol; actual host mailbox; semantic locators; screenshot-bound coordinate fallback; action effects; recorded journeys | Native protocol tests; actual Mac exploration and edit/save replay |
| Native capture | macOS AX/ScreenCaptureKit helper; iOS XCTest driver and simulator runner; original resolution; stable frames; explicit platform capability failures | Built and ran real macOS/iOS fixtures; three captured states per platform with native traces |
| Coverage and source extraction | Source inventory, tokens/assets/symbols, eight node types, dependencies, parent guards, unknowns/exclusions and separate denominators | 72 inferred declarations from the public fixture remain visible; coverage mutation/graph tests |
| Deterministic browser capture | Isolated contexts in a reused browser, bounded readiness/stability, fixtures/time/seed, padded crops, full context, semantic assertions | Eight actual browser states; outer-shadow and shifted-element probes |
| Evaluation detail | Pixel/SSIM/edges/material fields, alpha and composites, tiny controls, regions/masks, position and text/icon assertions | Tiny-image, alpha, content, clipping and crop tests; repeated-capture calibration utility |
| Native motion evaluation | Hash-bound phase pairs; browser per-frame element bounds; sampled trajectories/velocity/acceleration and missing-evidence status | Wrong path/phase and absent native trajectory tests; system motion remains unverified without paired native evidence |
| Vision | Blind first pass; exact prompt/image/schema identity; explicit model; confidence/evidence findings; local JSON validation; deadlines/retries/cache | Strict schema/malformed review checks and actual provider integration record when run |
| Repair controller | Read-only coding-agent proposal adapter; isolated patch candidates; ranked mismatch queue; fixed targets; full regression; keep/revert; budgets/checkpoint/resume/cancel | Real browser repair retained without promotion; provider stub, tampering, interruptions and rollback tests |
| Reusable runtime | Editable HTML, semantic IDs/aliases, reusable tokens, slots/props, five states, explicit time, reset and extensible surface registry | Same implementation in website and video; exact backward/random-seek screenshot hashes |
| Revision export | Verified source/config/evaluation bundles, one accepted batch, historical coverage, separate human decisions, draft labeling | Exported bundle rendered; edited sources/evidence/statuses and incomplete acceptance refused |
| Review gallery | Entire inventory, evidence badges, compatible histories, overlay/wipe/blink/zoom/context, findings and human records | Actual browser review confirms 100% browser-demo scores still display unverified |
| Agent context | Shared AGENTS.md, Claude entry point, computer-use workflow, bootstrap/resume and evidence-linked handoff; init copies context and templates | 81-test publication follow-up; fresh external-project setup, all context links, quoted paths and eight-state browser comparison |
| Adoption and portability | Init/doctor, native apps/capture recipes, fixture contracts, manifests/types, rendering profiles, pinned dependencies and CI lanes | External-project init/paths tests; CLI smoke; macOS build and optional original-iOS-capture workflows |

## What the validation establishes

The public native fixtures are real SwiftUI apps. macOS replay uses native accessibility actions and ScreenCaptureKit pixels. iOS replay builds and runs a real XCTest target, exports original device screenshots and records actual runtime/device/build metadata. Both repeatedly reach rest, editing and saved states. Full context, native observations and source hashes accompany their references. Native app data is disposable and offline.

Browser smoke comparisons deliberately use `demo-seed` evidence. Their exact-match scores verify the harness, while acceptance remains unverified. Native comparisons measure a genuinely different rendering stack and still show material/typography/context differences. Their thresholds have not been lowered to pass the sample.

The consumer tests exercise actual browser editing, random/backward seeks, exported code and rendered frame hashes. Computer-use review additionally checked the website's edited content, video controls and gallery. A playback clock edge case found during that review was fixed and covered by a regression test.

The source inventory is heuristic and intentionally unresolved. It includes native branches beyond the three captured presets; it cannot prove every conditional/system-hosted surface has been explored. The native sample configs link that inventory so the missing work remains part of the acceptance denominator.

## Final local results — 17 September 2026

- All 80 automated tests passed, with zero failures or skips. Strict validation passed for the eight-state browser demo and both three-state native examples.
- Browser smoke: 99.99–100%, all explicitly unverified because references are browser seeds.
- macOS native comparisons: rest 94.24%, editing 94.05%, saved 95.22%. Component bounds and semantic assertions matched. All remain rejected against the 97% aggregate requirement and context/coverage gates.
- iOS native full-screen comparisons: rest 77.12%, editing 77.43%, saved 81.25%. The measured viewport contract is valid; the lower visual scores expose native device chrome, typography/material and layout work still needed.
- A real Codex CLI review using `gpt-5.6-sol` completed on the Mac rest state. It returned a visual pass at 0.97 with minor findings and methodology notes. The complete acceptance gate still rejected the candidate. An earlier unsupported model request was retained as a provider error, not a completed review.
- The exported draft rendered five time samples; repeated time 3.125 after forward/backward seeks produced the identical image hash. Computer-use review confirmed the corrected player reaches 8.00 seconds.
- All three final batches passed input-freshness checks. At this local checkpoint, no accepted native export or remote CI/publication was claimed.

The structured record is [validation-2026-09-17.json](validation-2026-09-17.json). Scores are evaluator ranking signals, not percentages of an entire app reconstructed.

## Deliberate capability boundaries

- A running computer-use host must execute the mailbox requests with its real tools. A Node adapter cannot impersonate Codex's private session API. macOS AX and XCTest offer specialized repeatable paths.
- The source-assisted fixture must implement clock, services, accounts and timing controls. Launch arguments alone cannot freeze an operating-system animation or simulate permission state.
- The bundled iOS runner is tested on a simulator. The XCTest driver can be integrated into a signed physical-device target, but device signing/capture has not been tested here.
- The repair controller isolates project-local built HTML. A shared HTTP development server is rejected because it does not identify an isolated candidate. Standalone capture supports served URLs.
- CSS material and explicit sample motion are declared approximations of Apple rendering. Phase/trajectory evaluation is implemented; the sample does not claim calibrated Apple system motion.
- System fonts stay local and are not redistributed. Each portable font/browser/OS environment needs its own validated profile.
- Accepted component states do not automatically certify arbitrary website embedding or video backgrounds. Export records consumer validation separately. Draft exports have no validated native state claim.
- GitHub workflow definitions are included; a local test pass does not claim a remote CI run or public release.

## Reproduce the checks

```sh
npm ci
npm test
npm run validate -- --strict
npm run validate -- --config native-macos.config.json --strict
npm run validate -- --config native-ios.config.json --strict
npm run experiment -- --all --no-vision --label browser-smoke
npm run experiment -- --config native-macos.config.json --all --no-vision --label native-macos
npm run experiment -- --config native-ios.config.json --all --no-vision --label native-ios
```

Use `verify --batch` with the matching config/profile to inspect the explicit fidelity decision. Rebuild/recapture using [Native workflow](NATIVE_WORKFLOW.md); native captures are never regenerated from the HTML candidate. To review with a real configured model, set `VISION_MODEL` and add `--vision`. No API key or account credential belongs in the repository.
