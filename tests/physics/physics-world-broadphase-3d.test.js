import assert from "node:assert/strict";
import test from "node:test";
import {
    CreatePhysicsWorldForBenchmark,
} from "../../src/physics/3d/physics-world-3d.js";
import { PhysicsBroadphaseStrategy } from "../../src/physics/3d/collision/physics-broadphase-3d.js";

function CreateBodies() {
    return [
        {
            entityId: "sphere",
            bodyType: "dynamic",
            mass: 1,
            position: [0, 0.9, 0],
            rotation: [0, 0, 0],
            linearVelocity: [1, 0, 0],
            angularVelocity: [0, 0, 0],
            allowSleep: false,
            ccdEnabled: false,
            colliders: [{ shape: "sphere", radius: 0.5 }],
        },
        {
            entityId: "floor",
            bodyType: "static",
            mass: 1,
            position: [0, -0.5, 0],
            rotation: [0, 0, 0],
            linearVelocity: [0, 0, 0],
            angularVelocity: [0, 0, 0],
            allowSleep: false,
            ccdEnabled: false,
            colliders: [{ shape: "box", halfExtents: [2, 0.5, 2] }],
        },
    ];
}

function RunWorldScenario(strategy) {
    const world = CreatePhysicsWorldForBenchmark({ strategy });
    world.SynchronizeBodies(CreateBodies(), 1 / 60);

    const raycast = world.Raycast({
        origin: [0, 3, 0],
        direction: [0, -1, 0],
        maxDistance: 5,
    });
    const overlaps = world.Overlap({
        shape: { shape: "sphere", radius: 0.25 },
        position: [0, 0.2, 0],
    });
    const results = [];
    const events = [];
    for (let step = 0; step < 5; step += 1) {
        results.push(...world.Step(1 / 60));
        events.push(...world.DrainEvents());
    }

    return { raycast, overlaps, results, events };
}

test("physics world behavior matches across broadphase strategies", () => {
    const sweepAndPrune = RunWorldScenario(
        PhysicsBroadphaseStrategy.SweepAndPrune,
    );
    const dynamicAabbTree = RunWorldScenario(
        PhysicsBroadphaseStrategy.DynamicAabbTree,
    );

    assert.deepEqual(dynamicAabbTree, sweepAndPrune);
});
