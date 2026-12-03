import assert from "node:assert/strict";
import test from "node:test";
import { ColliderSet3D } from "../../../src/components/collider-set-3d.js";
import { PhysicsBody3D } from "../../../src/components/physics-body-3d.js";
import { Transform } from "../../../src/components/transform.js";
import {
    CreateNeutrophilPhysicsBenchmarkScene,
    CreateNeutrophilPhysicsCorrectnessScene,
    PhysicsBaselineBodyCounts,
    PhysicsBaselineWarmupFrames,
    SummarizePhysicsBaseline,
} from "../../../src/games/neutrophil/physics-baseline.js";

function RunCorrectnessScene() {
    const { scene, playerEntityId, groundEntityId } =
        CreateNeutrophilPhysicsCorrectnessScene();

    try {
        const playerTransform = scene.EntityManager.GetComponent(
            playerEntityId,
            Transform,
        );
        const playerBody = scene.EntityManager.GetComponent(
            playerEntityId,
            PhysicsBody3D,
        );
        const groundTransform = scene.EntityManager.GetComponent(
            groundEntityId,
            Transform,
        );

        for (let step = 0; step < 30; step += 1) {
            scene.FixedUpdate(1 / 60, (step + 1) / 60);
        }

        return {
            playerPosition: [...playerTransform.position],
            playerVelocity: [...playerBody.linearVelocity],
            groundPosition: [...groundTransform.position],
        };
    } finally {
        scene.Dispose();
    }
}

test("Neutrophil physics scene repeats the same fixed-step result", () => {
    const firstRun = RunCorrectnessScene();

    assert.deepEqual(RunCorrectnessScene(), firstRun);
    assert.ok(firstRun.playerPosition[1] < 3);
    assert.ok(firstRun.playerPosition.every(Number.isFinite));
    assert.deepEqual(firstRun.groundPosition, [0, -0.5, 0]);
});

test("physics benchmark scenes create the requested number of bodies", () => {
    for (const bodyCount of PhysicsBaselineBodyCounts) {
        const scene = CreateNeutrophilPhysicsBenchmarkScene(bodyCount);
        try {
            const physicsEntities = [
                ...scene.EntityManager.Query(
                    Transform,
                    PhysicsBody3D,
                    ColliderSet3D,
                ),
            ];
            assert.equal(physicsEntities.length, bodyCount + 1);
        } finally {
            scene.Dispose();
        }
    }
});

test("physics baseline reports percentiles and dropped simulation time", () => {
    const warmupFrames = Array.from(
        { length: PhysicsBaselineWarmupFrames },
        () => ({
            scopes: [{ name: "fixed-update:PhysicsSystem3D", durationMs: 100 }],
            metrics: { "simulation.droppedTimeMs": 0 },
        }),
    );
    const measuredFrames = [
        {
            scopes: [1, 2].map((durationMs) => ({
                name: "fixed-update:PhysicsSystem3D",
                durationMs,
            })),
            metrics: { "simulation.droppedTimeMs": 0 },
        },
        {
            scopes: [],
            metrics: { "simulation.droppedTimeMs": 0 },
        },
        {
            scopes: [3, 4].map((durationMs) => ({
                name: "fixed-update:PhysicsSystem3D",
                durationMs,
            })),
            metrics: { "simulation.droppedTimeMs": 16 },
        },
    ];

    const summary = SummarizePhysicsBaseline([
        ...warmupFrames,
        ...measuredFrames,
    ]);
    assert.deepEqual(
        {
            sampleFrames: summary.sampleFrames,
            physicsSteps: summary.physicsSteps,
            physicsStepMsP50: summary.physicsStepMsP50,
            physicsStepMsP95: summary.physicsStepMsP95,
            physicsStepMsMax: summary.physicsStepMsMax,
            droppedFrames: summary.droppedFrames,
            droppedTimeMs: summary.droppedTimeMs,
        },
        {
            sampleFrames: 3,
            physicsSteps: 4,
            physicsStepMsP50: 2,
            physicsStepMsP95: 4,
            physicsStepMsMax: 4,
            droppedFrames: 1,
            droppedTimeMs: 16,
        },
    );
    assert.deepEqual(summary.physicsStageMs["physics.broadphase"], {
        p50: 0,
        p95: 0,
        max: 0,
    });
    assert.deepEqual(summary.physicsCountersPerStep["physics.bodies"], {
        p50: 0,
        p95: 0,
        max: 0,
    });
});

test("summarizes physics stage percentiles and per-step counters", () => {
    const warmupFrames = Array.from(
        { length: PhysicsBaselineWarmupFrames },
        () => ({ scopes: [], metrics: {} }),
    );
    const measuredFrames = [
        {
            scopes: [
                { name: "fixed-update:PhysicsSystem3D", durationMs: 1 },
                { name: "physics.broadphase", durationMs: 0.2 },
            ],
            metrics: {
                "physics.bodies": 4,
                "physics.ccd.ms": 0.03,
            },
        },
        {
            scopes: [
                { name: "fixed-update:PhysicsSystem3D", durationMs: 1 },
                { name: "fixed-update:PhysicsSystem3D", durationMs: 1 },
                { name: "physics.broadphase", durationMs: 0.4 },
                { name: "physics.broadphase", durationMs: 0.6 },
            ],
            metrics: {
                "physics.bodies": 12,
                "physics.ccd.ms": 0.12,
            },
        },
    ];
    const summary = SummarizePhysicsBaseline([
        ...warmupFrames,
        ...measuredFrames,
    ]);

    assert.deepEqual(summary.physicsStageMs["physics.broadphase"], {
        p50: 0.4,
        p95: 0.6,
        max: 0.6,
    });
    assert.deepEqual(summary.physicsStageMs["physics.ccd.ms"], {
        p50: 0.03,
        p95: 0.06,
        max: 0.06,
    });
    assert.deepEqual(summary.physicsCountersPerStep["physics.bodies"], {
        p50: 4,
        p95: 6,
        max: 6,
    });
});
