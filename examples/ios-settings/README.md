# One complete native iOS screen, recreated as HTML

This example reconstructs the main iOS Settings screen as a **402 × 874** editable surface, using an actual **1206 × 2622** native capture from an iPhone 17 Pro simulator running iOS 26.5.

The scope is one light-mode still at its initial scroll position, including system chrome. Text, cards, rows, separators and the floating search surface are editable HTML/CSS. Small native icon artworks, including system symbols, are separate images with [recorded provenance](assets/provenance.json). The native full-screen PNG is comparison evidence, not a background used to render the asset.

## Preview

From the repository root:

```sh
python3 -m http.server 8767 --bind 127.0.0.1 --directory examples/ios-settings
```

Open [the side-by-side preview](http://127.0.0.1:8767/preview.html), or the [standalone HTML screen](http://127.0.0.1:8767/web/index.html?state=settings.main.light). The surface stays at the captured dimensions. See [GETTING_STARTED.md](GETTING_STARTED.md) for comparison and final-verification commands.

The surface module exposes `mount`, `ready`, `render` and `destroy`. `ready()` waits for fonts and images; the preview then sets `body[data-ready=true]`. This is rendering readiness, not a claim that Settings navigation or search works. The example contains no other screens or interactive journeys.

## Source and evidence

- [Editable surface](assets/surface.js) and [styling](assets/surface.css).
- [Native reference](references/settings.main.light.png) and [capture metadata](references/settings.main.light.png.json).
- [Confirmed scope and decisions](CONTEXT.md).
- [Validation record](../../docs/VALIDATION-0.3.md), including the native app's actual binary identity.

**Draft asset:** independent visual review passed with minor rasterization differences, while the unchanged strict fidelity requirement remains unmet. The [validation record](../../docs/VALIDATION-0.3.md) reports the final candidate's measurements and remaining differences. Native capture success, visual review and accepted export are separate outcomes.

The example observes the installed Settings binary. It does not include Apple's source or claim all Settings states. Apple artwork attribution and its separate licensing status are recorded in the asset provenance. Rendering on a different platform can change system-font appearance and needs a separate comparison.

| Native capture | HTML recreation |
| --- | --- |
| <img src="references/settings.main.light.png" width="320" alt="Native Settings screen"> | <img src="validation/html.png" width="320" alt="HTML Settings screen"> |
