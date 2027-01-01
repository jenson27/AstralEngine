# Graphics

## Purpose

The graphics layer defines CPU-side meshes and materials, builds render items from scene components, and renders static and skinned PBR-lit geometry and animated billboards through WebGPU. It also draws the editor scene grid and transform gizmo. It does not load scene JSON or choose the active scene; the scene and asset systems provide those inputs. See [Directional Light](../components/graphics/DIRECTIONAL_LIGHT_README.md), [Mesh Renderer](../components/graphics/MESH_RENDERER_README.md), [Model Renderer](../components/graphics/MODEL_RENDERER_README.md), [Sprites](SPRITES_README.md), [Scene Grid](SCENE_GRID_README.md), [Transform Gizmo](../editor/TRANSFORM_GIZMO_README.md), [GLB Assets](GLB_ASSETS_README.md), and [Asset Manager](../core/ASSET_MANAGER_README.md) for context.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `Mesh` | Stores positions, normals, two UV sets, vertex colors, optional joint and weight data, indices, and material-slot ranges |
| `Mesh.LocalBounds` / `Mesh.IntersectRay()` | Expose the local axis-aligned bounds and return the nearest ray hit on the mesh triangles |
| `Material` | Holds base-color and metallic-roughness textures, PBR factors, sampler settings, and alpha state |
| `ModelAsset` / `ModelAsset.LocalBounds` | Hold mesh primitives, skins, materials, decoded images, and their combined local bounds |
| `DirectionalLight` | Stores normalized world-space direction, linear RGB color, and intensity |
| `RenderSystem.PrepareRender()` | Builds camera matrices and static or skinned render items, then selects scene lighting |
| `WebGPURenderer` | Uploads mesh, material, and lighting data and submits static or skinned render commands through WebGPU |
| `WebGpuSceneGridRenderer` | Draws the editor's world-space reference grid |
| `CreateWebGpuSceneGridPipeline()` | Creates the scene grid render pipeline |
| `WebGpuTransformGizmoRenderer` | Draws the editor's flat-color world-axis arrows, rotation rings, and scale handles |
| `CreateWebGpuTransformGizmoPipeline()` | Creates the transform gizmo pipeline and uniform layout |
| `WebGPURenderer.SetTransformGizmoSource(source)` | Gives the renderer the editor's draw-state source |
| `webgpu-pipeline-helpers.js` | Loads shader code and defines the shared alpha blend state |
| `SpriteAnimationAsset` | Validates sprite sheet data and stores clips, events, and frame actions |
| `SpriteAnimationLoader` | Loads sprite animation JSON and resolves its texture dependency |
| `WebGpuSpriteRenderer` | Builds and draws camera-facing sprite quads |
| `sprite-billboard.js` | Computes camera axes and billboard position, dimensions, and pivot shared by rendering and viewport picking |
| `CreateWebGpuSpritePipeline()` | Creates the sprite render pipeline and its bind group layouts |
| `WebGpuResourceCache` | Creates, reuses, prunes, and releases GPU resources, including texture mip chains |
| `GpuTimingTracker` | Owns timestamp queries, readback buffers, and GPU frame timing |
| `BuiltinMeshLoader` | Creates a built-in primitive from an asset descriptor |
| `ImageTextureLoader` | Fetches and decodes an image and closes its bitmap on release |
| `MaterialLoader` | Builds a material from its declared texture dependency |
| `GlbModelLoader` | Loads supported mesh primitives, skins, animation clips, and materials from a GLB file |
| `glb-container-reader.js` | Reads GLB container data and embedded buffers |
| `gltf-accessor-reader.js` | Decodes supported glTF mesh accessors |
| `gltf-scene-builder.js` | Builds renderable primitives from the supported default scene |
| `GlbImageDecoder` | Decodes embedded GLB image resources |
| `CreateTriangleMesh()` / `CreateCubeMesh()` / `CreatePlaneMesh()` | Create basic primitive meshes |
| `CreateSphereMesh()` / `CreateCylinderMesh()` / `CreateConeMesh()` / `CreateCapsuleMesh()` | Create parameterized primitive meshes |
| `primitive-utils.js` | Validates primitive parameters and builds triangle, radial, and cap data |
| `triangle.wgsl` | Transforms static vertices and shades PBR materials with direct directional light |
| `skinned-vertex.wgsl` | Applies joint matrices to skinned vertices before the shared PBR fragment shader |
| `scene-grid.wgsl` | Draws editor grid lines and axes on the world XZ plane |
| `CreateArrowPositions()` | Builds the shared Y-axis arrow vertex positions |
| `CreateRingPositions()` | Builds the shared torus ring vertex positions |
| `CreateScaleHandlePositions()` | Builds the scale axis handle vertex positions |
| `CreateCenterCubePositions()` | Builds the scale centre cube vertex positions |
| `WriteStackedPart()` | Places a primitive along local Y while preserving its X and Z coordinates |
| `transform-gizmo.wgsl` | Applies gizmo orientation and clipping, then outputs flat part colors |
| `mipmap.wgsl` | Samples each texture level to generate the next mip level |

