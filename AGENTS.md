# Agent Instructions

This repository recreates native UI as editable website/video assets through an auditable experiment loop. Read this file first. It is the shared entry point for Codex, Claude and other coding agents; the host's actual available tools determine which adapters can run.

## Start here

1. Read [the agent workflow](docs/AGENT_WORKFLOW.md) for the complete discover → capture → implement → verify → export procedure.
2. Identify the toolkit checkout and active reconstruction project. Read that project's `CONTEXT.md`, selected config/profile and `HANDOFF.md`, when present. Config paths resolve from the config directory; native operator paths resolve from its operator file.
3. Run doctor and validation. Native evidence may be incomplete in discovery mode; capture prerequisites remain explicit. Never replace another person's project config with the sample to make a check pass.
4. Continue the authorized work with concrete evidence. Ask only for information or authorization actually missing from the session; do independent work while waiting.

Use [AGENT_BOOTSTRAP](prompts/AGENT_BOOTSTRAP.md) to start, [NEW_EXPERIMENT](prompts/NEW_EXPERIMENT.md) for one hypothesis, and [HANDOFF_TEMPLATE](prompts/HANDOFF_TEMPLATE.md)/[RESUME](prompts/RESUME.md) across agents or sessions. New projects created with `init` include local copies of these instructions and a toolkit locator.

## Route to the needed contract

| Task | Read |
| --- | --- |
| Native discovery, actions and replay | [Computer-use operator](docs/NATIVE_COMPUTER_USE.md), [native workflow](docs/NATIVE_WORKFLOW.md) |
| States, assets, source ownership and unknowns | [Coverage](docs/COVERAGE.md) |
| Hypothesis, coding-agent provider, keep/revert and resume | [Research](docs/RESEARCH.md) |
| Fidelity decisions and historical evidence | [Run artifacts](docs/RUN_ARTIFACTS.md), [profiles](docs/PROFILES.md) |
| Editable components and website/video reuse | [Assets](docs/ASSETS.md), [export](docs/EXPORT.md), [video](docs/VIDEO.md) |
| Current sample capabilities and limitations | [Implementation record](docs/IMPLEMENTATION.md) |


## Non-negotiable rules

1. Compare like with like. A state ID, crop, theme, backdrop, content fixture, and interaction must match before a score is meaningful.
2. Do not invent native states. If a combination does not exist, remove it from the map. If it exists but lacks a reference, mark it missing rather than using an HTML-only mock as truth.
3. Use native source for semantics, component structure, icon identity, tokens, and interaction logic. Use screenshots for final visual calibration.
4. Use both deterministic metrics and LLM vision review for fidelity work. `--no-vision` is for smoke testing only.
5. Change one small hypothesis at a time. Rerun every related state after changing a shared token or component.
6. Keep every run. A regression or failed hypothesis is part of the research record.
7. Review the methodology after each experiment: reference quality, crop validity, metric sensitivity, prompt quality, and missing states.

## Working order

Map complete surfaces and constraints first, then refine from small to large:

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

## Concurrent agents and stopping

Use one owner per editable component and one operator per native session. Read-only source inspection and review of completed captures can run in parallel. Freeze shared implementation/reference/evaluator inputs before a batch; an edit during capture invalidates it.

Stop an iteration at a verified result, concrete missing prerequisite, or declared controller budget. Keep unfinished scope visible and leave an evidence-linked handoff. Do not call a toolkit test pass, a kept patch, a model's visual pass or a partial state gallery a completed native conversion.
