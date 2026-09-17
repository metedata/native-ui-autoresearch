# Computer use is the discovery operator

The repository can orchestrate a computer-use host, but plain Node cannot call Codex's private in-session `cua` object. A real agent with computer-use tools reads requests and returns real observations/actions. The mailbox is a portable boundary between those two processes, not a simulated UI driver.

## Operator contract

Every operator offers methods named `capabilities`, `observe`, `act`, `reset`, `waitForState`, `capture`, and `record`. A method can be unsupported; capabilities and errors must say so. Passive recording is not supported by the macOS helper or simulator adapter. Explicit exploration traces are supported on all hosts that can observe and act.

An observation contains an ID, time, coordinate-space identity, semantic elements with stable identifiers/roles/labels/bounds, and screenshot evidence where available. Elements may be nested. Never turn an ephemeral AX index into an enduring locator. A source-declared view absent from AX remains an inventory obligation.

Prefer an identifier; otherwise require role + label and disambiguating ancestor. Reject multiple matches. A visual fallback needs all of: a named visual anchor, a hash of the **current** observed screenshot, anchor bounds, coordinate space, and a point inside those bounds. Reacquire the anchor against every fresh observation before replay; a screenshot hash from yesterday's trace is supposed to fail.

## Connect a real host

Create an operator file:

```json
{ "type": "computer-use", "directory": "./computer-use-session", "timeout": 120000 }
```

Run a journey using `node scripts/native.mjs replay --operator operator.json --journey journey.json --output runs/native-001`. The orchestrator writes a request to `computer-use-session/requests/<id>.json`:

```json
{ "id": "request-id", "protocolVersion": 1, "method": "observe", "params": {}, "createdAt": "2026-09-17T12:00:00Z" }
```

The agent reads the request, uses its **actual available computer-use tools**, and writes `responses/<id>.json`. Write to a temporary file, then rename it after completion so the waiting process never reads partial JSON:

```json
{ "id": "request-id", "protocolVersion": 1, "result": { "id": "observation-id", "coordinateSpace": "macos-global-screen-points-top-left", "elements": [{ "identifier": "save-notice", "role": "AXButton", "label": "Save", "bounds": { "x": 100, "y": 100, "width": 60, "height": 28 } }] } }
```

Use `{"id":"request-id","protocolVersion":1,"error":{"code":"UNSUPPORTED_CAPABILITY","message":"Host cannot provide original device pixels"}}` when the requested operation is unavailable. Missing or mismatched responses fail; a stalled host never becomes a successful capture.

On `capabilities`, report only demonstrated host abilities. A screenshot of a Simulator window is not `originalResolution:true`. For a `capture` request, use native ScreenCaptureKit/XCTest/simctl where necessary, then return the actual file path, original pixel dimensions, logical bounds, scale, and provenance. For `act`, resolve the semantic target in fresh UI state, perform one action, observe the result, and report success only when performed. `waitForState` should assert the expected semantics and bounded readiness.

A command adapter uses the same method names with one JSON request on stdin and one `{result:...}` or `{error:...}` response on stdout per invocation. Configure command and argument arrays explicitly; commands are not executed through a shell.

## Explore once, preserve the route

Start from a known disposable fixture. Explore the main surface, menus, context menus, sheets, popovers, auxiliary windows, hover/focus, keyboard paths, scroll regions and relevant transient states. After each action, observe again. Record an interaction as JSONL:

```json
{"type":"interaction","id":"editing","before":{"id":"rest-observation","elements":[{"identifier":"edit-notice","role":"AXButton","label":"Edit notice"}]},"action":{"type":"tap","locator":{"identifier":"edit-notice"},"effect":"local"},"after":{"id":"editing-observation","elements":[{"identifier":"save-notice","role":"AXButton","label":"Save"}]},"expected":{"present":[{"identifier":"save-notice"}]},"capture":true}
```

Keep source and result observations, intended target, reason, image/AX evidence and failures with the trace. `record-import` validates semantic/visual targeting and creates a portable journey:

```sh
node scripts/native.mjs record-import --trace exploration.jsonl --environment environment.json --id edit-save --platform macos --output journeys/edit-save.json
```

Then reset and replay that journey independently. A successfully recorded click is not proof that the reset/replay route works. Run source reconciliation with the observation array to expose source-only states, runtime elements without owners, and missing capture obligations.

Discovery stops on an explicit budget or declared coverage criteria. "No new surfaces found" does not prove every possible app state exists in the inventory. Errors, subscription branches, permissions, remote flags, arbitrary content and system-hosted extensions need explicit fixtures or documented exclusions.
