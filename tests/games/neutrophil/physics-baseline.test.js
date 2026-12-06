import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ColliderSet3D } from "../../../src/components/collider-set-3d.js";
import { PhysicsBody3D } from "../../../src/components/physics-body-3d.js";
import { Transform } from "../../../src/components/transform.js";
import {
    AssessPhysicsBroadphaseBenchmark,
    CreatePhysicsBenchmarkSceneFromDocument,
    CreatePhysicsQueryBenchmarkHarnessFromDocument,
    CreatePhysicsQueryBenchmarkWorkloadFromScene,
    CreateNeutrophilPhysicsBenchmarkScene,
    CreateNeutrophilPhysicsCorrectnessScene,
    PhysicsBaselineBodyCounts,
    PhysicsBaselineLayouts,
    PhysicsBaselineWarmupFrames,
    PhysicsBroadphaseBenchmarkStrategies,
    PhysicsQueryBenchmarkQueryCount,
    PhysicsQueryBenchmarkTypes,
    SummarizePhysicsBaseline,
    SummarizePhysicsQueryCaptures,
} from "../../../src/games/neutrophil/physics-baseline.js";
import { RunAlternatingPhysicsBenchmarkCaptures } from "../../../src/games/neutrophil/physics-benchmark-capture-runner.js";
import { PhysicsBroadphaseStrategy } from "../../../src/physics/3d/collision/physics-broadphase-3d.js";

const PerformanceTestSceneData = JSON.parse(
    readFileSync(
        new URL("../../../assets/scenes/performance-test.scene.json", import.meta.url),
        "utf8",
    ),
);

test("runs benchmark captures with alternating strategy order", async () => {
    const scenarios = [{ layout: "sparse", bodyCount: 16 }];
    const strategies = ["sweep", "tree"];
    const captureOrder = [];
    const progress = [];
    const captureGroups = [];
    const results = await RunAlternatingPhysicsBenchmarkCaptures({
        scenarios,
        strategies,
        captureCount: 2,
        runCapture: async (scenario, strategy) => {
            const capture = `${scenario.layout}/${strategy}`;
            captureOrder.push(strategy);
            return capture;
        },
        onProgress: ({ completedCaptures, totalCaptures }) => {
            progress.push([completedCaptures, totalCaptures]);
        },
        onCaptureGroup: ({ scenario, captureIndex, capturesByStrategy }) => {
            captureGroups.push([
                scenario.layout,
                captureIndex,
                capturesByStrategy.get("sweep"),
                capturesByStrategy.get("tree"),
            ]);
        },
    });

    assert.deepEqual(captureOrder, ["sweep", "tree", "tree", "sweep"]);
    assert.deepEqual(progress, [[0, 4], [1, 4], [2, 4], [3, 4]]);
    assert.deepEqual(captureGroups, [
        ["sparse", 0, "sparse/sweep", "sparse/tree"],
        ["sparse", 1, "sparse/sweep", "sparse/tree"],
    ]);
    assert.deepEqual(results, [
        {
            scenario: scenarios[0],
            capturesByStrategy: new Map([
                ["sweep", ["sparse/sweep", "sparse/sweep"]],
                ["tree", ["sparse/tree", "sparse/tree"]],
            ]),
        },
    ]);
});
const PhysicsStressTestSceneData = JSON.parse(
    readFileSync(
        new URL("../../../assets/scenes/physics-stress-test.scene.json", import.meta.url),
        "utf8",
    ),
);

function GetNearestHorizontalDistances(bodies) {
    return bodies.map((body) => {
        let nearestDistance = Infinity;
        for (const candidate of bodies) {
            if (candidate === body) {
                continue;
            }
            nearestDistance = Math.min(
                nearestDistance,
                Math.hypot(
                    body.position[0] - candidate.position[0],
                    body.position[2] - candidate.position[2],
                ),
            );
        }
        return nearestDistance;
    });
}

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

