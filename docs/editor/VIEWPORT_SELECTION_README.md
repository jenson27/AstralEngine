# Viewport Selection

## Purpose

Viewport selection turns a short left click into a selection in Edit mode. `EditorViewportPicker` checks the active scene's rendered meshes, model primitives, and sprites. It does not pick cameras, lights, or empty entities. See [Editor Camera](EDITOR_CAMERA_README.md) and [Transform Gizmo](TRANSFORM_GIZMO_README.md) for viewport context.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `EditorViewportSelectInput` / `Mount()` / `Dispose()` | Add and remove click, movement, cancellation, and blur listeners |
| `EditorViewportPicker.Pick()` | Cast a camera ray and return the nearest hit entity, or `null` |
| `GetBillboardCameraAxes()` / `ComputeSpriteBillboard()` | Return the shared camera axes and billboard rectangle data used by rendering |
| `SceneHierarchyPanel` | Refresh the hierarchy, scroll the selected row into view, and clear selection on an empty-area click |

## Click handling

- Selection input runs only in Edit mode
- A press must use the left button, must not hold Alt, and must not hit a gizmo handle
- The pointer must move less than 4 CSS pixels from press to release; movement of 4 pixels or more cancels the click
- A second eligible pointer cancels the pending click; selection resumes after all active pointers are released and a new click starts
- Pointer cancel and window blur clear the pending click
- The input does not prevent the browser default action or capture the pointer
- On release, a hit selects that entity in the active scene; a `null` hit clears the current selection
- Errors from picking or selecting are logged; a picking error leaves the current selection unchanged

## Pickable objects and hit order

`EditorViewportPicker` checks the same active component sets as `RenderSystem`:

1. Entities with `Transform` and `MeshRenderer`
2. Entities with `Transform` and `ModelRenderer`, testing each primitive
3. Entities with `Transform`, `SpriteRenderer`, and `SpriteAnimator`

The nearest hit wins: the picker returns the entity for the smallest ray parameter `t` at or beyond the ray origin. Equal parameters keep the first hit in mesh, model, sprite query order. Singular entity or primitive transforms are skipped.

For meshes, the picker transforms the world ray into local space with the inverse affine world matrix, then calls `Mesh.IntersectRay()`. Model primitives use the inverse of the entity world matrix multiplied by the primitive transform. The local ray direction is not normalized, so hit parameters remain comparable across spaces.

`Mesh.IntersectRay()` checks the mesh bounds first, then tests its triangles from either side. Dense meshes take longer because picking tests every triangle after the bounds check.

## Sprite rectangles

The picker uses `ComputeSpriteBillboard()` and `GetBillboardCameraAxes()` from `sprite-billboard.js`. It builds the four corners from the billboard position, camera-facing axes, dimensions, and pivot. It tests the rectangle as two triangles. A pixel's transparency does not affect picking, so transparent pixels inside the rectangle count as hits.

## Empty space and hierarchy behavior

A viewport click that misses a pickable object clears the current selection. `SceneHierarchyPanel` does not select the active camera. It keeps a selection only when the selected entity belongs to the active scene and exists there. A null selection stays null, and a stale selection is cleared.

A click in Hierarchy space outside the toolbar and every entity row clears the selection. Clicks in the toolbar, including the scene-name label and Create button, do not clear the selection. Clicking an entity row selects that entity.

When selection changes, the Hierarchy refreshes and scrolls the selected row into view using nearest scrolling. Its periodic refresh does not scroll the row.

Clicking a child selects that child directly. Picking does not select its parent first.

## Current scope

- Cameras, lights, and entities without a supported renderer cannot be picked
- Transparent sprite pixels count as hits
- Viewport misses clear the current selection; empty Hierarchy clicks clear it
- Child hits select the child
- Picking checks every mesh triangle after the bounds check, so dense meshes can take longer

## Source

- `src/editor/viewport/editor-viewport-picker.js`
- `src/editor/viewport/editor-viewport-select-input.js`
- `src/editor/viewport/entity-render-bounds.js`
- `src/editor/panels/scene-hierarchy-panel.js`
- `src/graphics/mesh.js`
- `src/graphics/model-asset.js`
- `src/graphics/sprite-billboard.js`
- `src/math/matrix4.js`
- `src/math/ray3.js`
- `src/math/bounds3.js`
