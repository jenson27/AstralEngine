import assert from "node:assert/strict";
import test from "node:test";
import { ColliderSet3D } from "../../src/components/collider-set-3d.js";
import { Parent } from "../../src/components/parent.js";
import { PhysicsBody3D } from "../../src/components/physics-body-3d.js";
import { Transform } from "../../src/components/transform.js";
import { Profiler } from "../../src/diagnostics/profiling/profiler.js";
import { PhysicsWorld3D } from "../../src/physics/3d/physics-world-3d.js";
import { Scene } from "../../src/core/scene/scene.js";
import { SystemPhase } from "../../src/core/scene/system-scheduler.js";
import { PhysicsSystem3D } from "../../src/systems/physics-system-3d.js";
import { TransformSnapshotSystem } from "../../src/systems/transform-snapshot-system.js";

function AssertVectorClose(actual, expected) {
    const actualValues = actual.ToArray();
    assert.equal(actualValues.length, expected.length);
    for (let index = 0; index < expected.length; index += 1) {
        assert.ok(Math.abs(actualValues[index] - expected[index]) < 1e-10);
    }
}

function CreateBody({
    entityId,
    bodyType = "dynamic",
    mass = 1,
    position = [0, 0, 0],
    rotation = [0, 0, 0],
    linearVelocity = [0, 0, 0],
    angularVelocity = [0, 0, 0],
    colliders = [{ shape: "sphere", radius: 0.5, offset: [0, 0, 0] }],
}) {
    return {
        entityId,
        bodyType,
        mass,
        position,
        rotation,
        linearVelocity,
        angularVelocity,
        colliders,
    };
}

function CreatePhysicsScene({ parented = false } = {}) {
    const scene = new Scene("physics-test");
    const entityManager = scene.EntityManager;
    const bodyEntityId = entityManager.CreateEntity();
    const transform = new Transform();
    const body = new PhysicsBody3D();
    const colliders = new ColliderSet3D();
    entityManager.AddComponent(bodyEntityId, Transform, transform);
    entityManager.AddComponent(bodyEntityId, PhysicsBody3D, body);
    entityManager.AddComponent(bodyEntityId, ColliderSet3D, colliders);

    if (parented) {
        const parentEntityId = entityManager.CreateEntity();
        entityManager.AddComponent(parentEntityId, Transform, new Transform());
        entityManager.AddComponent(
            bodyEntityId,
            Parent,
            new Parent(parentEntityId),
        );
    }

    scene.AddSystem(SystemPhase.FixedUpdate, new TransformSnapshotSystem());
    scene.AddSystem(SystemPhase.FixedUpdate, new PhysicsSystem3D());
    scene.Initialize();
    return { scene, transform, body };
}

test("records physics stages and accumulates counters across fixed steps", () => {
    const { scene } = CreatePhysicsScene();
    const profiler = new Profiler();
    profiler.BeginFrame(1);

    scene.FixedUpdate(1 / 60, 1 / 60, { profiler });
    scene.FixedUpdate(1 / 60, 2 / 60, { profiler });

    const frame = profiler.EndFrame();
    scene.Dispose();

    const scopeNames = new Set(frame.scopes.map((scope) => scope.name));
    for (const name of [
        "physics.body-collect",
        "physics.integration",
        "physics.broadphase",
        "physics.narrowphase",
        "physics.solver",
        "physics.result-sync",
    ]) {
        assert.ok(scopeNames.has(name), `missing profiler scope: ${name}`);
    }

    assert.equal(frame.metrics["physics.bodies"], 2);
    assert.equal(frame.metrics["physics.colliders"], 2);
});

test("applies gravity to dynamic bodies and leaves static bodies fixed", () => {
    const world = new PhysicsWorld3D({ gravity: [0, -10, 0] });
    const result = world.Step(
        [
            CreateBody({
                entityId: "dynamic",
                position: [0, 10, 0],
            }),
            CreateBody({
                entityId: "static",
                bodyType: "static",
                position: [20, 10, 0],
            }),
        ],
        0.5,
    );

    assert.deepEqual(result[0].linearVelocity.ToArray(), [0, -5, 0]);
    assert.deepEqual(result[0].position.ToArray(), [0, 7.5, 0]);
    assert.deepEqual(result[1].position.ToArray(), [20, 10, 0]);
});

