import assert from "node:assert/strict";
import test from "node:test";
import { ColliderSet3D } from "../../src/components/collider-set-3d.js";
import { Profiler } from "../../src/diagnostics/profiling/profiler.js";
import { PhysicsWorld3D } from "../../src/physics/3d/physics-world-3d.js";
import { Vector3 } from "../../src/math/vector3.js";

function CreateBody({
    entityId,
    bodyType = "dynamic",
    position = [0, 0, 0],
    linearVelocity = [0, 0, 0],
    ccdEnabled = false,
    allowSleep = true,
    colliders,
}) {
    return {
        entityId,
        bodyType,
        mass: 1,
        position,
        rotation: [0, 0, 0],
        linearVelocity,
        angularVelocity: [0, 0, 0],
        ccdEnabled,
        allowSleep,
        colliders,
    };
}

const floorMesh = {
    shape: "staticMesh",
    vertices: [
        [-10, 0, -10],
        [-10, 0, 10],
        [10, 0, 10],
        [10, 0, -10],
    ],
    indices: [0, 1, 2, 0, 2, 3],
};

test("resolves a sphere against an accelerated static mesh", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const results = world.Step(
        [
            CreateBody({
                entityId: "sphere",
                position: [0, 0.6, 0],
                linearVelocity: [0, -5, 0],
                colliders: [{ shape: "sphere", radius: 0.5 }],
            }),
            CreateBody({
                entityId: "floor",
                bodyType: "static",
                colliders: [floorMesh],
            }),
        ],
        0.05,
    );

    assert.ok(results[0].position.y >= 0.499);
    assert.ok(Math.abs(results[0].linearVelocity.y) < 1e-6);
});

test("resolves a cooked convex collider against a static box", () => {
    const convexVertices = [
        [-0.5, -0.5, -0.5],
        [0.5, -0.5, -0.5],
        [-0.5, 0.5, -0.5],
        [0.5, 0.5, -0.5],
        [-0.5, -0.5, 0.5],
        [0.5, -0.5, 0.5],
        [-0.5, 0.5, 0.5],
        [0.5, 0.5, 0.5],
    ];
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const results = world.Step(
        [
            CreateBody({
                entityId: "convex",
                position: [0, 0.4, 0],
                colliders: [{ shape: "convex", vertices: convexVertices }],
            }),
            CreateBody({
                entityId: "floor",
                bodyType: "static",
                position: [0, -0.5, 0],
                colliders: [
                    { shape: "box", halfExtents: [5, 0.5, 5] },
                ],
            }),
        ],
        1 / 60,
    );

    assert.ok(results[0].position.y >= 0.499);
});

test("selective sphere CCD stops a fast body at a static wall", () => {
    const wall = CreateBody({
        entityId: "wall",
        bodyType: "static",
        colliders: [{ shape: "box", halfExtents: [0.05, 2, 2] }],
    });
    const movingSphere = CreateBody({
        entityId: "moving-sphere",
        position: [-5, 0, 0],
        linearVelocity: [1000, 0, 0],
        ccdEnabled: true,
        colliders: [{ shape: "sphere", radius: 0.25 }],
    });
    const discreteSphere = CreateBody({
        entityId: "discrete-sphere",
        position: [-5, 1, 0],
        linearVelocity: [1000, 0, 0],
        colliders: [{ shape: "sphere", radius: 0.25 }],
    });
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const results = world.Step([wall, movingSphere, discreteSphere], 0.01);
    const moved = new Map(results.map((result) => [result.entityId, result]));

    assert.ok(moved.get("moving-sphere").position.x < 0);
    assert.ok(Math.abs(moved.get("moving-sphere").linearVelocity.x) < 1e-6);
    assert.ok(moved.get("discrete-sphere").position.x > 4);
});

