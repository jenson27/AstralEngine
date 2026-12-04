import assert from "node:assert/strict";
import test from "node:test";
import { ColliderSet3D } from "../../src/components/collider-set-3d.js";
import { Profiler } from "../../src/diagnostics/profiling/profiler.js";
import { PhysicsWorld3D } from "../../src/physics/3d/physics-world-3d.js";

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

    assert.ok(results[0].position[1] >= 0.499);
    assert.ok(Math.abs(results[0].linearVelocity[1]) < 1e-6);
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

    assert.ok(results[0].position[1] >= 0.499);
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

    assert.ok(moved.get("moving-sphere").position[0] < 0);
    assert.ok(Math.abs(moved.get("moving-sphere").linearVelocity[0]) < 1e-6);
    assert.ok(moved.get("discrete-sphere").position[0] > 4);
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

    assert.ok(results[0].position[1] >= 0.499);
    assert.ok(Math.abs(results[0].linearVelocity[1]) < 1e-6);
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
    assert.ok(runtimeBody.inverseInertiaLocal.some((value) => value !== 0));
    assert.equal(world.ApplyImpulse("sleeping-sphere", [1, 0, 0]), true);
    assert.equal(runtimeBody.sleeping, false);
    assert.ok(runtimeBody.linearVelocity[0] > 0);
    assert.ok(runtimeBody.inverseInertiaWorld.some((value) => value !== 0));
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

    assert.ok(result.position[0] > 0.05);
    assert.ok(result.linearVelocity[0] > 0.05);
});

test("reuses unchanged convex geometry and mass data during synchronization", () => {
    const world = new PhysicsWorld3D({ gravity: [0, 0, 0] });
    const CreateTrackedColliderSet = () => {
        let vertexReads = 0;
        let volumeReads = 0;
        const vertices = new Proxy(
            [
                [0, 0, 0],
                [1, 0, 0],
                [0, 1, 0],
                [0, 0, 1],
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
            centerOfMass: [0.25, 0.25, 0.25],
            bounds: {
                minimum: [0, 0, 0],
                maximum: [1, 1, 1],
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
            [0, 0, 0],
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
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
        centerOfMass: [0.25, 0.25, 0.25],
        bounds: {
            minimum: [0, 0, 0],
            maximum: [1, 1, 1],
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
        results.find((body) => body.entityId === "ccd-sphere").position[0] < 0,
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