test("resolves a sphere against a static box and removes inward velocity", () => {
    const world = new PhysicsWorld3D({ gravity: [0, -10, 0] });
    const result = world.Step(
        [
            CreateBody({
                entityId: "sphere",
                position: [0, 1, 0],
                linearVelocity: [0, -1, 0],
            }),
            CreateBody({
                entityId: "floor",
                bodyType: "static",
                position: [0, 0, 0],
                colliders: [
                    {
                        shape: "box",
                        halfExtents: [5, 0.5, 5],
                        offset: [0, 0, 0],
                    },
                ],
            }),
        ],
        0.1,
    );

    assert.ok(result[0].position.y >= 0.999);
    assert.equal(result[0].linearVelocity.y, 0);
    assert.deepEqual(result[1].position.ToArray(), [0, 0, 0]);
});

test("rejects invalid collider dimensions and offsets at the world seam", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });

    assert.throws(
        () =>
            world.Step(
                [
                    CreateBody({
                        entityId: "invalid-radius",
                        colliders: [
                            {
                                shape: "sphere",
                                radius: Number.NaN,
                                offset: [0, 0, 0],
                            },
                        ],
                    }),
                ],
                0.01,
            ),
        /radius must be greater than zero/,
    );

    assert.throws(
        () =>
            world.Step(
                [
                    CreateBody({
                        entityId: "invalid-box",
                        colliders: [
                            {
                                shape: "box",
                                halfExtents: [1, 0, 1],
                                offset: [0, 0, 0],
                            },
                        ],
                    }),
                ],
                0.01,
            ),
        /half extents must contain three positive finite numbers/,
    );

    assert.throws(
        () =>
            world.Step(
                [
                    CreateBody({
                        entityId: "invalid-offset",
                        colliders: [
                            {
                                shape: "sphere",
                                radius: 1,
                                offset: [0, Number.POSITIVE_INFINITY, 0],
                            },
                        ],
                    }),
                ],
                0.01,
            ),
        /offset must contain three finite numbers/,
    );
});

test("resolves dynamic sphere contacts according to body mass", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const result = world.Step(
        [
            CreateBody({
                entityId: "light",
                mass: 1,
                position: [-0.4, 0, 0],
                linearVelocity: [1, 0, 0],
            }),
            CreateBody({
                entityId: "heavy",
                mass: 3,
                position: [0.4, 0, 0],
            }),
        ],
        0.01,
    );

    assert.ok(Math.abs(result[0].linearVelocity.x - 0.25) < 1e-10);
    assert.ok(Math.abs(result[1].linearVelocity.x - 0.25) < 1e-10);
});

test("runs physics after transform snapshots in a scene fixed update", () => {
    const { scene, transform, body } = CreatePhysicsScene();

    try {
        scene.FixedUpdate(1 / 60, 1 / 60);

        assert.ok(transform.position.y < 0);
        assert.ok(Math.abs(body.linearVelocity.y + 9.81 / 60) < 1e-12);
    } finally {
        scene.Dispose();
    }
});

test("rejects physics bodies in a parent hierarchy", () => {
    const { scene } = CreatePhysicsScene({ parented: true });

    try {
        assert.throws(
            () => scene.FixedUpdate(1 / 60, 1 / 60),
            (error) =>
                error instanceof AggregateError &&
                error.errors.some((cause) =>
                    /cannot have a parent/.test(cause.message),
                ),
        );
    } finally {
        scene.Dispose();
    }
});

test("resolves overlapping axis-aligned boxes", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const box = {
        shape: "box",
        halfExtents: [0.5, 0.5, 0.5],
        offset: [0, 0, 0],
    };
    const result = world.Step(
        [
            CreateBody({
                entityId: "dynamic-box",
                position: [0, 0.8, 0],
                linearVelocity: [0, -1, 0],
                colliders: [box],
            }),
            CreateBody({
                entityId: "static-box",
                bodyType: "static",
                position: [0, 0, 0],
                colliders: [box],
            }),
        ],
        0.1,
    );

    assert.ok(result[0].position.y >= 0.999);
    assert.ok(Math.abs(result[0].linearVelocity.y) < 1e-4);
});

