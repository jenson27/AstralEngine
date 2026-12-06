import { ColliderSet3D } from "../../components/collider-set-3d.js";
import { CreateSceneComponentRegistry } from "../../components/register-scene-components.js";
import {
    PhysicsBody3D,
    PhysicsBodyType,
} from "../../components/physics-body-3d.js";
import { Transform } from "../../components/transform.js";
import { Scene } from "../../core/scene/scene.js";
import { SceneLoader } from "../../core/scene/scene-loader.js";
import { SystemPhase } from "../../core/scene/system-scheduler.js";
import {
    CreatePhysicsWorldForBenchmark,
} from "../../physics/3d/physics-world-3d.js";
import { PhysicsBroadphaseStrategy } from "../../physics/3d/collision/physics-broadphase-3d.js";
import { HitPoints } from "./components/hit-points.js";
import { PlayerControlled } from "./components/player-controlled.js";
import { PhysicsSystem3D } from "../../systems/physics-system-3d.js";

export const PhysicsBaselineBodyCounts = Object.freeze([16, 64, 256]);
export const PhysicsBaselineWarmupFrames = 60;
export const PhysicsBaselineSampleFrames = 240;
export const PhysicsBaselineLayouts = Object.freeze([
    "stack",
    "sparse",
    "clustered",
]);
export const PhysicsBroadphaseBenchmarkStrategies = Object.freeze([
    PhysicsBroadphaseStrategy.SweepAndPrune,
    PhysicsBroadphaseStrategy.DynamicAabbTree,
]);
export const PhysicsBroadphaseBenchmarkCaptures = 5;
export const PhysicsQueryBenchmarkSampleFrames = 60;
export const PhysicsQueryBenchmarkQueryCount = 256;
export const PhysicsQueryBenchmarkTypes = Object.freeze([
    "raycast",
    "overlap",
    "shapeCast",
]);

function CreatePhysicsOnlySceneDocument(data) {
    const cameraId = data.activeCameraEntityId;
    const entities = data.entities
        .map((entity) => {
            const isActiveCamera = entity.id === cameraId;
            return {
                ...entity,
                components: entity.components.filter(
                    ({ typeId }) =>
                        typeId === "transform" ||
                        typeId === "physicsBody3D" ||
                        typeId === "colliderSet3D" ||
                        (isActiveCamera && typeId === "camera"),
                ),
            };
        })
        .filter(
            (entity) =>
                entity.id === cameraId ||
                entity.components.some(
                    ({ typeId }) => typeId === "physicsBody3D",
                ),
        );

    return { ...data, assets: [], entities };
}

const PHYSICS_SCOPE = "fixed-update:PhysicsSystem3D";
const PHYSICS_STAGE_SCOPES = Object.freeze([
    "physics.body-collect",
    "physics.body-sync",
    "physics.command-apply",
    "physics.integration",
    "physics.broadphase",
    "physics.narrowphase",
    "physics.solver",
    "physics.sleep",
    "physics.events",
    "physics.query-snapshot",
    "physics.query-index-sync",
    "physics.event-drain",
    "physics.result-sync",
]);
const PHYSICS_COUNTERS = Object.freeze([
    "physics.bodies",
    "physics.colliders",
    "physics.broadphase.nodes-visited",
    "physics.broadphase.x-tests",
    "physics.broadphase.aabb-tests",
    "physics.broadphase.pairs",
    "physics.narrowphase.tests",
    "physics.contacts.manifolds",
    "physics.contacts.points",
    "physics.mesh.triangles-tested",
    "physics.ccd.sweeps",
    "physics.ccd.hits",
    "physics.sleeping.bodies",
    "physics.query-proxies.created",
    "physics.query-proxies.reused",
]);
const STACK_HEIGHT = 4;
const STACK_SPACING = 1.25;

