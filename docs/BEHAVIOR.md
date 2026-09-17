# Paired native and browser behavior

An interactive website asset needs evidence that its controls reach the intended outcomes. A few matching poses cannot establish that. `state.behavior` maps one complete native replay to actual browser clicks, text entry and shared semantic assertions.

This verifies the declared interaction outcomes. Visual fidelity of each endpoint still needs its own state comparison; animation fidelity needs paired temporal samples. Keep those claims separate in the confirmed scope.

## Record the native journey first

Run a real operator journey with its output inside the reconstruction project, for example `native/edit-save-001/`. The supported replay format comes from `scripts/native.mjs replay` and includes:

- `result.json`, `journey.json` and `trace.jsonl`.
- For every step, `before.json`, `observed.json`, `native-manifest.json` and the original captured image.
- Actual traced native actions and a captured destination for every step, including the initial baseline.

Keep the complete folder. The verifier checks the result hash, the journey and trace, every step manifest, observed expectations, image hashes and action ordering. A success flag by itself is insufficient. XCTest still-capture attachments alone do not contain this complete behavior trace; they cannot be promoted into paired behavior evidence.

Import the baseline reference from this replay. Its native build, fixture, source mapping when present, and original reference image must agree with the replay. Attach the browser behavior contract to that baseline state's URL. Capture runs the behavior on a new page at that route, after the ordinary still/temporal capture; baseline assertions must pass before subsequent actions can establish the journey.

## Declare the mapping

This excerpt assumes the real native journey contains exactly `rest`, `editing`, `typed`, and `saved`, in that order. Replace every identifier, selector, expected value and path with observed facts. `ACTUAL_RESULT_SHA256` is a placeholder for the SHA-256 of the retained `result.json` and is deliberately invalid until replaced.

```json
{
  "scope": {
    "status": "confirmed",
    "confirmedBy": "The project owner",
    "purpose": "website",
    "extent": "selected",
    "description": "The editor's selected visual states and edit-save behavior.",
    "motion": "interactive",
    "stateIds": ["editor.rest", "editor.editing", "editor.saved"],
    "journeyIds": ["edit-save"]
  }
}
```

Add this contract to the existing `editor.rest` state, alongside its normal reference and capture fields:

```json
{
  "id": "editor.rest",
  "journeyId": "edit-save",
  "behavior": {
    "nativeReplay": {
      "path": "native/edit-save-001/result.json",
      "sha256": "ACTUAL_RESULT_SHA256"
    },
    "steps": [
      {
        "nativeStepId": "rest",
        "actions": [],
        "assertions": [{
          "selector": "#edit",
          "expected": {"text": "Edit"},
          "native": {"locator": {"identifier": "edit"}, "property": "label"}
        }]
      },
      {
        "nativeStepId": "editing",
        "actions": [{"type": "click", "selector": "#edit"}],
        "assertions": [{
          "selector": "#note",
          "expected": {"value": "Draft"},
          "native": {"locator": {"identifier": "note"}, "property": "value"}
        }]
      },
      {
        "nativeStepId": "typed",
        "actions": [{"type": "fill", "selector": "#note", "value": "Finished"}],
        "assertions": [{
          "selector": "#note",
          "expected": {"value": "Finished"},
          "native": {"locator": {"identifier": "note"}, "property": "value"}
        }]
      },
      {
        "nativeStepId": "saved",
        "actions": [{"type": "click", "selector": "#save"}],
        "assertions": [{
          "selector": "#result",
          "expected": {"text": "Saved: Finished"},
          "native": {"locator": {"identifier": "result"}, "property": "label"}
        }]
      }
    ]
  }
}
```

Every native journey step must appear once, in order. Each step needs at least one paired assertion. A baseline can have no actions, but the journey must contain actual actions. Browser `click` maps to native `tap`/`click`; browser `fill` maps to native `type` with identical input text. Actions must appear in the same order and count on each side. Unsupported gestures or mappings fail explicitly.

Each assertion has exactly one browser property and an explicit native target. Supported mappings are:

| Native property | Browser property | Comparison |
| --- | --- | --- |
| `label` | `text` | Equal string |
| `value` | `value` or `text` | Equal string |
| `enabled` | `disabled` | Inverse boolean |
| `selected` | `checked` | Equal boolean |
| `hittable` | `visible` | Equal boolean |
| `exists` | `visible` | Equal boolean; use for presence/absence outcomes |

Use the strongest observed property for the outcome. Native accessibility existence does not establish occlusion, visual appearance or hit testing. Missing native properties and ambiguous locators fail; nothing is inferred to make an assertion pass.

## Compare, inspect and export

Run `node scripts/ui.mjs compare --config /path/to/project/ui-research.config.json --final` from the toolkit. The normal state fidelity gates still apply. Interactive coverage independently rechecks the requested journeys against runs from the same batch and candidate.

Browser evidence lives in each run's `behavior/` folder: before/after DOM observations, performed action records, paired outcome assertions and hash-identified screenshots. `run.capture.behavior` identifies the report by path and hash. Native replay inputs are included in the immutable evaluation archive; accepted exports retain both the browser records and the original native evidence. Original absolute paths inside archived native records are retained as provenance and resolved through the recorded original project root, without rewriting their bytes.

Missing steps, different fixtures/builds, changed screenshots, unperformed actions, contradictory outcomes and broken browser behavior leave the journey unverified or make capture fail. The automated regression fixture uses synthetic native observations plus a real browser to exercise these cases; it is not evidence that an arbitrary native app has been faithfully reconstructed.
