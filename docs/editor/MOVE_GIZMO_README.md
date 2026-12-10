# Move Gizmo

## Purpose

The move gizmo shows world-axis arrows for the selected entity in the active scene. `EditorMoveGizmo` computes its draw state, and `EditorMoveGizmoInput` connects pointer events to live transform edits. It does not provide rotation, scale, plane handles, local axes, or click-to-select behavior. See [Editor Camera](EDITOR_CAMERA_README.md), [Graphics](../graphics/GRAPHICS_README.md), and [Inspector](INSPECTOR_README.md) for context.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `EditorMoveGizmo.GetDrawState()` / `HitTest()` | Return the current draw state or find the nearest visible arrow |
| `EditorMoveGizmo._FindTargetCamera()` / `_UpdateArrowLayout()` | Resolve the selected target and compute projected arrow positions and visibility |
| `EditorMoveGizmo.SetHoveredAxis()` / `BeginDrag()` / `DragTo()` / `EndDrag()` | Track the active axis and compute world-space drag positions |
| `EditorMoveGizmoInput.Mount()` / `Dispose()` | Connect canvas and window events and finish drag sessions |
| `GetCanvasWindow()` / `SetEventListeners()` | Validate the canvas window and add or remove viewport input listeners |
| `EditorSceneAuthoringController.BeginTransformDrag()` | Start a live transform edit for an entity |
| `EditorSceneAuthoringController.IsBusy` | Reports active history work and pending authoring operations |
| `EditorTransformDragSession.Update()` / `Commit()` / `Cancel()` | Apply, commit, or restore the transform edit |
| `EditorSceneChangePolicy.CanChangeScene()` / `CanStartPlayMode()` | Gate scene changes and Play mode while editor work is active |
| `WebGPURenderer.SetTransformGizmoSource()` | Give the renderer the editor's draw-state source |
| `WebGpuTransformGizmoRenderer.Initialize()` / `SetSource()` / `SetFrame()` / `Draw()` / `ClearFrame()` / `Dispose()` | Create, update, sort, draw, and release gizmo GPU resources |
| `InspectorPanel` | Refresh selected component values every 250 ms while visible |

## Ownership

- `EditorMoveGizmo` reuses one draw-state object and its screen, vector, and ray scratch objects
- `GetDrawState()` returns that same state object on each visible frame; treat it as borrowed read-only data
- `EditorMoveGizmoInput` owns its event listeners and the active drag session until the session ends
- The renderer owns the GPU buffers for the arrow and frame uniforms

## Draw-state contract

The editor gives the renderer a function that returns either the current state or `null`. The renderer reads that function once per frame, after `TransformHierarchySystem` has updated world matrices. A `null` result hides the gizmo.

The state has this shape:

| Field | Meaning |
| --- | --- |
| `origin` | Selected entity's world position as a `Vector3` |
| `axisLength` | Arrow length in world units |
| `visibleAxes` | Visibility flags for world X, Y, and Z, in that order |
| `highlightedAxis` | `0`, `1`, or `2` for the highlighted axis, or `null` |

The active drag axis takes precedence over hover. An axis is highlighted only if the selected axis is visible; if the active axis is hidden, no axis is highlighted.

## Appearance, visibility, and hover

- The gizmo appears only in Edit mode when the selected entity belongs to the active scene and has a `Transform`
- An editor camera and positive viewport size are required; the entity must project beyond the camera's `0.1` near plane
- The arrows follow world X, Y, and Z. They use flat red, green, and blue colors; the highlighted arrow is yellow
- The axes use the shared frozen `Vector3.UnitX`, `UnitY`, and `UnitZ` directions
- The renderer draws visible arrows back-to-front using `origin[axis] - camera[axis]` sort keys; a larger key is farther
- Each arrow is about 100 CSS pixels long. The arrow shape has a shaft and a cone head
- An arrow is hidden when its origin or tip cannot be projected, or when its projected screen length is below `100 × sin(8°)`, about 14 pixels
- The 8-pixel hover tolerance measures distance from the pointer to the projected arrow segment
- Pointer coordinates use the canvas's CSS pixel units, matching `offsetX` and `offsetY`

