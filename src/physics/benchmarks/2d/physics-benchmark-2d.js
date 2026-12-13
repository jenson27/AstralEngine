import { ColliderSet2D } from "../../../components/collider-set-2d.js";
import {
    PhysicsBody2D,
    PhysicsBodyType,
} from "../../../components/physics-body-2d.js";
import { Transform } from "../../../components/transform.js";
import { Scene } from "../../../core/scene/scene.js";
import { Engine } from "../../../core/engine.js";
import { SystemPhase } from "../../../core/scene/system-scheduler.js";
import { Profiler } from "../../../diagnostics/profiling/profiler.js";
import { RunAlternatingPhysicsBenchmarkCaptures } from "../physics-benchmark-capture-runner.js";
import { PhysicsSystem2D } from "../../../systems/physics-system-2d.js";

export const PhysicsBenchmarkLayouts2D = Object.freeze([
    "stack",
    "sparse",
    "clustered",
]);
export const PhysicsBenchmarkBodyCounts2D = Object.freeze([16, 64, 256]);
export const PhysicsBenchmarkWarmupFrames2D = 60;
export const PhysicsBenchmarkSampleFrames2D = 240;
export const PhysicsBenchmarkCaptures2D = 5;
export const PhysicsQueryBenchmarkSampleFrames2D = 60;
export const PhysicsQueryBenchmarkQueryCount2D = 256;
export const PhysicsQueryBenchmarkTypes2D = Object.freeze([
    "raycast",
    "overlap",
    "shapeCast",
]);

const STACK_HEIGHT = 4;
const STACK_SPACING = 1.25;
const SPARSE_SPACING = 8;
const BODY_RADIUS = 0.5;
const PHYSICS_SCOPE_2D = "fixed-update:PhysicsSystem2D";
const PHYSICS_STAGE_SCOPES_2D = Object.freeze([
    "physics2d.body-collect",
    "physics2d.body-sync",
    "physics2d.command-apply",
    "physics2d.pairs",
    "physics2d.collide",
    "physics2d.solve",
    "physics2d.sleep",
    "physics2d.events",
    "physics2d.event-drain",
    "physics2d.result-sync",
]);

function RoundMilliseconds(value) {
    return Number(value.toFixed(3));
}

function GetPercentile(sortedSamples, percentile) {
    const index = Math.ceil(sortedSamples.length * percentile) - 1;
    return sortedSamples[Math.max(0, index)] ?? 0;
}

function SummarizeDistribution(samples) {
    const sortedSamples = [...samples].sort((left, right) => left - right);
    return {
        p50: RoundMilliseconds(GetPercentile(sortedSamples, 0.5)),
        p95: RoundMilliseconds(GetPercentile(sortedSamples, 0.95)),
        max: RoundMilliseconds(sortedSamples.at(-1) ?? 0),
    };
}

function SummarizeCaptureValues(values) {
    const sortedValues = [...values].sort((left, right) => left - right);
    return {
        median: RoundMilliseconds(
            sortedValues[Math.floor(sortedValues.length / 2)] ?? 0,
        ),
        max: RoundMilliseconds(sortedValues.at(-1) ?? 0),
    };
}

const FIXED_STEP_SECONDS = 1 / 60;
const PHYSICS_QUERY_METHOD_2D = Object.freeze({
    raycast: "Raycast",
    overlap: "Overlap",
    shapeCast: "ShapeCast",
});

function GetPhysicsBenchmarkScenarios2D() {
    return [
        ...PhysicsBenchmarkLayouts2D.flatMap((layout) =>
            PhysicsBenchmarkBodyCounts2D.map((bodyCount) => ({
                layout,
                bodyCount,
            })),
        ),
        { layout: "clustered", bodyCount: 200 },
    ];
}

function GetColliderCount2D(scene) {
    return [...scene.EntityManager.Query(Transform, PhysicsBody2D, ColliderSet2D)]
        .reduce(
            (total, entityId) =>
                total +
                scene.EntityManager.GetComponent(entityId, ColliderSet2D).shapes
                    .length,
            0,
        );
}

function YieldToBrowser() {
    return new Promise((resolve) => requestAnimationFrame(resolve));
}

