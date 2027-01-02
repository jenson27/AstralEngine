# AstralEngine Editor Design: "Backstage"

## 1. Scene and idea
- User: a solo engine developer on a desktop screen 1280 px or wider, in long sessions, often in low light. Main work: scene editing and physics debugging.
- Idea: the editor is the dark area around a theatre stage. The viewport is the lit stage. Panels stay neutral so they do not change how scene colors look. Play works like a stage manager's cue light.
- The dock layout stays: hierarchy left, viewport center, inspector right, tools bottom. The stacked layout at 760 px or less is a fallback only.
- Dark only. There is no theme switch.

## 2. Tokens
Shared editor colors, typography, and standard control sizes come from src/editor/ui/editor-tokens.css. Component-specific layout measurements and responsive breakpoints remain in component stylesheets. No other editor stylesheet may contain hex, rgb(), hsl(), white, or black values. tests/editor/editor-css-tokens.test.js checks this.

The sprite transparency checkerboard uses --editor-checker-a and --editor-checker-b. The canvas renderer keeps matching color literals.

```css
:root {
    color-scheme: dark;

    /* Surfaces: neutral near-black, darkest first. */
    --editor-surface-0: #0d0d0e;
    --editor-surface-1: #151516;
    --editor-surface-2: #1b1b1d;
    --editor-surface-3: #232325;
    --editor-surface-input: #0f0f10;
    --editor-surface-hover: #2a2a2d;
    --editor-surface-pressed: #333336;
    --editor-backdrop: rgb(0 0 0 / 60%);

    /* Sprite transparency checkerboard. */
    --editor-checker-a: #262628;
    --editor-checker-b: #1b1b1d;

    /* Lines */
    --editor-line-1: #262628;
    --editor-line-2: #38383b;
    --editor-line-3: #4a4a4e;

    /* Text: warm off-white in three steps. */
    --editor-text-1: #ecebe7;
    --editor-text-2: #a8a6a0;
    --editor-text-3: #75736e;
    --editor-text-selection: rgb(240 136 62 / 35%);

    /* Spike tape: selection, focus, primary action. */
    --editor-accent: #f0883e;
    --editor-accent-hover: #f59a57;
    --editor-accent-ink: #1a1007;
    --editor-accent-wash: rgb(240 136 62 / 14%);

    /* Cue light */
    --editor-cue-go: #4fc587;
    --editor-cue-go-dim: rgb(79 197 135 / 40%);
    --editor-cue-hold: #d4dde8;

    /* Status */
    --editor-warning: #e6c04f;
    --editor-error: #f07b70;
    --editor-error-wash: rgb(240 123 112 / 12%);
    --editor-success: #4fc587;

    /* Axis letters only (X, Y, Z field labels). */
    --editor-axis-x: #e0675c;
    --editor-axis-y: #7fbf50;
    --editor-axis-z: #5b8ee6;

    /* Type */
    --editor-font-ui: system-ui, "Segoe UI Variable Text", "Segoe UI", sans-serif;
    --editor-font-mono: ui-monospace, "Cascadia Mono", Consolas, monospace;
    --font-mono: var(--editor-font-mono);
    --editor-type-xs: 0.6875rem;
    --editor-type-sm: 0.75rem;
    --editor-type-md: 0.8125rem;
    --editor-type-lg: 0.9375rem;

    /* Space: 4px grid */
    --editor-space-half: 2px;
    --editor-space-1: 4px;
    --editor-space-2: 8px;
    --editor-space-3: 12px;
    --editor-space-4: 16px;

    /* Sizes and shape */
    --editor-toolbar-height: 40px;
    --editor-tabstrip-height: 32px;
    --editor-row-height: 24px;
    --editor-control-height: 24px;
    --editor-icon-size: 16px;
    --editor-radius-1: 3px;
    --editor-radius-2: 4px;
    --editor-radius-3: 6px;
    --editor-shadow-pop: 0 8px 24px rgb(0 0 0 / 55%);
    --editor-duration: 120ms;
    --editor-ease: cubic-bezier(0.2, 0, 0, 1);
}
```