test("keeps dynamic pose and velocity in the persistent physics world", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const body = CreateBody({
        entityId: "persistent-body",
        position: [0, 0, 0],
        linearVelocity: [1, 0, 0],
    });

    world.SynchronizeBodies([body]);
    world.Step(0.1);
    world.SynchronizeBodies([
        {
            ...body,
            position: [100, 100, 100],
            linearVelocity: [99, 0, 0],
        },
    ]);
    const result = world.Step(0.1);

    assert.ok(Math.abs(result[0].position.x - 0.2) < 1e-10);
    assert.deepEqual(result[0].linearVelocity.ToArray(), [1, 0, 0]);
});

test("integrates angular velocity into the physics body rotation", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const result = world.Step(
        [
            CreateBody({
                entityId: "rotating-body",
                angularVelocity: [0, 1, 0],
            }),
        ],
        0.1,
    );

    assert.ok(Math.abs(result[0].rotation.y - 0.1) < 0.001);
});

test("uses local collider rotation when finding a sphere and box contact", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const result = world.Step(
        [
            CreateBody({
                entityId: "dynamic-sphere",
                position: [1.5, 1.5, 0],
                colliders: [
                    {
                        shape: "sphere",
                        radius: 0.25,
                        offset: [0, 0, 0],
                    },
                ],
            }),
            CreateBody({
                entityId: "rotated-box",
                bodyType: "static",
                colliders: [
                    {
                        shape: "box",
                        halfExtents: [2, 0.2, 0.2],
                        offset: [0, 0, 0],
                        rotation: [0, 0, Math.PI / 4],
                    },
                ],
            }),
        ],
        0.01,
    );

    assert.ok(result[0].position.x > 1.5);
    assert.ok(result[0].position.y > 1.5);
});

test("applies collider friction and restitution during contact solving", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const result = world.Step(
        [
            CreateBody({
                entityId: "bouncing-sphere",
                position: [0, 0.9, 0],
                linearVelocity: [1, -2, 0],
                colliders: [
                    {
                        shape: "sphere",
                        radius: 0.5,
                        offset: [0, 0, 0],
                        friction: 1,
                        restitution: 1,
                    },
                ],
            }),
            CreateBody({
                entityId: "friction-floor",
                bodyType: "static",
                colliders: [
                    {
                        shape: "box",
                        halfExtents: [5, 0.5, 5],
                        offset: [0, 0, 0],
                        friction: 1,
                        restitution: 1,
                    },
                ],
            }),
        ],
        0.01,
    );

    assert.ok(result[0].linearVelocity.y > 1.9);
    assert.ok(result[0].linearVelocity.x < 1);
});

test("moves kinematic bodies from Transform and transfers their velocity", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const dynamicBody = CreateBody({
        entityId: "player-sphere",
        position: [1.1, 0, 0],
    });
    const kinematicBody = CreateBody({
        entityId: "moving-platform",
        bodyType: "kinematic",
        colliders: [
            {
                shape: "box",
                halfExtents: [0.5, 0.5, 0.5],
                offset: [0, 0, 0],
            },
        ],
    });

    world.SynchronizeBodies([dynamicBody, kinematicBody], 0.1);
    world.Step(0.1);
    world.SynchronizeBodies([
        dynamicBody,
        { ...kinematicBody, position: [0.2, 0, 0] },
    ], 0.1);
    const result = world.Step(0.1);

    assert.ok(result[0].linearVelocity.x > 0.5);
    assert.ok(Math.abs(result[1].linearVelocity.x - 2) < 1e-10);
});

test("publishes contact begin, stay, and end transitions", () => {
    const world = new PhysicsWorld3D({ gravity: [0, -10, 0] });
    const sphere = CreateBody({
        entityId: "contact-sphere",
        position: [0, 1, 0],
    });
    const floor = CreateBody({
        entityId: "contact-floor",
        bodyType: "static",
        colliders: [
            {
                shape: "box",
                halfExtents: [5, 0.5, 5],
                offset: [0, 0, 0],
            },
        ],
    });

    world.SynchronizeBodies([sphere, floor], 1 / 60);
    world.Step(1 / 60);
    assert.equal(world.DrainEvents()[0].type, "contact-begin");

    world.SynchronizeBodies([sphere, floor], 1 / 60);
    world.Step(1 / 60);
    assert.equal(world.DrainEvents()[0].type, "contact-stay");

    world.SynchronizeBodies([sphere], 1 / 60);
    world.Step(1 / 60);
    assert.equal(world.DrainEvents()[0].type, "contact-end");
});

