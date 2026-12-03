import { ColliderSet3D } from "../../components/collider-set-3d.js";
import {
    PhysicsBody3D,
    PhysicsBodyType,
} from "../../components/physics-body-3d.js";
import { Transform } from "../../components/transform.js";
import { Scene } from "../../core/scene/scene.js";
import { SystemPhase } from "../../core/scene/system-scheduler.js";
import { HitPoints } from "./components/hit-points.js";
import { PlayerControlled } from "./components/player-controlled.js";
import { PhysicsSystem3D } from "../../systems/physics-system-3d.js";

export const PhysicsBaselineBodyCounts = Object.freeze([16, 64, 256]);
export const PhysicsBaselineWarmupFrames = 60;
export const PhysicsBaselineSampleFrames = 240;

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
    "physics.event-drain",
    "physics.result-sync",
]);
const PHYSICS_COUNTERS = Object.freeze([
    "physics.bodies",
    "physics.colliders",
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
]);
const STACK_HEIGHT = 4;
const STACK_SPACING = 1.25;

function AddPhysicsBody(
    scene,
    { name, bodyType = PhysicsBodyType.Dynamic, position, shape, controlled = false },
) {
    const entityId = scene.EntityManager.CreateEntity(undefined, name);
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

function CreateScene(name) {
    const scene = new Scene(name);
    const groundEntityId = AddPhysicsBody(scene, {
        name: "Ground",
        bodyType: PhysicsBodyType.Static,
        position: [0, -0.5, 0],
        shape: { shape: "box", halfExtents: [20, 0.5, 20] },
    });

    return { scene, groundEntityId };
}

function InitializePhysicsScene(scene) {
    scene.AddSystem(SystemPhase.FixedUpdate, new PhysicsSystem3D());
    scene.Initialize();
    return scene;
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

export function CreateNeutrophilPhysicsBenchmarkScene(bodyCount) {
    if (!Number.isSafeInteger(bodyCount) || bodyCount <= 0) {
        throw new RangeError("Physics benchmark body count must be positive.");
    }

    const { scene } = CreateScene("neutrophil-physics-benchmark");
    const stackCount = Math.ceil(bodyCount / STACK_HEIGHT);
    const columnsX = Math.ceil(Math.sqrt(stackCount));
    const columnsZ = Math.ceil(stackCount / columnsX);

    for (let index = 0; index < bodyCount; index += 1) {
        const column = Math.floor(index / STACK_HEIGHT);
        const layer = index % STACK_HEIGHT;
        const columnX = column % columnsX;
        const columnZ = Math.floor(column / columnsX);

        AddPhysicsBody(scene, {
            name: `Benchmark Body ${index + 1}`,
            position: [
                (columnX - (columnsX - 1) / 2) * STACK_SPACING,
                0.5 + layer * STACK_SPACING,
                (columnZ - (columnsZ - 1) / 2) * STACK_SPACING,
            ],
            shape: { shape: "sphere", radius: 0.5 },
        });
    }

    return InitializePhysicsScene(scene);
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
