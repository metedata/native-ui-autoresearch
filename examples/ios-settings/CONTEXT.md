# Project decisions

The user requested one complete native iOS screen as the example, rather than a small fixture or every state of an app. The agent selected the main Settings screen and captured it on a fresh dedicated simulator.

## Confirmed scope

- Deliverable: one reusable, editable full-screen still for website/video assets.
- State: `settings.main.light`, at its initial scroll position. Include the native status bar, account card, visible rows, floating search surface and partially obscured next row.
- Recorded environment: iPhone 17 Pro simulator, iOS 26.5, light mode, 402 × 874 points at 3×, English US. The sidecar is authoritative for exact capture/build facts.
- Fixture: no signed-in account; 9:41, full cellular/Wi-Fi indicators and charged battery. The retained journey records these settings.
- Exclusions: other Settings pages, navigation, search results, scrolling, alternate devices/themes, transitions and interactive behavior.

## Working locations

- Toolkit: enclosing repository, `../..` relative to this directory; see `toolkit.json`.
- HTML preview: [web/index.html](web/index.html).
- Editable surface: [assets/surface.js](assets/surface.js) and [assets/surface.css](assets/surface.css).
- Native evidence: [reference sidecar](references/settings.main.light.png.json), its immutable attachments and retained capture records.
- Preview/comparison commands: [GETTING_STARTED.md](GETTING_STARTED.md).

## Reconstruction choices

This is binary-only observation of Apple's Settings app. No Apple source or source-to-build mapping is claimed. Text, cards, rows and chrome geometry use HTML/CSS; small icon artworks, including system symbols, are separate raster assets with [provenance](assets/provenance.json). The page does not use a full-screen native image as its background.

The asset has a fixed captured size. Responsive layouts and other environments need their own evidence. Local Apple system fonts can rasterize differently on other operating systems. Native dynamic material behavior is outside this still's scope.

The runtime's readiness signal establishes that its fonts and images have loaded. It does not certify fidelity or supply Settings navigation. Review current differences and acceptance through the generated status/report and [validation record](../../docs/VALIDATION-0.3.md); preserve unknowns rather than turning this example into a whole-app claim.