test("performance scene loads physics-only and matches across broadphases", () => {
    const resultsByStrategy = new Map();

    for (const strategy of Object.values(PhysicsBroadphaseStrategy)) {
        const scene = CreatePhysicsBenchmarkSceneFromDocument(
            PerformanceTestSceneData,
            { strategy },
        );

        try {
            const physicsEntityIds = [
                ...scene.EntityManager.Query(
                    Transform,
                    PhysicsBody3D,
                    ColliderSet3D,
                ),
            ];
            assert.equal(physicsEntityIds.length, 201);

            for (let step = 0; step < 5; step += 1) {
                scene.FixedUpdate(1 / 60, (step + 1) / 60);
            }

            resultsByStrategy.set(
                strategy,
                physicsEntityIds.map((entityId) => ({
                    entityId,
                    position: [
                        ...scene.EntityManager.GetComponent(entityId, Transform)
                            .position,
                    ],
                    rotation: [
                        ...scene.EntityManager.GetComponent(entityId, Transform)
                            .rotation,
                    ],
                    linearVelocity: [
                        ...scene.EntityManager.GetComponent(
                            entityId,
                            PhysicsBody3D,
                        ).linearVelocity,
                    ],
                    angularVelocity: [
                        ...scene.EntityManager.GetComponent(
                            entityId,
                            PhysicsBody3D,
                        ).angularVelocity,
                    ],
                })),
            );
        } finally {
            scene.Dispose();
        }
    }

    assert.deepEqual(
        resultsByStrategy.get(PhysicsBroadphaseStrategy.DynamicAabbTree),
        resultsByStrategy.get(PhysicsBroadphaseStrategy.SweepAndPrune),
    );
});

test("query benchmark harness loads the actual 200-body scene", () => {
    const { scene, physicsAPI } = CreatePhysicsQueryBenchmarkHarnessFromDocument(
        PerformanceTestSceneData,
        { queryStrategy: PhysicsBroadphaseStrategy.DynamicAabbTree },
    );

    try {
        const dynamicBodyCount = [
            ...scene.EntityManager.Query(Transform, PhysicsBody3D, ColliderSet3D),
        ].filter(
            (entityId) =>
                scene.EntityManager.GetComponent(entityId, PhysicsBody3D)
                    .bodyType === "dynamic",
        ).length;
        const { bodyCount, queries } =
            CreatePhysicsQueryBenchmarkWorkloadFromScene(scene);

        assert.equal(dynamicBodyCount, 200);
        assert.equal(bodyCount, 200);
        assert.equal(queries.length, PhysicsQueryBenchmarkQueryCount);
        assert.equal(typeof physicsAPI.Raycast, "function");
        assert.equal(typeof physicsAPI.Overlap, "function");
        assert.equal(typeof physicsAPI.ShapeCast, "function");
    } finally {
        scene.Dispose();
    }
});

