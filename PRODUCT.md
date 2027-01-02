# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
A solo engine developer. Works on a desktop screen 1280 px or wider, in long sessions, often in low light.

## Product Purpose
AstralEngine is a browser-based 3D engine in pure JavaScript. It uses WebGPU, an entity component system, and JSON scene and asset data. The editor (editor.html) builds and tests scenes. It has a hierarchy, an inspector, a viewport with a transform gizmo, an asset browser, play mode, a console, a profiler, a memory tracker, physics tools, and a sprite animation editor.

## Operating Context
The main jobs are scene editing (hierarchy, inspector, viewport) and physics debugging (console, profiler). The viewport shows the scene, so the panels around it must not change how scene colors look.

## Capabilities and Constraints
- Runs in a WebGPU browser (Chrome). server.cjs serves it on port 8000.
- No runtime dependencies and no build step. Source files are ES modules.
- Tests use Node's test runner with hand-written fake DOMs. They depend on IDs, class names, data-* attributes, and child order.
- skill::verify-astralengine drives the real editor UI and depends on the same hooks.
- style.css is shared with the game page (index.html).

## Product Principles
- The viewport is the most important area. Panels stay in the background.
- Familiar editor patterns come first.
- Dense but readable: 24 px rows and one type family.
- State is always visible: play state, selection, unsaved changes, and errors.

## Accessibility & Inclusion
- Every control works with the keyboard and shows a visible focus style.
- State is never shown by color only.
- The editor respects prefers-reduced-motion.
- Text meets WCAG AA contrast.
