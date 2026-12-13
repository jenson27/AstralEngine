import assert from "node:assert/strict";
import test from "node:test";
import { ColliderSet2D } from "../../../src/components/collider-set-2d.js";
import { PhysicsBody2D } from "../../../src/components/physics-body-2d.js";
import { Transform } from "../../../src/components/transform.js";
import {
    CreatePhysicsBenchmarkScene2D,
    CreatePhysicsQueryBenchmarkWorkload2D,
    PhysicsQueryBenchmarkQueryCount2D,
    SummarizePhysicsBaseline2D,
    SummarizePhysicsBenchmarkCaptures2D,
    SummarizePhysicsQueryCaptures2D,
} from "../../../src/physics/benchmarks/2d/physics-benchmark-2d.js";

test("2D benchmark scenes create the requested bodies and layout fixtures", () => {
    for (const layout of ["stack", "sparse", "clustered"]) {
        const { scene } = CreatePhysicsBenchmarkScene2D(16, { layout });

        try {
            const entities = [
                ...scene.EntityManager.Query(
                    Transform,
                    PhysicsBody2D,
                    ColliderSet2D,
                ),
            ];
            const dynamicEntities = entities.filter(
                (entityId) =>
                    scene.EntityManager.GetComponent(
                        entityId,
                        PhysicsBody2D,
                    ).bodyType === "dynamic",
            );
            const staticEntities = entities.filter(
                (entityId) =>
                    scene.EntityManager.GetComponent(
                        entityId,
                        PhysicsBody2D,
                    ).bodyType === "static",
            );

            assert.equal(dynamicEntities.length, 16);
            assert.equal(staticEntities.length, layout === "sparse" ? 3 : 1);
            for (let index = 0; index < dynamicEntities.length; index += 1) {
                const [shape] = scene.EntityManager.GetComponent(
                    dynamicEntities[index],
                    ColliderSet2D,
                ).shapes;
                const expectedShape =
                    layout === "stack" || index % 2 === 0 ? "circle" : "box";
                assert.equal(shape.shape, expectedShape);
                if (shape.shape === "box") {
                    assert.equal(shape.radius, 0);
                }
            }
        } finally {
            scene.Dispose();
        }
    }

    const { scene } = CreatePhysicsBenchmarkScene2D(200, {
        layout: "clustered",
    });
    try {
        const dynamicBodyCount = [
            ...scene.EntityManager.Query(
                Transform,
                PhysicsBody2D,
                ColliderSet2D,
            ),
        ].filter(
            (entityId) =>
                scene.EntityManager.GetComponent(entityId, PhysicsBody2D)
                    .bodyType === "dynamic",
        ).length;
        assert.equal(dynamicBodyCount, 200);
    } finally {
        scene.Dispose();
    }
});

test("2D benchmark summaries skip warm-up frames and aggregate captures", () => {
    const createFrame = (physicsMs, solveMs, droppedTimeMs = 0) => ({
        scopes: [
            { name: "fixed-update:PhysicsSystem2D", durationMs: physicsMs },
            { name: "physics2d.solve", durationMs: solveMs },
        ],
        metrics: { "simulation.droppedTimeMs": droppedTimeMs },
    });
    const baseline = SummarizePhysicsBaseline2D(
        [
            createFrame(100, 100),
            createFrame(2, 0.5),
            createFrame(4, 1, 0.25),
        ],
        { warmupFrames: 1 },
    );

    assert.deepEqual(baseline.physicsStepMs, { p50: 2, p95: 4, max: 4 });
    assert.deepEqual(baseline.physicsStageMs["physics2d.solve"], {
        p50: 0.5,
        p95: 1,
        max: 1,
    });
    assert.equal(baseline.droppedFrames, 1);
    assert.equal(baseline.droppedTimeMs, 0.25);

    const captures = Array.from({ length: 5 }, (_, index) => ({
        ...baseline,
        physicsStepMs: { p50: index + 1, p95: index + 2, max: index + 3 },
    }));
    const summary = SummarizePhysicsBenchmarkCaptures2D({
        layout: "stack",
        bodyCount: 16,
        colliderCount: 17,
        captures,
    });

    assert.equal(summary.captureCount, 5);
    assert.equal(summary.colliderCount, 17);
    assert.deepEqual(summary.physicsStepMs, {
        p50: { median: 3, max: 5 },
        p95: { median: 4, max: 6 },
        max: { median: 5, max: 7 },
    });
});

test("2D query benchmark workload runs through all public query methods", () => {
    const { scene, physicsAPI } = CreatePhysicsBenchmarkScene2D(16, {
        layout: "clustered",
    });

    try {
        const queries = CreatePhysicsQueryBenchmarkWorkload2D(
            "clustered",
            16,
        );

        assert.equal(queries.length, PhysicsQueryBenchmarkQueryCount2D);
        assert.deepEqual(
            Object.keys(queries[0]).sort(),
            ["overlap", "raycast", "shapeCast"],
        );
        const raycastResult = physicsAPI.Raycast(queries[0].raycast);
        assert.ok(raycastResult === null || typeof raycastResult === "object");
        assert.ok(Array.isArray(physicsAPI.Overlap(queries[0].overlap)));
        const shapeCastResult = physicsAPI.ShapeCast(queries[0].shapeCast);
        assert.ok(shapeCastResult === null || typeof shapeCastResult === "object");
    } finally {
        scene.Dispose();
    }
});

test("2D query summaries report timing distributions and result counts", () => {
    const physics = SummarizePhysicsBaseline2D(
        [
            {
                scopes: [
                    { name: "fixed-update:PhysicsSystem2D", durationMs: 1 },
                ],
                metrics: {},
            },
        ],
        { warmupFrames: 0 },
    );
    const captures = Array.from({ length: 5 }, (_, index) => ({
        physics,
        queryTimingsMs: {
            raycast: { p50: index, p95: index + 1, max: index + 2 },
            overlap: { p50: index, p95: index + 1, max: index + 2 },
            shapeCast: { p50: index, p95: index + 1, max: index + 2 },
        },
        queryHitResultCounts: {
            raycast: index,
            overlap: index + 1,
            shapeCast: index,
        },
    }));

    const summary = SummarizePhysicsQueryCaptures2D({
        layout: "stack",
        bodyCount: 16,
        colliderCount: 17,
        captures,
    });

    assert.equal(summary.queryCountPerType, PhysicsQueryBenchmarkQueryCount2D);
    assert.deepEqual(summary.queryTimingsMs.raycast.p95, {
        median: 3,
        max: 5,
    });
    assert.deepEqual(summary.queryHitResultCounts.overlap, {
        median: 3,
        max: 5,
    });
});