function AddPhysicsBody(
    scene,
    {
        entityId,
        name,
        bodyType = PhysicsBodyType.Dynamic,
        position,
        shape,
        controlled = false,
    },
) {
    entityId = scene.EntityManager.CreateEntity(entityId, name);
    const transform = new Transform();
    transform.position.splice(0, 3, ...position);

    scene.EntityManager.AddComponent(entityId, Transform, transform);
    scene.EntityManager.AddComponent(
        entityId,
        PhysicsBody3D,
        new PhysicsBody3D({ bodyType }),
    );
    scene.EntityManager.AddComponent(
        entityId,
        ColliderSet3D,
        new ColliderSet3D([shape]),
    );

    if (controlled) {
        scene.EntityManager.AddComponent(
            entityId,
            PlayerControlled,
            new PlayerControlled(),
        );
        scene.EntityManager.AddComponent(
            entityId,
            HitPoints,
            new HitPoints(),
        );
    }

    return entityId;
}

function CreateScene(name, groundHalfExtent = 20, groundEntityId = undefined) {
    const scene = new Scene(name);
    groundEntityId = AddPhysicsBody(scene, {
        entityId: groundEntityId,
        name: "Ground",
        bodyType: PhysicsBodyType.Static,
        position: [0, -0.5, 0],
        shape: {
            shape: "box",
            halfExtents: [groundHalfExtent, 0.5, groundHalfExtent],
        },
    });

    return { scene, groundEntityId };
}

function InitializePhysicsScene(scene, world = undefined) {
    const physicsSystem = new PhysicsSystem3D(world ? { world } : {});
    scene.AddSystem(
        SystemPhase.FixedUpdate,
        physicsSystem,
    );
    scene.Initialize();
    return { scene, physicsAPI: physicsSystem.API };
}

export function CreatePhysicsBenchmarkSceneFromDocument(
    data,
    { strategy = PhysicsBroadphaseStrategy.SweepAndPrune } = {},
) {
    if (!PhysicsBroadphaseBenchmarkStrategies.includes(strategy)) {
        throw new TypeError("Unknown physics broadphase strategy: " + strategy);
    }

    const physicsSystem = new PhysicsSystem3D({
        world: CreatePhysicsWorldForBenchmark({ strategy }),
    });
    return new SceneLoader(CreateSceneComponentRegistry()).LoadData(
        CreatePhysicsOnlySceneDocument(data),
        {
            systems: [
                {
                    phase: SystemPhase.FixedUpdate,
                    system: physicsSystem,
                },
            ],
        },
    );
}

export function CreatePhysicsQueryBenchmarkHarnessFromDocument(
    data,
    { queryStrategy = PhysicsBroadphaseStrategy.SweepAndPrune } = {},
) {
    if (!PhysicsBroadphaseBenchmarkStrategies.includes(queryStrategy)) {
        throw new TypeError(
            "Unknown physics query broadphase strategy: " + queryStrategy,
        );
    }

    const physicsSystem = new PhysicsSystem3D({
        world: CreatePhysicsWorldForBenchmark({
            strategy: PhysicsBroadphaseStrategy.SweepAndPrune,
            queryStrategy,
        }),
    });
    const scene = new SceneLoader(CreateSceneComponentRegistry()).LoadData(
        CreatePhysicsOnlySceneDocument(data),
        {
            systems: [
                {
                    phase: SystemPhase.FixedUpdate,
                    system: physicsSystem,
                },
            ],
        },
    );
    return { scene, physicsAPI: physicsSystem.API };
}

export function CreateNeutrophilPhysicsCorrectnessScene() {
    const { scene, groundEntityId } = CreateScene(
        "neutrophil-physics-correctness",
    );
    const playerEntityId = AddPhysicsBody(scene, {
        name: "Neutrophil",
        position: [0, 3, 0],
        shape: { shape: "sphere", radius: 0.5 },
        controlled: true,
    });

    for (let layer = 0; layer < STACK_HEIGHT; layer += 1) {
        AddPhysicsBody(scene, {
            name: `Box ${layer + 1}`,
            position: [3, 0.5 + layer * STACK_SPACING, 0],
            shape: { shape: "box", halfExtents: [0.5, 0.5, 0.5] },
        });
    }

    InitializePhysicsScene(scene);
    return { scene, playerEntityId, groundEntityId };
}

