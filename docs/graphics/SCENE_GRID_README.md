# Scene Grid

## Purpose

The scene grid draws a world-space reference grid in the editor viewport. `WebGpuSceneGridRenderer` draws it through a separate WebGPU pipeline, and `EditorSceneGridSettings` controls its visibility and cell size. Transform snapping uses the separate `EditorTransformSnapSettings` and `EditorSnapControls` modules. Neither settings module saves its values. See [Graphics](GRAPHICS_README.md), [Transform Gizmo](../editor/TRANSFORM_GIZMO_README.md), and [Editor Play Mode](../editor/PLAY_MODE_README.md) for context.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `scene-grid.wgsl` | Draws grid lines, axes, density fade, and distance fade |
| `CreateWebGpuSceneGridPipeline()` | Creates the grid render pipeline and frame uniform layout |
| `WebGpuSceneGridRenderer` | Stores grid visibility and cell size, updates frame data, draws, and releases grid GPU resources |
| `WebGPURenderer` | Enables the grid, delegates grid settings, and draws it with the scene |
| `EditorSceneGridSettings` | Stores grid visibility and cell size and notifies subscribers |
| `EditorTransformSnapSettings` | Stores the Snap toggle and rotation and Scale steps and notifies subscribers |
| `EditorSceneGridSync` | Applies editor settings and Play mode state to renderer capabilities |
| `EditorSceneGridControls` | Connects the grid toolbar toggle and size selector to settings |
| `EditorSnapControls` | Connects the Snap button and rotation and Scale step selectors to transform snap settings |

## Rendering

- The shader draws a camera-following quad on the world XZ plane at `y = 0`
- Minor lines use the configured cell size; major lines appear every ten cells
- The shader draws the X and Z axes with separate colors
- Line density fades as cells become too small on screen, and grid opacity fades with camera distance
- The pipeline uses alpha blending and does not write to the depth buffer
- The renderer draws only when it is visible, has frame data, and has an initialized pipeline

## Renderer controls

- `WebGPURenderer` accepts `{ enableEditorOverlays }`; the value must be a boolean and defaults to `false`
- `StartBrowserEditor()` enables the grid for its renderer
- `SetSceneGridVisible(visible)` requires a boolean
- `SetSceneGridCellSize(cellSize)` requires a positive finite number
- Both setter methods throw `Editor overlays are not enabled for this renderer.` if overlays are not enabled
- Both setter methods throw `Renderer is not initialized.` until `WebGPURenderer.Initialize()` creates the grid renderer
- The browser game starts with the grid disabled unless its caller opts in

## Editor controls and synchronization

- `EditorSceneGridSettings` starts visible with a cell size of `1`
- `EditorTransformSnapSettings` starts disabled with a 15-degree rotation step and a Scale step of `0.1`; these values are not saved
- `EditorSceneGridSettings.SetVisible()` and `SetCellSize()` validate input, notify subscribers only when the value changes, and return `false` for unchanged values
- `EditorTransformSnapSettings.SetEnabled()`, `SetRotationStepDegrees()`, and `SetScaleStep()` validate input, notify subscribers only when values change, and return `false` for unchanged values
- The Grid button changes visibility, the size selector changes cell size, and the Snap button toggles transform snapping. The rotation-step selector chooses a degree increment; the Scale step dropdown next to it offers `0.01`, `0.05`, `0.1`, `0.25`, `0.5`, and `1`.
- `EditorSceneGridSync` applies configured visibility only while `EditorPlayModeController` is in `Edit`
- Entering another play mode state hides the grid; returning to `Edit` restores the configured visibility
- `EditorSceneGridControls` disables its two controls outside `Edit` and keeps their settings
- `EditorSnapControls` disables the Snap button and both step selectors outside `Edit` and keeps their values
- The grid and transform controls share the `.editor-viewport-toolbar` layout and control styles
- Sync and controls unsubscribe and remove DOM listeners when disposed
- Renderer update errors are caught and reported through `AstralLogger`

## Current scope

- The grid is a visual editor aid; it does not create entities or physics colliders
- The grid lies on the fixed world plane `y = 0`
- Cell size is provided in world units
- The grid is enabled by default only for the editor runtime

## Source

- `src/graphics/shaders/scene-grid.wgsl`
- `src/graphics/webgpu/webgpu-scene-grid-pipeline-builder.js`
- `src/graphics/webgpu/webgpu-scene-grid-renderer.js`
- `src/graphics/webgpu/webgpu-renderer.js`
- `src/browser/browser-application.js`
- `src/browser/browser-runtime.js`
- `src/editor/state/editor-scene-grid-settings.js`
- `src/editor/state/editor-transform-snap-settings.js`
- `src/editor/scene/editor-scene-grid-sync.js`
- `src/editor/ui/editor-scene-grid-controls.js`
- `src/editor/ui/editor-snap-controls.js`
- `src/editor/main.js`
- `editor.html`