test("sphere CCD applies restitution when it hits a static wall", () => {
    const wall = CreateBody({
        entityId: "restitution-wall",
        bodyType: "static",
        colliders: [
            {
                shape: "box",
                halfExtents: [0.05, 2, 2],
                restitution: 1,
            },
        ],
    });
    const movingSphere = CreateBody({
        entityId: "restitution-sphere",
        position: [-5, 0, 0],
        linearVelocity: [1000, 0, 0],
        ccdEnabled: true,
        colliders: [{ shape: "sphere", radius: 0.25, restitution: 1 }],
    });
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const results = world.Step([wall, movingSphere], 0.01);
    const result = results.find(
        (body) => body.entityId === "restitution-sphere",
    );

    assert.ok(result.position.x < 0);
    assert.ok(result.linearVelocity.x < -900);
});

test("sphere CCD uses static mesh BVH triangles", () => {
    const body = CreateBody({
        entityId: "falling-sphere",
        position: [0, 5, 0],
        linearVelocity: [0, -100, 0],
        ccdEnabled: true,
        colliders: [{ shape: "sphere", radius: 0.5 }],
    });
    const floor = CreateBody({
        entityId: "mesh-floor",
        bodyType: "static",
        colliders: [floorMesh],
    });
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const results = world.Step([body, floor], 0.1);

    assert.ok(results[0].position.y >= 0.499);
    assert.ok(Math.abs(results[0].linearVelocity.y) < 1e-6);
});

test("sleeping bodies wake on impulse and preserve their inertia", () => {
    const body = CreateBody({
        entityId: "sleeping-sphere",
        position: [0, 0.5, 0],
        colliders: [{ shape: "sphere", radius: 0.5 }],
    });
    const floor = CreateBody({
        entityId: "floor",
        bodyType: "static",
        position: [0, -0.5, 0],
        colliders: [{ shape: "box", halfExtents: [5, 0.5, 5] }],
    });
    const world = new PhysicsWorld3D({ gravity: [0, -9.81, 0] });
    world.SynchronizeBodies([body, floor]);
    for (let step = 0; step < 90; step += 1) {
        world.Step(1 / 60);
    }

    const runtimeBody = world._bodies.get("sleeping-sphere");
    assert.equal(runtimeBody.sleeping, true);
    assert.ok(
        runtimeBody.inverseInertiaLocal.elements.some((value) => value !== 0),
    );
    assert.equal(world.ApplyImpulse("sleeping-sphere", [1, 0, 0]), true);
    assert.equal(runtimeBody.sleeping, false);
    assert.ok(runtimeBody.linearVelocity.x > 0);
    assert.ok(
        runtimeBody.inverseInertiaWorld.elements.some((value) => value !== 0),
    );
});

