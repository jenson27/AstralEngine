import { Quaternion } from "../../math/quaternion.js";
import { Vector3 } from "../../math/vector3.js";
import { ReadVector3 } from "../../math/vector-input.js";

import { PhysicsBodyType } from "../../components/physics-body-3d.js";
import {
    CreatePhysicsShapeProxy,
    FindContacts,
} from "./collision/physics-collision-3d.js";
import {
    CreateBodyDescriptor,
    CreateRuntimeBody,
    GetBodyOrigin,
    SynchronizeRuntimeBody,
    WakeBody,
} from "./physics-body-state-3d.js";
import {
    CreateContactCache,
    CreateCollisionEvents,
    CreateOverlapSnapshot,
} from "./collision/physics-contact-events-3d.js";
import {
    IntegrateDynamicBodies,
    SolveContacts,
    UpdateSleepingBodies,
    WakeBodiesInActiveContacts,
} from "./collision/physics-contact-solver-3d.js";
import { ProfileScope } from "../../diagnostics/profiling/profiler.js";
import {
    CreatePhysicsBroadphase,
    PhysicsBroadphaseStrategy,
} from "./collision/physics-broadphase-3d.js";
import {
    OverlapPhysicsWorld,
    RaycastPhysicsWorld,
    ShapeCastPhysicsWorld,
} from "./collision/physics-query-3d.js";

const BENCHMARK_WORLD_TOKEN = Symbol("PhysicsWorld3D benchmark factory");
const PHYSICS_FRAME_COUNTERS = [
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
    "physics.ccd.candidates",
    "physics.ccd.hits",
    "physics.ccd.ms",
    "physics.sleeping.bodies",
];

function IsProfilerCapturing(profiler) {
    return Boolean(
        profiler?.IsEnabled &&
            Number.isSafeInteger(profiler.CurrentFrameNumber),
    );
}

function CreatePhysicsMetrics(profiler) {
    if (!IsProfilerCapturing(profiler)) {
        return null;
    }
    return Object.fromEntries(
        PHYSICS_FRAME_COUNTERS.map((name) => [name, 0]),
    );
}

function AccumulatePhysicsMetrics(profiler, metrics) {
    if (!metrics) {
        return;
    }
    for (const [name, value] of Object.entries(metrics)) {
        profiler.AccumulateFrameMetric(name, value);
    }
}

function CreateStepResults(bodies) {
    return bodies.map((body) => ({
        entityId: body.entityId,
        position: GetBodyOrigin(body),
        rotation: Quaternion.ToEuler(body.rotation),
        linearVelocity: [...body.linearVelocity],
        angularVelocity: [...body.angularVelocity],
    }));
}

export class PhysicsWorld3D {
    constructor(
        { gravity = [0, -9.81, 0] } = {},
        internalOptions = null,
    ) {
        this._gravity = ReadVector3(gravity, "Physics world gravity");
        this._broadphase =
            internalOptions?.token === BENCHMARK_WORLD_TOKEN
                ? internalOptions.broadphase
                : CreatePhysicsBroadphase(
                      PhysicsBroadphaseStrategy.SweepAndPrune,
                  );
        this._queryBroadphase =
            internalOptions?.token === BENCHMARK_WORLD_TOKEN
                ? (internalOptions.queryBroadphase ?? this._broadphase)
                : this._broadphase;
        this._queryAabb = (bounds) => this._queryBroadphase.QueryAabb(bounds);
        this._bodies = new Map();
        this._completedQueryProxies = [];
        this._querySnapshotDirty = false;
        this._contactCache = new Map();
        this._overlapState = new Map();
        this._events = [];
    }

    SynchronizeBodies(descriptors, deltaTime = null) {
        if (!Array.isArray(descriptors)) {
            throw new TypeError("Physics world bodies must be an array.");
        }

        const synchronized = new Map();
        for (const descriptorInput of descriptors) {
            const current = this._bodies.get(descriptorInput?.entityId);
            const descriptor = CreateBodyDescriptor(descriptorInput, current);
            if (synchronized.has(descriptor.entityId)) {
                throw new Error(
                    `Physics entity "${descriptor.entityId}" is duplicated.`,
                );
            }
            synchronized.set(descriptor.entityId, descriptor);
        }

        const nextBodies = new Map();
        for (const [entityId, descriptor] of synchronized) {
            const current = this._bodies.get(entityId);
            if (!current || current.bodyType !== descriptor.bodyType) {
                nextBodies.set(entityId, CreateRuntimeBody(descriptor));
                continue;
            }
            SynchronizeRuntimeBody(current, descriptor, deltaTime);
            nextBodies.set(entityId, current);
        }

        this._bodies = nextBodies;
        const activeIds = new Set(nextBodies.keys());
        this._contactCache = new Map(
            [...this._contactCache].filter(([key]) => {
                const [leftId, rightId] = JSON.parse(key);
                return activeIds.has(leftId) && activeIds.has(rightId);
            }),
        );
        this._querySnapshotDirty = true;
    }

    SynchronizeQuerySnapshot({ profiler = null } = {}) {
        if (!this._querySnapshotDirty) {
            return;
        }
        this._RebuildQuerySnapshot([...this._bodies.values()], profiler);
        this._querySnapshotDirty = false;
    }

    SetGravity(gravity) {
        this._gravity = ReadVector3(gravity, "Physics world gravity");
    }

    GetGravity() {
        return [...this._gravity];
    }

    ApplyForce(entityId, force) {
        const body = this._bodies.get(entityId);
        const vector = ReadVector3(force, "Physics force");
        if (!body || body.bodyType !== PhysicsBodyType.Dynamic) {
            return false;
        }
        WakeBody(body);
        body.force = Vector3.Add(body.force, vector);
        return true;
    }