## Mesh and material data

- `Mesh` takes `Float32Array` position data in XYZ triples and one UV pair per vertex; it may also take normals, a second UV set, vertex colors, and `Uint16Array` or `Uint32Array` indices
- Non-indexed vertex counts and indexed index counts must contain complete triangles; every index must point to an existing vertex
- The constructor copies positions, UVs, and indices; `GetPositions()`, `GetUVs()`, and `GetIndices()` return copies
- `Submeshes` is a frozen list of vertex ranges for non-indexed meshes or index ranges for indexed meshes
- Slot names must be unique and non-empty; submesh ranges must cover all draw data exactly once with no gaps or overlap
- If submeshes are omitted, the mesh has one `default` slot
- `Mesh.LocalBounds` is a frozen local axis-aligned bound computed from the copied vertex positions
- `Mesh.IntersectRay(ray)` first rejects rays that miss `LocalBounds`, then tests every triangle from either side; it returns the smallest non-negative hit parameter or `null`
- `Material` accepts optional base-color and metallic-roughness textures, base-color/metallic/roughness factors, sampler settings, UV set selection, `OPAQUE` or `MASK` alpha, and an unlit flag
- `ModelAsset.Primitives` contains `{ mesh, material, transform }` records; GLB node instances share mesh data and store their hierarchy transform on the primitive
- `ModelAsset.LocalBounds` unions each primitive mesh's local bounds after applying that primitive's transform
- `ModelAsset.MemoryUsageBytes` estimates CPU mesh and decoded bitmap storage; `MemoryUsageEstimated` marks totals that include estimated image bytes

## Built-in meshes

- The loader supports `triangle`, `cube`, `plane`, `sphere`, `cylinder`, `cone`, and `capsule` source names
- Size, radius, and height values must be positive where required
- Segment counts must be integers within the minimums enforced by `primitive-utils.js`
- The current asset manifest registers cube, plane, sphere, cylinder, cone, and capsule; triangle creation is available but not listed there
- Mesh creation returns CPU-side `Mesh` objects; GPU buffers are created on demand by the renderer

## Asset loaders

- `BuiltinMeshLoader.Load(descriptor)` requires `source.kind === "primitive"` and a supported primitive name
- `ImageTextureLoader.Load(descriptor)` requires an image URL, fetches it, decodes a bitmap, and returns `{ bitmap, width, height }`
- Image fetch errors, invalid responses, or invalid decoded dimensions reject the load; invalid bitmaps are closed
- `ImageTextureLoader.Release(imageAsset)` closes its bitmap
- `MaterialLoader.Load(descriptor, { GetDependency })` requires a material source and gets its base-color texture through the declared dependency accessor
- `GlbModelLoader.Load(descriptor)` reads a self-contained GLB 2.0 file and returns a `ModelAsset` with supported PBR materials, skins, and animation clips; `Release()` closes its decoded images
- `GlbModelLoader` rejects unsupported GLB content with an asset-specific error; see [GLB Assets](GLB_ASSETS_README.md) for the supported slice