async function CaptureEngineFrames2D(scene, profiler, frameCount) {
    const engine = new Engine(
        { Render() {} },
        (deltaTime, elapsedTime, diagnostics) =>
            scene.FixedUpdate(deltaTime, elapsedTime, diagnostics),
        () => {},
        { profiler },
    );
    engine.Start();
    try {
        return await new Promise((resolve, reject) => {
            const poll = () => {
                const frames = profiler.GetFrames();
                if (frames.length >= frameCount) {
                    engine.Stop();
                    resolve(frames);
                    return;
                }
                if (!engine.IsRunning) {
                    reject(
                        new Error(
                            "Engine stopped before the 2D benchmark capture completed.",
                        ),
                    );
                    return;
                }
                requestAnimationFrame(poll);
            };
            requestAnimationFrame(poll);
        });
    } finally {
        engine.Stop();
    }
}

async function CaptureCollisionWorkload2D({ layout, bodyCount }) {
    const { scene } = CreatePhysicsBenchmarkScene2D(bodyCount, { layout });
    const frameCount =
        PhysicsBenchmarkWarmupFrames2D + PhysicsBenchmarkSampleFrames2D;
    const profiler = new Profiler({ maxFrames: frameCount });
    try {
        const frames = await CaptureEngineFrames2D(scene, profiler, frameCount);
        return {
            ...SummarizePhysicsBaseline2D(frames),
            colliderCount: GetColliderCount2D(scene),
        };
    } finally {
        scene.Dispose();
    }
}

function CountQueryHits2D(queryType, result) {
    if (queryType === "overlap") {
        return result.length;
    }
    return result === null ? 0 : 1;
}

function SummarizeQuerySamples2D(samples) {
    return SummarizeDistribution(samples);
}

async function CaptureQueryWorkload2D({ layout, bodyCount }) {
    const { scene, physicsAPI } = CreatePhysicsBenchmarkScene2D(bodyCount, {
        layout,
    });
    const frameCount =
        PhysicsBenchmarkWarmupFrames2D + PhysicsQueryBenchmarkSampleFrames2D;
    const profiler = new Profiler({ maxFrames: frameCount });
    try {
        for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
            profiler.BeginFrame(frameIndex);
            scene.FixedUpdate(
                FIXED_STEP_SECONDS,
                (frameIndex + 1) * FIXED_STEP_SECONDS,
                { profiler },
            );
            profiler.EndFrame();
            if (frameIndex % 8 === 7) {
                await YieldToBrowser();
            }
        }

        const physics = SummarizePhysicsBaseline2D(profiler.GetFrames());
        const queries = CreatePhysicsQueryBenchmarkWorkload2D(
            layout,
            bodyCount,
        );
        const queryTimingsMs = {};
        const queryHitResultCounts = {};
        for (const queryType of PhysicsQueryBenchmarkTypes2D) {
            const queryMethod = physicsAPI[PHYSICS_QUERY_METHOD_2D[queryType]];
            for (let index = 0; index < 16; index += 1) {
                queryMethod(queries[index][queryType]);
            }

            const samples = [];
            let hitResultCount = 0;
            for (let index = 0; index < queries.length; index += 1) {
                const startTime = performance.now();
                const result = queryMethod(queries[index][queryType]);
                samples.push(performance.now() - startTime);
                hitResultCount += CountQueryHits2D(queryType, result);
                if (index % 32 === 31) {
                    await YieldToBrowser();
                }
            }
            queryTimingsMs[queryType] = SummarizeQuerySamples2D(samples);
            queryHitResultCounts[queryType] = hitResultCount;
        }

        return {
            physics,
            queryTimingsMs,
            queryHitResultCounts,
            colliderCount: GetColliderCount2D(scene),
        };
    } finally {
        scene.Dispose();
    }
}

function ValidatePhysicsBenchmarkWorkload2D(bodyCount, layout) {
    if (!Number.isSafeInteger(bodyCount) || bodyCount <= 0) {
        throw new RangeError("2D physics benchmark body count must be positive.");
    }
    if (!PhysicsBenchmarkLayouts2D.includes(layout)) {
        throw new TypeError("Unknown 2D physics benchmark layout: " + layout);
    }
}

