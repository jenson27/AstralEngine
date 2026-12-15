// Portions ported from Box3D v0.1.0 (https://github.com/erincatto/box3d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.
import { ReadVector3 } from "../../math/vector-input.js";

import { PhysicsBodyType } from "./physics-domain-3d.js";
import { FindContacts } from "./collision/physics-collision-3d.js";
import {
    CreatePhysicsShapeProxyRecord,
    UpdatePhysicsShapeProxyRecord,
} from "./shapes/physics-shape-proxy-3d.js";
import {
    CreateBodyDescriptor,
    CreateRuntimeBody,
    GetBodyOrigin,
    SynchronizeRuntimeBody,
} from "./physics-body-state-3d.js";
import { CreatePhysicsSolverSet3D } from "./dynamics/physics-solver-set-3d.js";
import { IntegrateDynamicBodies } from "./dynamics/physics-contact-solver-3d.js";
import { ProfileScope } from "../../diagnostics/profiling/profiler.js";
import {
    CreatePhysicsBroadphase,
    PhysicsBroadphaseStrategy,
} from "./collision/physics-broadphase-3d.js";
import {
    OverlapPhysicsWorld,
    RaycastPhysicsWorld,
    ShapeCastPhysicsWorld,
} from "./query/physics-query-3d.js";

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
    "physics.query-proxies.created",
    "physics.query-proxies.reused",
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
        rotation: body.rotation.ToEuler(),
        linearVelocity: body.linearVelocity.Clone(),
        angularVelocity: body.angularVelocity.Clone(),
    }));
}

function HasBodyPoseChanged(body, descriptor) {
    const origin = GetBodyOrigin(body);
    return (
        Math.abs(origin.x - descriptor.position.x) > 1e-8 ||
        Math.abs(origin.y - descriptor.position.y) > 1e-8 ||
        Math.abs(origin.z - descriptor.position.z) > 1e-8 ||
        Math.abs(body.rotation.x - descriptor.rotation.x) > 1e-8 ||
        Math.abs(body.rotation.y - descriptor.rotation.y) > 1e-8 ||
        Math.abs(body.rotation.z - descriptor.rotation.z) > 1e-8 ||
        Math.abs(body.rotation.w - descriptor.rotation.w) > 1e-8
    );
}

function HasStaticBodyChanged(body, descriptor) {
    return descriptor.colliderDataChanged || HasBodyPoseChanged(body, descriptor);
}

function HasKinematicBodyChanged(body, descriptor, deltaTime) {
    if (HasBodyPoseChanged(body, descriptor)) {
        return true;
    }
    if (Number.isFinite(deltaTime) && deltaTime > 0) {
        return false;
    }
    return (
        body.linearVelocity.x !== descriptor.linearVelocity.x ||
        body.linearVelocity.y !== descriptor.linearVelocity.y ||
        body.linearVelocity.z !== descriptor.linearVelocity.z ||
        body.angularVelocity.x !== descriptor.angularVelocity.x ||
        body.angularVelocity.y !== descriptor.angularVelocity.y ||
        body.angularVelocity.z !== descriptor.angularVelocity.z
    );
}

function SynchronizeExistingBody(solverSet, body, descriptor, deltaTime) {
    if (
        body.bodyType !== PhysicsBodyType.Static &&
        (body.mass !== descriptor.mass ||
            descriptor.colliderDataChanged ||
            (body.allowSleep && !descriptor.allowSleep))
    ) {
        solverSet.Wake(body);
    }
    if (
        body.bodyType === PhysicsBodyType.Static &&
        HasStaticBodyChanged(body, descriptor)
    ) {
        solverSet.Wake(body);
    }
    if (
        body.bodyType === PhysicsBodyType.Kinematic &&
        HasKinematicBodyChanged(body, descriptor, deltaTime)
    ) {
        solverSet.Wake(body);
    }
    SynchronizeRuntimeBody(body, descriptor, deltaTime);
}

