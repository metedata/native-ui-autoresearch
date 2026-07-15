# Coding Agent Bootstrap Prompt

Give the repository to your coding agent, fill in `CONTEXT.md`, then send this prompt:

---

You are responsible for recreating this native app's UI as a reusable web design system with the highest practical visual fidelity.

First read, in order:

1. `CONTEXT.md`
2. `AGENTS.md`
3. `ui-research.config.json`
4. `docs/STATE_CAPTURE_PLAYBOOK.md`
5. `docs/METHODOLOGY.md`

Then validate the repository and audit the state map against native source and available screenshots. Do not change the web UI until you can identify:

- the exact state you will work on;
- the native component/source owner;
- the native reference and its capture metadata;
- the web URL and unique capture selector;
- the sibling states that could regress from the same change.

Work atomic element by atomic element across all valid states, then zoom out to components, stacks, and full windows. Every fidelity experiment must use deterministic metrics and LLM vision review. Keep each run immutable and review the methodology as well as the visual result.

Start with the lowest trustworthy state or atom, not the lowest raw score. If the reference, crop, state identity, content, dimensions, or backdrop is wrong, repair the experiment contract before changing CSS.

For each pass:

1. State one concrete visual hypothesis.
2. Make the smallest scoped implementation change.
3. Run the target state and every sibling affected by the change.
4. Inspect native, HTML, diff, metric dimensions, and vision findings.
5. Record whether the hypothesis improved the intended dimension without regression.
6. Improve the capture/evaluation method when the run reveals a blind spot.
7. Continue until every required state crosses its threshold and the vision reviewer finds no material mismatch.

Use:

```bash
npm run validate
npm run audit
npm run experiment -- --state <state-id> --vision --label <short-hypothesis>
npm run experiment -- --family <family-id> --vision --label <shared-change>
```

The monitor is `runs/index.html`. Keep it current and use it as the audit trail.

---

For a new project, the agent's first deliverable should be a state-map audit and native capture backlog, not a speculative HTML implementation.