## Render preparation

- `RenderSystem` requires a renderer with `SetRenderItems()`
- `RenderSystem(renderer, { getViewCamera })` accepts an optional provider that returns `{ camera: Camera, worldMatrix: Matrix4 }` or `null`
- A `null` view uses the active camera entity, which must have `Camera` and `Transform`
- The provider's `worldMatrix` supplies the camera view, lighting position, and sprite billboard axes
- `CreateBrowserSceneManager` and `CreateRunningRuntime` pass `getViewCamera` through to `RenderSystem`; its default is `null`
- It selects the first active `DirectionalLight`, or uses default lighting when the scene has none
- For each entity with `Transform` and `MeshRenderer`, it sends the mesh handle, material handles by slot, and world matrix to the renderer
- For each entity with `Transform` and `ModelRenderer`, static primitives use the entity world matrix composed with the node matrix from the enabled animator pose, or the primitive rest transform. Skinned primitives use the entity world matrix and the pose's joint matrices; their mesh node transform is ignored.
- For each active entity with `Transform`, `SpriteRenderer`, and `SpriteAnimator`, it builds a billboard render item from the current animation frame
- A missing active camera or camera component causes render preparation to throw

## Sprite rendering

- `RenderSystem` passes sprite render items to `WebGPURenderer.SetRenderItems()` after it prepares mesh and model items
- `WebGpuSpriteRenderer` calculates UVs from the current frame and creates a quad using the entity's world position and scale
- Spherical billboards use the camera's right and up axes; cylindrical billboards rotate around world up
- `GetBillboardCameraAxes()` and `ComputeSpriteBillboard()` in `sprite-billboard.js` provide the shared axes and rectangle dimensions, position, and pivot used by rendering and viewport picking
- Sprites sort back-to-front, then by ascending `renderOrder`, then by entity ID
- The sprite pipeline alpha-blends, depth-tests without writing depth, and uses nearest texture sampling
- Sprites do not use the scene lighting data
- The sprite renderer uses the shared texture cache; `WebGPURenderer.Shutdown()` disposes its sprite resources

## WebGPU setup and frame rendering

| Member | Behaviour |
| --- | --- |
| `Initialize()` | Requests a WebGPU adapter and device, configures the canvas, loads WGSL, and creates the pipeline and shared resources |
| `SetRenderItems(renderItems, viewMatrix, projectionMatrix, lighting, spriteRenderItems)` | Validates input, uploads frame and object data, and prepares mesh, sprite, grid, and gizmo state |
| `WebGpuResourceCache.GetMeshResource()` / `GetTextureResource()` / `GetMaterialBindGroup()` | Return cached resources or create and upload a GPU resource on the first request |
| `WebGpuResourceCache.Prune()` / `Dispose()` | Release GPU resources that are no longer used or when the renderer shuts down |
| `EnsureDepthTexture()` | Creates or resizes the depth attachment to match the canvas |
| `Render()` | Clears attachments, then draws meshes, grid, sprites, and gizmo in that order |
| `GpuTimingTracker.Initialize(device)` / `Destroy()` | Creates timestamp resources when supported and releases them on device loss or shutdown |
| `GpuTimingTracker.BeginFrame()` | Reserves a timing slot or returns `null` when timing is unavailable |
| `Shutdown()` | Unconfigures the canvas and destroys cached buffers, textures, depth resources, and the device |

