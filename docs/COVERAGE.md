# Native coverage and source inventory

Start with the user-confirmed [scope](SCOPE.md). Selected video states or website flows are valid deliverables; full-app coverage is an explicit broader choice. Coverage is a documented set of meaningful native state classes and surfaces. Arbitrary text, network responses, and continuous timing do not have a finite exhaustive enumeration. Source discovery, native observation, replay, reconstruction, and acceptance are separate evidence stages.

```sh
node scripts/inventory.mjs --config /path/to/project/ui-research.config.json --source /path/to/native/source
node scripts/coverage.mjs --config /path/to/project/ui-research.config.json --output /path/to/coverage.json
node scripts/coverage.mjs --config /path/to/project/ui-research.config.json --batch BATCH_ID --strict
```

Source roots can be set in `native.sourceRoots`. Paths resolve from the configuration directory. The scanner reads Swift/Objective-C/interface source, asset catalogs, media and fonts. It records declarations, source lines and hashes, literal tokens/layout expressions, system symbol identities, assets, font distribution status and the source commit. It ignores dependencies, build products and symlinks. The file budget stops with a clear error, and oversized or unreadable files become diagnostics.

The scanner is heuristic. It neither runs native source nor proves runtime reachability. A discovered `@State` variable is a declaration requiring exploration, not an invented screenshot combination. Native computer use, accessibility observations, controlled fixtures and full-resolution screenshots complete the evidence. Custom drawing, generated views, conditional compilation, system-hosted surfaces and extensions require explicit journeys.

## Graph contract

```json
{
  "coverage": {
    "mode": "source-assisted",
    "inventory": "inventory.json",
    "nodes": [
      { "id": "card", "type": "component", "status": "observed" },
      { "id": "card.rest", "type": "state", "stateId": "card.rest", "journeyId": "open-card", "fixtureId": "default" },
      { "id": "card.hover", "type": "state", "stateId": "card.hover" },
      { "id": "title-color", "type": "token" },
      { "id": "window", "type": "state", "stateId": "window" }
    ],
    "edges": [
      { "from": "card", "to": "card.rest", "relation": "contains" },
      { "from": "card", "to": "card.hover", "relation": "contains" },
      { "from": "card", "to": "title-color", "relation": "dependsOn" },
      { "from": "card.rest", "to": "window", "relation": "parentGuard" }
    ],
    "unknowns": [],
    "acceptance": { "allowUnknowns": false }
  }
}
```

Node types are `surface`, `component`, `element`, `state`, `transition`, `context`, `token`, and `asset`. Nodes may have `source`, `evidence`, `contextId`, and `required` (default true). Statuses are `inferred`, `observed`, `replayable`, `captured`, `reconstructed`, `verified`, `blocked`, and `excluded`.

`dependsOn` points from consumer to dependency. `contains` describes a parent and its children. `parentGuard` points from a child state to its required parent comparison. `implements` links a rendered state to a component or element; `rendersIn` connects a state to its environment. `transitionsTo` records state reachability. Changing a dependency schedules consumer states, siblings and parents. Unknown changed files conservatively schedule the entire state list. State-level `dependencies` and `guards` are also supported.

Every configured state within the confirmed scope enters the denominator even if it has never run. Source-discovered nodes remain visible until mapped to observed states, verified, or explicitly excluded. Exclusion requires both `exclusion.reason` and `exclusion.approvedBy`. Blocked nodes require `blockedReason` and remain in the denominator. Optional nodes (`required:false`) remain visible separately.

Missing states cannot be filled with older passing runs. Graph verification uses one selected batch and one candidate fingerprint. A manual `status:"verified"` label does not produce machine acceptance. A structural node verifies only when its declared required children/implementation links verify. Transitions need paired phase evidence for motion or paired action/outcome evidence for behavior; an accepted end-state screenshot proves neither.

Visual transition evidence is derived from a normal experiment, never from a self-authored acceptance statement. Set `state.transitionId`, supply at least three ordered `capture.frames` and matching native `capture.referenceFrames`, and preserve native frame provenance in the reference metadata. The verifier checks actual native/HTML frame hashes and re-compares the sequence. Its result is `sampled-visual-transition`, with `behaviorVerified:false`.

Interactive journeys require [paired native action replay and browser action/assertion evidence](BEHAVIOR.md). Visual poses alone cannot satisfy interactive scope. Missing evidence remains unverified; labels such as `status:"verified"` and hashed JSON declarations of success never create proof.

Inventory unknowns may be resolved by an overlay with the same `id`, `status:"resolved"`, a concrete `resolution`, and an `evidence` array containing inspectable `{path,sha256}` records. Missing or changed evidence leaves the unknown unresolved. Unresolved unknowns block strict acceptance by default. In selected or legacy scope, setting `allowUnknowns:true` explicitly narrows the claim; the report still lists the limitation. Full-app scope cannot waive unresolved unknowns with this setting. Zero required native states never passes.

Report dimensions expose `total`, `outOfScope`, `required`, `excluded`, `optional`, `verified`, `blocked`, `missing`, and `ratio` separately for surfaces, components, elements, states, transitions, contexts, tokens and assets. An empty dimension has ratio `null`, not 100%.

## Representative native scope

For macOS, include app windows, panels, menu bar extras, popovers, sheets, menus, context menus, tooltips, active/inactive appearance, resizing and keyboard focus. For iOS/iPadOS, include navigation, modal detents, keyboard changes, contextual previews, rotation, safe areas, split views and relevant extensions/widgets. System-hosted surfaces need their own host journey.

Use real boundary fixtures: short/long/multiline text; zero/one/many items; loading/error/empty/success; disabled/selected/pressed/focused; locale/RTL; larger text and contrast/transparency settings. Do not multiply combinations blindly. Declare applicable contexts, impossible combinations, uncertain reachability and exclusions with their reasons.

`binary-only` mode can document observed reachable states and replay traces. It cannot claim source-assisted coverage or app-owned control over services, timing and fixtures.

## Scoped denominator

Selected scope derives its required state set from state, surface and journey selections, including parent guards. Graph nodes and unknowns related to those states remain active; unrelated discoveries stay visible as deferred/outside scope. Full-app scope retains all discovered obligations and requires a discovery graph or inventory. Changing scope invalidates current comparison identity. Reports distinguish selected asset readiness from broader application completeness.
