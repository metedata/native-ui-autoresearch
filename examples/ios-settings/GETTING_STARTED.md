# Run the Settings example

Run these commands from the repository root. The example already contains one recorded native state and its editable reconstruction.

```sh
python3 -m http.server 8767 --bind 127.0.0.1 --directory examples/ios-settings
```

Open [the local preview](http://127.0.0.1:8767/web/index.html?state=settings.main.light). The fixed screen is 402 × 874 CSS pixels. Wait for fonts and images before evaluating it; the document exposes `body[data-ready=true]` when rendering is ready.

For comparison, install the toolkit dependencies once with `npm ci`, then use its existing browser setup described in [onboarding](../../docs/ONBOARDING.md):

```sh
node scripts/ui.mjs discover --config examples/ios-settings/ui-research.config.json
node scripts/ui.mjs compare --config examples/ios-settings/ui-research.config.json --no-vision
```

The second command produces deterministic diagnostics. Inspect `examples/ios-settings/runs/index.html` and the exact run's native/HTML/diff images. Required visual review and final verification remain separate:

```sh
node scripts/ui.mjs compare --config examples/ios-settings/ui-research.config.json --final
```

Configure the available reviewer as described in [the agent workflow](../../docs/AGENT_WORKFLOW.md). Missing review or failed requirements must remain visible. See [README.md](README.md) for scope and reuse limits, and [the validation record](../../docs/VALIDATION-0.3.md) for measured evidence.