- Initialization rejects browsers without WebGPU, an adapter, or a WebGPU canvas context
- `SetRenderItems()` requires `Matrix4` view, projection, and model matrices, and `Vector3` light direction and camera position; light color stays a three-value array
- Matrices and vectors reach the uniform buffers through `WriteTo()`
- Each draw uses a triangle-list pipeline, shared per-frame camera and light uniforms, per-draw model and normal matrices, and a material bind group
- Static meshes use the existing pipeline and vertex buffer. Skinned meshes use a second pipeline with the same groups 0–2 and a vertex-visible read-only storage buffer at group 3.
- The skinned pipeline uses the 56-byte static vertex buffer plus a 24-byte skin vertex buffer: `uint16x4` joints and `float32x4` weights.
- The skinned shader module combines `triangle.wgsl` followed by `skinned-vertex.wgsl`. The fragment shader stays in `triangle.wgsl` and is shared by both pipelines.
- The renderer packs all skinned items' joint matrices into one reusable storage buffer and writes the used data once on frames with skinned items. Each item gets a dynamic offset aligned to `minStorageBufferOffsetAlignment`. The binding size is the largest joint block in the frame.
- The joint buffer grows by doubling when needed, within the device buffer and storage-binding limits. The bind group is rebuilt when the buffer or binding size changes.
- Material bind groups carry base-color and metallic-roughness texture/sampler data and PBR factors; missing textures use shared fallback textures
- Image uploads generate a complete mip chain with linear mip filtering
- The renderer draws one range per mesh submesh and selects the material by slot name
- GPU mesh, image texture, and material bind-group caches are keyed by loaded object identity
- `WebGpuResourceCache` owns mesh, texture, and material bind-group caches; the renderer supplies resource tracking and destruction callbacks
- Device loss is logged; later `Render()` calls throw with the device-loss message
- Call `Shutdown()` when the application stops owning the renderer

## Editor overlays

- `WebGPURenderer` accepts `{ enableEditorOverlays = false }`; the option must be a boolean
- When enabled, the renderer creates both the scene grid and transform gizmo renderers
- `StartBrowserEditor()` enables editor overlays; `StartBrowserGame()` leaves them disabled unless its caller opts in
- `BrowserRuntime.GetEditorCapabilities()` exposes `SetTransformGizmoSource(source)` and forwards it to the renderer
- The source must be a function or `null`; the gizmo renderer calls it during frame preparation, and a `null` state hides the gizmo
- If the source throws, the renderer logs the error and clears the source
- The gizmo uses flat axis colors and a pipeline with `depthCompare: "always"` and depth writes disabled
- `Render()` draws meshes, then the grid, sprites, and the gizmo on top

### Transform gizmo parts, orientation, and clipping

- The arrow mesh combines a cylinder shaft (radius 0.02, length 0.8) and cone head (radius 0.07, length 0.2), each with 16 radial segments
- The ring mesh is a torus with major radius 1, tube radius 0.02, 64 radial segments, and 8 tube segments
- Each shape has an axis-part buffer and may have a centre-part buffer. The renderer draws the centre part after the axis parts.
- Each `GIZMO_SHAPES` row has a `createAxisPositions` factory, an optional `createCenterPositions` factory, and a `clipBackHalf` flag. `arrow` uses `CreateArrowPositions`, no centre part, and clipping off; `ring` uses `CreateRingPositions`, no centre part, and clipping on; `scale` uses `CreateScaleHandlePositions`, `CreateCenterCubePositions`, and clipping off.
- The 272-byte gizmo frame uniform stores view and projection matrices (128 bytes), `originLength` (16), four `axisColors` entries (64), `cameraClip` (16), and padded orientation columns (48). `originLength.xyz` stores the world origin; `.w` stores the gizmo size. `cameraClip.xyz` stores camera world position; `.w` enables back-half clipping.
- `orientation` stores the three local-to-world basis columns as padded `vec4` values. The shader uses them to orient each axis part. The fourth `axisColors` entry is light gray and colors the centre cube.
- The renderer sorts visible axes by descending `dot(origin − camera, orientation column)` and draws the centre part after the axes.
- For rings, the shader discards fragments when `dot(worldPosition - origin, normalize(cameraPosition - origin)) < -0.02 × axisLength`. This removes the far half while keeping a small tolerance. Arrow and scale parts do not use this discard

## Current scope