function ValidatePhysicsBenchmarkLayout(bodyCount, layout) {
    if (!Number.isSafeInteger(bodyCount) || bodyCount <= 0) {
        throw new RangeError("Physics benchmark body count must be positive.");
    }
    if (!PhysicsBaselineLayouts.includes(layout)) {
        throw new TypeError("Unknown physics benchmark layout: " + layout);
    }
}

function CreatePhysicsBenchmarkEntityId(index) {
    return `00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`;
}

function GetPhysicsBenchmarkBodyPosition(index, bodyCount, layout) {
    const columns = Math.ceil(Math.sqrt(bodyCount));
    const stackCount = Math.ceil(bodyCount / STACK_HEIGHT);
    const columnsX = Math.ceil(Math.sqrt(stackCount));
    const columnsZ = Math.ceil(stackCount / columnsX);
    const stackColumn = Math.floor(index / STACK_HEIGHT);
    const layer = index % STACK_HEIGHT;
    const stackX = stackColumn % columnsX;
    const stackZ = Math.floor(stackColumn / columnsX);
    const sparseX = index % columns;
    const sparseZ = Math.floor(index / columns);
    const clusteredColumnX = stackColumn % columnsX;
    const clusteredColumnZ = Math.floor(stackColumn / columnsX);

    if (layout === "sparse") {
        return [
            (sparseX - (columns - 1) / 2) * 8,
            0.5,
            (sparseZ - (Math.ceil(bodyCount / columns) - 1) / 2) * 8,
        ];
    }
    if (layout === "clustered") {
        return [
            (clusteredColumnX - (columnsX - 1) / 2) * 0.95,
            0.5 + layer * 0.95,
            (clusteredColumnZ - (columnsZ - 1) / 2) * 0.95,
        ];
    }
    return [
        (stackX - (columnsX - 1) / 2) * STACK_SPACING,
        0.5 + layer * STACK_SPACING,
        (stackZ - (columnsZ - 1) / 2) * STACK_SPACING,
    ];
}

function CreatePhysicsBenchmarkLayout(
    bodyCount,
    layout,
    { deterministicEntityIds = false } = {},
) {
    const columns = Math.ceil(Math.sqrt(bodyCount));
    const groundHalfExtent =
        layout === "sparse" ? Math.max(20, columns * 8) : 20;
    const { scene } = CreateScene(
        `neutrophil-physics-benchmark-${layout}`,
        groundHalfExtent,
        deterministicEntityIds ? CreatePhysicsBenchmarkEntityId(0) : undefined,
    );
    for (let index = 0; index < bodyCount; index += 1) {
        const shape =
            layout !== "stack" && index % 2 === 1
                ? { shape: "box", halfExtents: [0.5, 0.5, 0.5] }
                : { shape: "sphere", radius: 0.5 };
        AddPhysicsBody(scene, {
            entityId: deterministicEntityIds
                ? CreatePhysicsBenchmarkEntityId(index + 1)
                : undefined,
            name: `Benchmark Body ${index + 1}`,
            position: GetPhysicsBenchmarkBodyPosition(index, bodyCount, layout),
            shape,
        });
    }

    if (layout === "sparse") {
        const obstacleCount = Math.ceil(bodyCount / 8);
        for (let index = 0; index < obstacleCount; index += 1) {
            const obstacleX = index % columns;
            const obstacleZ = Math.floor(index / columns);
            AddPhysicsBody(scene, {
                entityId: deterministicEntityIds
                    ? CreatePhysicsBenchmarkEntityId(bodyCount + index + 1)
                    : undefined,
                name: `Sparse Static Obstacle ${index + 1}`,
                bodyType: PhysicsBodyType.Static,
                position: [
                    (obstacleX - (columns - 1) / 2) * 8 + 4,
                    1,
                    (obstacleZ - (Math.ceil(obstacleCount / columns) - 1) / 2) *
                        8 +
                        4,
                ],
                shape: { shape: "box", halfExtents: [0.5, 1, 0.5] },
            });
        }
    }
    return scene;
}