test("physics stress scene covers sparse, clustered, stacked, and moving proxies", () => {
    const { scene, physicsAPI } = CreatePhysicsQueryBenchmarkHarnessFromDocument(
        PhysicsStressTestSceneData,
        { queryStrategy: PhysicsBroadphaseStrategy.SweepAndPrune },
    );

    try {
        const entityIds = [
            ...scene.EntityManager.Query(Transform, PhysicsBody3D, ColliderSet3D),
        ];
        const dynamicBodies = entityIds
            .map((entityId) => ({
                entityId,
                body: scene.EntityManager.GetComponent(entityId, PhysicsBody3D),
                position: scene.EntityManager.GetComponent(entityId, Transform)
                    .position,
                colliders: scene.EntityManager.GetComponent(
                    entityId,
                    ColliderSet3D,
                ).shapes,
            }))
            .filter(({ body }) => body.bodyType === "dynamic");
        const cohortCounts = Object.fromEntries(
            ["Sparse", "Cluster", "Stack", "Moving Compound"].map(
                (cohort) => [
                    cohort,
                    dynamicBodies.filter(({ entityId }) =>
                        scene.EntityManager
                            .GetEntityName(entityId)
                            .startsWith(`${cohort} `),
                    ).length,
                ],
            ),
        );
        const sparseBodies = dynamicBodies.filter(({ entityId }) =>
            scene.EntityManager.GetEntityName(entityId).startsWith("Sparse "),
        );
        const clusteredBodies = dynamicBodies.filter(({ entityId }) =>
            scene.EntityManager.GetEntityName(entityId).startsWith("Cluster "),
        );
        const staticBodies = entityIds.filter(
            (entityId) =>
                scene.EntityManager.GetComponent(entityId, PhysicsBody3D)
                    .bodyType === "static",
        );
        const dynamicColliderCount = dynamicBodies.reduce(
            (count, body) => count + body.colliders.length,
            0,
        );
        const colliderCount = entityIds.reduce(
            (count, entityId) =>
                count +
                scene.EntityManager.GetComponent(
                    entityId,
                    ColliderSet3D,
                ).shapes.length,
            0,
        );
        const movingBodyCount = dynamicBodies.filter(({ body }) =>
            body.linearVelocity.some((value) => value !== 0),
        ).length;
        const compoundBodyCount = dynamicBodies.filter(
            ({ colliders }) => colliders.length > 1,
        ).length;
        const stackPositionsByTower = new Map();
        for (const entityId of entityIds) {
            if (
                !scene.EntityManager.GetEntityName(entityId).startsWith("Stack ")
            ) {
                continue;
            }
            const position = scene.EntityManager.GetComponent(
                entityId,
                Transform,
            ).position;
            const towerKey = `${position[0]},${position[2]}`;
            const positions = stackPositionsByTower.get(towerKey) ?? [];
            positions.push(position[1]);
            stackPositionsByTower.set(towerKey, positions);
        }
        const { queries } = CreatePhysicsQueryBenchmarkWorkloadFromScene(scene);
        const hitCounts = Object.fromEntries(
            PhysicsQueryBenchmarkTypes.map((queryType) => {
                const method =
                    queryType === "raycast"
                        ? physicsAPI.Raycast
                        : queryType === "overlap"
                          ? physicsAPI.Overlap
                          : physicsAPI.ShapeCast;
                const results = queries.map((query) => method(query[queryType]));
                return [
                    queryType,
                    results.filter((result) =>
                        queryType === "overlap"
                            ? result.length > 0
                            : result !== null,
                    ).length,
                ];
            }),
        );

        assert.equal(dynamicBodies.length, 200);
        assert.equal(staticBodies.length, 17);
        assert.equal(dynamicColliderCount, 216);
        assert.equal(colliderCount, 233);
        assert.equal(compoundBodyCount, 16);
        assert.equal(movingBodyCount, 16);
        assert.deepEqual(cohortCounts, {
            Sparse: 72,
            Cluster: 64,
            Stack: 48,
            "Moving Compound": 16,
        });
        assert.ok(
            GetNearestHorizontalDistances(clusteredBodies).every(
                (distance) => distance > 1 && distance < 1.1,
            ),
        );
        assert.ok(
            GetNearestHorizontalDistances(sparseBodies).every(
                (distance) => distance > 2.2 && distance < 2.4,
            ),
        );
        assert.equal(stackPositionsByTower.size, 4);
        for (const positions of stackPositionsByTower.values()) {
            positions.sort((left, right) => left - right);
            assert.equal(positions.length, 12);
            for (let index = 1; index < positions.length; index += 1) {
                const verticalSpacing = positions[index] - positions[index - 1];
                assert.ok(verticalSpacing < 1 && verticalSpacing > 0.95);
            }
        }
        assert.equal(queries.length, PhysicsQueryBenchmarkQueryCount);
        for (const hitCount of Object.values(hitCounts)) {
            assert.ok(hitCount > 0 && hitCount < queries.length);
        }
    } finally {
        scene.Dispose();
    }
});

