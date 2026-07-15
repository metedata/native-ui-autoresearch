# New Experiment Template

Use this short structure before an implementation pass.

## Target

- State ID:
- Atom/component:
- Native reference:
- Native source anchor:
- Sibling regression states:

## Contract check

- Same state and content fixture:
- Same theme and accessibility settings:
- Same backdrop/material context:
- Same capture bounds and scale:
- Dynamic bitmap content controlled or context-only:

## Hypothesis

Describe one visible mismatch and one scoped change.

## Expected signal

- Metric expected to improve:
- Vision finding expected to disappear:
- Dimensions expected not to regress:

## Command

```bash
npm run experiment -- --state <state-id> --vision --label <hypothesis>
```

## Result

- Score movement:
- Vision result:
- Regressions:
- Methodology issue discovered:
- Next experiment:

