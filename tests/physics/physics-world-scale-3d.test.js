import assert from "node:assert/strict";
import test from "node:test";
import { PhysicsWorld3D } from "../../src/physics/physics-world-3d.js";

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