test("keeps runtime body vectors stable across steps, commands, sync, and sleep", () => {
    const world = new PhysicsWorld3D({ gravity: [0, -9.81, 0] });
    const dynamic = CreateBody({
        entityId: "vector-identity-dynamic",
        position: [0, 0.5, 0],
        colliders: [{ shape: "sphere", radius: 0.5 }],
    });
    const kinematic = CreateBody({
        entityId: "vector-identity-kinematic",
        bodyType: "kinematic",
        position: [10, 0, 0],
        colliders: [{ shape: "box", halfExtents: [0.5, 0.5, 0.5] }],
    });
    const staticBody = CreateBody({
        entityId: "vector-identity-static",
        bodyType: "static",
        position: [0, -0.5, 0],
        colliders: [{ shape: "box", halfExtents: [5, 0.5, 5] }],
    });

    world.SynchronizeBodies([dynamic, staticBody, kinematic]);

    const dynamicRuntimeBody = world._bodies.get(dynamic.entityId);
    const kinematicRuntimeBody = world._bodies.get(kinematic.entityId);
    const staticRuntimeBody = world._bodies.get(staticBody.entityId);
    const runtimeBodies = [
        dynamicRuntimeBody,
        kinematicRuntimeBody,
        staticRuntimeBody,
    ];
    const vectorFields = [
        "position",
        "rotation",
        "linearVelocity",
        "angularVelocity",
        "force",
    ];
    const resultVectorFields = [
        "position",
        "rotation",
        "linearVelocity",
        "angularVelocity",
    ];
    const vectorReferences = runtimeBodies.map((body) =>
        vectorFields.map((field) => body[field]),
    );

    const assertVectorsStable = () => {
        for (let bodyIndex = 0; bodyIndex < runtimeBodies.length; bodyIndex += 1) {
            for (
                let vectorIndex = 0;
                vectorIndex < vectorFields.length;
                vectorIndex += 1
            ) {
                const field = vectorFields[vectorIndex];
                assert.strictEqual(
                    runtimeBodies[bodyIndex][field],
                    vectorReferences[bodyIndex][vectorIndex],
                    runtimeBodies[bodyIndex].entityId + "." + field,
                );
            }
        }
    };

    const assertResultsDetached = (results) => {
        for (const result of results) {
            const runtimeBody = world._bodies.get(result.entityId);
            for (const field of resultVectorFields) {
                assert.notStrictEqual(
                    result[field],
                    runtimeBody[field],
                    result.entityId + "." + field + " result",
                );
            }
        }
    };

    const StepAndAssert = () => {
        const results = world.Step(1 / 60);
        assertVectorsStable();
        assertResultsDetached(results);
    };

    StepAndAssert();

    assert.equal(world.ApplyImpulse(dynamic.entityId, [1, 0, 0]), true);
    assertVectorsStable();

    assert.equal(world.ApplyForce(dynamic.entityId, [0, 1, 0]), true);
    assertVectorsStable();

    StepAndAssert();

    assert.equal(
        world.SetLinearVelocity(dynamic.entityId, [0, 0, 0]),
        true,
    );
    assertVectorsStable();

    assert.equal(
        world.SetAngularVelocity(dynamic.entityId, [0, 0, 0]),
        true,
    );
    assertVectorsStable();

    for (
        let step = 0;
        step < 90 && !dynamicRuntimeBody.sleeping;
        step += 1
    ) {
        StepAndAssert();
    }
    assert.equal(dynamicRuntimeBody.sleeping, true);

    const movedKinematic = { ...kinematic, position: [11, 0, 0] };
    world.SynchronizeBodies([dynamic, staticBody, movedKinematic], 0.5);
    assertVectorsStable();
    assert.deepEqual(kinematicRuntimeBody.linearVelocity.ToArray(), [2, 0, 0]);

    const movedStatic = {
        ...staticBody,
        position: [20, -0.5, 0],
        linearVelocity: [1, 2, 3],
        angularVelocity: [4, 5, 6],
    };
    world.SynchronizeBodies([dynamic, movedStatic, movedKinematic]);
    assertVectorsStable();
    assert.deepEqual(staticRuntimeBody.linearVelocity.ToArray(), [0, 0, 0]);
    assert.deepEqual(staticRuntimeBody.angularVelocity.ToArray(), [0, 0, 0]);
});

test("moving kinematic bodies wake and push sleeping dynamic bodies", () => {
    const world = new PhysicsWorld3D({ gravity: [0, -9.81, 0] });
    const sphere = CreateBody({
        entityId: "sleeping-sphere",
        position: [0, 0.5, 0],
        colliders: [{ shape: "sphere", radius: 0.5 }],
    });
    const floor = CreateBody({
        entityId: "floor",
        bodyType: "static",
        position: [0, -0.5, 0],
        colliders: [{ shape: "box", halfExtents: [5, 0.5, 5] }],
    });
    const pusher = CreateBody({
        entityId: "kinematic-pusher",
        bodyType: "kinematic",
        position: [-3, 0.5, 0],
        colliders: [{ shape: "box", halfExtents: [0.5, 0.5, 0.5] }],
    });

    world.SynchronizeBodies([sphere, floor, pusher]);
    for (let step = 0; step < 90; step += 1) {
        world.Step(1 / 60);
    }

    world.SynchronizeBodies(
        [sphere, floor, { ...pusher, position: [-0.6, 0.5, 0] }],
        0.1,
    );
    const result = world.Step(0.1).find(
        (body) => body.entityId === "sleeping-sphere",
    );

    assert.ok(result.position.x > 0.05);
    assert.ok(result.linearVelocity.x > 0.05);
});

