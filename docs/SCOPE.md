# Define what needs to be recreated

Scope is the first project decision, before detailed UI mapping or reconstruction. Recover answers already present in the user's request; ask only genuine gaps. The agent should summarize the concrete scope in plain language and record the user's answer without inventing confirmation.

Ask a short bundled question where useful:

> What will use the HTML: a video, a website or a reusable asset library? Which surfaces and states must appear, should they be still, animated or interactive, and which device/theme/size combinations matter? Anything deliberately outside scope?

Do not make users enumerate every control. Start from the shots or interactions they need, inspect the app, and propose a concrete list for unresolved details. Existing explicit selections already authorize that scope; do not request the same confirmation twice.

## Typical scopes

| Intent | Appropriate scope |
| --- | --- |
| Launch video showing three moments | Those three observed states, required parent composition and pictured transitions |
| Static app frame on a website | The displayed state and its actual embedding environment |
| Interactive website demo | The selected user journeys and every state they reach |
| Full app recreation | All meaningful reachable states/surfaces/journeys within declared platform, device, theme and data boundaries |

A website does not automatically mean full app. A video does not automatically mean stills. Completeness always names its boundary; arbitrary content and continuous time are represented by meaningful boundary fixtures and sampled phases.

## Configuration

`scope` lives in `ui-research.config.json`; it is fingerprinted with evaluation inputs and archived in exports. The following is a proposal template; replace the description/IDs with observed app terms and set `status:"confirmed"` plus `confirmedBy` only from the user's actual decision.

```json
{
  "status": "draft",
  "purpose": "video",
  "extent": "selected",
  "description": "Launch shot showing the editor closed, editing and saved.",
  "motion": "transitions",
  "stateIds": ["editor.rest", "editor.editing", "editor.saved"],
  "surfaceIds": [],
  "journeyIds": [],
  "outOfScope": [
    {"description": "Settings and onboarding", "reason": "Neither appears in the agreed shots."}
  ]
}
```

- `purpose`: `video`, `website` or `assets`; this does not change fidelity thresholds.
- `extent`: `selected` or `full-app`. Selected scope includes exact `stateIds` plus all recorded states of any listed `surfaceIds` (matching surface/component/family IDs). To choose only some states of a surface, list state IDs alone.
- `motion`: `still`, `transitions` or `interactive`. Sampled visual transitions do not prove interaction journeys.
- `journeyIds`: explicitly required routes. Unrecorded requested routes remain missing.
- `outOfScope`: readable omissions with reasons; these do not secretly alter selectors or manufacture exclusions.
- `confirmedBy`: the person or existing request that established the scope. Omit while draft.

To apply confirmed scope to a project:

```sh
node scripts/ui.mjs discover --config /path/to/project/ui-research.config.json --scope /path/to/confirmed-scope.json
```

For `full-app`, all configured states and discovered inventory obligations remain in the denominator. Keep platform/device/theme/content boundaries in the description and existing validation profiles. A full-app claim cannot pass with missing or blocked discoveries.

For selected scope, declared context guards are included automatically. Out-of-scope states and discoveries remain visible in the gallery. Unknowns linked to selected states, source anchors or graph nodes still block acceptance. Broader unmapped discoveries are shown separately; they do not imply the selected asset covers those surfaces.

Changing scope changes the comparison identity. Prior acceptance stays bound to its archived scope; the current project must be compared again. A ready asset and a completed full-app scope are different claims.
