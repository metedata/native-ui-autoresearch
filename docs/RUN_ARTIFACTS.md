# Run and Audit Format

Every experiment creates an immutable directory. The directory is the unit of evidence for both the UI change and the research method.

## Files

| File | Purpose |
| --- | --- |
| `native.png` | Exact reference used by this run |
| `html.png` | Deterministic web capture |
| `diff.png` | Pixel mismatch visualization |
| `metrics.json` | Separate deterministic signals and contract validity |
| `vision.json` | Structured LLM visual review or explicit skip/error reason |
| `run.json` | State definition, score, label, status, paths, and capture metadata |
| `review.md` | Human/agent-readable next-fix brief |
| `source.json` | Git state and hashes for configured source anchors |

The reference is copied into the run so later reference updates cannot rewrite history.

## Status values

- `complete`: capture and requested evaluation completed.
- `invalid-contract`: dimensions differ; do not optimize against the score.
- `vision-error`: deterministic comparison completed but required vision did not.
- `error`: capture or comparison failed.

## Monitor

`runs/index.html` embeds the current run index and opens directly from disk. It shows:

- State and family filters
- Per-run score and movement from the prior run of the same state
- State-specific score trend
- Native, HTML, and diff images
- Separate metric dimensions
- Vision findings
- Methodology notes
- Link to the next-fix agent review

The monitor does not auto-refresh. Regenerate it with `npm run report` after adding or moving run folders.

## Comparing progress

Compare a run only with earlier runs of the same state ID and trustworthy contract. When a shared token changes, inspect every affected sibling state and record regressions even if the target state improves.

Do not delete failed runs to make the trend look cleaner. They document hypotheses that should not be repeated and evaluator blind spots that were fixed later.

