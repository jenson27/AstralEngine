# Physics 3D

## Purpose

`PhysicsSystem3D` connects physics components to `PhysicsWorld3D`. The world simulates static, dynamic, and kinematic bodies. It handles collision queries, contact solving, sleeping, and contact events. See [Transform](../components/TRANSFORM_README.md), [Scene Management](SCENE_MANAGEMENT_README.md), and [Serialization](../serialization/SERIALIZATION_README.md) for related systems.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `PhysicsBody3D` | Stores body type, mass, linear and angular velocity, CCD, and sleep settings |
| `ColliderSet3D` | Stores one or more validated sphere, box, convex, or static mesh colliders |
| `CharacterController3D` | Stores capsule movement settings and accepts planar velocity and jump requests |
| `ValidatePhysicsBody3DSettings()` / `ValidateColliderShape3D()` | Validates body settings and collider shape data |
| `NormalizeColliderShape3D()` | Validates a collider shape and returns a copy with defaults and `Vector3` fields |
| `NormalizeColliderWithoutGeometry3D()` | Validates a collider shape and returns a copy without convex or static mesh geometry; physics bodies use it and add cooked geometry |
| `physics-domain-3d.js` | Re-exports shared body types and physics validation rules |
| `PhysicsWorld3D` | Owns runtime body state, integrates motion, detects and solves contacts, answers queries, and creates events |
| `CreatePhysicsSolverSet3D()` | Partitions contacts, runs solving and sleep updates, and creates events |
| `CreatePhysicsIslandManager3D()` | Groups contacting bodies to coordinate dynamic-body wake and sleep state |
| `CreateSweepAndPruneBroadphase()` | Finds candidate pairs by sorting collider bounds on one axis |
| `CreateDynamicAabbTreeBroadphase()` | Finds collision and AABB query candidates with a dynamic bounds tree |
| `CreatePhysicsWorldForBenchmark()` | Creates a benchmark world with selected collision and query broadphase strategies |
| `PhysicsSystem3D` | Synchronizes ECS bodies with the world and exposes the game-facing physics API |
| `PhysicsSystem3D.CreateQuerySyncSystem()` | Refreshes body and query state before controller systems run |
| `CharacterControllerSystem3D` | Uses physics queries to move character bodies |
| `CharacterController3DInspector` | Edits character capsule and movement settings |
| `PhysicsColliderLoader` | Loads and validates cooked collider assets |
| `PhysicsColliderCookerController` | Creates cooked collider assets from GLB model assets |
| `PhysicsLayerSettingsController` | Loads and saves the project's named physics layers |
| `PhysicsBody3DInspector` / `ColliderSet3DInspector` | Edits body and collider component data |

## Ownership and body roles

- `PhysicsSystem3D` uses the supplied world or creates a `PhysicsWorld3D`.
- `PhysicsWorld3D` keeps runtime body state, contact caches, overlap state, query snapshots, and pending events.
- `PhysicsSystem3D` queues game commands and stores events from the latest completed step.
- Dynamic body position and rotation are owned by the physics world after synchronization. The world writes the results to the entity's `Transform`.
- Static and kinematic body position and rotation come from `Transform`.
- The world derives a kinematic body's velocity from its transform changes during synchronization.
- A physics entity needs `Transform`, `PhysicsBody3D`, and `ColliderSet3D`.
- Physics bodies cannot have a `Parent` component.
- `Transform.scale` does not change physics collider geometry.
- Body mass must be a positive finite number for all body types.

## Body and collider data

- `PhysicsBodyType` values are `static`, `dynamic`, and `kinematic`.
- `PhysicsBody3D` defaults to a dynamic body with mass `1`, zero linear and angular velocity, CCD disabled, and sleeping allowed.
- Dynamic bodies receive gravity and queued forces. Forces are cleared after each simulation step.
- Static and kinematic bodies are not integrated by gravity.
- `ColliderSet3D` defaults to one sphere with radius `0.5`.
- Collider offset and rotation are local to the body.
- Collider friction defaults to `0.5`; restitution defaults to `0`.
- `isTrigger` defaults to `false`.
- `layer` defaults to slot `0`; `collisionMask` defaults to all 32 layer bits.
- Sphere radius and box half extents must be positive.
- Convex colliders use vertices or a cooked collider asset.
- Static mesh colliders use vertices and triangle indices or a cooked collider asset. They require a static body.
- Both colliders must pass their layer and mask filters for a pair to interact.

Physics body component data uses version `1`:

```json
{
  "typeId": "physicsBody3D",
  "version": 1,
  "data": {
    "bodyType": "dynamic",
    "mass": 1,
    "linearVelocity": [0, 0, 0],
    "angularVelocity": [0, 0, 0],
    "ccdEnabled": false,
    "allowSleep": true
  }
}
```

