# State Capture Playbook

The quality of the final web system is bounded by the quality and coverage of native references.

## 1. Build a state inventory from behavior and source

Inventory dimensions such as:

- Component/type variants
- Light and dark appearance
- Rest, hover, pressed, focus, selected, drag, and disabled
- Empty, loading, success, warning, error, and resolved
- Create, edit, and read-only modes
- Audio idle, permission, warming up, recording, processing, success, and failure
- Attachment absent, attached, uploading, failed, and removed
- Menus closed/open and option states
- History, deleted, archived, and restored
- Full-window composition states
- Different backdrops for translucent material
- Accessibility variants that visibly change layout

Use native source to distinguish real states from plausible but nonexistent combinations. A state map is a list of valid presets, not a Cartesian product.

## 2. Assign stable IDs

An ID should remain stable when the screenshot is recaptured:

```text
<family>.<interaction>.<theme>.<backdrop>
```

Examples:

```text
comment-card.hover.dark.wallpaper-a
comment-writer.recording.light.desktop
menubar.history-empty.dark.wallpaper-b
```

Use separate families when semantics differ. A standalone dictation pill is not the same family as voice recording inside a comment editor.

## 3. Create deterministic fixtures

Control all content that affects pixels:

- Text and line lengths
- Dates and relative-time labels
- IDs and badges
- Images and thumbnails
- List ordering
- Window size
- Scroll position
- Permission and network state
- Animation phase
- Cursor visibility

If an image passes through different native and browser resamplers, either use the identical source, dimensions, and color profile or mark the bitmap region context-only.

## 4. Capture full context and atoms

For each important state, keep:

- A full display or full-window screenshot showing where the UI lives.
- The exact component crop used for scoring.
- Smaller atomic crops for known-sensitive elements.
- Neighboring context for position and alignment.

Do not crop so tightly that glow, shadow, border refraction, a popover pointer, or anchoring context is lost.

## 5. Capture interaction states deliberately

Hover and focus should be captured with the real input mechanism whenever possible. Record pointer position and whether the cursor was hidden from the image. For menus and transient windows, confirm the state is stable and not midway through animation.

For audio or async states, provide a fixture or debug control that freezes the exact phase. A random waveform frame is not a reusable reference.

## 6. Capture material across backgrounds

Use at least three backgrounds with different hue and luminance:

1. Light/neutral
2. Dark/neutral
3. Saturated or spatially varied

Keep the component state identical. These captures reveal whether the web recreation models backdrop blur and tint or merely copies one screenshot's RGB value.

## 7. Record provenance

Use the version-2 [reference metadata template](../templates/reference-metadata.template.json). It records original image hash, native build/source hashes, fixture, environment/accessibility, logical and pixel bounds, crop origin, cursor policy, context/parent attachments, readiness, phase and adapter provenance. Fill it from actual capture evidence; placeholder values are not evidence. `reference:import --metadata ...` validates and archives it.

## 8. Audit gaps before implementation

For every state, mark:

- Captured and authoritative
- Captured but context-only
- Missing
- Invalid/nonexistent
- Stale build
- Needs recapture over another backdrop

The coding agent should prioritize the lowest trustworthy state. A low score attached to an invalid reference is not a work queue.

## 9. Recapture when evidence changes

Recapture when native source, OS material rendering, fixture content, icon exports, or state semantics change. Never silently replace an old reference; keep provenance so score history remains interpretable.