function CreatePhysicsStepScratch() {
    return {
        bodies: [],
        proxies: [],
        pairBuffer: { items: [], slots: [] },
        contacts: [],
        solidContacts: [],
        solverContacts: [],
        skippedContacts: [],
    };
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
                ? (internalOptions.queryBroadphase ??
                  CreatePhysicsBroadphase(PhysicsBroadphaseStrategy.SweepAndPrune))
                : CreatePhysicsBroadphase(
                      PhysicsBroadphaseStrategy.SweepAndPrune,
                  );
        this._queryAabb = (bounds) => this._queryBroadphase.QueryAabb(bounds);
        this._bodies = new Map();
        this._queryProxyRecordsByEntity = new Map();
        this._solverSet = CreatePhysicsSolverSet3D();
        this._stepScratch = CreatePhysicsStepScratch();
        this._completedQueryProxies = [];
        this._querySnapshotDirty = false;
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
            SynchronizeExistingBody(
                this._solverSet,
                current,
                descriptor,
                deltaTime,
            );
            nextBodies.set(entityId, current);
        }

        for (const [entityId, body] of this._bodies) {
            if (nextBodies.get(entityId) !== body) {
                this._solverSet.RemoveBody(body);
            }
        }
        this._bodies = nextBodies;
        for (const entityId of this._queryProxyRecordsByEntity.keys()) {
            if (!nextBodies.has(entityId)) {
                this._queryProxyRecordsByEntity.delete(entityId);
            }
        }
        const activeIds = new Set(nextBodies.keys());
        this._solverSet.RetainBodyIds(activeIds);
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
        return this._gravity.Clone();
    }

    ApplyForce(entityId, force) {
        const body = this._bodies.get(entityId);
        const vector = ReadVector3(force, "Physics force");
        if (!body || body.bodyType !== PhysicsBodyType.Dynamic) {
            return false;
        }
        this._solverSet.Wake(body);
        body.force.AddInto(vector, body.force);
        return true;
    }

    ApplyImpulse(entityId, impulse) {
        const body = this._bodies.get(entityId);
        const vector = ReadVector3(impulse, "Physics impulse");
        if (!body || body.bodyType !== PhysicsBodyType.Dynamic) {
            return false;
        }
        this._solverSet.Wake(body);
        body.linearVelocity.AddInto(
            vector.Scale(body.inverseMass),
            body.linearVelocity,
        );
        return true;
    }

    SetLinearVelocity(entityId, velocity) {
        const body = this._bodies.get(entityId);
        const vector = ReadVector3(velocity, "Physics linear velocity");
        if (!body || body.bodyType !== PhysicsBodyType.Dynamic) {
            return false;
        }
        this._solverSet.Wake(body);
        body.linearVelocity.CopyFrom(vector);
        return true;
    }

    SetAngularVelocity(entityId, velocity) {
        const body = this._bodies.get(entityId);
        const vector = ReadVector3(velocity, "Physics angular velocity");
        if (!body || body.bodyType !== PhysicsBodyType.Dynamic) {
            return false;
        }
        this._solverSet.Wake(body);
        body.angularVelocity.CopyFrom(vector);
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

        const scratch = this._stepScratch;
        const bodies = scratch.bodies;
        bodies.length = 0;
        for (const body of this._bodies.values()) {
            bodies.push(body);
        }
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
            scratch,
        });
        this._events = this._solverSet.ProcessContacts(
            bodies,
            contacts,
            deltaTime,
            {
                profiler,
                metrics,
                solidContacts: scratch.solidContacts,
                solverContacts: scratch.solverContacts,
                skippedContacts: scratch.skippedContacts,
            },
        );
        this._RebuildQuerySnapshot(bodies, profiler);
        this._querySnapshotDirty = false;
        AccumulatePhysicsMetrics(profiler, metrics);
        const results = CreateStepResults(bodies);
        bodies.length = 0;
        scratch.proxies.length = 0;
        scratch.pairBuffer.items.length = 0;
        scratch.contacts.length = 0;
        scratch.solidContacts.length = 0;
        scratch.solverContacts.length = 0;
        scratch.skippedContacts.length = 0;
        return results;
    }

    _RebuildQuerySnapshot(bodies, profiler = null) {
        let createdProxyCount = 0;
        let reusedProxyCount = 0;
        ProfileScope(
            profiler,
            "physics.query-snapshot",
            () => {
                this._completedQueryProxies.length = 0;
                for (const body of bodies) {
                    let records = this._queryProxyRecordsByEntity.get(
                        body.entityId,
                    );
                    if (!records) {
                        records = [];
                        this._queryProxyRecordsByEntity.set(
                            body.entityId,
                            records,
                        );
                    }

                    while (records.length > body.colliders.length) {
                        records.pop();
                    }
                    for (
                        let colliderIndex = 0;
                        colliderIndex < body.colliders.length;
                        colliderIndex += 1
                    ) {
                        const collider = body.colliders[colliderIndex];
                        let proxy = records[colliderIndex];
                        if (!proxy) {
                            proxy = CreatePhysicsShapeProxyRecord(
                                body,
                                collider,
                                colliderIndex,
                            );
                            records[colliderIndex] = proxy;
                            createdProxyCount += 1;
                        } else {
                            UpdatePhysicsShapeProxyRecord(
                                proxy,
                                body,
                                collider,
                                colliderIndex,
                            );
                            reusedProxyCount += 1;
                        }
                        this._completedQueryProxies.push(proxy);
                    }
                }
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
        profiler?.AccumulateFrameMetric?.(
            "physics.query-proxies.created",
            createdProxyCount,
        );
        profiler?.AccumulateFrameMetric?.(
            "physics.query-proxies.reused",
            reusedProxyCount,
        );
    }
}

export function CreatePhysicsWorldForBenchmark({
    strategy,
    queryStrategy = PhysicsBroadphaseStrategy.SweepAndPrune,
    gravity = [0, -9.81, 0],
} = {}) {
    const broadphase = CreatePhysicsBroadphase(strategy);
    const queryBroadphase = CreatePhysicsBroadphase(queryStrategy);
    return new PhysicsWorld3D(
        { gravity },
        {
            token: BENCHMARK_WORLD_TOKEN,
            broadphase,
            queryBroadphase,
        },
    );
}