## Dragging and undo

1. `EditorMoveGizmoInput` starts a drag only in Edit mode, for a left press without Alt, on a hit arrow, with a selection in the active scene
2. `EditorMoveGizmo.BeginDrag()` casts a camera ray through the pointer and finds the closest point between that ray and the selected world axis
3. `EditorMoveGizmo.DragTo()` finds the closest point for each new pointer ray and moves the entity along the change in axis parameter
4. `EditorTransformDragSession.Update()` converts the world-space position change into parent space with the inverse parent world matrix. It keeps the entity's rotation and scale
5. Releasing the pointer commits one `Move Transform` undo entry when the position changed. Returning to the original position creates no entry

If the ray and axis are nearly parallel, `BeginDrag()` returns `false` and no authoring session is opened. A nearly parallel ray during `DragTo()` skips that update.

On commit, `EditorTransformDragSession.Commit()` calls `onEnd` to release the pending-operation busy count before it calls `onCommit` to record the undo entry. It records no entry when the position did not change.

## Snapping

- Snapping rounds the absolute world coordinate on the dragged axis to the nearest multiple of the scene grid `CellSize`; the other two coordinates stay unchanged
- Snapping works when the grid is hidden because it uses the configured cell size, not grid visibility
- A drag snaps when `IsSnapEnabled` differs from the Ctrl key state. With the Snap toggle off by default, hold Ctrl to snap; when the toggle is on, hold Ctrl to move freely. A Ctrl change takes effect on the next pointer move
- `SnapToStep()` uses 12 significant digits to remove floating-point noise. For an unparented entity, the snapped world position is written directly to its local position, keeping the snapped coordinate clean. For a parented entity, converting the snapped world position through the parent transform can produce a non-round local coordinate
- Snapping applies only to gizmo position drags; it does not apply to Inspector fields, rotation, or scale. The 12-significant-digit result loses precision for coordinates of `1e12` or more. The Snap toggle is not saved

## Design choices and tradeoffs

- **World axes.** The arrows stay aligned with the scene grid and ignore entity rotation; local-axis moves are not available
- **Screen-sized arrows.** The editor camera scales their world length by view depth; their apparent length stays stable as the camera moves
- **Ray-to-axis closest points.** Dragging needs no fixed plane; a nearly parallel pointer ray cannot produce an update

## Cancel and busy behavior

A drag is canceled by Escape, a right-button press during the drag, `pointercancel`, lost pointer capture, window blur, leaving Edit mode, a selection change, or editor disposal. An error from `EditorTransformDragSession.Update()` is logged and also cancels the drag. A pointer-capture failure is logged as a warning; the drag can continue.

`EditorSceneAuthoringController.IsBusy` is true while history is busy or authoring operations are pending. An active drag session counts as pending authoring work:

- Other scene-authoring edits are rejected with a wait message until the drag ends
- Scene changes are blocked while authoring is busy or Play mode is active
- Starting Play mode also requires history and the scene workspace to be idle
- Ctrl+S during a drag saves the current mid-drag position
- The visible Inspector refreshes every 250 ms, so it may show a drag update on its next refresh

## Current scope

- The gizmo uses world axes only; it has no plane handles, local axes, or click-to-select behavior
- Rotate and scale gizmos are not built

## Source

- `src/editor/viewport/editor-move-gizmo.js`
- `src/editor/viewport/editor-move-gizmo-input.js`
- `src/editor/scene/entity-world-position.js`
- `src/editor/viewport/viewport-input.js`
- `src/editor/scene/editor-transform-drag-session.js`
- `src/editor/scene/editor-scene-change-policy.js`
- `src/editor/panels/inspector/panel.js`
- `src/editor/scene/scene-authoring-controller.js`
- `src/editor/viewport/editor-camera.js`
- `src/math/ray3.js`
- `src/math/snap.js`
- `src/graphics/webgpu/webgpu-renderer.js`
- `src/graphics/webgpu/webgpu-transform-gizmo-renderer.js`
- `src/graphics/shaders/transform-gizmo.wgsl`
- `src/editor/main.js`
