# Model Animator

## Purpose

`ModelAnimator` stores one entity's model animation settings and playback state. `ModelAnimationSystem` advances playback, and `ModelPoseSystem` prepares a pose before `RenderSystem` draws the model. Clips animate translation, rotation, and scale of nodes in the same GLB as the model. The renderer applies joint matrices to skinned primitives. See [Model Renderer](MODEL_RENDERER_README.md), [GLB Assets](../../graphics/GLB_ASSETS_README.md), and [Graphics](../../graphics/GRAPHICS_README.md) for context.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `ModelAsset.CreatePose()` / `GetClip()` | Creates model poses and returns clips by name |
| `AnimationClip.Name` / `Duration` / `SampleInto(time, pose)` | Exposes clip data and samples channels |
| `ModelPose.ResetToRest()` / `CopyFrom()` / `Blend()` / `UpdateMatrices()` / `GetNodeMatrix()` / `GetJointMatrices()` | Resets and blends poses, builds matrices, and exposes node or joint data |
| `ModelAnimator.InitialClip` / `Loop` / `Speed` / `Pose` / `State` | Exposes settings, evaluated pose, and playback state |
| `ModelAnimator.Play()` / `Stop()` / `Step()` / `CapturePrevious()` / `EvaluatePose()` | Controls playback and evaluates the current pose |
| `modelAnimator` scene codec | Serializes initial clip, loop, and speed with component version `1` |
| `ModelAnimationSystem.Initialize()` / `FixedUpdate()` / `Shutdown()` | Manages animator state, commands, and playback |
| `ModelAnimationSnapshotSystem.FixedUpdate()` | Captures previous playhead and fade values for interpolation |
| `ModelPoseSystem.PrepareRender()` | Evaluates active animator poses before rendering |
| `RenderSystem.PrepareRender()` | Builds static and skinned model render items from node and joint poses |
| `CreateModelAnimator()` / `ModelAnimatorInspector` | Creates the component and edits its fields |
| `ModelRendererInspector` | Refreshes the animator fields when the model changes |

## Ownership

- `ModelAsset` owns its node data, clips, and shared `RestPose`; the scene asset scope keeps the model handle loaded
- Each `ModelPose` owns its TRS arrays and matrices
- `ModelAnimator` creates an active pose for its model and three fade poses when needed. A model change replaces the active pose and clears fade state; fade poses for another model are replaced when the next fade begins
- `ModelPoseSystem` and `RenderSystem` use the current model and pose while preparing a frame; they do not own them

## Scene data

```json
{
  "typeId": "modelAnimator",
  "version": 1,
  "data": { "initialClip": "Walk", "loop": true, "speed": 1 }
}
```

- `initialClip` is a clip name. The serializer omits it when it is `null`
- `loop` controls the initial clip and defaults to `true`
- `speed` is a finite number greater than or equal to `0` and defaults to `1`
- `modelAnimator` requires `Transform` and `ModelRenderer`. It reads the model from the renderer's handle and adds no asset reference
- Playback state is not serialized. The initial clip starts on the first fixed update in game runtime or when editor Play mode starts

## Model data and clip loading

- `ModelAsset.Nodes` contains the selected scene's nodes in parent-first order, including nodes without meshes
- Each node stores its name, parent index, and either a matrix or translation, rotation, and scale
- `RootTransform` stores the import root from `importScale`; `primitive.nodeIndex` identifies the node that owns each primitive
- `RestPose` is shared by the model and must not be changed. `CreatePose()` returns a separate pose at rest
- `ClipNames` lists the model's clips in load order. `GetClip(name)` returns `null` for an unknown name
- Clips come from the `animations` array in the same GLB as the model
- An unnamed clip gets `animation-<index>`. A later duplicate gets `<name>-<index>` and a warning
- A clip with no valid channels is skipped with a warning
- Channels for nodes outside the selected scene and channels that target morph `weights` are skipped with a warning
- A channel can animate node translation, rotation, or scale. Its sampler uses `STEP`, `LINEAR`, or `CUBICSPLINE`; an omitted interpolation mode uses `LINEAR`
- A channel that targets a matrix node, has non-finite or non-increasing times, has a mismatched output count, or uses another interpolation mode fails the GLB load
- Clip duration is the largest last key time among its valid channels

## Game API

`game.CreateSystems()` receives a frozen `modelAnimation` object:

```js
modelAnimation.Play(entityId, "Walk", {
    loop: true,
    speed: 1,
    fadeSeconds: 0,
    restart: false,
});
modelAnimation.Stop(entityId, { fadeSeconds: 0 });
modelAnimation.GetState(entityId);
// -> { clipName, time, duration, loopCount, isPlaying } or null
```

- `Play()` defaults to `loop: true`, `speed: 1`, `fadeSeconds: 0`, and `restart: false`; `Stop()` defaults to `fadeSeconds: 0`
- `Play()` and `Stop()` queue commands. `ModelAnimationSystem` applies them in the same fixed update before it steps animators
- `GetState()` returns a new object for the state after the most recent completed model-animation update. It returns `null` when the entity has no active, enabled `modelAnimator`
- At rest, the state is `{ clipName: null, time: 0, duration: 0, loopCount: 0, isPlaying: false }`
- Times are in seconds
- Invalid entity IDs, empty clip names, unknown option names, and invalid option values throw `TypeError` or `RangeError`
- A command for a missing entity, inactive animator, or unknown clip is dropped and logged once for that entity and clip name
- An entity created later in the same fixed update is not available to the command. Use `initialClip` or call `Play()` on a later update
- A wrong `initialClip` does not fail scene loading. The animator warns, keeps the name, and shows the rest pose