Collider component data uses version `1`:

```json
{
  "typeId": "colliderSet3D",
  "version": 1,
  "data": {
    "shapes": [
      {
        "shape": "box",
        "halfExtents": [0.5, 0.5, 0.5],
        "offset": [0, 0, 0],
        "rotation": [0, 0, 0],
        "friction": 0.5,
        "restitution": 0,
        "isTrigger": false,
        "layer": 0,
        "collisionMask": 4294967295
      }
    ]
  }
}
```

Character controller component data uses version `1`:

```json
{
  "typeId": "characterController3D",
  "version": 1,
  "data": {
    "radius": 0.5,
    "height": 2,
    "skin": 0.02,
    "stepHeight": 0.3,
    "maxSlopeDegrees": 45,
    "maxPushImpulse": 5
  }
}
```

## Character controller

- A controller entity needs `Transform` and `CharacterController3D`.
- A controller entity cannot have `PhysicsBody3D` or `Parent`.
- `SetDesiredPlanarVelocity()` sets horizontal velocity on the X and Z axes. The system calculates vertical motion from gravity and jump requests.
- `RequestJump(speed)` requests an upward jump. The system applies it only when the controller was grounded at the start of that fixed update.
- `IsGrounded` and `GroundNormal` report the result of the latest ground probe.
- `CharacterControllerSystem3D` uses capsule shape casts and overlap queries to move, slide along surfaces, try steps, and probe for ground.
- `maxSlopeDegrees` sets the steepest walkable ground angle. `skin` keeps the capsule slightly clear of hit surfaces.
- The controller can apply one push impulse per contacted dynamic entity in a fixed update, up to `maxPushImpulse`.
- Defaults are radius `0.5`, height `2`, skin `0.02`, step height `0.3`, maximum slope `45` degrees, and maximum push impulse `5`.
- Radius must be positive; height must be at least twice the radius; skin must be non-negative and smaller than the radius. Step height and maximum push impulse must be non-negative. Maximum slope must be from `0` to less than `90` degrees.

## Fixed update and game API

- The scene schedule runs game systems, physics query synchronization, `CharacterControllerSystem3D`, `PhysicsSystem3D`, then `SpriteAnimationSystem`.
- Query synchronization makes current static and kinematic transform changes available to controller queries.
- `PhysicsSystem3D.FixedUpdate()` applies queued commands, steps the world, drains world events, and writes body results back to components.
- Dynamic bodies integrate linear and angular velocity. Contact impulses can change both velocities.
- `physics.ApplyForce(entityId, force)` and `physics.ApplyImpulse(entityId, impulse)` affect dynamic bodies.
- `physics.SetLinearVelocity(entityId, velocity)` and `physics.SetAngularVelocity(entityId, velocity)` set dynamic body velocity.
- `physics.SetGravity(gravity)` queues a gravity change. `physics.GetGravity()` returns a new `Vector3` with the current or queued value.
- Vector inputs to commands and queries accept an `[x, y, z]` array or a `Vector3`. They are validated and copied with `ReadVector3()`.
- Query hits, contact events, and body results hold new `Vector3` objects. Body rotation inside the world is a `Quaternion`; component rotation stays Euler angles in a `Vector3`.
- Inside the world, each runtime body owns its position, rotation, and velocity objects, and the world updates them in place. Step results are copies.
- `PhysicsSystem3D` writes body results into the existing component vectors with `CopyFrom()`.
- `physics.Raycast(options)`, `physics.Overlap(options)`, and `physics.ShapeCast(options)` read the synchronized query snapshot.
- Queries see the initialized scene, refresh after game systems before the character controller, and refresh again after the physics step.
- `physics.DrainEvents()` returns and clears events from the latest completed step.

## Collision behavior and events

- The default broadphase uses sweep and prune before narrowphase shape tests.
- `CreatePhysicsWorldForBenchmark()` can select sweep and prune or a dynamic AABB tree for collision and query broadphases. Unknown strategy names throw `TypeError`.
- Bodies connected by contacts are grouped into islands. Dynamic bodies in an island wake and sleep together.
- Solid contacts are solved. Friction and restitution affect contact response.
- Trigger overlaps produce events but do not enter the contact solver.
- Event types are `contact-begin`, `contact-stay`, `contact-end`, `trigger-begin`, `trigger-stay`, and `trigger-end`.
- Each event identifies both entity IDs and collider indices. It also includes the contact normal and contact points.
- Dynamic bodies can sleep when `allowSleep` is `true`. Contacts with active dynamic or moving kinematic bodies can wake sleeping bodies.
- CCD is selective. It sweeps non-trigger sphere colliders on dynamic bodies against static geometry.
- Collider offsets and rotations affect collision geometry. Entity transform scale does not.