function GetPhysicsBenchmarkBodyPosition2D(index, bodyCount, layout) {
    const columns = Math.ceil(Math.sqrt(bodyCount));
    const stackCount = Math.ceil(bodyCount / STACK_HEIGHT);
    const stackColumns = Math.ceil(Math.sqrt(stackCount));

    if (layout === "sparse") {
        return [
            (index - (bodyCount - 1) / 2) * SPARSE_SPACING,
            BODY_RADIUS,
        ];
    }

    if (layout === "clustered") {
        return [
            (index % columns - (columns - 1) / 2) * 0.95,
            BODY_RADIUS + Math.floor(index / columns) * 0.95,
        ];
    }

    const stackColumn = Math.floor(index / STACK_HEIGHT);
    const layer = index % STACK_HEIGHT;
    return [
        (stackColumn % stackColumns - (stackColumns - 1) / 2) * STACK_SPACING,
        BODY_RADIUS + layer * STACK_SPACING,
    ];
}

function AddPhysicsBody2D(scene, { name, bodyType, position, shape }) {
    const entityId = scene.EntityManager.CreateEntity(undefined, name);
    const transform = new Transform();
    transform.position.x = position[0];
    transform.position.y = position[1];
    scene.EntityManager.AddComponent(entityId, Transform, transform);
    scene.EntityManager.AddComponent(
        entityId,
        PhysicsBody2D,
        new PhysicsBody2D({ bodyType }),
    );
    scene.EntityManager.AddComponent(
        entityId,
        ColliderSet2D,
        new ColliderSet2D([shape]),
    );
    return entityId;
}

function CreatePhysicsBenchmarkLayout2D(bodyCount, layout) {
    const groundHalfWidth =
        layout === "sparse"
            ? Math.max(20, bodyCount * SPARSE_SPACING / 2 + 8)
            : 20;
    const scene = new Scene(`physics-benchmark-2d-${layout}`);

    AddPhysicsBody2D(scene, {
        name: "Benchmark Ground",
        bodyType: PhysicsBodyType.Static,
        position: [0, -0.5],
        shape: {
            shape: "box",
            halfExtents: [groundHalfWidth, 0.5],
            radius: 0,
        },
    });

    for (let index = 0; index < bodyCount; index += 1) {
        const shape =
            layout !== "stack" && index % 2 === 1
                ? { shape: "box", halfExtents: [0.5, 0.5], radius: 0 }
                : { shape: "circle", radius: BODY_RADIUS };
        AddPhysicsBody2D(scene, {
            name: `Benchmark Body ${index + 1}`,
            bodyType: PhysicsBodyType.Dynamic,
            position: GetPhysicsBenchmarkBodyPosition2D(
                index,
                bodyCount,
                layout,
            ),
            shape,
        });
    }

    if (layout === "sparse") {
        const obstacleCount = Math.ceil(bodyCount / 8);
        for (let index = 0; index < obstacleCount; index += 1) {
            AddPhysicsBody2D(scene, {
                name: `Sparse Static Obstacle ${index + 1}`,
                bodyType: PhysicsBodyType.Static,
                position: [
                    (index - (obstacleCount - 1) / 2) * SPARSE_SPACING + 4,
                    BODY_RADIUS,
                ],
                shape: { shape: "box", halfExtents: [0.5, 1], radius: 0 },
            });
        }
    }

    return scene;
}

export function CreatePhysicsBenchmarkScene2D(
    bodyCount,
    { layout = "stack" } = {},
) {
    ValidatePhysicsBenchmarkWorkload2D(bodyCount, layout);

    const scene = CreatePhysicsBenchmarkLayout2D(bodyCount, layout);
    const physicsSystem = new PhysicsSystem2D();
    scene.AddSystem(SystemPhase.FixedUpdate, physicsSystem);
    scene.Initialize();
    return { scene, physicsAPI: physicsSystem.API };
}

