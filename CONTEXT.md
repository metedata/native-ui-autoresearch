# Project Context

Fill this file before asking an agent to reproduce the UI. It is the compact source of truth for the project and should change as the research uncovers new facts.

## Objective

- Native app:
- Web target:
- Fidelity goal:
- Required platforms and browser engines:
- Out of scope:

## Source hierarchy

Use these sources together; none is sufficient alone.

1. Native screenshots: rendered truth for pixels, material, shadows, blur, typography, and backdrop influence.
2. Native source code: implementation truth for structure, state semantics, icon identity, tokens, constants, and interaction behavior.
3. Web implementation: the system being iterated and the eventual reusable design system.

When sources appear to disagree, first check whether the screenshot is stale, partial, captured over an unrepresentative background, or from a different build. Native source decides what a state means; screenshots calibrate how that state actually renders.

## Native app

- Repository/path:
- Build command:
- Launch command:
- Minimum OS:
- UI framework:
- Native material/vibrancy implementation:
- Font system:
- Icon system and export location:
- Color/token source files:
- Layout constant source files:
- State/fixture storage:

## Web target

- Repository/path:
- Start command:
- Base URL:
- Framework:
- Browser and version:
- Screenshot viewport and device scale:
- State routing convention:
- Capture selector convention:

## Capture environment

- Display resolution and scale:
- Appearance:
- Contrast/transparency/accessibility settings:
- Wallpaper/backdrop fixtures:
- App data fixture:
- Animation policy:
- Cursor policy:
- Native screenshot tool:

## State families

List only real states. Give each family an owner in native source.

| Family | Native component | Required states | Themes | Backdrops | Capture status |
| --- | --- | --- | --- | --- | --- |
| Example card | `ExampleCardView` | rest, hover, selected | light, dark | canvas-a, canvas-b | missing |

## Native source anchors

| Atom/component | File | Symbols/constants | What source decides |
| --- | --- | --- | --- |
| Example status dot | `StatusDotView.swift` | `statusColor`, frame/padding | semantics, size, placement |

## Fidelity dimensions

Review every relevant experiment for:

- Spacing and rhythm
- Sizing
- Positioning and alignment
- Color tokens
- Icon identity, size, weight, and tint
- Typography family, size, weight, line height, wrapping, and truncation
- Material, glass, blur, shadow, border, and edge refraction
- State and interactivity
- Content and fixture parity
- Full-window composition

## Acceptance criteria

- Minimum aggregate score:
- Minimum per-dimension scores:
- Vision pass requirement:
- Required state coverage:
- Required backdrop coverage for material:
- Human review owner:

## Known constraints and open questions

-