test("physics stress scene queries match across query-index strategies", () => {
    const resultsByStrategy = new Map();

    for (const queryStrategy of PhysicsBroadphaseBenchmarkStrategies) {
        const { scene, physicsAPI } =
            CreatePhysicsQueryBenchmarkHarnessFromDocument(
                PhysicsStressTestSceneData,
                { queryStrategy },
            );
        try {
            const { queries } = CreatePhysicsQueryBenchmarkWorkloadFromScene(scene);
            resultsByStrategy.set(
                queryStrategy,
                Object.fromEntries(
                    PhysicsQueryBenchmarkTypes.map((queryType) => {
                        const method =
                            queryType === "raycast"
                                ? physicsAPI.Raycast
                                : queryType === "overlap"
                                  ? physicsAPI.Overlap
                                  : physicsAPI.ShapeCast;
                        return [
                            queryType,
                            queries.map((query) => method(query[queryType])),
                        ];
                    }),
                ),
            );
        } finally {
            scene.Dispose();
        }
    }

    assert.deepEqual(
        resultsByStrategy.get(PhysicsBroadphaseStrategy.DynamicAabbTree),
        resultsByStrategy.get(PhysicsBroadphaseStrategy.SweepAndPrune),
    );
});

test("physics stress scene simulation matches across collision broadphases", () => {
    const statesByStrategy = new Map();

    for (const strategy of PhysicsBroadphaseBenchmarkStrategies) {
        const scene = CreatePhysicsBenchmarkSceneFromDocument(
            PhysicsStressTestSceneData,
            { strategy },
        );
        try {
            const entityIds = [
                ...scene.EntityManager.Query(
                    Transform,
                    PhysicsBody3D,
                    ColliderSet3D,
                ),
            ].filter(
                (entityId) =>
                    scene.EntityManager.GetComponent(entityId, PhysicsBody3D)
                        .bodyType === "dynamic",
            );
            for (let step = 0; step < 5; step += 1) {
                scene.FixedUpdate(1 / 60, (step + 1) / 60);
            }
            statesByStrategy.set(
                strategy,
                entityIds.map((entityId) => ({
                    entityId,
                    position: [
                        ...scene.EntityManager.GetComponent(entityId, Transform)
                            .position,
                    ],
                    velocity: [
                        ...scene.EntityManager.GetComponent(
                            entityId,
                            PhysicsBody3D,
                        ).linearVelocity,
                    ],
                })),
            );
        } finally {
            scene.Dispose();
        }
    }

    assert.deepEqual(
        statesByStrategy.get(PhysicsBroadphaseStrategy.DynamicAabbTree),
        statesByStrategy.get(PhysicsBroadphaseStrategy.SweepAndPrune),
    );
});

test("physics stress scene keeps its moving cohort active during measurement", () => {
    const scene = CreatePhysicsBenchmarkSceneFromDocument(
        PhysicsStressTestSceneData,
    );
    try {
        const movingBodies = [
            ...scene.EntityManager.Query(
                Transform,
                PhysicsBody3D,
                ColliderSet3D,
            ),
        ]
            .filter((entityId) =>
                scene.EntityManager.GetEntityName(entityId).startsWith(
                    "Moving Compound",
                ),
            )
            .map((entityId) => ({
                entityId,
            }));

        for (let step = 0; step < 60; step += 1) {
            scene.FixedUpdate(1 / 60, (step + 1) / 60);
        }
        const warmupPositions = new Map(
            movingBodies.map(({ entityId }) => [
                entityId,
                scene.EntityManager.GetComponent(entityId, Transform).position[0],
            ]),
        );
        for (let step = 60; step < 300; step += 1) {
            scene.FixedUpdate(1 / 60, (step + 1) / 60);
        }

        assert.equal(movingBodies.length, 16);
        for (const { entityId } of movingBodies) {
            const current = scene.EntityManager.GetComponent(
                entityId,
                Transform,
            ).position;
            assert.ok(
                Math.abs(current[0] - warmupPositions.get(entityId)) > 0.5,
                `${scene.EntityManager.GetEntityName(entityId)} should move during sampled frames`,
            );
        }
    } finally {
        scene.Dispose();
    }
});