export function CreatePhysicsQueryBenchmarkWorkload2D(layout, bodyCount) {
    ValidatePhysicsBenchmarkWorkload2D(bodyCount, layout);
    return Array.from(
        { length: PhysicsQueryBenchmarkQueryCount2D },
        (_, index) => {
            const [x, y] = GetPhysicsBenchmarkBodyPosition2D(
                index % bodyCount,
                bodyCount,
                layout,
            );
            const shape =
                index % 2 === 0
                    ? { shape: "circle", radius: 0.25 }
                    : {
                          shape: "box",
                          halfExtents: [0.3, 0.3],
                          radius: 0,
                      };
            return {
                raycast: {
                    origin: [x, y + 3],
                    direction: [0, -1],
                    maxDistance: 12,
                },
                overlap: {
                    shape,
                    position: [x, y + 0.05],
                },
                shapeCast: {
                    shape,
                    position: [x, y + 3],
                    displacement: [0, -5],
                },
            };
        },
    );
}

export function SummarizePhysicsBaseline2D(
    frames,
    { warmupFrames = PhysicsBenchmarkWarmupFrames2D } = {},
) {
    if (!Array.isArray(frames)) {
        throw new TypeError("2D physics benchmark frames must be an array.");
    }
    if (!Number.isSafeInteger(warmupFrames) || warmupFrames < 0) {
        throw new RangeError("2D physics benchmark warm-up must be non-negative.");
    }

    const measuredFrames = frames.slice(warmupFrames);
    if (measuredFrames.length === 0) {
        throw new RangeError("2D physics benchmark needs measured frames.");
    }

    const physicsSamples = measuredFrames.flatMap((frame) =>
        frame.scopes
            .filter((scope) => scope.name === PHYSICS_SCOPE_2D)
            .map((scope) => scope.durationMs),
    );
    const droppedTimes = measuredFrames.map(
        (frame) => frame.metrics["simulation.droppedTimeMs"] ?? 0,
    );
    return {
        sampleFrames: measuredFrames.length,
        physicsSteps: physicsSamples.length,
        physicsStepMs: SummarizeDistribution(physicsSamples),
        physicsStageMs: Object.fromEntries(
            PHYSICS_STAGE_SCOPES_2D.map((scopeName) => [
                scopeName,
                SummarizeDistribution(
                    measuredFrames.flatMap((frame) =>
                        frame.scopes
                            .filter((scope) => scope.name === scopeName)
                            .map((scope) => scope.durationMs),
                    ),
                ),
            ]),
        ),
        droppedFrames: droppedTimes.filter((value) => value > 0).length,
        droppedTimeMs: RoundMilliseconds(
            droppedTimes.reduce((total, value) => total + value, 0),
        ),
    };
}

export function SummarizePhysicsBenchmarkCaptures2D({
    layout,
    bodyCount,
    colliderCount,
    captures,
}) {
    if (
        !Array.isArray(captures) ||
        captures.length !== PhysicsBenchmarkCaptures2D
    ) {
        throw new RangeError(
            `2D physics workload ${layout}/${bodyCount} needs ` +
                `${PhysicsBenchmarkCaptures2D} captures.`,
        );
    }

    const physicsStageMs = Object.fromEntries(
        Object.keys(captures[0].physicsStageMs).map((scopeName) => [
            scopeName,
            Object.fromEntries(
                ["p50", "p95", "max"].map((percentile) => [
                    percentile,
                    SummarizeCaptureValues(
                        captures.map(
                            (capture) =>
                                capture.physicsStageMs[scopeName][percentile],
                        ),
                    ),
                ]),
            ),
        ]),
    );
    return {
        layout,
        bodyCount,
        colliderCount,
        captureCount: captures.length,
        physicsSteps: captures.reduce(
            (total, capture) => total + capture.physicsSteps,
            0,
        ),
        physicsStepMs: Object.fromEntries(
            ["p50", "p95", "max"].map((percentile) => [
                percentile,
                SummarizeCaptureValues(
                    captures.map((capture) => capture.physicsStepMs[percentile]),
                ),
            ]),
        ),
        physicsStageMs,
        droppedFrames: captures.reduce(
            (total, capture) => total + capture.droppedFrames,
            0,
        ),
        droppedTimeMs: RoundMilliseconds(
            captures.reduce((total, capture) => total + capture.droppedTimeMs, 0),
        ),
    };
}