    ApplyImpulse(entityId, impulse) {
        const body = this._bodies.get(entityId);
        const vector = ReadVector3(impulse, "Physics impulse");
        if (!body || body.bodyType !== PhysicsBodyType.Dynamic) {
            return false;
        }
        WakeBody(body);
        body.linearVelocity = Vector3.Add(
            body.linearVelocity,
            Vector3.Scale(vector, body.inverseMass),
        );
        return true;
    }

    SetLinearVelocity(entityId, velocity) {
        const body = this._bodies.get(entityId);
        const vector = ReadVector3(velocity, "Physics linear velocity");
        if (!body || body.bodyType !== PhysicsBodyType.Dynamic) {
            return false;
        }
        WakeBody(body);
        body.linearVelocity = vector;
        return true;
    }

    SetAngularVelocity(entityId, velocity) {
        const body = this._bodies.get(entityId);
        const vector = ReadVector3(velocity, "Physics angular velocity");
        if (!body || body.bodyType !== PhysicsBodyType.Dynamic) {
            return false;
        }
        WakeBody(body);
        body.angularVelocity = vector;
        return true;
    }

    DrainEvents() {
        const events = this._events;
        this._events = [];
        return events;
    }

    Raycast(options) {
        this.SynchronizeQuerySnapshot();
        return RaycastPhysicsWorld(
            this._completedQueryProxies,
            options,
            this._queryAabb,
        );
    }

    Overlap(options) {
        this.SynchronizeQuerySnapshot();
        return OverlapPhysicsWorld(
            this._completedQueryProxies,
            options,
            this._queryAabb,
        );
    }

    ShapeCast(options) {
        this.SynchronizeQuerySnapshot();
        return ShapeCastPhysicsWorld(
            this._completedQueryProxies,
            options,
            this._queryAabb,
        );
    }

    Step(deltaTime, options = {}) {
        let profiler = options?.profiler ?? null;
        if (Array.isArray(deltaTime)) {
            this.SynchronizeBodies(deltaTime, options);
            deltaTime = options;
            profiler = null;
        }
        if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
            throw new RangeError("Physics step delta time must be positive.");
        }

        const bodies = [...this._bodies.values()];
        const metrics = CreatePhysicsMetrics(profiler);
        if (metrics) {
            metrics["physics.bodies"] = bodies.length;
            metrics["physics.colliders"] = bodies.reduce(
                (count, body) => count + body.colliders.length,
                0,
            );
        }
        this.SynchronizeQuerySnapshot({ profiler });
        ProfileScope(
            profiler,
            "physics.integration",
            () => IntegrateDynamicBodies(
                bodies,
                this._gravity,
                deltaTime,
                metrics,
                this._queryAabb,
            ),
            "physics",
        );
        const contacts = FindContacts(bodies, {
            profiler,
            metrics,
            broadphase: this._broadphase,
            collidersValidated: true,
        });
        WakeBodiesInActiveContacts(contacts);
        const solidContacts = contacts.filter((contact) => !contact.isTrigger);
        const solverContacts = [];
        const skippedContacts = [];
        for (const contact of solidContacts) {
            if (
                contact.left.inverseMass === 0 &&
                contact.right.inverseMass === 0
            ) {
                skippedContacts.push(contact);
            } else {
                solverContacts.push(contact);
            }
        }
        ProfileScope(
            profiler,
            "physics.solver",
            () => {
                SolveContacts(solverContacts, this._contactCache, deltaTime);
            },
            "physics",
        );
        ProfileScope(
            profiler,
            "physics.sleep",
            () => UpdateSleepingBodies(bodies, deltaTime),
            "physics",
        );
        if (metrics) {
            metrics["physics.sleeping.bodies"] = bodies.filter(
                (body) => body.sleeping,
            ).length;
        }
        ProfileScope(
            profiler,
            "physics.events",
            () => {
                this._contactCache = CreateContactCache(
                    solverContacts,
                    skippedContacts,
                    this._contactCache,
                );
                const currentOverlaps = CreateOverlapSnapshot(contacts);
                this._events = CreateCollisionEvents(
                    this._overlapState,
                    currentOverlaps,
                );
                this._overlapState = currentOverlaps;
            },
            "physics",
        );
        this._RebuildQuerySnapshot(bodies, profiler);
        this._querySnapshotDirty = false;
        AccumulatePhysicsMetrics(profiler, metrics);
        return CreateStepResults(bodies);
    }

    _RebuildQuerySnapshot(bodies, profiler = null) {
        ProfileScope(
            profiler,
            "physics.query-snapshot",
            () => {
                this._completedQueryProxies = bodies.flatMap((body) =>
                    body.colliders.map((collider, colliderIndex) =>
                        CreatePhysicsShapeProxy(
                            body,
                            collider,
                            colliderIndex,
                            false,
                        ),
                    ),
                );
            },
            "physics",
        );
        ProfileScope(
            profiler,
            "physics.query-index-sync",
            () => this._queryBroadphase.SynchronizeProxies(
                this._completedQueryProxies,
            ),
            "physics",
        );
    }
}

export function CreatePhysicsWorldForBenchmark({
    strategy,
    queryStrategy = PhysicsBroadphaseStrategy.SweepAndPrune,
    gravity = [0, -9.81, 0],
} = {}) {
    const broadphase = CreatePhysicsBroadphase(strategy);
    const queryBroadphase =
        strategy === queryStrategy
            ? broadphase
            : CreatePhysicsBroadphase(queryStrategy);
    return new PhysicsWorld3D(
        { gravity },
        {
            token: BENCHMARK_WORLD_TOKEN,
            broadphase,
            queryBroadphase,
        },
    );
}