## 3. Color rules
- The orange accent ("spike tape") marks selection, focus, and the primary action only. It never marks an inactive element.
- Red (error) is for errors only. One exception: the X axis letter in inspector vector fields. Y is green and Z is blue.
- The unsaved-document dot uses text-1.
- Warnings use warning. Success messages use success.
- text-3 is for disabled text and tertiary metadata, including Console timestamps and the toolbar version. Placeholders use text-2.
- Contrast on surface-1: text-2 7.3:1, accent 7.1:1, warning 10:1, error 6.6:1, cue-go 8.2:1. accent-ink on accent is 7.4:1.
- Charts: the base series uses text-2. A selected sample uses accent. An over-budget sample uses warning or error.

## 4. Type, space, and shape
- One UI font (--editor-font-ui) for all controls and text. The mono font is only for console text and code-like values.
- Sizes: type-xs 11 px (meta, badges), type-sm 12 px (body, controls, rows), type-md 13 px (panel and section titles, weight 600), type-lg 15 px (dialog titles, weight 600).
- Numbers in fields use font-variant-numeric: tabular-nums.
- Shared spacing follows the 4 px grid tokens. Component-specific compact spacing can use local fractional values. Rows and controls are 24 px high. The toolbar is 40 px high. All tab strips and the hierarchy header are 32 px high, so their top edges line up.
- Surfaces are flat: no gradients, no glow. Only menus and dialogs have a shadow (--editor-shadow-pop).
- Corners: radius-1 for controls, radius-2 for menus and floating toolbars, radius-3 for dialogs.

## 5. Component states
Every interactive control has all of these states.

| Component | Default | Hover | Focus-visible | Pressed / on | Disabled | Error |
| --- | --- | --- | --- | --- | --- | --- |
| Icon / toolbar button (24–28 px) | transparent, text-2 | surface-hover, text-1 | 2 px accent outline, 1 px offset | :active surface-pressed; aria-pressed="true" accent-wash + accent icon | text-3, no hover | – |
| Neutral button | surface-3, line-2 border, text-1 | surface-hover, line-3 | outline | surface-pressed | surface-1, text-3 | – |
| Primary button | accent fill, accent-ink text | accent-hover | outline, 2 px offset | – | as neutral disabled | – |
| Destructive button | neutral, error text | error-wash | outline | – | as neutral disabled | – |
| Input, select, textarea (24 px) | surface-input, line-2 border, radius-1 | line-3 | accent border + 1 px accent ring | – | surface-1, text-3 | error border; message type-xs in error |
| Checkbox | native, accent-color: accent | – | outline | – | – | – |
| Tab (dock, document) | transparent, text-2 | text-1 | inset outline | selected: surface-1 fill, text-1, 2 px accent line on the edge that touches its content | – | – |
| Menu item (24 px) | text-1 | surface-hover | surface-hover + inset outline | – | text-3 | – |
| List row (hierarchy, assets, console) | transparent | surface-hover | inset outline | selected: accent-wash + 2 px accent bar at the row start | – | – |
| Splitter (6 px hit area) | 1 px line-1 line in the center | 2 px accent line | 2 px accent line + outline | dragging: 2 px accent line | – | – |

## 6. Motion and focus
- Color, background, and border transitions use --editor-duration and --editor-ease. Only two things move: the Starting lamp and the inspector section chevron.
- prefers-reduced-motion turns off all transitions and animations. The Starting lamp is then solid cue-go-dim.
- Every focusable control shows a focus-visible style. Never remove an outline without a visible replacement.

## 7. Cue light (play state)
The toolbar has output[data-role="play-state"] after the Restart button. #editor-shell[data-play-state] drives the styles. No tint covers the panels.

| data-play-state | Lamp (8 px circle, ::before of the label) | Word | Viewport frame (.editor-scene-document-view::after, inset, pointer-events: none, above the canvas, below the viewport toolbars) |
| --- | --- | --- | --- |
| edit | ring, 1.5 px line-3, no fill | Editing, text-2 | none |
| starting | cue-go, blinks (opacity 1 to 0.3, 900 ms, alternate); reduced motion: solid cue-go-dim | Starting, text-1 | none |
| playing | solid cue-go | Playing, cue-go | 2 px cue-go |
| paused | solid cue-hold | Paused, text-1 | 2 px cue-hold |

- While playing, the Play button shows the stop icon in cue-go. The pressed Pause button shows its icon in cue-hold.