export function CreateNeutrophilPhysicsBenchmarkScene(
    bodyCount,
    {
        layout = "stack",
        strategy = PhysicsBroadphaseStrategy.SweepAndPrune,
    } = {},
) {
    ValidatePhysicsBenchmarkLayout(bodyCount, layout);
    if (!PhysicsBroadphaseBenchmarkStrategies.includes(strategy)) {
        throw new TypeError("Unknown physics broadphase strategy: " + strategy);
    }

    return InitializePhysicsScene(
        CreatePhysicsBenchmarkLayout(bodyCount, layout),
        CreatePhysicsWorldForBenchmark({ strategy }),
    ).scene;
}

export function CreateNeutrophilPhysicsQueryBenchmarkHarness(
    bodyCount,
    {
        layout = "stack",
        queryStrategy = PhysicsBroadphaseStrategy.SweepAndPrune,
    } = {},
) {
    ValidatePhysicsBenchmarkLayout(bodyCount, layout);
    if (!PhysicsBroadphaseBenchmarkStrategies.includes(queryStrategy)) {
        throw new TypeError(
            "Unknown physics query broadphase strategy: " + queryStrategy,
        );
    }
    const scene = CreatePhysicsBenchmarkLayout(bodyCount, layout, {
        deterministicEntityIds: true,
    });
    return InitializePhysicsScene(
        scene,
        CreatePhysicsWorldForBenchmark({
            strategy: PhysicsBroadphaseStrategy.SweepAndPrune,
            queryStrategy,
        }),
    );
}

export function CreatePhysicsQueryBenchmarkWorkload(layout, bodyCount) {
    ValidatePhysicsBenchmarkLayout(bodyCount, layout);
    return Array.from({ length: PhysicsQueryBenchmarkQueryCount }, (_, index) => {
        const [x, y, z] = GetPhysicsBenchmarkBodyPosition(
            index % bodyCount,
            bodyCount,
            layout,
        );
        return {
            raycast: {
                origin: [x, y + 3, z],
                direction: [0, -1, 0],
                maxDistance: 12,
            },
            overlap: {
                shape: { shape: "sphere", radius: 0.5 },
                position: [x, y + 0.25, z],
            },
            shapeCast: {
                shape: { shape: "sphere", radius: 0.25 },
                position: [x, y + 3, z],
                displacement: [0, -5, 0],
            },
        };
    });
}

export function CreatePhysicsQueryBenchmarkWorkloadFromScene(scene) {
    const positions = [
        ...scene.EntityManager.Query(Transform, PhysicsBody3D, ColliderSet3D),
    ]
        .filter(
            (entityId) =>
                scene.EntityManager.GetComponent(entityId, PhysicsBody3D)
                    .bodyType === PhysicsBodyType.Dynamic,
        )
        .map((entityId) => [
            ...scene.EntityManager.GetComponent(entityId, Transform).position,
        ]);
    if (positions.length === 0) {
        throw new RangeError(
            "Physics query benchmark scene needs a dynamic body.",
        );
    }

    return {
        bodyCount: positions.length,
        queries: Array.from(
            { length: PhysicsQueryBenchmarkQueryCount },
            (_, index) => {
                const [targetX, targetY, targetZ] =
                    positions[index % positions.length];
                const isMiss = index % 2 === 1;
                const x = isMiss ? 1000 + index * 3 : targetX;
                const y = isMiss ? 1000 : targetY;
                const z = isMiss ? -1000 - index * 2 : targetZ;
                const variation = index % 4;
                const shape =
                    variation % 2 === 0
                        ? { shape: "sphere", radius: 0.25 + variation * 0.08 }
                        : {
                              shape: "box",
                              halfExtents: [
                                  0.25 + variation * 0.04,
                                  0.3,
                                  0.25 + variation * 0.04,
                              ],
                          };
                return {
                    raycast: {
                        origin: [x, y + 3 + (index % 5), z],
                        direction: [
                            ((index % 7) - 3) * 0.025,
                            -1,
                            ((index % 5) - 2) * 0.025,
                        ],
                        maxDistance: 6 + (index % 7),
                    },
                    overlap: {
                        shape,
                        position: [x, y + (isMiss ? 0 : 0.05), z],
                    },
                    shapeCast: {
                        shape,
                        position: [x, y + 3 + (index % 4), z],
                        displacement: [
                            ((index % 3) - 1) * 0.15,
                            -(5 + (index % 6)),
                            ((index % 5) - 2) * 0.1,
                        ],
                    },
                };
            },
        ),
    };
}