test("moving a static body wakes its previously attached island", () => {
    const world = new PhysicsWorld3D({ gravity: [0, -9.81, 0] });
    const sphereColliders = new ColliderSet3D([
        { shape: "sphere", radius: 0.5 },
    ]).shapes;
    const floorColliders = new ColliderSet3D([
        { shape: "box", halfExtents: [5, 0.5, 5] },
    ]).shapes;
    const sphere = CreateBody({
        entityId: "sphere",
        position: [0, 0.5, 0],
        colliders: sphereColliders,
    });
    const floor = CreateBody({
        entityId: "floor",
        bodyType: "static",
        position: [0, -0.5, 0],
        colliders: floorColliders,
    });
    const profiler = new Profiler();
    let frameNumber = 1;
    const StepAndReadSleepingCount = () => {
        profiler.BeginFrame(frameNumber);
        world.Step(1 / 60, { profiler });
        frameNumber += 1;
        return profiler.EndFrame().metrics["physics.sleeping.bodies"];
    };

    world.SynchronizeBodies([sphere, floor]);
    for (let step = 0; step < 40; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 1);

    world.SynchronizeBodies([
        sphere,
        { ...floor, position: [20, -0.5, 0] },
    ], 1 / 60);

    assert.equal(StepAndReadSleepingCount(), 0);
});

test("removing a static body wakes its attached island", () => {
    const world = new PhysicsWorld3D({ gravity: [0, -9.81, 0] });
    const sphereColliders = new ColliderSet3D([
        { shape: "sphere", radius: 0.5 },
    ]).shapes;
    const floorColliders = new ColliderSet3D([
        { shape: "box", halfExtents: [5, 0.5, 5] },
    ]).shapes;
    const sphere = CreateBody({
        entityId: "sphere",
        position: [0, 0.5, 0],
        colliders: sphereColliders,
    });
    const floor = CreateBody({
        entityId: "floor",
        bodyType: "static",
        position: [0, -0.5, 0],
        colliders: floorColliders,
    });
    const profiler = new Profiler();
    let frameNumber = 1;
    const StepAndReadSleepingCount = () => {
        profiler.BeginFrame(frameNumber);
        world.Step(1 / 60, { profiler });
        frameNumber += 1;
        return profiler.EndFrame().metrics["physics.sleeping.bodies"];
    };

    world.SynchronizeBodies([sphere, floor]);
    for (let step = 0; step < 40; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 1);

    world.SynchronizeBodies([sphere]);

    assert.equal(StepAndReadSleepingCount(), 0);
});

test("wakes a full sleeping contact island from one body velocity change", () => {
    const world = new PhysicsWorld3D({ gravity: [0, -9.81, 0] });
    const bodies = [
        CreateBody({
            entityId: "a-bottom",
            position: [0, 0.5, 0],
            colliders: [{ shape: "sphere", radius: 0.5 }],
        }),
        CreateBody({
            entityId: "m-middle",
            position: [0, 1.5, 0],
            colliders: [{ shape: "sphere", radius: 0.5 }],
        }),
        CreateBody({
            entityId: "z-top",
            position: [0, 2.5, 0],
            colliders: [{ shape: "sphere", radius: 0.5 }],
        }),
        CreateBody({
            entityId: "floor",
            bodyType: "static",
            position: [0, -0.5, 0],
            colliders: [{ shape: "box", halfExtents: [5, 0.5, 5] }],
        }),
    ];
    const profiler = new Profiler();
    let frameNumber = 1;
    const StepAndReadSleepingCount = () => {
        profiler.BeginFrame(frameNumber);
        world.Step(1 / 60, { profiler });
        frameNumber += 1;
        return profiler.EndFrame().metrics["physics.sleeping.bodies"];
    };

    world.SynchronizeBodies(bodies);
    for (let step = 0; step < 90; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 3);

    world.SetLinearVelocity("z-top", [1, 0, 0]);

    assert.equal(StepAndReadSleepingCount(), 0);
});