test("triggers publish overlap transitions without solver response", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const sphere = CreateBody({
        entityId: "trigger-sphere",
        position: [0.9, 0, 0],
    });
    const trigger = CreateBody({
        entityId: "trigger-volume",
        bodyType: "static",
        colliders: [
            {
                shape: "box",
                halfExtents: [1, 1, 1],
                offset: [0, 0, 0],
                isTrigger: true,
            },
        ],
    });

    world.SynchronizeBodies([sphere, trigger], 0.1);
    const beginResult = world.Step(0.1);
    assert.equal(beginResult[0].position.x, 0.9);
    assert.equal(world.DrainEvents()[0].type, "trigger-begin");

    world.SynchronizeBodies([sphere, trigger], 0.1);
    world.Step(0.1);
    assert.equal(world.DrainEvents()[0].type, "trigger-stay");

    world.SynchronizeBodies([sphere], 0.1);
    world.Step(0.1);
    assert.equal(world.DrainEvents()[0].type, "trigger-end");
});

test("queues physics forces, impulses, velocity, gravity, and event access", () => {
    const scene = new Scene("physics-command-test");
    const entityId = scene.EntityManager.CreateEntity();
    const transform = new Transform();
    const body = new PhysicsBody3D();
    scene.EntityManager.AddComponent(entityId, Transform, transform);
    scene.EntityManager.AddComponent(entityId, PhysicsBody3D, body);
    scene.EntityManager.AddComponent(
        entityId,
        ColliderSet3D,
        new ColliderSet3D(),
    );
    const physicsSystem = new PhysicsSystem3D({
        world: new PhysicsWorld3D({ gravity: [0, 0, 0] }),
    });
    scene.AddSystem(SystemPhase.FixedUpdate, new TransformSnapshotSystem());
    scene.AddSystem(SystemPhase.FixedUpdate, physicsSystem);
    scene.Initialize();

    try {
        physicsSystem.API.ApplyImpulse(entityId, [2, 0, 0]);
        scene.FixedUpdate(0.1, 0.1);
        assert.equal(body.linearVelocity.x, 2);

        physicsSystem.API.ApplyForce(entityId, [10, 0, 0]);
        scene.FixedUpdate(0.1, 0.2);
        assert.equal(body.linearVelocity.x, 3);

        physicsSystem.API.SetLinearVelocity(entityId, [0, 0, 0]);
        physicsSystem.API.SetAngularVelocity(entityId, [0, 1, 0]);
        physicsSystem.API.SetGravity([0, -10, 0]);
        scene.FixedUpdate(0.1, 0.3);
        assert.equal(body.linearVelocity.y, -1);
        assert.ok(transform.rotation.y > 0);
        assert.deepEqual(physicsSystem.API.DrainEvents(), []);
    } finally {
        scene.Dispose();
    }
});

test("PhysicsSystem3D forwards body CCD settings to the world", () => {
    const scene = new Scene("physics-system-ccd");
    const entityManager = scene.EntityManager;
    const movingEntityId = entityManager.CreateEntity();
    const movingTransform = new Transform();
    movingTransform.position.Set(-5, 0, 0);
    entityManager.AddComponent(movingEntityId, Transform, movingTransform);
    entityManager.AddComponent(
        movingEntityId,
        PhysicsBody3D,
        new PhysicsBody3D({
            linearVelocity: [1000, 0, 0],
            ccdEnabled: true,
        }),
    );
    entityManager.AddComponent(
        movingEntityId,
        ColliderSet3D,
        new ColliderSet3D([{ shape: "sphere", radius: 0.25 }]),
    );

    const wallEntityId = entityManager.CreateEntity();
    entityManager.AddComponent(wallEntityId, Transform, new Transform());
    entityManager.AddComponent(
        wallEntityId,
        PhysicsBody3D,
        new PhysicsBody3D({ bodyType: "static" }),
    );
    entityManager.AddComponent(
        wallEntityId,
        ColliderSet3D,
        new ColliderSet3D([
            { shape: "box", halfExtents: [0.05, 2, 2] },
        ]),
    );

    scene.AddSystem(
        SystemPhase.FixedUpdate,
        new PhysicsSystem3D({
            world: new PhysicsWorld3D({ gravity: [0, 0, 0] }),
        }),
    );
    scene.Initialize();
    try {
        scene.FixedUpdate(0.01, 0.01);
        const movingBody = entityManager.GetComponent(
            movingEntityId,
            PhysicsBody3D,
        );
        assert.ok(movingTransform.position.x < 0);
        assert.ok(Math.abs(movingBody.linearVelocity.x) < 1e-6);
    } finally {
        scene.Dispose();
    }
});

