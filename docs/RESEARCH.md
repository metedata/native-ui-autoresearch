# Optional bounded implementation research

Use ordinary agent editing in an isolated worktree for the normal discover/capture/compare/export workflow. This controller is for explicitly requested unattended iterations.

The controller makes a concrete visual hypothesis, creates an isolated candidate, evaluates the full declared state batch against fixed native references, and keeps or reverts the candidate. Original implementation files change only when `--promote` is requested and the selected complete batch is accepted.

```sh
node scripts/research.mjs --config /path/to/ui-research.config.json --proposals /path/to/proposals.json
node scripts/research.mjs --config /path/to/ui-research.config.json --session SESSION_ID --resume --proposals /path/to/proposals.json
node scripts/research.mjs --config /path/to/ui-research.config.json --session SESSION_ID --resume --proposals /path/to/proposals.json --promote
```

`--proposal` reads one JSON object; `--proposals` reads an ordered array. `templates/research/proposal.json` shows the format. Each proposal contains a specific `hypothesis`, optional `changedIds` referencing the coverage graph, and file `changes`. A change supplies the full UTF-8 `content`, or `delete:true`. Apply one visual hypothesis at a time, although a coherent component change may touch multiple files.

`--profile NAME` applies a declared validation profile before freezing the research session. Repeat the same profile when resuming. Its selected states, environment and native references remain part of the fixed comparison contract; its output has a separate profile directory.

```json
{
  "research": {
    "implementationRoots": ["web"],
    "maxIterations": 5,
    "maxMinutes": 15,
    "maxNonImproving": 2,
    "minImprovement": 0.001,
    "maxRegression": 0,
    "commandTimeoutMs": 120000,
    "provider": {
      "command": "/absolute/path/to/coding-agent-adapter",
      "args": ["--request", "{request}", "--response", "{response}"]
    }
  }
}
```

The default controller does not invoke a coding agent or paid vision service. `--provider` explicitly enables the configured external provider. `--vision` explicitly enables the configured vision reviewer. Without vision, a project requiring vision can produce useful measurements and retained candidates but cannot be promoted as accepted native fidelity.

## Provider protocol

The provider receives `NATIVE_UI_RESEARCH_REQUEST` and `NATIVE_UI_RESEARCH_RESPONSE`, plus optional argument substitution for `{request}` and `{response}`. The request contains a candidate snapshot path, the previous run reports, and the output contract. The provider reads source/evidence and returns a proposal in stdout or writes only the response file. It must not edit the candidate itself. The controller hashes the readable snapshot before and after the provider call and rejects direct edits.

Use a local wrapper to connect any coding agent’s CLI/API to this protocol. `templates/research/command-provider.mjs` supplies an executable, zero-cost adapter using a prepared proposal file for integration tests. The toolkit never chooses a paid service automatically. Commands run without a shell, have output/deadline budgets, and are terminated as a process group on cancellation or timeout.

`scripts/automation/codex-provider.mjs` is a complete Codex CLI adapter. Set `research.provider.command` to the Node executable and its `args` to the adapter’s absolute path. Run research with `--provider` to opt in. The adapter launches `codex exec` in read-only mode, attaches the highest-priority native/HTML/diff images, requests a schema-constrained proposal and records its invocation/events. It does not execute a code edit. Configure a particular model with `NATIVE_UI_CODEX_MODEL` if desired; otherwise Codex uses its configured model. Provider authentication and usage are the caller’s existing Codex configuration. Native evaluator vision is a separate opt-in.

An external agent command is a locally trusted executable, not a security sandbox. The controller protects the experiment through isolated copies, structured changes, path restrictions and mutation detection. Run an untrusted provider in an OS/container sandbox if one is needed.

## Fixed evidence and guarded candidates

The project is copied into a separate candidate filesystem under `runs/research/SESSION/candidates`. Absolute-path mirroring preserves project-relative references and external native source anchors. Reference images, metadata, fixtures, source hashes, configuration, inventory, evaluator code and schema are fingerprinted before work begins. A change to any evaluation input stops the session. Evaluation imports the trusted toolkit’s experiment and verifier, rather than candidate-supplied scripts.

Only `implementationRoots` may change. Evaluation paths, reference paths, fixture inputs, configuration, package manifests, traversal, symlinks, duplicate paths and ambiguous write/delete requests are rejected before the first file is changed. Candidate copying omits dependencies/build products and `.env` files. Native references are never recaptured during optimization.

The current controller evaluates project-local HTML targets. Build or export a served framework into local files before research. A shared HTTP development server is rejected because it does not isolate candidate code. The capture/evaluation tools separately support served URLs.

The affected-state list is derived from shared dependencies, sibling states and parent guards and saved with each hypothesis. Each candidate still evaluates the whole declared state batch, providing a stronger promotion gate than a partial run. Scores must use matching comparison fingerprints. A missing scoped state, invalid contract, mixed candidate batch, new semantic/geometry/behavior blocker, regression beyond the declared tolerance, or lost prior acceptance prevents retaining the candidate. Subject to those protections, newly accepted states and resolved blocking defects take priority over aggregate score changes; a valid semantic fix may be retained with identical pixels.

Before requesting a coding-agent proposal, the controller saves a ranked mismatch queue. It combines dimension deficits, reviewer severity, uncertainty, dependent-state reuse and optional `state.priority.perceptualImpact` (0.1–5). The provider receives that queue and its evidence. Invalid native provenance, failed capture and invalid comparison contracts become prerequisites to repair outside the implementation loop. A missing vision review remains uncertain; the queue never converts it into an accepted result. With no trustworthy mismatch, the provider is not called.

An improving candidate may be kept for another iteration while still below acceptance. “Keep” means the next hypothesis starts from that candidate. It is not human approval, publication, export, or promotion. Promotion requires the complete candidate’s verifier record to say `accepted`. A metric improvement or mixed collection of historical passes cannot satisfy that requirement.

## Records, stopping and resume

The session stores:

- `checkpoint.json`: fixed input fingerprints, budgets, baseline, current best, iteration cursor and status.
- `iterations/candidate-N/proposal.json`: exact hypothesis and requested edits.
- `iterations/candidate-N/patch.json`: before/after file content and hashes.
- `iterations/candidate-N/decision.json`: affected/evaluated states, comparison result and keep/revert reason.
- `iterations/candidate-N/priorities.json`: ranked native mismatches and prerequisite evidence problems sent to the provider.
- `evaluations/`: every run, verifier result and child-process output.
- `promotion-patch.json`: the exact patch applied to the original project after acceptance.

Stopping conditions include iteration/time budgets, repeated non-improvement, missing next proposal, cancellation and changed evidence. SIGINT/SIGTERM writes a checkpoint. Resume validates original implementation and evidence fingerprints and continues at the persisted iteration cursor. Concurrent user work is preserved; the controller refuses to resume or promote over it. An interrupted provider/evaluation is not evidence of an app failure.

Changing references, evaluator policy or native source is a separate reviewed experiment and requires a new research session. A checkpoint is never silently reinterpreted against new evaluation targets.