test("wakes and splits an island when a dynamic collider changes", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const largeCollider = new ColliderSet3D([
        { shape: "sphere", radius: 0.5 },
    ]).shapes;
    const smallCollider = new ColliderSet3D([
        { shape: "sphere", radius: 0.1 },
    ]).shapes;
    const bodies = [
        CreateBody({
            entityId: "bottom",
            position: [-0.9, 0, 0],
            colliders: largeCollider,
        }),
        CreateBody({
            entityId: "middle",
            colliders: largeCollider,
        }),
        CreateBody({
            entityId: "top",
            position: [0.9, 0, 0],
            colliders: largeCollider,
        }),
    ];
    const profiler = new Profiler();
    let frameNumber = 1;
    const StepAndReadSleepingCount = () => {
        profiler.BeginFrame(frameNumber);
        world.Step(1 / 60, { profiler });
        frameNumber += 1;
        return profiler.EndFrame().metrics["physics.sleeping.bodies"];
    };

    world.SynchronizeBodies(bodies);
    for (let step = 0; step < 40; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 3);

    world.SynchronizeBodies([
        bodies[0],
        { ...bodies[1], colliders: smallCollider },
        bodies[2],
    ]);
    assert.equal(StepAndReadSleepingCount(), 0);

    for (let step = 0; step < 40; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 3);

    world.SetLinearVelocity("bottom", [1, 0, 0]);

    assert.equal(StepAndReadSleepingCount(), 2);
});

test("rebuilds multi-collider contact islands after body removal", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const colliders = [
        { shape: "sphere", radius: 0.5 },
        { shape: "sphere", radius: 0.5 },
    ];
    const bodies = [
        CreateBody({ entityId: "indexed-left", colliders }),
        CreateBody({
            entityId: "indexed-right",
            position: [0.9, 0, 0],
            colliders,
        }),
    ];
    const profiler = new Profiler();
    let frameNumber = 1;
    const StepAndReadSleepingCount = () => {
        profiler.BeginFrame(frameNumber);
        world.Step(1 / 60, { profiler });
        frameNumber += 1;
        return profiler.EndFrame().metrics["physics.sleeping.bodies"];
    };

    world.SynchronizeBodies(bodies);
    for (let step = 0; step < 40; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 2);

    world.SynchronizeBodies([]);
    world.SynchronizeBodies(bodies);
    for (let step = 0; step < 40; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 2);

    world.SetLinearVelocity("indexed-left", [1, 0, 0]);
    assert.equal(StepAndReadSleepingCount(), 0);
});

test("a non-sleepable body pins its island awake and restarts sleep delay", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const colliders = new ColliderSet3D([
        { shape: "sphere", radius: 0.5 },
    ]).shapes;
    const left = CreateBody({
        entityId: "left",
        position: [-0.9, 0, 0],
        colliders,
    });
    const right = CreateBody({
        entityId: "right",
        allowSleep: false,
        colliders,
    });
    const profiler = new Profiler();
    let frameNumber = 1;
    const StepAndReadSleepingCount = () => {
        profiler.BeginFrame(frameNumber);
        world.Step(1 / 60, { profiler });
        frameNumber += 1;
        return profiler.EndFrame().metrics["physics.sleeping.bodies"];
    };

    world.SynchronizeBodies([left, right]);
    for (let step = 0; step < 40; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 0);

    world.SynchronizeBodies([left, { ...right, allowSleep: true }]);
    for (let step = 0; step < 29; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 0);
    assert.equal(StepAndReadSleepingCount(), 2);
});