test("PhysicsWorld3D updates queries immediately after SynchronizeBodies before Step", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const wall = CreateBody({
        entityId: "wall",
        bodyType: "static",
        position: [0, 0, 0],
        colliders: [{ shape: "box", halfExtents: [0.5, 1, 1], offset: [0, 0, 0] }],
    });

    world.SynchronizeBodies([wall]);

    const rayHit = world.Raycast({
        origin: [-2, 0, 0],
        direction: [1, 0, 0],
        maxDistance: 5,
    });
    assert.equal(rayHit?.entityId, "wall");
    AssertVectorClose(rayHit.normal, [-1, 0, 0]);
    assert.equal(
        world.Overlap({
            shape: { shape: "sphere", radius: 0.25 },
            position: [0.6, 0, 0],
        }).length,
        1,
    );
    const shapeCastHit = world.ShapeCast({
        shape: { shape: "sphere", radius: 0.25 },
        position: [-2, 0, 0],
        displacement: [4, 0, 0],
    });
    assert.equal(shapeCastHit?.entityId, "wall");
    AssertVectorClose(shapeCastHit.normal, [-1, 0, 0]);

    world.SynchronizeBodies([{ ...wall, position: [10, 0, 0] }]);
    assert.equal(
        world.Raycast({
            origin: [-2, 0, 0],
            direction: [1, 0, 0],
            maxDistance: 5,
        }),
        null,
    );
    assert.equal(
        world.Raycast({
            origin: [8, 0, 0],
            direction: [1, 0, 0],
            maxDistance: 5,
        })?.entityId,
        "wall",
    );

    world.SynchronizeBodies([
        {
            ...wall,
            position: [10, 0, 0],
            colliders: [
                { shape: "sphere", radius: 2 },
                {
                    shape: "sphere",
                    radius: 1,
                    offset: [5, 0, 0],
                },
            ],
        },
    ]);
    const replacementHit = world.Raycast({
        origin: [-2, 0, 0],
        direction: [1, 0, 0],
        maxDistance: 15,
    });
    assert.equal(replacementHit?.entityId, "wall");
    assert.equal(replacementHit?.distance, 10);
    assert.equal(
        world.Raycast({
            origin: [13.5, 0, 0],
            direction: [1, 0, 0],
            maxDistance: 4,
        })?.colliderIndex,
        1,
    );

    world.SynchronizeBodies([
        {
            ...wall,
            position: [10, 0, 0],
            colliders: [{ shape: "sphere", radius: 2 }],
        },
    ]);
    assert.equal(
        world.Raycast({
            origin: [13.5, 0, 0],
            direction: [1, 0, 0],
            maxDistance: 5,
        }),
        null,
    );

    world.SynchronizeBodies([]);
    assert.equal(
        world.Raycast({
            origin: [8, 0, 0],
            direction: [1, 0, 0],
            maxDistance: 5,
        }),
        null,
    );
});

test("PhysicsWorld3D queries rotated boxes outside their unrotated bounds", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    world.SynchronizeBodies([
        CreateBody({
            entityId: "rotated-wall",
            bodyType: "static",
            rotation: [0, Math.PI / 4, 0],
            colliders: [
                {
                    shape: "box",
                    halfExtents: [2, 0.25, 0.25],
                    offset: [0, 0, 0],
                },
            ],
        }),
    ]);

    assert.equal(
        world.Raycast({
            origin: [1, 3, -1],
            direction: [0, -1, 0],
            maxDistance: 6,
        })?.entityId,
        "rotated-wall",
    );
    assert.equal(
        world.Overlap({
            shape: { shape: "sphere", radius: 0.1 },
            position: [1, 0, -1],
        })[0]?.entityId,
        "rotated-wall",
    );
    assert.equal(
        world.ShapeCast({
            shape: { shape: "sphere", radius: 0.1 },
            position: [1, 3, -1],
            displacement: [0, -5, 0],
        })?.entityId,
        "rotated-wall",
    );
});