function CreateBenchmarkScenarios(performanceTreeP95) {
    const scenarios = [];
    for (const layout of PhysicsBaselineLayouts) {
        for (const bodyCount of PhysicsBaselineBodyCounts) {
            for (const strategy of PhysicsBroadphaseBenchmarkStrategies) {
                const p95 =
                    strategy === PhysicsBroadphaseStrategy.SweepAndPrune
                        ? 10
                        : layout === "sparse" && bodyCount === 64
                          ? 8.9
                          : 10;
                scenarios.push({
                    layout,
                    bodyCount,
                    strategy,
                    physicsStepP95Ms: { medianMs: p95 },
                    droppedFrames: 0,
                    droppedTimeMs: 0,
                });
            }
        }
    }
    scenarios.push(
        ...PhysicsBroadphaseBenchmarkStrategies.map((strategy) => ({
            layout: "performance-test",
            bodyCount: 200,
            strategy,
            physicsStepP95Ms: {
                medianMs:
                    strategy === PhysicsBroadphaseStrategy.SweepAndPrune
                        ? 10
                        : performanceTreeP95,
            },
            droppedFrames: 0,
            droppedTimeMs: 0,
        })),
    );
    return scenarios;
}

test("broadphase adoption requires a ten percent performance-scene win", () => {
    const adopted = AssessPhysicsBroadphaseBenchmark(
        CreateBenchmarkScenarios(9),
    );
    assert.equal(adopted.hasTenPercentPerformanceSceneWin, true);
    assert.equal(adopted.recommendedStrategy, PhysicsBroadphaseStrategy.DynamicAabbTree);

    const rejected = AssessPhysicsBroadphaseBenchmark(
        CreateBenchmarkScenarios(9.01),
    );
    assert.equal(rejected.hasTenPercentPerformanceSceneWin, false);
    assert.equal(rejected.adoptDynamicAabbTree, false);
    assert.equal(rejected.recommendedStrategy, PhysicsBroadphaseStrategy.SweepAndPrune);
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

test("summarizes query snapshot sync and proxy reuse measurements", () => {
    const captures = Array.from({ length: 5 }, (_, index) => ({
        querySnapshotP95Ms: index + 1,
        queryIndexSyncP95Ms: 6 - index,
        queryProxyRecordsPerStepP95: {
            created: 0,
            reused: 400 + index,
        },
        queryTimingsMs: Object.fromEntries(
            PhysicsQueryBenchmarkTypes.map((queryType) => [
                queryType,
                { p50: 0.1, p95: 0.2, max: 0.3 },
            ]),
        ),
        queryHitResultCounts: Object.fromEntries(
            PhysicsQueryBenchmarkTypes.map((queryType) => [queryType, 10]),
        ),
    }));
    const summary = SummarizePhysicsQueryCaptures({
        layout: "performance-test",
        bodyCount: 200,
        queryStrategy: PhysicsBroadphaseStrategy.SweepAndPrune,
        captures,
    });

    assert.deepEqual(summary.querySnapshotP95Ms, {
        medianMs: 3,
        maxMs: 5,
    });
    assert.deepEqual(summary.queryIndexSyncP95Ms, {
        medianMs: 4,
        maxMs: 6,
    });
    assert.deepEqual(summary.queryProxyRecordsPerStepP95, {
        created: { median: 0, max: 0 },
        reused: { median: 402, max: 404 },
    });
    assert.deepEqual(
        summary.queryHitResultCounts,
        Object.fromEntries(
            PhysicsQueryBenchmarkTypes.map((queryType) => [
                queryType,
                { median: 10, max: 10 },
            ]),
        ),
    );
});
