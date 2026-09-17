# Run evidence and acceptance

A run is immutable. A new attempt creates a new directory even when it is worse. Every state in one batch is evaluated from the same identified implementation. Historical passes from different revisions cannot be combined.

| Artifact | Evidence |
| --- | --- |
| `native.png`, `reference.json` | Original selected reference and its provenance |
| `html.png`, `diff.png`, `metrics.json` | Candidate capture and separate measurements |
| `native-context.png`, `context.png`, optional parent pairs | Full placement, clipping, backdrop and composition |
| `frame-*.png`, `native-frame-*.png`, `timeline.json` | Explicit phase samples when requested |
| `vision.json`, `vision-prompt.txt`, `vision-request.json` | Structured verdict, exact request identity and explicit skips/errors |
| `source-bundle/` | Exact implementation files, including uncommitted content |
| `evaluation-bundle/` | Exact reference images/metadata/attachments, fixtures, source evidence and coverage inputs |
| `source.json`, `config.json` | Hashes, environment, evaluator revision and complete evaluated configuration |
| `run.json`, `review.md` | Execution status, fidelity decision, reasons and next-fix brief |
| `batches/ID/acceptance.json` | Original immutable batch decision |
| `batches/ID/verification.json` | Explicit re-verification, including current input freshness and human decisions |

`executionStatus:complete` means capture and deterministic evaluation ran. It is separate from `acceptanceStatus:accepted|rejected|unverified`. A low score, invalid contract or reviewer rejection is rejected. Demo references, missing required vision, unknown coverage or unresolved methodology concerns cannot establish acceptance. Vision failure remains explicit even when deterministic metrics completed.

The experiment command exits nonzero for capture errors, invalid comparison contracts and requested reviewer errors. Use `--verify` or the separate `verify --batch ID` command to require fidelity acceptance as the process exit condition. Smoke tests deliberately do not claim fidelity.

Live verification checks the candidate, configuration, evaluator, native source, reference revisions, fixtures and coverage inputs still match the recorded run. Historical export uses validated archived inputs and reproduces acceptance from them, instead of reading mutable current references or trusting an edited status label. Neither path accepts stale or tampered evidence.

## Gallery and human review

The gallery indexes the entire configured state inventory, including rows with no captures. It shows evidence kinds, rejected/unverified reasons, vision verdicts, unknown coverage, compatible histories, parent/full context and overlay/blink/wipe/full-size comparisons. Delta trends only compare matching evaluation fingerprints.

Human decisions are separate JSON records bound to exact run, candidate and compatibility fingerprints. Approval does not rewrite a machine score or execute a change. When `acceptance.requireHuman` is enabled, that exact candidate needs approval in addition to all machine gates. See the report's decision template and [export documentation](EXPORT.md).

Reports open from disk and do not auto-refresh. Rebuild with `npm run report` or `--config`/`--profile` after adding decisions or runs. Preserve failed runs: they are evidence about hypotheses and evaluation blind spots.

## Migration from version 0.1

Legacy runs remain readable history, but lack the evidence required for version-2 acceptance or export. Recapture and reevaluate to make a new claim. Legacy sidecars must be replaced with validated version-2 native provenance; a label alone cannot promote a browser seed. `--native-commit` is now parsed as documented, and native import requires `--metadata`.
