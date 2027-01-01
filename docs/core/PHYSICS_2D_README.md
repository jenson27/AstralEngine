# Physics 2D

## Purpose

`PhysicsSystem2D` synchronizes `PhysicsBody2D` and `ColliderSet2D` components with `PhysicsWorld2D`. The world simulates rigid bodies and provides collision response, queries, sleeping, and contact events in the XY plane. It does not render sprites or provide a 2D character controller; the renderer and game systems handle those behaviors. See [Transform](../components/TRANSFORM_README.md), [Physics 3D](PHYSICS_3D_README.md), [Scene Management](SCENE_MANAGEMENT_README.md), and [Serialization](../serialization/SERIALIZATION_README.md) for related systems.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `PhysicsBody2D` / `PhysicsBody2D.SetSettings()` | Stores and validates body type, mass, velocity, damping, gravity scale, fixed rotation, and sleep settings |
| `ColliderSet2D` / `ColliderSet2D.SetShapes()` | Validates and stores frozen circle, capsule, box, polygon, and segment shapes |
| `RegisterPhysics2DComponents()` | Registers version 1 JSON readers and writers for 2D body and collider components |
| `PhysicsBody2DInspector` / `ColliderSet2DInspector` | Edits body settings and collider shape data in the inspector |
| `PhysicsWorld2D` | Owns runtime body state and steps collision detection, solving, events, and queries |
| `CreateBroadphase2D()` / `CreateDynamicTree2D()` | Index static, kinematic, and dynamic colliders for collision pairs and queries |
| `CreateContactPipeline2D()` / `CollideShapes2D()` | Finds candidate collider pairs and builds contact manifolds |
| `CreateSolver2D()` / `CreateIslandManager2D()` | Integrates motion, solves solid contacts, and groups dynamic bodies for sleeping |
| `RaycastPhysics2D()` / `OverlapPhysics2D()` / `ShapeCastPhysics2D()` | Queries the current physics-world state |
| `PhysicsSystem2D.Initialize()` / `FixedUpdate()` / `Shutdown()` | Synchronizes scene bodies and manages the world during a scene's lifetime |
| `physics2D.ApplyForce()` / `ApplyImpulse()` | Queue force and impulse commands for dynamic bodies |
| `physics2D.SetLinearVelocity()` / `SetAngularVelocity()` | Queue velocity changes for dynamic bodies |
| `physics2D.SetGravity()` / `GetGravity()` | Queue gravity changes and read the current or queued gravity |
| `physics2D.Raycast()` / `Overlap()` / `ShapeCast()` | Query colliders and return hit data |
| `physics2D.DrainEvents()` | Returns and clears events from the latest completed 2D step |

## Ownership and body roles

- Each scene schedules a `PhysicsSystem2D`. It owns a `PhysicsWorld2D` unless a world is supplied to its constructor. The system also owns its queued commands and events from the latest step.
- `PhysicsWorld2D` stores runtime bodies in a `Map` keyed by entity ID. It owns collider proxies, contact state, broadphase trees, and pending world events.
- `PhysicsBody2D` stores body settings. `ColliderSet2D` owns a frozen array of normalized shape data. The world retains that array as a collider snapshot and copies body state into its runtime bodies.
- A physics entity needs `Transform`, `PhysicsBody2D`, and `ColliderSet2D`. Physics bodies cannot have a `Parent`.
- Physics uses `Transform.position.x` and `.y`, and `Transform.rotation.z`. Rotation angles are radians. Positive rotation is counterclockwise.
- A new dynamic body's initial pose comes from `Transform`. After creation, physics owns its position, rotation, and velocity, and writes moved results back to `Transform` and `PhysicsBody2D`. Use `physics2D` commands to change dynamic motion.
- Static and kinematic body poses come from `Transform`. The world derives kinematic velocity from transform changes during synchronization.
- `Transform.scale` does not change 2D collider geometry.

## Body and collider data

- `PhysicsBodyType` values are `static`, `dynamic`, and `kinematic`.
- `PhysicsBody2D` defaults to a dynamic body with mass `1`, zero linear and angular velocity, gravity scale `1`, zero damping, rotation enabled, and sleeping allowed. Angular velocity is in radians per second. Mass must be positive for every body type.
- A dynamic body needs at least one non-trigger collider with positive area. Trigger colliders and segments do not add area for dynamic mass properties.
- `ColliderSet2D` defaults to one circle with radius `0.5`. A collider set must contain at least one shape.
- Shape `offset` and `rotation` are local to the body. Common defaults are offset `[0, 0]`, rotation `0`, friction `0.6`, restitution `0`, `isTrigger: false`, layer `0`, and collision mask `4294967295`.
- Friction must be non-negative. Restitution must be from `0` to `1`. A collider layer is a slot from `0` to `31`.
- Body component data uses version `1`:

