# Native UI reconstruction

Start with the user's intended output. A launch video may need three exact states; a website may need a selected interactive flow or the full app. Never infer the scope from the medium alone.

1. Read the active project's `CONTEXT.md`, config and generated `STATUS.md`. Resolve its toolkit from `toolkit.json` when working outside this repository.
2. Recover existing decisions, then ask only the unanswered scope questions: purpose, surfaces/states, stills/transitions/interaction, environments and omissions. Record the user's confirmed scope. See [scope examples](docs/SCOPE.md).
3. Follow [the short workflow](docs/AGENT_WORKFLOW.md): discover → capture → compare → export. Capture one valuable surface and its required sibling/context states, implement it, and finish it before expanding the selected scope.
4. Use actual native observations and original screenshots. Computer use supplies actions and evidence; `capture` generates evaluator metadata. Missing facts remain missing. Detailed native contracts: [computer use](docs/NATIVE_COMPUTER_USE.md), [native capture](docs/NATIVE_WORKFLOW.md).
5. Edit normally in an isolated worktree. Keep references fixed during implementation work. Use the optional [research controller](docs/RESEARCH.md) only when unattended iterations help.
6. Inspect the native/HTML overlay and concrete geometry, content, icon, material and behavior failures. A weighted score is diagnostic; a kept edit is not acceptance.
7. Run final verification for the entire agreed scope, including declared context guards. Export its exact source revision. Preserve outside-scope discoveries without letting them imply a full-app claim.

## Trust rules

- Never fabricate a state, capture, approval, tool capability or evidence record.
- Native screenshots establish appearance; source and accessibility explain meaning and ownership.
- One operator owns each native session. Observe freshly before actions. Use the host's real tools and the user's existing authorization.
- Preserve original pixels, comparison environment, fixtures, hashes and failed runs. Scope or policy changes create a new comparison baseline.
- Review explanatory notes separately from blocking findings. Native motion and interactive behavior need their own evidence.
- Keep asset inputs explicit: state, props and time. Website/video choreography must preserve the asset's internal layout.
- Generated STATUS records evidence; CONTEXT records decisions and uncertainty. See [resume](prompts/RESUME.md).

Read [asset/export contracts](docs/EXPORT.md), [coverage](docs/COVERAGE.md) and [evaluation records](docs/RUN_ARTIFACTS.md) only when that work needs them. Never call toolkit tests or a ready selected asset proof that every state of an app is reconstructed.