function RoundMilliseconds(value) {
    return Number(value.toFixed(3));
}

function GetPercentile(sortedSamples, percentile) {
    if (sortedSamples.length === 0) {
        return 0;
    }

    const index = Math.ceil(sortedSamples.length * percentile) - 1;
    return sortedSamples[Math.max(0, index)];
}

function SummarizeDistribution(samples) {
    const sortedSamples = [...samples].sort((left, right) => left - right);
    return {
        p50: RoundMilliseconds(GetPercentile(sortedSamples, 0.5)),
        p95: RoundMilliseconds(GetPercentile(sortedSamples, 0.95)),
        max: RoundMilliseconds(sortedSamples.at(-1) ?? 0),
    };
}

function GetPerPhysicsStepMetricSamples(frames, metricName) {
    return frames.flatMap((frame) => {
        const physicsSteps = frame.scopes.filter(
            (scope) => scope.name === PHYSICS_SCOPE,
        ).length;
        if (physicsSteps === 0) {
            return [];
        }
        return [
            (frame.metrics[metricName] ?? 0) / physicsSteps,
        ];
    });
}

function GetScopeSamples(frames, scopeName) {
    return frames.flatMap((frame) =>
        frame.scopes
            .filter((scope) => scope.name === scopeName)
            .map((scope) => scope.durationMs),
    );
}

function SummarizeCaptureP95(values) {
    const sortedValues = [...values].sort((left, right) => left - right);
    return {
        medianMs: RoundMilliseconds(
            sortedValues[Math.floor(sortedValues.length / 2)] ?? 0,
        ),
        maxMs: RoundMilliseconds(sortedValues.at(-1) ?? 0),
    };
}

function SummarizeCaptureValue(values) {
    const sortedValues = [...values].sort((left, right) => left - right);
    return {
        median: RoundMilliseconds(
            sortedValues[Math.floor(sortedValues.length / 2)] ?? 0,
        ),
        max: RoundMilliseconds(sortedValues.at(-1) ?? 0),
    };
}

export function SummarizePhysicsBroadphaseCaptures({
    layout,
    bodyCount,
    strategy,
    captures,
}) {
    if (!Array.isArray(captures) || captures.length !== PhysicsBroadphaseBenchmarkCaptures) {
        throw new RangeError(
            `Broadphase workload ${layout}/${bodyCount}/${strategy} needs ` +
                `${PhysicsBroadphaseBenchmarkCaptures} captures.`,
        );
    }
    const physicsStageP95Ms = Object.fromEntries(
        Object.keys(captures[0].physicsStageMs).map((name) => [
            name,
            SummarizeCaptureP95(
                captures.map((capture) => capture.physicsStageMs[name].p95),
            ),
        ]),
    );
    const physicsCountersPerStepP95 = Object.fromEntries(
        Object.keys(captures[0].physicsCountersPerStep).map((name) => [
            name,
            SummarizeCaptureP95(
                captures.map(
                    (capture) => capture.physicsCountersPerStep[name].p95,
                ),
            ),
        ]),
    );
    return {
        layout,
        bodyCount,
        strategy,
        captureCount: captures.length,
        physicsStepP95Ms: SummarizeCaptureP95(
            captures.map((capture) => capture.physicsStepMsP95),
        ),
        physicsStageP95Ms,
        physicsCountersPerStepP95,
        broadphaseP95Ms: SummarizeCaptureP95(
            captures.map(
                (capture) =>
                    capture.physicsStageMs["physics.broadphase"].p95,
            ),
        ),
        droppedFrames: captures.reduce(
            (total, capture) => total + capture.droppedFrames,
            0,
        ),
        droppedTimeMs: RoundMilliseconds(
            captures.reduce(
                (total, capture) => total + capture.droppedTimeMs,
                0,
            ),
        ),
    };
}

