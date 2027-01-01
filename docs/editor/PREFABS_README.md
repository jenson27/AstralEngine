# Prefabs

## Purpose

The editor saves a selected entity and its descendants as a prefab document. The Asset Browser can place an unlinked copy in the active scene. Prefabs have no game runtime API. See [Asset Browser](ASSET_BROWSER_README.md) and [Serialization](../serialization/SERIALIZATION_README.md) for context.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `EcsDocumentAdapter.SerializePrefab()` | Serializes one entity subtree as a prefab document |
| `ValidatePrefabDocument()` | Validates the prefab format, entities, hierarchy, and asset references |
| `CreatePrefabInstance()` | Creates new entity UUIDs and rewrites internal parent references |
| `EditorPrefabController.GetSaveBlockMessage()` / `GetPlaceBlockMessage()` | Returns the current block message for each action |
| `EditorPrefabController.OpenSaveDialog()` / `SaveSelection()` | Opens the save dialog and creates a new prefab file |
| `EditorPrefabController.PlacePrefab()` / `Subscribe()` | Reads and places a prefab and subscribes to play-mode changes |
| `EditorPrefabController.Mount()` / `Dispose()` | Connects and removes save button and dialog event handlers |
| `PrefabSaveDialog.IsAvailable` / `IsOpen` | Reports dialog availability and open state |
| `PrefabSaveDialog.Open()` / `ShowMessage()` / `Close()` | Opens the dialog and updates its message |
| `PrefabSaveDialog.Mount()` / `Dispose()` | Adds and removes the dialog click listener |
| `SceneAuthoringController.PlacePrefab()` | Acquires assets, builds components, adds the subtree, and records undo |
| `AssetBrowserPanel({ prefabPlacement })` | Connects prefab placement actions to the Asset Browser |
| `AssetBrowserDetailsView` | Shows the placement button for a selected prefab file |

## Prefab document

- `format` - The string `"astral-prefab"`
- `version` - The number `1`
- `rootEntityId` - The UUID of the subtree root
- `assets` - A sorted list of asset IDs referenced by the entity components
- `entities` - A non-empty array of scene-shaped entity records in pre-order

Each entity record uses the scene entity shape: `name`, `id`, and `components`. It can also contain `active: false`. A component record can contain `enabled: false`. The root entity has no `parent` component. Each other entity has a `parent` component that links it to an entity in the prefab.

Prefab files use paths under `assets/prefabs/` and end in `.prefab.json`. Saving a prefab does not add it to `asset-manifest.json`. The Asset Browser identifies the file by its name.

## Save flow

1. The editor File menu contains **Save as Prefab**. The button is enabled only when play mode is stopped, scene authoring is not busy, and the current selection belongs to the active scene.
2. When enabled, the button title is `Save the selected entity and its children as a prefab.` When blocked, the button is disabled and its title shows the blocking message.
3. The save button uses these block messages:
   - `Stop play mode to save a prefab.`
   - `Wait for the current editor action to finish.`
   - `Select an entity to save as a prefab.`
4. Clicking the button checks the same conditions again. The dialog suggests `prefabs/<safe entity name>.prefab.json`. It replaces characters that are invalid in a file name with `_`, removes trailing dots and spaces, and uses `prefab` if the name is empty.
5. The dialog shows `Save under assets/prefabs. Existing files are not replaced.` It trims the entered path. If the path does not start with `prefabs/`, the dialog adds that prefix.
6. The path must be relative to `assets/`, use `/` separators, start with `prefabs/`, and end with the lowercase suffix `.prefab.json`. Nested folders are allowed. Absolute paths, backslashes, and empty, `.` or `..` path segments are rejected.
7. The save action is blocked while the scene has pending parent changes. It is also blocked when an entity in the selected subtree is pending destruction. Both cases show `Wait for the scene update to finish before saving this prefab.`
8. If the path does not end with `.prefab.json`, the dialog shows `Use a .prefab.json file name.`
9. The controller creates a new project JSON file. It does not replace an existing file. A path conflict shows `A prefab already exists at this path. Choose another name.`
10. After a successful save, the controller dispatches the project-assets-changed event. The Asset Browser refreshes its file listing.

Other save failures show `Prefab save failed: <error>`. A successful save reports `Saved <relative path>.`

## Placement flow

1. When a `.prefab.json` file is selected and `prefabPlacement` is supplied, the details pane shows **Place in Active Scene**.
2. The button is disabled when placement is blocked. Its title shows the block message:
   - `Stop play mode to place a prefab.`
   - `Wait for the current editor action to finish.`
   - `Open a scene to place a prefab.`
3. When the designer clicks the button, the controller checks the block conditions again. It reads and parses the file, then validates the prefab document.
4. `CreatePrefabInstance()` gives every entity a new UUID and rewrites each child’s parent UUID. It rejects invalid or duplicate generated UUIDs.
5. `SceneAuthoringController.PlacePrefab()` acquires every asset in the prefab’s `assets` list. It then builds all component instances and entity snapshots before it changes the scene.
6. The controller checks that the same scene is still active. It adds the root at the scene root, restores the child links and entity states, records one undo step labeled `Place <root name>`, and selects the root.
7. If validation, asset acquisition, or component creation fails, the scene is unchanged. If adding the subtree fails, the authoring controller removes the entities it created.

The browser shows `Placing prefab…` while the action runs. On success it shows `Placed <root name> in <scene name>.` On failure it shows `Could not place prefab: <error>`.

## Rules

- Inactive entities and disabled components stay inactive or disabled in the copy
- Camera components are copied, but a copied camera does not become the active camera
- Entity names stay the same
- The prefab root has no parent in the document or in the placed copy

## Current scope

- Placed copies are unlinked. Later prefab file edits do not change them
- The root keeps its local `Transform` values. If the saved root was a child, its placed world position can differ
- Prefabs are editor-only. The game runtime has no prefab API
- The save check for pending parent changes applies to the whole scene
- The Place button rechecks the current block state when clicked
- The editor has no prefab drag and drop or prefab editing mode

## Source

- `editor.html`
- `src/editor/main.js`
- `src/editor/prefabs/editor-prefab-controller.js`
- `src/editor/prefabs/prefab-save-dialog.js`
- `src/editor/scene/editor-scene-change-policy.js`
- `src/editor/scene/scene-authoring-controller.js`
- `src/editor/shared/project-file-name.js`
- `src/editor/documents/project-json-file-store.js`
- `src/editor/panels/asset-browser/asset-browser-panel.js`
- `src/editor/panels/asset-browser/asset-browser-model.js`
- `src/editor/panels/asset-browser/asset-browser-details-view.js`
- `src/serialization/adapters/ecs-document-adapter.js`
- `src/serialization/prefab-document.js`
- `server/project-json-api.cjs`
- `server/asset-directory-api.cjs`