test("PhysicsSystem3D initializes step-1 queries and CreateQuerySyncSystem preserves kinematic velocity", () => {
    const scene = new Scene("physics-query-sync-test");
    const entityManager = scene.EntityManager;

    const moverId = entityManager.CreateEntity();
    const moverTransform = new Transform();
    moverTransform.position.Set(0, 0, 0);
    entityManager.AddComponent(moverId, Transform, moverTransform);
    entityManager.AddComponent(
        moverId,
        PhysicsBody3D,
        new PhysicsBody3D({ bodyType: "kinematic" }),
    );
    entityManager.AddComponent(
        moverId,
        ColliderSet3D,
        new ColliderSet3D([{ shape: "box", halfExtents: [0.5, 0.5, 0.5] }]),
    );

    const dynamicId = entityManager.CreateEntity();
    const dynamicTransform = new Transform();
    dynamicTransform.position.Set(1.1, 0, 0);
    const dynamicBody = new PhysicsBody3D();
    entityManager.AddComponent(dynamicId, Transform, dynamicTransform);
    entityManager.AddComponent(dynamicId, PhysicsBody3D, dynamicBody);
    entityManager.AddComponent(dynamicId, ColliderSet3D, new ColliderSet3D());

    const physicsSystem = new PhysicsSystem3D({
        world: new PhysicsWorld3D({ gravity: [0, 0, 0] }),
    });
    const observedHits = [];
    scene.AddSystem(SystemPhase.FixedUpdate, {
        FixedUpdate() {
            moverTransform.position.Set(0.2, 0, 0);
        },
    });
    scene.AddSystem(
        SystemPhase.FixedUpdate,
        physicsSystem.CreateQuerySyncSystem(),
    );
    scene.AddSystem(SystemPhase.FixedUpdate, {
        FixedUpdate() {
            const hit = physicsSystem.API.Raycast({
                origin: [0.2, 2, 0],
                direction: [0, -1, 0],
                maxDistance: 5,
            });
            observedHits.push(hit?.entityId ?? null);
        },
    });
    scene.AddSystem(SystemPhase.FixedUpdate, physicsSystem);
    scene.Initialize();

    try {
        const initialHit = physicsSystem.API.Raycast({
            origin: [0, 2, 0],
            direction: [0, -1, 0],
            maxDistance: 5,
        });
        assert.equal(initialHit?.entityId, moverId);

        const profiler = new Profiler();
        profiler.BeginFrame(1);
        scene.FixedUpdate(0.1, 0.1, { profiler });
        const frame = profiler.EndFrame();

        assert.deepEqual(observedHits, [moverId]);
        assert.ok(dynamicBody.linearVelocity.x > 0.5);

        const collectScopes = frame.scopes.filter(
            (scope) => scope.name === "physics.body-collect",
        );
        const querySnapshotScopes = frame.scopes.filter(
            (scope) => scope.name === "physics.query-snapshot",
        );
        assert.equal(collectScopes.length, 1);
        assert.equal(querySnapshotScopes.length, 2);
        assert.equal(frame.metrics["physics.query-proxies.created"], 0);
        assert.equal(frame.metrics["physics.query-proxies.reused"], 4);
    } finally {
        scene.Dispose();
    }
});

test("returns detached step results across repeated steps", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const body = CreateBody({
        entityId: "snapshot-body",
        linearVelocity: [1, 0, 0],
    });

    const firstResults = world.Step([body], 0.1);
    const firstPosition = firstResults[0].position.Clone();
    const secondResults = world.Step(0.1);

    assert.notStrictEqual(secondResults, firstResults);
    assert.notStrictEqual(secondResults[0], firstResults[0]);
    assert.notStrictEqual(secondResults[0].position, firstResults[0].position);
    assert.deepEqual(firstResults[0].position, firstPosition);
    assert.deepEqual(secondResults[0].position.ToArray(), [0.2, 0, 0]);
});
