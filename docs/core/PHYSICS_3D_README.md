# Physics 3D

## Purpose

`PhysicsWorld3D` applies gravity and resolves collisions between supported 3D collider shapes. `PhysicsSystem3D` connects the world to ECS entities with physics components. The current system does not simulate rotation or forces. See [Scene Management](SCENE_MANAGEMENT_README.md), [Transform](../components/TRANSFORM_README.md), and [Serialization](../serialization/SERIALIZATION_README.md) for related systems.

## Main parts and responsibilities

| Part | Responsibility |
| --- | --- |
| `PhysicsBodyType` | Names the `static` and `dynamic` body types |
| `PhysicsBody3D(settings)` / `SetSettings(settings)` | Validates and stores body type, positive mass, and linear velocity |
| `ValidatePhysicsBody3DSettings()` | Checks physics body settings |
| `ColliderSet3D(shapes)` / `SetShapes(shapes)` | Validates and stores one or more sphere or box colliders |
| `ValidateColliderShape3D(shape, index)` | Checks one collider shape without copying it |
| `PhysicsWorld3D({ gravity })` | Stores validated gravity for simulation steps |
| `PhysicsWorld3D.Step()` | Integrates dynamic bodies, finds contacts, resolves them, and returns updated states |
| `ResolveCollisions(bodies)` | Validates collider shapes, finds contacts, and updates body states |
| `PhysicsSystem3D({ world })` | Uses the supplied world or creates a default `PhysicsWorld3D` |
| `PhysicsSystem3D.FixedUpdate(scene, { deltaTime })` | Builds body inputs, steps the world, and writes positions and velocities back to components |
| `CreateSceneComponentRegistry()` | Registers version 1 physics component records |
| `PhysicsBody3DInspector` | Edits body type, mass, and linear velocity |
| `ColliderSet3DInspector` | Edits collider count, shape, offset, and dimensions |

## Ownership

- `PhysicsSystem3D` uses the supplied world object or creates a `PhysicsWorld3D` when no world is supplied
- `PhysicsWorld3D` stores a copy of its gravity vector
- `PhysicsWorld3D.Step()` copies body positions and velocities into temporary states and returns new result arrays
- `PhysicsSystem3D` writes results into the existing component arrays so references to those arrays remain valid
- `PhysicsBody3D` and `ColliderSet3D` do not acquire external resources

## Body and collider data

- `PhysicsBody3D` defaults to a dynamic body with mass `1` and zero linear velocity
- Body type must be `static` or `dynamic`; mass must be positive for both types
- Linear velocity must contain three finite numbers
- `ColliderSet3D` defaults to one sphere with radius `0.5` and zero offset
- Collider sets must contain at least one shape
- A sphere needs a positive radius; a box needs three positive half extents
- Collider offsets must contain three finite numbers and default to `[0, 0, 0]`
- Each physics component requires a `Transform`
- `PhysicsSystem3D` simulates an entity only when it has `Transform`, `PhysicsBody3D`, and `ColliderSet3D`
- A physics entity with a `Parent` component causes `PhysicsSystem3D.FixedUpdate()` to throw

```json
{
  "typeId": "physicsBody3D",
  "version": 1,
  "data": {
    "bodyType": "dynamic",
    "mass": 1,
    "linearVelocity": [0, 0, 0]
  }
}
```

```json
{
  "typeId": "colliderSet3D",
  "version": 1,
  "data": {
    "shapes": [
      {
        "shape": "sphere",
        "radius": 0.5,
        "offset": [0, 0, 0]
      }
    ]
  }
}
```

## Simulation step

- `PhysicsWorld3D` defaults to gravity `[0, -9.81, 0]`; pass another three-value vector to its constructor to change gravity
- `Step(bodies, deltaTime)` requires a body array and a positive finite time step
- Dynamic bodies receive gravity, then their velocity updates their position
- Static bodies do not integrate gravity or velocity
- The world detects contacts after integration and resolves each detected contact once
- Invalid body types, non-positive masses, missing collider arrays, invalid vectors, or unsupported collider shapes cause an error
- `PhysicsSystem3D` runs during the fixed-update phase after game systems and before `SpriteAnimationSystem`

## Collision behavior

- Supported colliders are spheres and axis-aligned boxes
- Sphere-sphere, box-box, and sphere-box contacts are supported
- Collider offsets are added to the body position; collider geometry does not use transform rotation or scale
- The world sorts collider bounds on the X axis, checks overlapping bounds, then tests supported shape pairs
- Colliders on the same entity and pairs of static bodies do not produce contacts
- Contact resolution corrects penetration and removes velocity into the contact normal
- Mass controls how correction and velocity changes are shared between dynamic bodies

## Current scope

- Gravity and linear velocity are the only motion inputs
- The system has no angular velocity, rotation, forces, torque, friction, restitution, joints, or collision events
- Collision detection is discrete and can miss fast-moving bodies that pass through a collider within one step
- Boxes remain axis-aligned; entity rotation and scale do not change collider dimensions
- The Inspector limits collider editing to 32 shapes; `ColliderSet3D` itself has no 32-shape limit

## Source

- `src/components/physics-body-3d.js`
- `src/components/collider-set-3d.js`
- `src/physics/physics-collision-3d.js`
- `src/physics/physics-world-3d.js`
- `src/systems/physics-system-3d.js`
- `src/components/scene-component-metadata.js`
- `src/components/register-scene-components.js`
- `src/browser/browser-scene-runtime.js`
- `src/editor/panels/inspector/components/physics-body-3d-inspector.js`
- `src/editor/panels/inspector/components/collider-set-3d-inspector.js`
- `src/editor/component-authoring/catalog.js`