test("a kinematic body joins connected dynamic bodies into one island", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const colliders = new ColliderSet3D([
        { shape: "sphere", radius: 0.5 },
    ]).shapes;
    const bodies = [
        CreateBody({
            entityId: "left",
            position: [-0.9, 0, 0],
            colliders,
        }),
        CreateBody({
            entityId: "bridge",
            bodyType: "kinematic",
            colliders,
        }),
        CreateBody({
            entityId: "right",
            position: [0.9, 0, 0],
            colliders,
        }),
    ];
    const profiler = new Profiler();
    let frameNumber = 1;
    const StepAndReadSleepingCount = () => {
        profiler.BeginFrame(frameNumber);
        world.Step(1 / 60, { profiler });
        frameNumber += 1;
        return profiler.EndFrame().metrics["physics.sleeping.bodies"];
    };

    world.SynchronizeBodies(bodies);
    for (let step = 0; step < 40; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 2);

    world.SetLinearVelocity("left", [1, 0, 0]);

    assert.equal(StepAndReadSleepingCount(), 0);
});

test("moving a kinematic bridge wakes and splits a sleeping island", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const colliders = new ColliderSet3D([
        { shape: "sphere", radius: 0.5 },
    ]).shapes;
    const left = CreateBody({
        entityId: "left",
        position: [-0.9, 0, 0],
        colliders,
    });
    const bridge = CreateBody({
        entityId: "bridge",
        bodyType: "kinematic",
        colliders,
    });
    const right = CreateBody({
        entityId: "right",
        position: [0.9, 0, 0],
        colliders,
    });
    const profiler = new Profiler();
    let frameNumber = 1;
    const StepAndReadSleepingCount = () => {
        profiler.BeginFrame(frameNumber);
        world.Step(1 / 60, { profiler });
        frameNumber += 1;
        return profiler.EndFrame().metrics["physics.sleeping.bodies"];
    };

    world.SynchronizeBodies([left, bridge, right]);
    for (let step = 0; step < 40; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 2);

    world.SynchronizeBodies([
        left,
        { ...bridge, position: [20, 0, 0] },
        right,
    ], 1 / 60);
    assert.equal(StepAndReadSleepingCount(), 0);

    for (let step = 0; step < 40; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 2);

    world.SetLinearVelocity("left", [1, 0, 0]);

    assert.equal(StepAndReadSleepingCount(), 1);
});

test("a shared static floor does not connect separate sleep islands", () => {
    const world = new PhysicsWorld3D({ gravity: [0, -9.81, 0] });
    const sphereColliders = new ColliderSet3D([
        { shape: "sphere", radius: 0.5 },
    ]).shapes;
    const floorColliders = new ColliderSet3D([
        { shape: "box", halfExtents: [10, 0.5, 5] },
    ]).shapes;
    const bodies = [
        CreateBody({
            entityId: "left",
            position: [-3, 0.5, 0],
            colliders: sphereColliders,
        }),
        CreateBody({
            entityId: "right",
            position: [3, 0.5, 0],
            colliders: sphereColliders,
        }),
        CreateBody({
            entityId: "floor",
            bodyType: "static",
            position: [0, -0.5, 0],
            colliders: floorColliders,
        }),
    ];
    const profiler = new Profiler();
    let frameNumber = 1;
    const StepAndReadSleepingCount = () => {
        profiler.BeginFrame(frameNumber);
        world.Step(1 / 60, { profiler });
        frameNumber += 1;
        return profiler.EndFrame().metrics["physics.sleeping.bodies"];
    };

    world.SynchronizeBodies(bodies);
    for (let step = 0; step < 40; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 2);

    world.SetLinearVelocity("left", [1, 0, 0]);

    assert.equal(StepAndReadSleepingCount(), 1);
});

