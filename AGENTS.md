# Agent Instructions

This repository recreates native UI in web code through an auditable experiment loop. Read `CONTEXT.md`, `ui-research.config.json`, and the relevant native source anchors before changing the web implementation.

## Non-negotiable rules

1. Compare like with like. A state ID, crop, theme, backdrop, content fixture, and interaction must match before a score is meaningful.
2. Do not invent native states. If a combination does not exist, remove it from the map. If it exists but lacks a reference, mark it missing rather than using an HTML-only mock as truth.
3. Use native source for semantics, component structure, icon identity, tokens, and interaction logic. Use screenshots for final visual calibration.
4. Use both deterministic metrics and LLM vision review for fidelity work. `--no-vision` is for smoke testing only.
5. Change one small hypothesis at a time. Rerun every related state after changing a shared token or component.
6. Keep every run. A regression or failed hypothesis is part of the research record.
7. Review the methodology after each experiment: reference quality, crop validity, metric sensitivity, prompt quality, and missing states.

## Working order

Work from small to large:

1. Primitive tokens: color, type, radii, borders, shadows, blur.
2. Atomic elements across all of their states.
3. One full component across all valid states.
4. Parent stack and local layout.
5. Full window and cross-component composition.
6. Cross-theme, cross-backdrop, and interaction regression.

Do not tune a whole screen to one screenshot while the component behaves incorrectly in other states.

## Before an experiment

- Confirm the state is observed in the native app; reconcile source when available and retain unknowns in binary-only mode.
- Confirm the reference is a full, trustworthy capture of the intended target.
- Confirm the reference metadata describes theme, interaction, backdrop, fixture, scale, and bounds.
- Confirm the web route deterministically renders the same state.
- Confirm dynamic bitmap content is controlled or marked context-only.
- For material, choose the same backdrop fixture.

## After an experiment

Read `metrics.json`, `vision.json`, and the three images. Then write the next hypothesis in concrete visual terms, for example:

```text
The status core is 3 px too far left in dark/hover. Move only the status anchor;
do not increase the glow, which already matches the native halo mass.
```

Avoid generic goals such as "make it closer" or "improve spacing."

If the comparison itself is invalid, fix the source material or state map before editing CSS.

## Material and glass

Never sample one screenshot color and bake it into an opaque CSS fill. Model the substrate, backdrop blur, tint/wash, border/refraction, and shadow separately. Compare the same atom over multiple backgrounds. Text and icons can dominate broad pixel scores, so add material-sensitive crops that exclude foreground glyphs when needed.

## Scoring

The aggregate score ranks work; it does not certify fidelity. A state is complete only when:

- the comparison contract is valid;
- required deterministic dimensions pass;
- the vision reviewer finds no material mismatch;
- sibling states do not regress;
- parent component and full-window guardrails still pass.

## Commands

```bash
npm run validate
npm run audit
npm run experiment -- --state <state-id> --vision --label <hypothesis>
npm run experiment -- --family <family-id> --vision --label <shared-change>
npm run verify -- --batch <batch-id>
npm run coverage -- --batch <batch-id> --strict
npm run report
```

## Evidence and reusable output

Use the native operator and replay contracts in `docs/NATIVE_COMPUTER_USE.md`; never fabricate a tool capability or observation. Keep computer-use actions grounded in fresh state. Use a disposable fixture for resets and explicit effect authorization for external actions.

Treat `executionStatus` and `acceptanceStatus` separately. A missing state or demo seed cannot pass native fidelity. Export one verified source revision with its original evaluation inputs. Human review records a decision; it does not authorize source edits or publishing.

Keep semantic element handles, deterministic fixtures and history-independent seeking stable. Website/video consumers use the same runtime; presentation choreography must not rewrite native internal layout. Record all material/font/asset limitations in the component manifest.