- The shader supports direct Cook-Torrance PBR lighting with one directional light and ACES tone mapping for SDR output; it does not support ambient or image-based lighting, shadows, normal maps, emissive lighting, occlusion, or transparent blending
- The WebGPU renderer supports static and skinned meshes with the PBR material slice described in [GLB Assets](GLB_ASSETS_README.md)
- The sprite pipeline supports grid-based animated billboards described in [Sprites](SPRITES_README.md)
- Static mesh attributes use `Float32Array`; skinned meshes also store `Uint16Array` joints and `Float32Array` weights. Draw data can be non-indexed or use `Uint16Array` or `Uint32Array` indices
- The renderer draws the scene's render items and does not perform visibility culling or batching
- WGSL edits are not part of the asset hot-reload watcher

## Source

- `src/graphics/mesh.js`
- `src/graphics/material.js`
- `src/graphics/model-asset.js`
- `src/graphics/sprite-billboard.js`
- `src/math/bounds3.js`
- `src/math/ray3.js`
- `src/graphics/webgpu/webgpu-renderer.js`
- `src/browser/browser-application.js`
- `src/browser/browser-runtime.js`
- `src/graphics/webgpu/webgpu-resource-cache.js`
- `src/graphics/webgpu/webgpu-pipeline-builder.js`
- `src/graphics/webgpu/webgpu-pipeline-helpers.js`
- `src/graphics/webgpu/gpu-timing-tracker.js`
- `src/graphics/shaders/triangle.wgsl`
- `src/graphics/shaders/skinned-vertex.wgsl`
- `src/graphics/shaders/mipmap.wgsl`
- `src/graphics/shaders/sprite.wgsl`
- `src/graphics/webgpu/webgpu-sprite-renderer.js`
- `src/graphics/webgpu/webgpu-transform-gizmo-pipeline-builder.js`
- `src/graphics/webgpu/webgpu-transform-gizmo-renderer.js`
- `src/graphics/shaders/transform-gizmo.wgsl`
- `src/graphics/webgpu/webgpu-sprite-pipeline-builder.js`
- `src/graphics/sprite-animation-asset.js`
- `src/graphics/assets/builtin-mesh-loader.js`
- `src/graphics/assets/image-texture-loader.js`
- `src/graphics/assets/material-loader.js`
- `src/graphics/assets/glb-model-loader.js`
- `src/graphics/assets/glb/glb-container-reader.js`
- `src/graphics/assets/glb/gltf-accessor-reader.js`
- `src/graphics/animation/model-pose.js`
- `src/graphics/assets/glb/gltf-scene-builder.js`
- `src/graphics/assets/glb/glb-image-decoder.js`
- `src/components/graphics/directional-light.js`
- `src/components/graphics/sprite-renderer.js`
- `src/components/graphics/sprite-animator.js`
- `src/components/registrations/graphics-component-registrations.js`
- `src/editor/component-authoring/catalog.js`
- `src/editor/panels/inspector/components/directional-light-inspector.js`
- `src/editor/panels/inspector/components/sprite-renderer-inspector.js`
- `src/editor/panels/inspector/components/sprite-animator-inspector.js`
- `src/graphics/primitives/triangle.js`
- `src/graphics/primitives/cube.js`
- `src/graphics/primitives/plane.js`
- `src/graphics/primitives/sphere.js`
- `src/graphics/primitives/cylinder.js`
- `src/graphics/primitives/cone.js`
- `src/graphics/primitives/arrow.js`
- `src/graphics/primitives/ring.js`
- `src/graphics/primitives/scale-handle.js`
- `src/graphics/primitives/capsule.js`
- `src/graphics/primitives/primitive-utils.js`
- `src/systems/render-system.js`
- `src/systems/model-pose-system.js`
- `src/systems/sprite-animation-system.js`
- `src/systems/sprite-animation-event-queue.js`
- `src/systems/sprite-action-registry.js`
- `src/games/neutrophil/systems/sprite-gameplay-input-system.js`
- `src/graphics/assets/sprite-animation-loader.js`
