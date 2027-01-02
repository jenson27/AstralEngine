# Transform Gizmo

## Purpose

The transform gizmo provides Move, Rotate, and Scale tools for the selected entity in the active scene while the editor is in Edit mode. `EditorGizmoTarget` resolves the shared target, and `EditorTransformGizmoInput` connects pointer events to live transform edits. The Inspector remains the place to enter exact transform values. See [Editor Camera](EDITOR_CAMERA_README.md), [Graphics](../graphics/GRAPHICS_README.md), [Scene Grid](../graphics/SCENE_GRID_README.md), and [Inspector](INSPECTOR_README.md) for context.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `EditorTransformToolState` | Stores the active Move, Rotate, or Scale tool and notifies subscribers |
| `EditorTransformToolControls` | Connects the tool buttons and W/E/R shortcuts to tool state |
| `EditorGizmoTarget.Resolve()` | Resolves the selected entity, scene, camera, viewport dimensions, `worldUnitsPerPixel`, and `worldRotation` |
| `EditorMoveGizmo` | Computes world-axis arrow layout, hover, and move drag positions |
| `EditorRotateGizmo` | Computes world-axis ring layout, hover, and rotation drag angles |
| `EditorScaleGizmo` | Computes local-axis handle and centre-cube layout, hover, and scale drag values |
| `gizmo-shared.js` | Shares gizmo sizing, world axes, the identity orientation, the axis handle layout and hit test, the highlight rule, hit distance, and axis validation |
| `EditorTransformGizmoInput` | Routes pointer and window events to the active gizmo and authoring session |
| `EditorTransformDragSession` | Applies, commits, or cancels one live position, rotation, or scale edit |
| `EditorTransformSnapSettings` | Stores the Snap toggle and rotation and scale steps in memory |
| `EditorSnapControls` | Connects the Snap button and rotation and scale-step selectors to snap settings |
| `EditorSceneAuthoringController.BeginTransformDrag()` | Starts a live transform edit for an entity |
| `ReadEntityWorldPoseInto()` | Computes the selected entity's world position and rotation through its parent chain |
| `WebGpuTransformGizmoRenderer` | Draws arrow, ring, and scale-handle state on top of the scene |
| `GetCanvasWindow()` / `SetEventListeners()` | Validate the canvas window and manage viewport input listeners |

## Tools and shortcuts

- The Move, Rotate, and Scale controls are icon buttons. Their accessible names and the W, E, and R shortcuts stay the same.
- The Move, Rotate, and Scale buttons select their tool and expose the current choice through `aria-pressed`; the buttons are disabled outside Edit mode
- `W` selects Move, `E` selects Rotate, and `R` selects Scale when Edit mode is active, the canvas has focus, the key is not repeated, no Ctrl, Meta, or Alt modifier is held, and no camera or gizmo drag is active
- The shortcut handler prevents the key's default action only when those conditions pass
- W and R also control fast camera movement during a right-button drag; the camera-drag check keeps those inputs separate from the tool shortcuts

## Adding a tool

Add one value to `TransformTool`, one row to `TOOL_CONTROLS`, one button in `editor.html`, and one gizmo in the `gizmos` map in `src/editor/main.js`. Register any new geometry in `GIZMO_SHAPES` and set the gizmo to `null` in `DisposeEditor()`.

## Shared target and input

- `EditorGizmoTarget.Resolve()` returns `null` unless the editor is in Edit mode, the selection belongs to the active scene and has a `Transform`, a scene camera exists, the canvas has positive dimensions, and the target is in front of the camera
- On success, `Resolve()` returns a reused result with the scene, entity ID, world origin and rotation, camera, viewport dimensions, and `worldUnitsPerPixel`
- `worldUnitsPerPixel` is the number of world units represented by one CSS pixel at the target depth; all three gizmos use it to size their handles
- All gizmos use the same target object and world position; Scale also uses its world rotation to orient its handles
- `EditorTransformGizmoInput` sends pointer input to the gizmo selected by `EditorTransformToolState`
- A drag starts on a left press without Alt over a visible handle; the input opens one authoring session and captures the pointer
- Pointer release commits the edit. Escape, a right-button press, pointer cancellation, lost pointer capture, window blur, a tool or selection change, leaving Edit mode, or disposal cancels it
- A committed drag creates one undo entry only when the transform changed
- The active drag handle takes highlight precedence over pointer hover

## Move

- The Move gizmo shows red, green, and blue arrows for world X, Y, and Z. Entity rotation does not change their axes
- Each arrow stays about 100 CSS pixels long at the target depth. It is hidden if its projected length is below about 14 pixels or its origin or tip cannot be projected
- Hover uses an 8-pixel tolerance around the projected arrow segment
- On pointer-down, the gizmo finds the closest points between the camera ray and the selected world-axis line. Each pointer move uses the change in that line parameter to change only the selected world coordinate
- For a parented entity, the parent chain is composed from the root to the direct parent with 64-bit JavaScript number values in `Matrix3` and `Vector3`, rather than the `Float32Array` world matrix. If the parent world linear map is `A` and its translation is `t`, the child local position is `inverse(A) × (worldPosition - t)`
- An unparented entity stores the world position directly as its local position. For parented Move, local position components with a magnitude below `1e-9` world units become `0`; other components are rounded to 12 significant digits
- A singular parent world map cannot be inverted, so the drag cannot start

## Rotate