export function SummarizePhysicsQueryCaptures({
    layout,
    bodyCount,
    queryStrategy,
    captures,
}) {
    if (
        !Array.isArray(captures) ||
        captures.length !== PhysicsBroadphaseBenchmarkCaptures
    ) {
        throw new RangeError(
            `Physics query workload ${layout}/${bodyCount}/${queryStrategy} needs ` +
                `${PhysicsBroadphaseBenchmarkCaptures} captures.`,
        );
    }

    const queryTimingsMs = Object.fromEntries(
        PhysicsQueryBenchmarkTypes.map((queryType) => [
            queryType,
            Object.fromEntries(
                ["p50", "p95", "max"].map((percentile) => [
                    percentile,
                    SummarizeCaptureP95(
                        captures.map(
                            (capture) =>
                                capture.queryTimingsMs[queryType][percentile],
                        ),
                    ),
                ]),
            ),
        ]),
    );
    const queryHitResultCounts = Object.fromEntries(
        PhysicsQueryBenchmarkTypes.map((queryType) => [
            queryType,
            SummarizeCaptureValue(
                captures.map(
                    (capture) => capture.queryHitResultCounts[queryType],
                ),
            ),
        ]),
    );

    return {
        layout,
        bodyCount,
        queryStrategy,
        captureCount: captures.length,
        queryCountPerType: PhysicsQueryBenchmarkQueryCount,
        queryIndexSyncP95Ms: SummarizeCaptureP95(
            captures.map((capture) => capture.queryIndexSyncP95Ms),
        ),
        querySnapshotP95Ms: SummarizeCaptureP95(
            captures.map((capture) => capture.querySnapshotP95Ms),
        ),
        queryProxyRecordsPerStepP95: Object.fromEntries(
            ["created", "reused"].map((counter) => [
                counter,
                SummarizeCaptureValue(
                    captures.map(
                        (capture) =>
                            capture.queryProxyRecordsPerStepP95[counter],
                    ),
                ),
            ]),
        ),
        queryTimingsMs,
        queryHitResultCounts,
    };
}

export function AssessPhysicsBroadphaseBenchmark(scenarios) {
    const byKey = new Map(
        scenarios.map((scenario) => [
            `${scenario.layout}/${scenario.bodyCount}/${scenario.strategy}`,
            scenario,
        ]),
    );
    const GetScenario = (layout, bodyCount, strategy) =>
        byKey.get(`${layout}/${bodyCount}/${strategy}`);
    const baselineP95CeilingsMs = Object.fromEntries(
        PhysicsBaselineBodyCounts.map((bodyCount) => [
            bodyCount,
            GetScenario(
                "stack",
                bodyCount,
                PhysicsBroadphaseStrategy.SweepAndPrune,
            )?.physicsStepP95Ms.medianMs ?? 0,
        ]),
    );
    const treeStackWithinBaseline = PhysicsBaselineBodyCounts.every(
        (bodyCount) =>
            GetScenario(
                "stack",
                bodyCount,
                PhysicsBroadphaseStrategy.DynamicAabbTree,
            )?.physicsStepP95Ms.medianMs <= baselineP95CeilingsMs[bodyCount],
    );
    const noWorkloadOverFivePercentSlower = scenarios
        .filter(
            (scenario) =>
                scenario.strategy ===
                PhysicsBroadphaseStrategy.DynamicAabbTree,
        )
        .every((treeScenario) => {
            const sweepScenario = GetScenario(
                treeScenario.layout,
                treeScenario.bodyCount,
                PhysicsBroadphaseStrategy.SweepAndPrune,
            );
            return (
                sweepScenario &&
                treeScenario.physicsStepP95Ms.medianMs <=
                    sweepScenario.physicsStepP95Ms.medianMs * 1.05
            );
        });
    const hasTenPercentTargetWorkloadWin = ["sparse", "clustered"].some(
        (layout) =>
            [64, 256].some((bodyCount) => {
                const sweepScenario = GetScenario(
                    layout,
                    bodyCount,
                    PhysicsBroadphaseStrategy.SweepAndPrune,
                );
                const treeScenario = GetScenario(
                    layout,
                    bodyCount,
                    PhysicsBroadphaseStrategy.DynamicAabbTree,
                );
                return (
                    sweepScenario &&
                    treeScenario &&
                    treeScenario.physicsStepP95Ms.medianMs <=
                        sweepScenario.physicsStepP95Ms.medianMs * 0.9
                );
            }),
    );
    const performanceSceneSweep = GetScenario(
        "performance-test",
        200,
        PhysicsBroadphaseStrategy.SweepAndPrune,
    );
    const performanceSceneTree = GetScenario(
        "performance-test",
        200,
        PhysicsBroadphaseStrategy.DynamicAabbTree,
    );
    const hasTenPercentPerformanceSceneWin = Boolean(
        performanceSceneSweep &&
            performanceSceneTree &&
            performanceSceneTree.physicsStepP95Ms.medianMs <=
                performanceSceneSweep.physicsStepP95Ms.medianMs * 0.9,
    );
    const noDroppedSimulationTime = scenarios.every(
        (scenario) => scenario.droppedFrames === 0 && scenario.droppedTimeMs === 0,
    );
    const adoptDynamicAabbTree =
        treeStackWithinBaseline &&
        noWorkloadOverFivePercentSlower &&
        hasTenPercentTargetWorkloadWin &&
        hasTenPercentPerformanceSceneWin &&
        noDroppedSimulationTime;

    return {
        baselineP95CeilingsMs,
        treeStackWithinBaseline,
        noWorkloadOverFivePercentSlower,
        hasTenPercentTargetWorkloadWin,
        hasTenPercentPerformanceSceneWin,
        noDroppedSimulationTime,
        adoptDynamicAabbTree,
        recommendedStrategy: adoptDynamicAabbTree
            ? PhysicsBroadphaseStrategy.DynamicAabbTree
            : PhysicsBroadphaseStrategy.SweepAndPrune,
    };
}

