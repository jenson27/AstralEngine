# Editor Camera

## Purpose

The editor camera supplies the Edit-mode viewport view. It keeps a separate pose and does not change or save the authored scene camera. The renderer uses the active scene camera in Starting, Playing, and Paused. See [Editor Play Mode](PLAY_MODE_README.md) for the state behavior.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `EditorCamera` / `GetView()` | Stores the pose, focus point, distance, and fly speed; returns the camera view. |
| `EditorCamera.CopyPositionInto(out)` | Copies the camera position into a caller-provided `Vector3` and returns it. |
| `EditorCamera.Look()`, `Orbit()`, `Pan()`, `Dolly()`, `Fly()`, `ChangeFlySpeed()`, and `Frame()` | Apply the camera pose changes used by the controls. |
| `ComputeEntityRenderBounds()` | Combines the selected entity's enabled mesh, model, and sprite bounds for framing. |
| `ScreenPointToRayInto()` / `GetViewDepth()` / `GetWorldUnitsPerPixel()` / `WorldToScreenInto()` | Convert between viewport pixels, world rays, view depth, and world units per pixel. |
| `EditorSceneCameras.GetView()` / `Find()` | Provides the Edit-mode view and retrieves a cached camera without creating one. |
| `EditorCameraInput.Mount()` / `Dispose()` | Adds and removes the pointer, keyboard, and play-mode listeners. |
| `GetCanvasWindow()` / `SetEventListeners()` | Validate the canvas window and add or remove viewport input listeners. |
| `EditorCameraFlyLoop` | Tracks fly keys during a right drag and calls `Fly()` once per animation frame when movement input is active. |
| `RenderSystem.getViewCamera` | Uses a provided `Camera` and `Matrix4` view or falls back to the active scene camera. |
| `BrowserInputSource.shouldLockPointer` | Controls whether a canvas pointerdown requests pointer lock. |

## Ownership and starting pose

- `EditorSceneCameras` stores cameras in a `WeakMap` keyed by scene object, which gives each open scene session its own camera
- Each scene tab has a separate scene session and editor camera
- The first Edit-mode view for a scene copies its active camera `Transform.WorldMatrix` pose
- The editor camera copies position, yaw, and pitch; it ignores roll
- `EditorCamera` takes a `Vector3` position; `Position`, `Pivot`, and `Forward` return `Vector3` copies; `CopyPositionInto(out)` writes the position into a reusable vector; `Frame()` takes a `Vector3` point
- `EditorCamera` owns its `Camera` and reusable `Matrix4`; `GetView()` returns a stable object that references them
- The editor camera pose stays in memory. It is not part of the scene document or scene serialization
- When a scene session is released and no other code holds its camera, the weakly keyed camera can be collected
- If the active scene camera has no `Transform`, `EditorSceneCameras` returns `null` and normal scene-camera validation reports the error

## Projection and focus

The editor camera uses these `Camera` settings:

| Setting | Value |
| --- | --- |
| `projectionType` | `perspective` |
| `fieldOfView` | `Math.PI / 3` (60 degrees) |
| `orthographicSize` | `5` (unused while projection is perspective) |
| `nearPlane` | `0.1` |
| `farPlane` | `1000` |

The camera looks at a focus point, also called its pivot. Its position is `pivot - forward × focusDistance`. The default focus distance is 10 units.

- Look changes yaw and pitch while keeping the camera position fixed; the pivot follows the new forward direction
- Orbit keeps the pivot and focus distance fixed while the camera position moves around the pivot
- Pan moves the pivot and camera together in the camera plane
- Dolly changes focus distance while keeping the pivot fixed
- Fly moves the camera position and pivot together
- Frame moves the pivot to the selected entity's render-bounds center when it has render bounds; otherwise, it uses the entity's world position
- For render bounds, framing uses half the bounds' diagonal as the radius and sets focus distance to `radius / sin(fieldOfView / 2)`; the distance is clamped from 0.1 to 1000 units
- Frame uses the 5-unit fallback when no radius is supplied or the radius is zero or negative

## Projection helpers

These helpers use screen coordinates and viewport dimensions supplied by the caller. In the editor, pointer offsets and `canvas.clientWidth` / `canvas.clientHeight` use CSS pixels.

- `ScreenPointToRayInto(screenX, screenY, width, height, outRay)` writes a ray from the camera position through the screen point, with a normalized direction
- `GetViewDepth(point)` returns the point's signed distance along camera forward
- `GetWorldUnitsPerPixel(viewDepth, height)` returns the world-space height of one pixel at that depth
- `WorldToScreenInto(point, width, height, outScreen)` writes screen pixels and returns `true`; it returns `false` when depth is not beyond the `0.1` near plane
- The projection helpers throw `RangeError` when a required viewport dimension is not greater than zero
- The `Into` helpers write into caller-provided objects. These methods do not allocate or change the camera pose or world matrix

## Controls

Camera controls work only in Edit mode.

- Right-drag looks around
- While holding the right mouse button, W/A/S/D fly forward, left, back, and right
- While holding the right mouse button, Space flies up; ShiftLeft or ShiftRight flies down
- Hold R while flying to move three times faster
- Fly speed starts at 5 units per second and is clamped from 0.1 to 100
- Middle-drag pans
- Alt + left-drag orbits
- The wheel dollies toward or away from the pivot unless the right mouse button is held
- During a right drag, the wheel changes fly speed. Scrolling down reduces speed; scrolling up increases it
- When vertical wheel delta is zero, the editor uses horizontal wheel delta
- A non-repeated F keydown frames the selected entity in the active scene when the canvas is focused and no Ctrl, Meta, or Alt modifier is held; entities with mesh, model, or sprite bounds frame by size
- Plain left-drag remains available to the gizmo
- The canvas context menu is prevented
- Pointer capture and release failures are logged as warnings through `AstralLogger`

The editor reads these keyboard events directly. It does not use `InputManager` or the game input map.

## Known limitations

- The editor camera pose is not saved. It resets when the editor reloads or a scene session is recreated
- The editor camera is always perspective
- Dolly stops at 0.1 units from the pivot
- The scene camera has no icon or frustum in the viewport

## Source

- `src/editor/viewport/editor-camera.js`
- `src/editor/viewport/editor-scene-cameras.js`
- `src/editor/viewport/editor-camera-input.js`
- `src/editor/viewport/entity-render-bounds.js`
- `src/editor/viewport/viewport-input.js`
- `src/editor/viewport/editor-camera-fly-loop.js`
- `src/editor/scene/editor-play-mode-controller.js`
- `src/editor/main.js`
- `src/systems/render-system.js`
- `src/browser/browser-scene-runtime.js`
- `src/browser/browser-application.js`
- `src/platform/browser-input-source.js`
- `src/components/graphics/camera.js`
- `src/math/matrix4.js`
- `src/math/bounds3.js`
- `src/math/vector3.js`
- `src/math/ray3.js`
