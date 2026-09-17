# Methodology

Begin with the user-confirmed [scope](SCOPE.md): the intended consumer, selected states and surfaces, and whether motion or interaction matters. The evidence below establishes that declared deliverable; it does not silently expand a video shot into the entire app.

## Three sources of truth

Screenshot-to-web replication works best when three sources are kept distinct:

1. Native screenshots are rendered truth. They show actual pixels, antialiasing, material behavior, shadow softness, clipping, and backdrop influence.
2. Native source code is implementation truth. It defines which states exist, component structure, semantic tokens, icon identity, interaction logic, and intended constants.
3. Web output is the implementation under test. It must preserve native semantics while being judged visually.

Source code should not overrule a trustworthy screenshot's visible result, and a screenshot should not be used to invent semantics that native source disproves.

## State identity before similarity

The most damaging evaluation error is comparing different things. Before scoring, verify:

- Same component or atom
- Same state ID
- Same content fixture
- Same theme and accessibility settings
- Same backdrop
- Same capture bounds and scale
- Same dynamic asset and rendering policy

The harness rejects dimension, fixture, environment, phase and semantic mismatches before accepting a score. Parent-relative bounds and padded context preserve placement and painted edges.

## Atomic to composite

Start with the smallest element that owns the mismatch and compare it across states. A status indicator, icon, pill, thumbnail, or action row is easier to understand when rest, hover, dark, light, disabled, and resolved variants are visible together.

Once an atom is stable, move outward:

```text
token -> atom -> component -> local stack -> full window -> application flow
```

Keep the declared parent and context comparisons as guardrails throughout the process. A full-window comparison is required when that window belongs to the agreed scope or a selected asset needs it as a placement guard. Atomic success does not prove spacing and composition.

## One hypothesis per pass

A useful experiment has a falsifiable statement:

```text
The dark hover card is too purple because the overlay tint is being used as the
substrate. Separate the neutral backdrop blur from the low-opacity violet wash.
```

Change only the smallest ownership boundary that can test the hypothesis. Then rerun all states sharing that token or component.

## Evaluation lanes

Deterministic metrics are repeatable but incomplete. Vision review is perceptive but can be inconsistent. Use both.

### Deterministic

- Dimensions detect invalid crops and sizing regressions.
- Pixel mismatch catches localized color and shape changes.
- SSIM captures broad structural similarity.
- Edge mismatch is sensitive to alignment, glyph shape, borders, and icon geometry.
- Material-field comparison downsamples the crop to expose low-frequency tint and brightness drift.

### Vision

The vision reviewer receives native, HTML, and diff images plus state metadata, native source anchors, a strict schema, and optional metric diagnostics (the default first pass is blind to the aggregate score). It should identify visible deltas in geometry, typography, color, iconography, material, and visible state differences. Behavior and motion require separate replay/sequence evidence.

Vision must also review the experiment itself. A suspicious crop, stale reference, wrong backdrop, or uncontrolled content fixture belongs in a typed `methodologyConcerns` entry with `blocking:true`, concrete evidence and a resolution. `methodologyNotes` holds explanatory observations. Legacy untyped notes require a fresh review because their severity is ambiguous.

## Material and glass

Translucent surfaces are functions, not colors. Their appearance depends on:

- Backdrop pixels
- Blur radius
- Saturation/contrast treatment
- Neutral substrate opacity
- Color wash or gradient
- Border highlight and edge refraction
- Shadow and ambient light

Capture the same material over multiple backdrops. Add material-sensitive crops that minimize text and icon pixels. A visually wrong glass substrate can score well in a broad crop when foreground content dominates.

## Source-quality gates

Classify each reference:

- `native`: authoritative and eligible for fidelity claims.
- `context-only`: useful for composition, but not controlled enough for pixel gating.
- `demo-seed`: generated only to verify the harness.

Never use an HTML-only mock as proof that a native state matches. Missing states remain a capture backlog.

## Success criteria

Do not use one average as the definition of done. A component is ready when:

- Every required state has a valid native reference.
- Every state passes required deterministic thresholds.
- Vision finds no major or critical visible mismatch.
- The component behaves consistently across states and backdrops.
- Declared parent layout and context guardrails have not regressed.
- Human review cannot reliably distinguish the recreation at the intended viewing scale.

## Methodology autoresearch

After every experiment, ask:

1. Did the implementation hypothesis work?
2. Did the evaluator notice the difference that matters?
3. Was the reference trustworthy and complete?
4. Did the crop include enough context without contamination?
5. Did the state map omit or invent a state?
6. Should a new atomic crop, backdrop variant, or dimension metric be added?

Improving the evaluator and source material is part of the work, not an interruption to it.


## Executable contracts

The principles above are enforced by schema/reference validation, `verify --batch`, coverage graphs, immutable source/evaluation bundles, the bounded research controller and accepted export. Read [Run artifacts](RUN_ARTIFACTS.md), [Coverage](COVERAGE.md) and [Research](RESEARCH.md). Approved masks retain original images and declare excluded area; they require an explicit acceptance policy and never expand a claim. `calibrate` compares repeated independent native captures and records noise without lowering thresholds automatically.

## Evaluation revision 2.1

Correctness failures and acceptance progress precede visual ranking in the repair controller. Fully opaque comparisons exclude alpha from the weighted aggregate; transparent comparisons retain it, and explicit alpha thresholds remain enforced. New comparisons also hash their native, HTML and diff artifacts so later pixel changes invalidate acceptance. These evaluator changes create a new fingerprint; rerun comparisons rather than interpreting historical percentages under the new formula.