- The Rotate gizmo shows three rings around world X, Y, and Z through the selected entity's world position. Each ring has an apparent radius of about 100 CSS pixels
- The renderer discards fragments on the far half of a ring, with a small clipping tolerance. Hit testing also ignores back-facing ring segments. Hover uses an 8-pixel tolerance around the sampled, projected ring segments
- On pointer-down, the gizmo stores the nearest ring segment's normalized screen tangent and the pointer position. For pointer displacement `(dx, dy)` and tangent `(tx, ty)`, the angle in radians is `((dx × tx) + (dy × ty)) / 100`. The 100-pixel divisor is the gizmo's nominal radius
- The drag applies a quaternion rotation around the chosen world axis through the entity's world position
- With a parent, the local rotation is `(P⁻¹ × D × P) × L`, where `P` is the accumulated parent rotation, `D` is the world-axis delta rotation, and `L` is the starting local rotation. Parent scale is not included in this rotation conversion
- Each non-zero rotation update chooses the Euler representation nearest to the previous frame's values with `ToEulerNearInto()`. Euler components with a magnitude below `1e-9` degrees become `0`; other components are rounded to 12 significant digits before conversion back to radians. An exactly zero angle restores the starting rotation exactly
- Near ±90° on the Y Euler angle, X and Z can trade values because of gimbal lock. The represented rotation remains correct
- Under a non-uniformly scaled parent, a child can turn around an axis slightly off the requested world axis because the parent rotation conversion does not include scale

## Scale

- The Scale gizmo has one handle along each of the entity's local X, Y, and Z axes, plus a centre cube. The handles turn with the entity's world rotation.
- For an axis drag, the projected handle direction is normalized in screen space. The gizmo computes `factor = 1 + dot(pointer displacement, direction) / projected handle length`, then applies it to the selected scale component.
- The centre cube uses the same factor formula with screen-up-right direction `(1/√2, -1/√2)` and a 100-pixel drag length: `factor = 1 + (dx/√2 - dy/√2) / 100`. It applies this factor to all three starting scale components.
- Scale magnitude has a minimum of `0.01`. A drag preserves the starting sign for each axis, so mirrored axes stay mirrored. An axis that starts at exactly zero becomes positive and jumps to `0.01` when dragged.
- Scale axes that a drag does not change keep their exact values; changed values are rounded to 12 significant digits.
- With snapping enabled, axis drags snap the resulting scale magnitude to the Scale step. Centre-cube drags snap the common factor to the Scale step, then apply that factor to each starting component.
- The gizmo is hidden for the active camera and every entity in its parent chain.
- Under a non-uniformly scaled parent, handles use only the rotation part of the world pose. They can point slightly off the entity's true axes.
- At the `0.01` minimum, a centre-cube drag can change the proportions because each component is clamped separately.

## Snapping

- `EditorTransformSnapSettings` starts with snapping disabled, a rotation step of 15 degrees, and a Scale step of `0.1`. The Grid size remains in `EditorSceneGridSettings`
- The Snap button toggles snapping; the rotation-step selector offers 5°, 10°, 15°, 30°, 45°, and 90°, and the Scale step selector offers `0.01`, `0.05`, `0.1`, `0.25`, `0.5`, and `1`. These controls are disabled outside Edit mode and keep their in-memory values
- Ctrl inverts the Snap toggle while dragging. When snapping is active, Move rounds the absolute world coordinate on the dragged axis to the nearest multiple of the scene grid cell size
- Rotate converts the drag angle to degrees, rounds it to the selected step with `SnapToStep()`, then converts it back to radians
- Scale axis drags snap the resulting component value; centre-cube drags snap the common factor
- Move snapping uses the cell size even when the grid is hidden. Snapping does not apply to Inspector edits

## Current scope

- Rotation uses world axes only. There is no view ring, free rotation, or local-axis rotation
- Move has no plane handles or click-to-select behavior
- Tool choice, the Snap toggle, the rotation step, and the Scale step are not saved

## Source

- `src/editor/viewport/editor-gizmo-target.js`
- `src/editor/viewport/gizmo-shared.js`
- `src/editor/viewport/editor-move-gizmo.js`
- `src/editor/viewport/editor-rotate-gizmo.js`
- `src/editor/viewport/editor-scale-gizmo.js`
- `src/editor/viewport/editor-transform-gizmo-input.js`
- `src/editor/viewport/viewport-input.js`
- `src/editor/state/editor-transform-tool-state.js`
- `src/editor/state/editor-transform-snap-settings.js`
- `src/editor/ui/editor-transform-tool-controls.js`
- `src/editor/ui/editor-snap-controls.js`
- `src/editor/scene/entity-world-position.js`
- `src/editor/scene/editor-transform-drag-session.js`
- `src/editor/scene/scene-authoring-controller.js`
- `src/editor/main.js`
- `src/editor/viewport/editor-camera.js`
- `src/math/matrix3.js`
- `src/math/vector3.js`
- `src/math/quaternion.js`
- `src/math/euler.js`
- `src/math/snap.js`
- `src/graphics/primitives/arrow.js`
- `src/graphics/primitives/ring.js`
- `src/graphics/primitives/scale-handle.js`
- `src/graphics/primitives/primitive-utils.js`
- `src/graphics/webgpu/webgpu-transform-gizmo-renderer.js`
- `src/graphics/shaders/transform-gizmo.wgsl`