export function SummarizePhysicsQueryCaptures2D({
    layout,
    bodyCount,
    colliderCount,
    captures,
}) {
    if (
        !Array.isArray(captures) ||
        captures.length !== PhysicsBenchmarkCaptures2D
    ) {
        throw new RangeError(
            `2D query workload ${layout}/${bodyCount} needs ` +
                `${PhysicsBenchmarkCaptures2D} captures.`,
        );
    }

    const physics = SummarizePhysicsBenchmarkCaptures2D({
        layout,
        bodyCount,
        colliderCount,
        captures: captures.map((capture) => capture.physics),
    });
    return {
        ...physics,
        queryCountPerType: PhysicsQueryBenchmarkQueryCount2D,
        queryTimingsMs: Object.fromEntries(
            PhysicsQueryBenchmarkTypes2D.map((queryType) => [
                queryType,
                Object.fromEntries(
                    ["p50", "p95", "max"].map((percentile) => [
                        percentile,
                        SummarizeCaptureValues(
                            captures.map(
                                (capture) =>
                                    capture.queryTimingsMs[queryType][percentile],
                            ),
                        ),
                    ]),
                ),
            ]),
        ),
        queryHitResultCounts: Object.fromEntries(
            PhysicsQueryBenchmarkTypes2D.map((queryType) => [
                queryType,
                SummarizeCaptureValues(
                    captures.map(
                        (capture) => capture.queryHitResultCounts[queryType],
                    ),
                ),
            ]),
        ),
    };
}

export async function RunPhysicsBenchmark2D(
    benchmarkType,
    onProgress = () => {},
) {
    if (benchmarkType !== "collision" && benchmarkType !== "query") {
        throw new TypeError(
            "2D physics benchmark type must be collision or query.",
        );
    }

    const scenarios = GetPhysicsBenchmarkScenarios2D();
    const benchmarkId = `${benchmarkType}-broadphase-2d`;
    const captureResults = await RunAlternatingPhysicsBenchmarkCaptures({
        scenarios,
        strategies: ["current-2d"],
        captureCount: PhysicsBenchmarkCaptures2D,
        runCapture: (scenario) =>
            benchmarkType === "collision"
                ? CaptureCollisionWorkload2D(scenario)
                : CaptureQueryWorkload2D(scenario),
        onProgress: (progress) =>
            onProgress({ ...progress, benchmarkType, benchmarkId }),
    });
    const summarizedScenarios = captureResults.map(
        ({ scenario, capturesByStrategy }) => {
            const captures = capturesByStrategy.get("current-2d");
            const colliderCount = captures[0].colliderCount;
            if (benchmarkType === "collision") {
                return SummarizePhysicsBenchmarkCaptures2D({
                    ...scenario,
                    colliderCount,
                    captures,
                });
            }
            return SummarizePhysicsQueryCaptures2D({
                ...scenario,
                colliderCount,
                captures,
            });
        },
    );

    return {
        dimension: "2d",
        benchmarkId,
        benchmarkType,
        browser: navigator.userAgent,
        logicalProcessors: navigator.hardwareConcurrency ?? null,
        fixedStepSeconds: FIXED_STEP_SECONDS,
        maximumStepsPerFrame: 5,
        layouts: PhysicsBenchmarkLayouts2D,
        bodyCounts: PhysicsBenchmarkBodyCounts2D,
        warmupFrames: PhysicsBenchmarkWarmupFrames2D,
        sampleFrames:
            benchmarkType === "collision"
                ? PhysicsBenchmarkSampleFrames2D
                : PhysicsQueryBenchmarkSampleFrames2D,
        captureCount: PhysicsBenchmarkCaptures2D,
        synthetic200BodyScenario: { layout: "clustered", bodyCount: 200 },
        queryCountPerType:
            benchmarkType === "query"
                ? PhysicsQueryBenchmarkQueryCount2D
                : null,
        queryTypes:
            benchmarkType === "query" ? PhysicsQueryBenchmarkTypes2D : [],
        scenarios: summarizedScenarios,
        note: "Measures the current 2D physics implementation without changing its broadphase.",
    };
}
