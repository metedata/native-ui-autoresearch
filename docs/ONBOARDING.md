# Set up a reconstruction project

Follow [the short agent workflow](AGENT_WORKFLOW.md), beginning with [scope](SCOPE.md). Establish purpose, selected states/surfaces or full-app boundaries, interaction and omissions from the user's actual request.

```sh
npm ci
npx playwright install chromium
node scripts/ui.mjs discover --directory /path/to/reconstruction --name 'My app' \
  --platform macos --source /path/to/native/source --scope /path/to/confirmed-scope.json
```

Use `--platform ios` for iOS, or `--binary-only` without source access. Omitting scope creates a draft; capture and comparison wait until intent is confirmed. Discovery starts with zero invented native states. Source scanning creates a backlog of possible surfaces, not a mandatory list of every tiny UI element for a selected video shot.

Initialization creates a generic asset module/manifest, browser preview, fixture notes, config, short AGENTS/CLAUDE entry points, `CONTEXT.md` and `toolkit.json`. The four front-door operations generate STATUS.md/JSON. Existing files are never overwritten. Detailed docs remain in the located toolkit; no copied instruction library needs maintenance.

Build/launch the native app using its normal process. Inspect it with the actual available computer-use tools and select a native capture adapter. Record one scoped surface with original pixels and observations, then use `ui capture` to generate reference metadata and state configuration. [Native workflow](NATIVE_WORKFLOW.md) describes supported manifests and replay.

Add only fixture controls affecting the chosen state. A static label does not require a clock/network bridge. For unstable content, seed or control the real source; record unsupported controls honestly. No JSON file alone freezes native behavior.

`ui compare --state ID` supports focused iteration. `ui compare --final` checks the full agreed scope and required parent guards. `ui export` packages the exact accepted revision, or an explicitly labeled draft with `--draft`. Review the output in its intended consumer.

All config paths resolve from the project directory. Scripts/dependencies live in the toolkit. The read-only doctor reports setup prerequisites and never launches native apps, changes permissions or turns file presence into fidelity acceptance.
