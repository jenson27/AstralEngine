# Editor Play Mode

## Purpose

`EditorPlayModeController` runs a temporary copy of the active scene in the editor. It provides Play, Pause, Restart, and Stop while preserving the authored scene and its document state. See [Scene Management](../core/SCENE_MANAGEMENT_README.md) and [Sprite Animation Editor](SPRITE_ANIMATION_EDITOR_README.md) for related behavior.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `EditorPlayModeController` | Owns play-mode state and manages the temporary scene copy. |
| `EditorPlayModeToolbar` | Provides the Play, Pause, Restart, and Stop controls. |
| `src/editor/main.js` | Connects the controller to the editor scene runtime and manifest reload. |
| `CreateBrowserSceneManager` | Uses `isSimulationEnabled(scene)` to gate simulation systems when the editor supplies a callback. |

## Controls

The controls are in the center of the editor’s top toolbar. Play starts simulation. Pause toggles between Pause and Resume. Restart loads a fresh play copy. Stop returns to the authored scene.

After Play or Restart succeeds, the editor focuses the game canvas so it can receive gameplay input.

## States

```mermaid
stateDiagram-v2
    edit --> starting: Play
    starting --> playing: copy loaded
    starting --> edit: start fails
    playing --> paused: Pause
    paused --> playing: Resume
    playing --> starting: Restart
    paused --> starting: Restart
    playing --> edit: Stop
    paused --> edit: Stop
```

## System behavior by state

| Systems and work | Edit | Starting | Playing | Paused |
| --- | --- | --- | --- | --- |
| `AngularVelocitySystem`, game `FixedUpdate` systems, physics query sync, `CharacterControllerSystem3D`, `PhysicsSystem3D`, and `SpriteAnimationSystem` | Gated | Gated | Run on the play copy | Gated |
| `TransformSnapshotSystem` | Run | Run | Run | Run |
| `CameraControlSystem` | Gated | Gated | Run on the play copy | Gated |
| Viewport camera | Editor camera | Active scene camera | Play-copy camera | Play-copy camera |
| Audio | No play-copy audio | Suspended | Plays | Suspended |
| PrepareRender systems | Run | Run | Run | Run |
| `Scene.FixedUpdate()` and deferred scene work | Run | Run | Run | Run |

The editor simulation gate is enabled only while Playing and only for the play copy. `CameraControlSystem` follows that gate, so it does not move the authored camera in Edit mode. The viewport uses the editor camera only in Edit mode. Starting uses the active scene camera; Playing and Paused use the play-copy camera. `Scene.FixedUpdate()` continues to run so deferred deletes, reparents, and component removals can flush.

## Viewport camera and pointer lock

The viewport uses the per-scene editor camera in Edit mode. Starting uses the active scene camera; Playing and Paused use the active camera in the play copy. See [Editor Camera](EDITOR_CAMERA_README.md) for camera ownership, controls, and limits.

Canvas pointerdown always focuses the canvas. `BrowserInputSource` requests pointer lock only when `shouldLockPointer()` returns `true`; the editor enables that request only while Playing.

## The play copy

When Play starts, the controller serializes the active authored scene with `EcsDocumentAdapter.Serialize()`. It loads that data into a new scene session with `SceneManager.LoadSceneDataSession(data)` and activates the session as the play copy.

The authored session remains owned by the scene document. Play-time changes belong to the play copy and are discarded on Stop. The authored scene’s undo history, dirty state, file hash, and title stay unchanged. Restart loads another copy from the data captured at Play. Stop reactivates the authored session and disposes the play copy.

The controller keeps the selected entity across Play, Restart, and Stop when that entity exists in the new scene.

## Cue light and canvas focus

The toolbar uses `output[data-role="play-state"]` for the state word and a lamp. The viewport frame shows the active play state.

In Edit mode, the output reads `Editing` and the lamp is an outline. Starting uses a blinking green lamp and reads `Starting`. Playing uses a solid green lamp and a green viewport frame. Paused uses a solid pale lamp and a pale viewport frame.

Reduced motion stops the lamp animation. The Starting lamp uses a dim solid green.

Successful Play and Restart focus the game canvas. This lets the canvas receive gameplay keys without requiring another click.

## Scene actions and asset refresh

While the controller is Starting, Playing, or Paused, scene switching, closing, opening, importing, and creating are locked. Save and Save As are also locked. The editor reports a message when one of these actions is blocked.

Sprite animation tabs remain usable. Play continues in the background while a sprite animation tab is active.

Manifest hot reload is deferred during play mode and resumes after Stop. Unsaved authored changes can also defer reload.

## Browser simulation option

`CreateBrowserSceneManager` accepts the `isSimulationEnabled` option. Its default is `null`, which leaves system registrations unchanged. The game build keeps this default behavior.

When the option is a function, the runtime wraps the simulation systems listed in the table above, including `CameraControlSystem`. It calls the function with the active scene. A wrapped system runs its `FixedUpdate` only when the function returns `true`. `TransformSnapshotSystem` and PrepareRender systems are not gated.

The editor supplies this option from `EditorPlayModeController`. The `StartBrowserGame` entry point does not supply it.

## Known limitations

- Engine elapsed time is not reset when Play starts.
- A delete queued in the same frame as the Play click can still appear in the copy.
- An async inspector edit that is pending when Stop is clicked can fail and log an error.
- The Edit-mode camera pose is not saved. It resets when the editor reloads or a scene session is recreated. See [Editor Camera](EDITOR_CAMERA_README.md).
- A gameplay error stops the engine loop.
- In the editor, a game system registered for both FixedUpdate and PrepareRender is initialized twice.
- In Edit mode, sprites show the first frame of their initial clip.

## Future work

- **Error Pause:** Pause play mode when an error is logged. See Unity’s [Console Window](https://docs.unity3d.com/2022.3/Documentation/Manual/Console.html).
- **Step:** Add a button that advances one fixed step while paused. See Unity’s [Toolbar](https://docs.unity3d.com/2022.3/Documentation/Manual/Toolbar.html).
- **Keyboard shortcuts:** Add shortcuts that avoid browser shortcuts such as Ctrl+P. See Unity’s [Shortcuts Manager](https://docs.unity3d.com/2022.3/Documentation/Manual/ShortcutsManager.html).

## Source

- `src/editor/scene/editor-play-mode-controller.js`
- `src/editor/ui/editor-play-mode-toolbar.js`
- `src/editor/main.js`
- `src/browser/browser-scene-runtime.js`
- `src/browser/browser-application.js`
