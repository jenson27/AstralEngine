import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ColliderSet3D } from "../../src/components/collider-set-3d.js";
import { PhysicsBody3D } from "../../src/components/physics-body-3d.js";
import { Transform } from "../../src/components/transform.js";
import { Scene } from "../../src/core/scene/scene.js";
import { SystemPhase } from "../../src/core/scene/system-scheduler.js";
import {
    CreatePhysicsWorldForBenchmark,
    PhysicsWorld3D,
} from "../../src/physics/3d/physics-world-3d.js";
import { PhysicsBroadphaseStrategy } from "../../src/physics/3d/collision/physics-broadphase-3d.js";
import { PhysicsSystem3D } from "../../src/systems/physics-system-3d.js";

const golden = JSON.parse(
    readFileSync(
        new URL("./fixtures/physics-solver-golden-3d.json", import.meta.url),
        "utf8",
    ),
);
const worldSampleSteps = new Set([1, 10, 60, 120]);
const sceneSampleSteps = new Set([1, 30, 60]);

function CreateWorldBodies() {
    return [
        {
            entityId: "floor",
            bodyType: "static",
            mass: 1,
            position: [0, -0.5, 0],
            colliders: [{ shape: "box", halfExtents: [10, 0.5, 10] }],
        },
        ...[0, 1, 2].map((index) => ({
            entityId: `stack-${index}`,
            bodyType: "dynamic",
            mass: 1,
            position: [0.05 * index, 0.5 + index, 0],
            colliders: [{ shape: "box", halfExtents: [0.5, 0.5, 0.5] }],
        })),
        {
            entityId: "slider",
            bodyType: "dynamic",
            mass: 1,
            position: [4, 0.25, 0],
            linearVelocity: [3, 0, 0],
            colliders: [
                {
                    shape: "box",
                    halfExtents: [0.5, 0.25, 0.5],
                    friction: 0.6,
                },
            ],
        },
        {
            entityId: "bouncer",
            bodyType: "dynamic",
            mass: 1,
            position: [-3, 3, 0],
            linearVelocity: [0, -6, 0],
            colliders: [{ shape: "sphere", radius: 0.5, restitution: 0.8 }],
        },
        {
            entityId: "heavy",
            bodyType: "dynamic",
            mass: 3,
            position: [-1, 0.5, 4],
            linearVelocity: [2, 0, 0],
            colliders: [{ shape: "sphere", radius: 0.5 }],
        },
        {
            entityId: "light",
            bodyType: "dynamic",
            mass: 1,
            position: [1, 0.5, 4],
            linearVelocity: [-2, 0, 0],
            colliders: [{ shape: "sphere", radius: 0.5 }],
        },
        {
            entityId: "tilted",
            bodyType: "dynamic",
            mass: 1,
            position: [-6, 2, 0],
            rotation: [0.3, 0.2, 0.1],
            angularVelocity: [0, 1, 0],
            colliders: [{ shape: "box", halfExtents: [0.4, 0.6, 0.3] }],
        },
        {
            entityId: "hull",
            bodyType: "dynamic",
            mass: 1,
            position: [6, 1.5, 3],
            colliders: [
                {
                    shape: "convex",
                    vertices: [
                        [0, 0, 0],
                        [1, 0, 0],
                        [0, 1, 0],
                        [0, 0, 1],
                    ],
                },
            ],
        },
    ];
}

function CaptureWorldResults(results) {
    return results.map((result) => ({
        entityId: result.entityId,
        position: result.position.ToArray(),
        rotation: result.rotation.ToArray(),
        linearVelocity: result.linearVelocity.ToArray(),
        angularVelocity: result.angularVelocity.ToArray(),
    }));
}

function RunWorldScenario(strategy) {
    const world = CreatePhysicsWorldForBenchmark({
        strategy,
        gravity: [0, -9.81, 0],
    });
    world.SynchronizeBodies(CreateWorldBodies());
    const samples = {};

    for (let step = 1; step <= 120; step += 1) {
        const results = world.Step(1 / 60);

        if (worldSampleSteps.has(step)) {
            samples[step] = CaptureWorldResults(results);
        }
        if (step === 30) {
            world.ApplyImpulse("slider", [0, 0, 1]);
        }
        if (step === 40) {
            world.ApplyForce("tilted", [0, 20, 0]);
        }
        if (step === 50) {
            world.SetAngularVelocity("hull", [0, 2, 0]);
            world.SetLinearVelocity("bouncer", [1, 0, 0]);
        }
    }

    return samples;
}

function CaptureSceneBody(transform, body) {
    return {
        position: transform.position.ToArray(),
        rotation: transform.rotation.ToArray(),
        linearVelocity: body.linearVelocity.ToArray(),
        angularVelocity: body.angularVelocity.ToArray(),
    };
}

function RunSceneScenario() {
    const scene = new Scene("physics-solver-golden-3d");
    const entityManager = scene.EntityManager;

    const moverId = entityManager.CreateEntity(
        "00000000-0000-4000-8000-000000000001",
    );
    const moverTransform = new Transform();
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

    const dynamicId = entityManager.CreateEntity(
        "00000000-0000-4000-8000-000000000002",
    );
    const dynamicTransform = new Transform();
    dynamicTransform.position.Set(1.1, 0, 0);
    const dynamicBody = new PhysicsBody3D();
    entityManager.AddComponent(dynamicId, Transform, dynamicTransform);
    entityManager.AddComponent(dynamicId, PhysicsBody3D, dynamicBody);
    entityManager.AddComponent(
        dynamicId,
        ColliderSet3D,
        new ColliderSet3D([{ shape: "box", halfExtents: [0.5, 0.5, 0.5] }]),
    );

    const physicsSystem = new PhysicsSystem3D({
        world: new PhysicsWorld3D({ gravity: [0, 0, 0] }),
    });
    let moveStep = 0;
    scene.AddSystem(SystemPhase.FixedUpdate, {
        FixedUpdate() {
            moveStep += 1;
            moverTransform.position.Set(0.2 * moveStep, 0, 0);
        },
    });
    scene.AddSystem(
        SystemPhase.FixedUpdate,
        physicsSystem.CreateQuerySyncSystem(),
    );
    scene.AddSystem(SystemPhase.FixedUpdate, physicsSystem);
    scene.Initialize();

    const samples = {};
    try {
        for (let step = 1; step <= 60; step += 1) {
            scene.FixedUpdate(1 / 60, step / 60);
            if (sceneSampleSteps.has(step)) {
                samples[step] = CaptureSceneBody(dynamicTransform, dynamicBody);
            }
        }
    } finally {
        scene.Dispose();
    }

    return samples;
}

test("physics solver world results match the golden data for both broadphases", () => {
    const actual = {
        sweepAndPrune: RunWorldScenario(
            PhysicsBroadphaseStrategy.SweepAndPrune,
        ),
        dynamicAabbTree: RunWorldScenario(
            PhysicsBroadphaseStrategy.DynamicAabbTree,
        ),
    };
    assert.deepEqual(actual.sweepAndPrune, golden.world.sweepAndPrune);
    assert.deepEqual(actual.dynamicAabbTree, golden.world.dynamicAabbTree);
});

test("physics solver scene results match the golden data", () => {
    assert.deepEqual(RunSceneScenario(), golden.scene);
});