## Playback rules

- The first `Step()` starts `initialClip` only if no `Play()` or `Stop()` command reached the animator first
- A repeated `Play()` for the current clip updates `loop` and `speed` without restarting it. `restart: true` forces a restart. A clip that has ended also restarts
- A new clip starts at time `0` with `loopCount` `0`; without a fade, the previous playhead snaps to the new clip
- Before a channel's first key and after its last key, sampling holds the nearest key value. Nodes without channels keep their rest TRS
- `STEP` holds the left key between samples. `LINEAR` interpolates translation and scale and uses shortest-path quaternion slerp for rotation. `CUBICSPLINE` uses cubic Hermite interpolation
- A non-looping clip holds its final pose and sets `isPlaying` to `false`. A looping clip wraps to the start and increments `loopCount`
- A zero-duration clip shows its only pose and never wraps. A non-looping zero-duration clip ends at once
- `speed` must be finite and non-negative. `speed: 0` freezes the pose; reverse playback is not available
- `fadeSeconds > 0` blends from the current clip, rest pose, or fixed start pose to the target. Translation and scale use lerp; rotation uses shortest-path slerp
- The source clip keeps advancing during a fade. `GetState()` reports the target clip. At fade completion, the source is dropped
- If `Play()` or `Stop()` arrives during a fade, the current blended pose becomes a fixed start pose for the next transition
- `Stop()` returns to the rest pose, with an optional fade. Stopping at rest or during a fade to rest does nothing
- If the model instance changes during a reload or model replacement, playback continues by clip name. Time is clamped to the new duration, the previous playhead snaps, and an active fade ends at its target
- Disabled animators do not advance and draw at rest. Edit mode shows the rest pose; pause keeps the last pose on screen

## System order

Fixed update:

1. `TransformSnapshotSystem` captures transform state
2. `ModelAnimationSnapshotSystem` captures previous animation values, even while simulation is paused
3. Gated simulation and game systems run in their registered order through `SpriteAnimationSystem`
4. `ModelAnimationSystem` applies queued commands and steps animators
5. `AudioSystem` runs

Prepare render:

1. `TransformHierarchySystem` updates world transforms
2. `ModelPoseSystem` evaluates poses at `interpolationAlpha`
3. `RenderSystem` builds model render items

## Editor fields

- **Initial clip** is a select list. The first option is `None (rest pose)`. Clip options include duration, such as `Walk (0.71 s)`
- **Loop** is a checkbox. **Speed** is a number field
- A saved clip name that is missing from the model stays selected and shows `Clip "X" is not in model "Y".`
- `Model Animator` is available when an entity has `ModelRenderer`
- A model with no clips shows `This model has no animation clips.`
- The inspector has no preview controls
- Changing the model refreshes the animator section

## Skinning

- `ModelPose` computes each joint matrix as the model-space joint node matrix multiplied by its inverse bind matrix.
- A skinned primitive uses the enabled animator's pose joint matrices. If there is no enabled animator pose, it uses `ModelAsset.RestPose`.
- A skinned primitive uses the entity world matrix as its model matrix. Its mesh node transform is ignored.
- Picking and framing use bind-pose positions with `primitive.transform`. The collider cooker also uses bind-pose data. Picking and bounds do not follow the animated pose.
- Edit mode and disabled animators show the rest pose. Pause keeps the current pose.

## Current limits

- One animator plays one clip at a time
- Animation clips can target only translation, rotation, and scale on nodes from the same GLB
- Morph targets and animation `weights` channels are not supported
- Skinning supports paired `JOINTS_0` and `WEIGHTS_0` attributes. `JOINTS_1` or `WEIGHTS_1` fails the GLB load.
- Root motion, node attachments, retargeting, IK, additive animation, layers, masks, events, animation editing, and animated picking or bounds are not supported

## Source

- `src/graphics/animation/animation-clip.js`
- `src/graphics/animation/model-pose.js`
- `src/graphics/assets/glb/gltf-animation-reader.js`
- `src/graphics/assets/glb/gltf-accessor-reader.js`
- `src/graphics/assets/glb/gltf-scene-builder.js`
- `src/graphics/assets/glb-model-loader.js`
- `src/graphics/model-asset.js`
- `src/components/graphics/model-animator.js`
- `src/components/scene-component-metadata.js`
- `src/components/registrations/graphics-component-registrations.js`
- `src/systems/model-animation-system.js`
- `src/systems/model-animation-snapshot-system.js`
- `src/systems/model-pose-system.js`
- `src/systems/render-system.js`
- `src/graphics/webgpu/webgpu-resource-cache.js`
- `src/graphics/webgpu/webgpu-pipeline-builder.js`
- `src/graphics/webgpu/webgpu-renderer.js`
- `src/graphics/shaders/triangle.wgsl`
- `src/graphics/shaders/skinned-vertex.wgsl`
- `src/browser/browser-scene-runtime.js`
- `src/editor/component-authoring/model-animator-authoring.js`
- `src/editor/component-authoring/catalog.js`
- `src/editor/panels/inspector/components/model-animator-inspector.js`
- `src/editor/panels/inspector/components/model-renderer-inspector.js`