## Cooked collider assets and layers

- A cooked collider asset uses type `astral-physics-collider`, version `1`.
- The editor cooker reads a GLB model asset and creates convex hull or static mesh geometry with source model and hash metadata.
- Collider shapes can reference cooked geometry with `physicsAssetId` and `geometryIndex`.
- The browser registers `PhysicsColliderLoader` as `physics:collider`. The loader and editor cooker use the same `MapConvexHullVectors3D()` and `MapStaticMeshVectors3D()` functions in opposite directions: the loader maps arrays to `Vector3` values, and the cooker maps `Vector3` values to arrays before validation and save.
- `assets/settings/physics-layers.json` contains 32 fixed layer slots. Slot `0` is named `Default`; other layer names must be unique.
- A collider's `layer` selects one slot. Its `collisionMask` selects the layer slots it can interact with.
- The editor provides collider cooking, layer settings, and component inspector panels.

## Benchmark tools

- `src/physics/benchmarks/3d/collision-broadphase.html` compares collision broadphase strategies
- `src/physics/benchmarks/3d/query-broadphase.html` compares query-index strategies
- The reports provide measurements and a broadphase recommendation; they do not change the engine's default strategy
- See [Physics Benchmarks](PHYSICS_BENCHMARKS_README.md) for workloads, metrics, save behavior, and limits

## Current scope

- Parent-child physics bodies are unsupported.
- Entity transform scale is not applied to colliders.
- Static mesh colliders can only be used by static bodies.
- CCD handles selected sphere sweeps against static geometry; it is not full continuous collision detection for every shape pair.
- The game-facing physics API has no torque or joint commands.

## Source

- `src/components/physics-body-3d.js`
- `src/components/collider-set-3d.js`
- `src/components/character-controller-3d.js`
- `src/components/registrations/physics-component-registrations.js`
- `src/physics/3d/physics-world-3d.js`
- `src/physics/3d/physics-domain-3d.js`
- `src/physics/3d/physics-body-rules-3d.js`
- `src/physics/3d/physics-collider-rules-3d.js`
- `src/physics/3d/physics-body-state-3d.js`
- `src/physics/3d/dynamics/physics-solver-set-3d.js`
- `src/physics/3d/dynamics/physics-islands-3d.js`
- `src/physics/3d/dynamics/physics-contact-solver-3d.js`
- `src/physics/3d/query/physics-query-3d.js`
- `src/physics/3d/physics-types-3d.js`
- `src/physics/3d/physics-layer-registry-3d.js`
- `src/physics/3d/collision/physics-broadphase-3d.js`
- `src/physics/3d/collision/physics-broadphase-common-3d.js`
- `src/physics/3d/collision/physics-sweep-and-prune-3d.js`
- `src/physics/3d/collision/physics-dynamic-aabb-tree-3d.js`
- `src/physics/3d/collision/physics-collision-3d.js`
- `src/physics/3d/collision/physics-collision-ccd-3d.js`
- `src/physics/3d/collision/physics-convex-distance-3d.js`
- `src/physics/3d/collision/physics-contact-events-3d.js`
- `src/physics/3d/collision/physics-poly-collision-3d.js`
- `src/physics/3d/collision/physics-static-mesh-collision-3d.js`
- `src/physics/3d/shapes/physics-collider-asset-3d.js`
- `src/physics/3d/shapes/physics-shape-data-3d.js`
- `src/physics/3d/shapes/physics-shape-proxy-3d.js`
- `src/physics/3d/shapes/physics-shape-cooker-3d.js`
- `src/physics/3d/shapes/physics-geometry-3d.js`
- `src/physics/3d/shapes/physics-convex-hull-cooker-3d.js`
- `src/physics/3d/shapes/physics-static-mesh-cooker-3d.js`
- `src/systems/physics-system-3d.js`
- `src/systems/character-controller-system-3d.js`
- `src/graphics/assets/physics-collider-loader.js`
- `src/browser/browser-asset-runtime.js`
- `src/browser/browser-scene-runtime.js`
- `src/editor/physics-collider/physics-collider-cooker-controller.js`
- `src/editor/documents/physics-layer-settings-controller.js`
- `src/editor/panels/physics-collider-cooker-panel.js`
- `src/editor/panels/physics-layer-settings-panel.js`
- `src/editor/panels/inspector/components/physics-body-3d-inspector.js`
- `src/editor/panels/inspector/components/collider-set-3d-inspector.js`
- `src/editor/panels/inspector/components/character-controller-3d-inspector.js`
- `assets/settings/physics-layers.json`