## 8. Surfaces
- Toolbar: 40 px, surface-2, line-1 bottom border. Left: New and File menus as text buttons. Center: three 28 px play icon buttons and the play-state label. Right: document status (text-2, ellipsis), manifest status (warning), version (text-3, type-xs), brand (type-md, weight 600).
- Docks and panels: panels sit flush in their dock. No dock padding, no rounded card, no margin. line-1 lines separate areas.
- Tabs: document tab strip, right and bottom dock tab strips, and the hierarchy header are 32 px on surface-2. Document tabs have a max width with an ellipsis, a close icon, and a text-1 dirty dot.
- Menus: surface-3, line-2 border, radius-2, pop shadow, 24 px items.
- Viewport toolbars: surface-3, line-2 border, radius-2, 2 px padding, 24 px controls. Transform tools, Grid, and Snap are icon-only buttons with visually hidden text.
- Status overlay (#engine-status): surface-3, line-2 border, radius-2, type-sm, text-2.
- Empty scene: centered text, text-2. The copy stays the same.
- Dialogs: surface-3, line-2 border, radius-3, pop shadow, --editor-backdrop. Padding 16 px. Width min(28rem, 100vw - 32px). Title type-lg 600. Field labels type-xs text-2 above the input. Actions aligned right. Do not reorder buttons.
- Scrollbars: thin, thumb line-2, hover line-3. The accent is not used.
- Hierarchy: 24 px rows, list-row states. The indent set by JS stays.
- Inspector: section header 28 px on surface-2 with a chevron toggle, title (type-md 600), Required badge (type-xs text-3), and remove button on the right. Field rows use a minmax(5rem, 38%) 1fr grid with 24 px rows. Vector fields have three equal columns; X/Y/Z use axis colors. Numeric field labels are horizontal drag handles. Field errors are type-xs error text under the control. Component errors have an error-wash background and a 2 px error bar.
- Asset browser: list-row states for entries. Icons are 16 px in the list and 48 px in the details preview. Thumbnails sit on surface-0. The folder-tree glyph is drawn with CSS; other asset-type icons use SVG masks.
- Console: mono font at type-xs. Timestamps text-3. Warning and error rows get their color on the text and a 2 px bar at the row start.
- Profiler and memory tracker: chart rules from section 3. Tables use list-row states.
- Physics panels and image picker: the same field, button, and list-row rules.
- Sprite animation editor: frame cards on surface-2. The selected frame has a 2 px accent outline. The drop target shows an accent line. A selected sheet cell uses accent-wash with an accent outline. The layout changes at 900 px and 600 px; diagnostics content changes at 700 px.

## 9. Icons
- Source: Lucide (ISC license). Files are in src/editor/ui/icons/ with the license in src/editor/ui/icons/LICENSE. Keep the 24-unit viewBox and set stroke-width="2.25" so the line is 1.5 px at 16 px.
- Use: set data-icon="<name>" on the element. src/editor/ui/editor-icons.css draws the icon with ::before, background-color: currentColor, and mask-image with -webkit-mask-image. Each name sets --editor-icon-image to an absolute url("/src/editor/ui/icons/<name>.svg").
- Icon-only buttons keep an aria-label and a title. Text that leaves the visible UI goes into span.editor-visually-hidden.
- The Asset Browser folder-tree glyph is drawn with CSS. The Lucide folder icon remains available for other editor use.
- Names (data-icon: Lucide source): play: play, stop: square, pause: pause, restart: rotate-ccw, move: move, rotate: rotate-3d, scale: scale-3d, grid: grid-3x3, snap: magnet, close: x, chevron: chevron-right, folder: folder, scene: clapperboard, image: image, model: box, audio: audio-lines, animation: film, prefab: package, json: file-json, file: file.

## 10. Interaction conventions
- Inspector sections collapse with a chevron button in the header. The `inspector.v1` state stores collapsed component type names in its `collapsed` map.
- Number fields: drag the field label to change the value. The edit applies once, on release, as one undo step.
- Dock sizes and the active right and bottom tabs are saved in `layout.v1`. Left, right, and bottom sizes are clamped to 192–480 px, 224–480 px, and 192–600 px, then limited by the available workspace. At 760 px or less, saved left and right widths are not applied.
- Saved UI state uses localStorage keys with the prefix `astral.editor.`. If storage is not available, the editor uses defaults and logs one warning.

## 11. Invariants
- Keep IDs, classes, data-* attributes, ARIA attributes, accessible names, and child order. Tests and skill::verify-astralengine depend on them.
- Never add a class to an asset-browser element. Its tests match className exactly.
- Keep the status text "Scene loaded. WebGPU ready."
- style.css is shared with the game page. Do not change it. Override it in editor CSS.