test("trigger contacts do not connect sleep islands", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const triggerColliders = new ColliderSet3D([
        { shape: "sphere", radius: 0.5, isTrigger: true },
    ]).shapes;
    const solidColliders = new ColliderSet3D([
        { shape: "sphere", radius: 0.5 },
    ]).shapes;
    const bodies = [
        CreateBody({
            entityId: "trigger",
            colliders: triggerColliders,
        }),
        CreateBody({
            entityId: "overlap",
            colliders: solidColliders,
        }),
    ];
    const profiler = new Profiler();
    let frameNumber = 1;
    const StepAndReadSleepingCount = () => {
        profiler.BeginFrame(frameNumber);
        world.Step(1 / 60, { profiler });
        frameNumber += 1;
        return profiler.EndFrame().metrics["physics.sleeping.bodies"];
    };

    world.SynchronizeBodies(bodies);
    for (let step = 0; step < 40; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 2);

    world.SetLinearVelocity("trigger", [1, 0, 0]);

    assert.equal(StepAndReadSleepingCount(), 1);
    assert.equal(world.DrainEvents()[0].type, "trigger-stay");
});

test("removing a body wakes and splits its previous island", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const colliders = new ColliderSet3D([
        { shape: "sphere", radius: 0.5 },
    ]).shapes;
    const bodies = [
        CreateBody({
            entityId: "left",
            position: [-0.9, 0, 0],
            colliders,
        }),
        CreateBody({
            entityId: "bridge",
            colliders,
        }),
        CreateBody({
            entityId: "right",
            position: [0.9, 0, 0],
            colliders,
        }),
    ];
    const profiler = new Profiler();
    let frameNumber = 1;
    const StepAndReadSleepingCount = () => {
        profiler.BeginFrame(frameNumber);
        world.Step(1 / 60, { profiler });
        frameNumber += 1;
        return profiler.EndFrame().metrics["physics.sleeping.bodies"];
    };

    world.SynchronizeBodies(bodies);
    for (let step = 0; step < 40; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 3);

    world.SynchronizeBodies([bodies[0], bodies[2]]);
    assert.equal(StepAndReadSleepingCount(), 0);

    for (let step = 0; step < 40; step += 1) {
        StepAndReadSleepingCount();
    }
    assert.equal(StepAndReadSleepingCount(), 2);

    world.SetLinearVelocity("left", [1, 0, 0]);

    assert.equal(StepAndReadSleepingCount(), 1);
});

test("reuses unchanged convex geometry and mass data during synchronization", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const CreateTrackedColliderSet = () => {
        let vertexReads = 0;
        let volumeReads = 0;
        const vertices = new Proxy(
            [
                new Vector3(0, 0, 0),
                new Vector3(1, 0, 0),
                new Vector3(0, 1, 0),
                new Vector3(0, 0, 1),
            ],
            {
                get(target, property, receiver) {
                    if (
                        typeof property === "string" &&
                        /^\d+$/.test(property)
                    ) {
                        vertexReads += 1;
                    }
                    return Reflect.get(target, property, receiver);
                },
            },
        );
        const assetId = "physics:tracked-convex";
        const geometry = {
            vertices,
            get volume() {
                volumeReads += 1;
                return 1;
            },
            centerOfMass: new Vector3(0.25, 0.25, 0.25),
            bounds: {
                minimum: new Vector3(0, 0, 0),
                maximum: new Vector3(1, 1, 1),
            },
        };
        const colliderSet = new ColliderSet3D([
            {
                shape: "convex",
                physicsAssetId: assetId,
                geometryIndex: 0,
                physicsAssetHandle: {
                    AssetId: assetId,
                    Current: {
                        type: "astral-physics-collider",
                        version: 1,
                        convexHulls: [geometry],
                        staticMeshes: [],
                    },
                },
            },
        ]);
        return {
            colliders: colliderSet.shapes,
            GetReads: () => ({ vertexReads, volumeReads }),
        };
    };
    const first = CreateTrackedColliderSet();
    const body = CreateBody({
        entityId: "convex-body",
        colliders: first.colliders,
    });

    world.SynchronizeBodies([body]);
    const firstReads = first.GetReads();
    world.SynchronizeBodies([body]);
    assert.deepEqual(first.GetReads(), firstReads);

    const replacement = CreateTrackedColliderSet();
    world.SynchronizeBodies([
        { ...body, mass: 2, colliders: replacement.colliders },
    ]);
    assert.ok(replacement.GetReads().vertexReads > 0);
    assert.equal(replacement.GetReads().volumeReads, 1);
});