export function SummarizePhysicsBaseline(frames) {
    if (!Array.isArray(frames)) {
        throw new TypeError("Physics baseline frames must be an array.");
    }

    const measuredFrames = frames.slice(PhysicsBaselineWarmupFrames);
    if (measuredFrames.length === 0) {
        throw new RangeError("Physics baseline needs measured frames.");
    }

    const physicsSamples = measuredFrames.flatMap((frame) =>
        frame.scopes
            .filter((scope) => scope.name === PHYSICS_SCOPE)
            .map((scope) => scope.durationMs),
    );
    const sortedSamples = [...physicsSamples].sort((left, right) => left - right);
    const droppedTimes = measuredFrames.map(
        (frame) => frame.metrics["simulation.droppedTimeMs"] ?? 0,
    );
    const physicsStageMs = Object.fromEntries(
        PHYSICS_STAGE_SCOPES.map((scopeName) => [
            scopeName,
            SummarizeDistribution(
                GetScopeSamples(measuredFrames, scopeName),
            ),
        ]),
    );
    physicsStageMs["physics.ccd.ms"] = SummarizeDistribution(
        GetPerPhysicsStepMetricSamples(measuredFrames, "physics.ccd.ms"),
    );
    const physicsCountersPerStep = Object.fromEntries(
        PHYSICS_COUNTERS.map((metricName) => [
            metricName,
            SummarizeDistribution(
                GetPerPhysicsStepMetricSamples(measuredFrames, metricName),
            ),
        ]),
    );

    return {
        sampleFrames: measuredFrames.length,
        physicsSteps: physicsSamples.length,
        physicsStepMsP50: RoundMilliseconds(
            GetPercentile(sortedSamples, 0.5),
        ),
        physicsStepMsP95: RoundMilliseconds(
            GetPercentile(sortedSamples, 0.95),
        ),
        physicsStepMsMax: RoundMilliseconds(sortedSamples.at(-1) ?? 0),
        droppedFrames: droppedTimes.filter((value) => value > 0).length,
        droppedTimeMs: RoundMilliseconds(
            droppedTimes.reduce((total, value) => total + value, 0),
        ),
        physicsStageMs,
        physicsCountersPerStep,
    };
}
