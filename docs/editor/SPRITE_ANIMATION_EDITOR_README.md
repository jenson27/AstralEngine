# Sprite Animation Editor

## Purpose

The Sprite Animation Editor creates and edits version 1 sprite animation JSON assets and their manifest entries. It does not change runtime playback behavior or edit frame gameplay actions. See [Sprites](../graphics/SPRITES_README.md), [Asset Browser](ASSET_BROWSER_README.md), and [Editor Panels](PANELS_README.md) for context.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `SpriteAnimationEditorPanel` | Connects sprite animation documents to the editor workspace and views |
| `SpriteAnimationWorkspace` | Opens, creates, saves, reloads, and closes animation documents |
| `SpriteAnimationDocument` | Stores animation data, edit history, dirty state, and loaded textures |
| `SpriteAnimationEditorDocumentController` | Handles save, conflict, overwrite, and unsaved-close actions |
| `SpriteAnimationEditorActionController` | Applies editor actions to documents and the workspace |
| `SpriteAnimationTimelineActionController` | Selects sheet and timeline frames and applies clip and frame edits |
| `SpriteAnimationEditorView` | Renders animation settings, selected frame details, and editor messages |
| `SpriteAnimationSheetGridView` | Displays and selects frames in the sprite sheet grid |
| `SpriteAnimationTimelineView` | Displays clips and frame steps, duration, and preview controls |
| `SpriteAnimationPreviewPlayback` | Plays, pauses, and stops the editor frame preview |
| `EditorDocumentWorkspace` | Activates the open scene or sprite animation document tab |
| `AssetBrowserEntryListView` | Opens a registered sprite animation from the Asset Browser |

## Ownership

- `SpriteAnimationWorkspace` stores open documents by document ID and relative path
- Opening a path that is already open returns its existing document
- `SpriteAnimationDocument` stores edit history, saved data, and decoded texture bitmaps
- Closing a document disposes it, closes its owned bitmaps, and clears its listeners
- The shared `EditorDocumentWorkspace` selects which editor document is visible

## Open and create

1. Double-click or press Enter on a registered sprite animation in the Asset Browser to open it
2. If its path is already open, the editor activates the existing document
3. Use the editor's create action to choose an asset name and sprite sheet image
4. The draft uses `animations/<name>.sprite-animation.json` and asset ID `sprite-animation:<name>`
5. A new draft starts with an `idle` clip and one frame step
6. Names may use letters, numbers, underscores, and hyphens; an existing path or asset ID blocks creation

## Editing

- Change the sprite sheet image and grid dimensions
- Add, rename, and delete clips; the default clip and event-to-clip mappings must remain valid
- Set the default clip, map or remove event mappings, and change whether a clip loops
- Select one or more sheet frames and append them to the selected clip
- Reorder timeline steps, change frame duration, or remove a frame
- Preview the selected clip using its frame durations and loop setting
- Existing frame actions are displayed. Removing a frame or clip with actions requires confirmation
- The editor does not provide controls to create or edit frame action payloads or clip priority and replay settings

## Save and reload

- Saving validates the animation data and writes the JSON file and asset manifest through `SaveAssetTransaction()`
- If the chosen texture is not registered, saving also adds its texture descriptor
- A project file conflict blocks a normal save
- Reloading the latest file discards unsaved editor changes after confirmation
- Overwriting a newer file requires confirmation
- Closing a dirty document asks the user to save, discard, or cancel

## Current scope

- The editor authors sprite sheet animations; it does not preview them in the Asset Browser
- Frame action payloads and clip priority, replay, and return-to-default settings are not editable here
- The editor uses grid-based sprite sheets and does not edit 3D models or skeletal animation

## Source

- `src/editor/sprite-animation/sprite-animation-editor-panel.js`
- `src/editor/sprite-animation/sprite-animation-workspace.js`
- `src/editor/sprite-animation/sprite-animation-document.js`
- `src/editor/sprite-animation/sprite-animation-editor-document-controller.js`
- `src/editor/sprite-animation/sprite-animation-editor-actions.js`
- `src/editor/sprite-animation/sprite-animation-timeline-action-controller.js`
- `src/editor/sprite-animation/sprite-animation-editor-view.js`
- `src/editor/sprite-animation/sprite-animation-sheet-grid-view.js`
- `src/editor/sprite-animation/sprite-animation-timeline-view.js`
- `src/editor/sprite-animation/sprite-animation-frame-renderer.js`
- `src/editor/sprite-animation/sprite-animation-preview-playback.js`
- `src/editor/sprite-animation/sprite-animation-editor-utils.js`
- `src/editor/documents/editor-document-workspace.js`
- `src/editor/panels/asset-browser/asset-browser-entry-list-view.js`
- `src/editor/main.js`