```json
{
  "typeId": "physicsBody2D",
  "version": 1,
  "data": {
    "bodyType": "dynamic",
    "mass": 1,
    "linearVelocity": [0, 0],
    "angularVelocity": 0,
    "gravityScale": 1,
    "linearDamping": 0,
    "angularDamping": 0,
    "fixedRotation": false,
    "allowSleep": true
  }
}
```

- Collider component data uses version `1`. This example shows all supported shape records; common fields may be omitted when their defaults are suitable:

```json
{
  "typeId": "colliderSet2D",
  "version": 1,
  "data": {
    "shapes": [
      {
        "shape": "circle",
        "radius": 0.5
      },
      {
        "shape": "capsule",
        "center1": [-0.5, 0],
        "center2": [0.5, 0],
        "radius": 0.25
      },
      {
        "shape": "box",
        "halfExtents": [0.5, 0.5],
        "radius": 0.01
      },
      {
        "shape": "polygon",
        "vertices": [[-0.5, -0.5], [0.5, -0.5], [0, 0.5]],
        "radius": 0.01
      },
      {
        "shape": "segment",
        "point1": [-1, 0],
        "point2": [1, 0]
      }
    ]
  }
}
```

- Circle radius must be positive.
- Capsule endpoints must be more than `LinearSlop2D` (`0.005 m`) apart, and radius must be positive.
- Box half extents must be positive, and radius must be non-negative.
- Polygon data must contain `3` to `8` finite 2D vertices and a non-negative radius. When shapes are set, `ColliderSet2D` builds a convex hull to validate the vertices. It throws a `RangeError` if they cannot form a hull. Runtime geometry builds the hull again during synchronization.
- Segment endpoints must be more than `LinearSlop2D` (`0.005 m`) apart. Segment-to-segment pairs do not produce contacts.

## Fixed update and game API

- The engine runs fixed updates at `1/60` second, up to five per browser frame. The scene schedule runs game systems, the 3D query-sync and character-controller systems, `PhysicsSystem3D`, `PhysicsSystem2D`, `SpriteAnimationSystem`, then `AudioSystem`.
- `game.CreateSystems({ physics2D })` receives the frozen 2D physics API.
- During `PhysicsSystem2D.FixedUpdate()`, the system synchronizes scene bodies, applies queued commands, steps `PhysicsWorld2D`, drains world events, and writes moved dynamic-body results back to components.
- `ApplyForce(entityId, force)` and `ApplyImpulse(entityId, impulse)` affect dynamic bodies. Forces clear after the step.
- `SetLinearVelocity(entityId, velocity)` and `SetAngularVelocity(entityId, radiansPerSecond)` set dynamic-body velocity at the next step.
- `SetGravity(gravity)` queues a gravity change. `GetGravity()` returns a copy of the latest queued value or the current world gravity.
- The world defaults to gravity `[0, -9.81]` and four sub-steps.
- Body commands are queued and return no success status. They have an effect when the entity has a dynamic body in the world.
- Command and query vector inputs accept a `[x, y]` array or a `Vector2`.
- `Raycast(options)` returns the nearest hit or `null`. It takes `origin`, `direction`, and `maxDistance`.
- `Overlap(options)` returns an array of hits. It takes a query `shape`, `position`, and optional `rotation`.
- `ShapeCast(options)` returns the nearest hit or `null`. It takes a query `shape`, `position`, optional `rotation`, and `displacement`.
- Query shapes are circles, capsules, boxes, or polygons. Query options include `layerMask`, `includeTriggers`, and `ignoreEntityId`. Hit data includes the entity ID, collider index, distance, point, normal, and trigger flag.
- `DrainEvents()` returns and clears the events from the latest completed 2D step.
- `PhysicsSystem2D` has no pre-step query-sync system. Queries see the scene state synchronized by `Initialize(scene)` or the state from the latest completed 2D step. Game systems run before `PhysicsSystem2D`, so a transform change made by a game system is not visible to a 2D query until the 2D system synchronizes and steps.

A game system can use the API like this:

```js
function CreateSystems({ physics2D }) {
  return [{
    FixedUpdate() {
      physics2D.ApplyImpulse("player", [2, 0]);

      const hit = physics2D.Raycast({
        origin: [0, 2],
        direction: [0, -1],
        maxDistance: 10,
      });
    },
  }];
}
```

## Collision behavior and events

- Collision pairs require each collider's mask to include the other collider's layer. Colliders on the same entity and pairs of static bodies do not collide.
- If either collider is a trigger, the pair produces trigger events and skips solid contact solving.
- Solid contacts use friction and restitution. Pair friction is the square root of the two friction values' product. Pair restitution is the greater of the two restitution values.
- Event types are `contact-begin`, `contact-stay`, `contact-end`, `trigger-begin`, `trigger-stay`, and `trigger-end`.
- Each event identifies both entity IDs and collider indices. It includes the contact normal and contact points with penetration values.
- A solid `contact-begin` can fire up to `SpeculativeDistance2D` (`0.02`) before the shapes overlap. A speculative event point has zero penetration.
- Trigger events begin only after the shapes overlap. They do not use speculative contact distance.

## Sleeping

- Dynamic bodies can sleep when `allowSleep` is `true` and their motion stays at or below the `0.05` speed threshold for `0.5` seconds. The motion measure includes rotation scaled by body extent.
- Dynamic bodies joined by solid contacts sleep and wake as a group.
- Forces, impulses, velocity changes, and contact with an active dynamic or moving kinematic body can wake a sleeping body. Kinematic bodies remain active.
- Removing a body or changing its colliders or body type wakes the bodies that touch it.

## Layers

- 2D and 3D physics share the 32 named layer slots in [`assets/settings/physics-layers.json`](../../assets/settings/physics-layers.json). Slot `0` is `Default`.
- Each collider's `layer` selects a slot. Its `collisionMask` selects which slots it can contact. Both colliders' masks must allow the pair.
- Query `layerMask` filters which collider layers a query can hit.

## Current scope and limits

- 2D physics has no continuous collision detection, joints, chain shapes, 2D character controller, or debug drawing.
- Sprite billboards do not show `Transform` rotation.
- A 2D physics body set cannot share an entity with 3D physics body, collider, or character-controller components.
- Physics bodies cannot have a parent, and `Transform.scale` does not affect collider geometry.

## Box2D attribution

The 2D collision, shape, and solver code contains portions ported from [Box2D v3.2.0](https://github.com/erincatto/box2d/tree/v3.2.0), by Erin Catto under the MIT License. See [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

## Source

- `src/browser/browser-scene-runtime.js`
- `src/components/collider-set-2d.js`
- `src/components/physics-body-2d.js`
- `src/components/register-scene-components.js`
- `src/components/registrations/physics-2d-component-registrations.js`
- `src/components/scene-component-metadata.js`
- `src/components/transform.js`
- `src/editor/panels/inspector/components/collider-set-2d-inspector.js`
- `src/editor/panels/inspector/components/physics-body-2d-inspector.js`
- `src/graphics/sprite-billboard.js`
- `src/math/vector-input.js`
- `src/math/vector2.js`
- `src/physics/2d/collision/physics-broadphase-2d.js`
- `src/physics/2d/collision/physics-contact-pipeline-2d.js`
- `src/physics/2d/collision/physics-distance-2d.js`
- `src/physics/2d/collision/physics-dynamic-tree-2d.js`
- `src/physics/2d/collision/physics-manifold-2d.js`
- `src/physics/2d/dynamics/physics-contact-solver-2d.js`
- `src/physics/2d/dynamics/physics-islands-2d.js`
- `src/physics/2d/dynamics/physics-solver-2d.js`
- `src/physics/2d/physics-body-rules-2d.js`
- `src/physics/2d/physics-body-state-2d.js`
- `src/physics/2d/physics-collider-rules-2d.js`
- `src/physics/2d/physics-constants-2d.js`
- `src/physics/2d/physics-contact-events-2d.js`
- `src/physics/2d/physics-math-2d.js`
- `src/physics/2d/physics-types-2d.js`
- `src/physics/2d/physics-world-2d.js`
- `src/physics/2d/query/physics-query-2d.js`
- `src/physics/2d/shapes/physics-geometry-2d.js`
- `src/physics/2d/shapes/physics-hull-2d.js`
- `src/systems/physics-system-2d.js`
- `src/systems/render-system.js`
- `assets/settings/physics-layers.json`