test("does not revalidate convex geometry while stepping a synchronized world", () => {
    let vertexReads = 0;
    const vertices = new Proxy(
        [
            new Vector3(0, 0, 0),
            new Vector3(1, 0, 0),
            new Vector3(0, 1, 0),
            new Vector3(0, 0, 1),
        ],
        {
            get(target, property, receiver) {
                if (
                    typeof property === "string" &&
                    /^\d+$/.test(property)
                ) {
                    vertexReads += 1;
                }
                return Reflect.get(target, property, receiver);
            },
        },
    );
    const cookedGeometry = {
        vertices,
        volume: 1,
        faces: [
            [0, 2, 1],
            [0, 1, 3],
            [0, 3, 2],
            [1, 2, 3],
        ],
        centerOfMass: new Vector3(0.25, 0.25, 0.25),
        bounds: {
            minimum: new Vector3(0, 0, 0),
            maximum: new Vector3(1, 1, 1),
        },
    };
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const body = CreateBody({
        entityId: "validated-convex-body",
        colliders: [{ shape: "convex", vertices, cookedGeometry }],
    });

    world.SynchronizeBodies([body]);
    const readsBeforeStep = vertexReads;
    world.Step(1 / 60);

    assert.equal(vertexReads - readsBeforeStep, vertices.length * 3);
});

test("sphere CCD sweeps only overlapping broadphase candidates", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const wall = CreateBody({
        entityId: "wall",
        bodyType: "static",
        colliders: [{ shape: "box", halfExtents: [0.05, 2, 2] }],
    });
    const distantBodies = Array.from({ length: 20 }, (_, index) =>
        CreateBody({
            entityId: "distant-" + index,
            bodyType: "static",
            position: [100 + index * 10, 0, 0],
            colliders: [{ shape: "box", halfExtents: [1, 1, 1] }],
        }),
    );
    const sphere = CreateBody({
        entityId: "ccd-sphere",
        position: [-5, 0, 0],
        linearVelocity: [1000, 0, 0],
        ccdEnabled: true,
        colliders: [{ shape: "sphere", radius: 0.25 }],
    });
    const profiler = new Profiler();
    world.SynchronizeBodies([wall, ...distantBodies, sphere]);
    profiler.BeginFrame(1);
    const results = world.Step(0.01, { profiler });
    const frame = profiler.EndFrame();

    assert.ok(
        results.find((body) => body.entityId === "ccd-sphere").position.x < 0,
    );
    assert.equal(frame.metrics["physics.ccd.candidates"], 1);
});

test("revalidates mutable convex collider input when synchronizing a world", () => {
    const vertices = [
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
    ];
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const body = CreateBody({
        entityId: "mutable-convex-body",
        colliders: [{ shape: "convex", vertices }],
    });

    world.SynchronizeBodies([body]);
    vertices[0][0] = Number.NaN;

    assert.throws(
        () => world.SynchronizeBodies([body]),
        /vertex 0 must contain three finite numbers/,
    );
});
