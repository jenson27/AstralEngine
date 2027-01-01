// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import { Vector2 } from "../../math/vector2.js";
import { ReadVector2 } from "../../math/vector-input.js";
import { ProfileScope } from "../../diagnostics/profiling/profiler.js";
import {
    CreateLocalManifold2D,
    CreateTransform2D,
    DefaultWorldSettings2D,
} from "./physics-types-2d.js";
import { PhysicsBodyType } from "./physics-body-rules-2d.js";
import {
    CreateBodyDescriptor,
    CreateRuntimeBody,
    SynchronizeRuntimeBody,
    UpdateInverseMassAndInertia,
    WakeBody,
} from "./physics-body-state-2d.js";
import { CreateBroadphase2D } from "./collision/physics-broadphase-2d.js";
import { CreateContactPipeline2D } from "./collision/physics-contact-pipeline-2d.js";
import { CreateIslandManager2D } from "./dynamics/physics-islands-2d.js";
import { CreateSolver2D } from "./dynamics/physics-solver-2d.js";
import {
    GetRotAngle2D,
    InvMulTransforms2D,
    RotateVector2D,
} from "./physics-math-2d.js";
import { CollideShapes2D } from "./collision/physics-manifold-2d.js";
import {
    OverlapPhysics2D,
    RaycastPhysics2D,
    ShapeCastPhysics2D,
} from "./query/physics-query-2d.js";
import {
    CaptureContactEventSnapshot,
    CreateCollisionEvents,
} from "./physics-contact-events-2d.js";

function HasPoseChanged(body, descriptor) {
    return (
        Math.abs(body.transform.p.x - descriptor.position.x) > 1e-8 ||
        Math.abs(body.transform.p.y - descriptor.position.y) > 1e-8 ||
        Math.abs(body.transform.q.c - descriptor.rotation.c) > 1e-8 ||
        Math.abs(body.transform.q.s - descriptor.rotation.s) > 1e-8
    );
}

function IsAwakeDynamic(body) {
    return body.bodyType === PhysicsBodyType.Dynamic && body.isAwake !== false;
}

function IsSolverContact(contact) {
    return (
        contact.touching &&
        !contact.isTrigger &&
        (IsAwakeDynamic(contact.bodyA) || IsAwakeDynamic(contact.bodyB))
    );
}

function HasBodyMoved(body) {
    return (
        Math.abs(body.center.x - body.center0.x) > 1e-12 ||
        Math.abs(body.center.y - body.center0.y) > 1e-12 ||
        Math.abs(body.transform.q.c - body.rotation0.c) > 1e-12 ||
        Math.abs(body.transform.q.s - body.rotation0.s) > 1e-12
    );
}

function CreateStepScratch() {
    return {
        bodies: [],
        solverBodies: [],
        solverContacts: [],
        movedBodies: [],
        results: [],
    };
}

export class PhysicsWorld2D {
    constructor({ gravity = [0, -9.81], subStepCount = 4 } = {}) {
        const copiedGravity = ReadVector2(gravity, "Physics world gravity");
        if (!Number.isSafeInteger(subStepCount) || subStepCount < 1) {
            throw new RangeError("World sub-step count must be a positive integer.");
        }

        this._gravity = copiedGravity;
        this._settings = {
            ...DefaultWorldSettings2D,
            gravity: { x: copiedGravity.x, y: copiedGravity.y },
            subStepCount,
        };
        this._bodies = new Map();
        this._nextBodies = new Map();
        this._synchronizedDescriptors = new Map();
        this._broadphase = CreateBroadphase2D();
        this._pipeline = CreateContactPipeline2D();
        this._islands = CreateIslandManager2D();
        this._solver = CreateSolver2D();
        this._colliderIdCounter = { value: 1 };
        this._scratch = CreateStepScratch();
        this._movedStaticBodies = new Set();
        this._movedKinematicBodies = new Set();
        this._contactCheckTransform = CreateTransform2D();
        this._contactCheckManifold = CreateLocalManifold2D();
        this._contactEventSnapshots = new Map();
        this._events = [];
        this._stepDeltaTime = 0;
        this._stepBodies = null;
        this._stepSolverBodies = null;
        this._stepSolverContacts = null;
        this._profilePairs = () => this._pipeline.UpdatePairs(this._broadphase);
        this._profileCollide = () => this._pipeline.Collide();
        this._profileSolve = () => this._solver.Step(
            this._stepSolverBodies,
            this._stepSolverContacts,
            this._settings,
            this._stepDeltaTime,
        );
        this._profileSleep = () => this._islands.UpdateSleep(
            this._stepBodies,
            this._pipeline.GetContacts(),
            this._settings,
        );
        this._profileEvents = () => this._CaptureStepEvents();
    }

    SynchronizeBodies(descriptors, deltaTime = null) {
        if (!Array.isArray(descriptors)) {
            throw new TypeError("Physics world bodies must be an array.");
        }

        const synchronized = this._CreateSynchronizedDescriptors(descriptors);
        const nextBodies = this._nextBodies;
        nextBodies.clear();
        for (const [entityId, descriptor] of synchronized) {
            const current = this._bodies.get(entityId);
            if (!current || current.bodyType !== descriptor.bodyType) {
                this._SynchronizeNewBody(nextBodies, entityId, descriptor);
                continue;
            }

            const poseChanged = HasPoseChanged(current, descriptor);
            this._WakeBodyForDescriptorChanges(current, descriptor);
            this._SynchronizeBodyColliders(
                current,
                descriptor,
                deltaTime,
                poseChanged,
            );
            this._TrackMovedSynchronizedBody(
                current,
                descriptor,
                poseChanged,
            );
            nextBodies.set(entityId, current);
        }

        this._RemoveStaleBodies(nextBodies);
        this._nextBodies = this._bodies;
        this._bodies = nextBodies;
        this._nextBodies.clear();
    }

    _CreateSynchronizedDescriptors(descriptors) {
        const synchronized = this._synchronizedDescriptors;
        synchronized.clear();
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
        return synchronized;
    }

    _SynchronizeNewBody(nextBodies, entityId, descriptor) {
        const body = CreateRuntimeBody(
            descriptor,
            this._colliderIdCounter,
        );
        nextBodies.set(entityId, body);
        this._AddRuntimeBody(body);
        if (body.bodyType === PhysicsBodyType.Static) {
            this._movedStaticBodies.add(body);
        } else if (body.bodyType === PhysicsBodyType.Kinematic) {
            this._movedKinematicBodies.add(body);
        }
    }

    _WakeBodyForDescriptorChanges(current, descriptor) {
        if (
            current.bodyType !== PhysicsBodyType.Static &&
            (
                current.mass !== descriptor.mass ||
                current.fixedRotation !== descriptor.fixedRotation ||
                descriptor.colliderDataChanged ||
                (current.allowSleep && !descriptor.allowSleep)
            )
        ) {
            this._WakeDynamicBody(current);
        }
    }

    _SynchronizeBodyColliders(current, descriptor, deltaTime, poseChanged) {
        if (descriptor.colliderDataChanged) {
            this._RemoveRuntimeColliders(current);
        }
        SynchronizeRuntimeBody(
            current,
            descriptor,
            deltaTime,
            this._colliderIdCounter,
        );
        if (descriptor.colliderDataChanged) {
            this._AddRuntimeColliders(current);
        } else if (
            poseChanged &&
            (
                current.bodyType === PhysicsBodyType.Static ||
                (
                    current.bodyType === PhysicsBodyType.Kinematic &&
                    !(Number.isFinite(deltaTime) && deltaTime > 0)
                )
            )
        ) {
            for (const collider of current.colliders) {
                this._broadphase.MoveCollider(collider);
            }
        }
    }

    _TrackMovedSynchronizedBody(current, descriptor, poseChanged) {
        if (
            (poseChanged || descriptor.colliderDataChanged) &&
            current.bodyType === PhysicsBodyType.Static
        ) {
            this._movedStaticBodies.add(current);
        } else if (
            (poseChanged || descriptor.colliderDataChanged) &&
            current.bodyType === PhysicsBodyType.Kinematic
        ) {
            this._movedKinematicBodies.add(current);
        }
    }

    _RemoveStaleBodies(nextBodies) {
        for (const [entityId, body] of this._bodies) {
            if (nextBodies.get(entityId) !== body) {
                this._RemoveRuntimeBody(body);
            }
        }
    }

    SetGravity(gravity) {
        const copiedGravity = ReadVector2(gravity, "Physics world gravity");
        this._gravity.x = copiedGravity.x;
        this._gravity.y = copiedGravity.y;
        this._settings.gravity.x = copiedGravity.x;
        this._settings.gravity.y = copiedGravity.y;
    }

    GetGravity() {
        return new Vector2(this._gravity.x, this._gravity.y);
    }

    ApplyForce(entityId, force) {
        const copiedForce = ReadVector2(force, "Physics force");
        const body = this._bodies.get(entityId);
        if (!body || body.bodyType !== PhysicsBodyType.Dynamic) {
            return false;
        }
        this._WakeDynamicBody(body);
        body.force.x += copiedForce.x;
        body.force.y += copiedForce.y;
        return true;
    }

    ApplyImpulse(entityId, impulse) {
        const copiedImpulse = ReadVector2(impulse, "Physics impulse");
        const body = this._bodies.get(entityId);
        if (!body || body.bodyType !== PhysicsBodyType.Dynamic) {
            return false;
        }
        this._WakeDynamicBody(body);
        body.linearVelocity.x += copiedImpulse.x * body.inverseMass;
        body.linearVelocity.y += copiedImpulse.y * body.inverseMass;
        return true;
    }

    SetLinearVelocity(entityId, velocity) {
        const copiedVelocity = ReadVector2(velocity, "Physics linear velocity");
        const body = this._bodies.get(entityId);
        if (!body || body.bodyType !== PhysicsBodyType.Dynamic) {
            return false;
        }
        this._WakeDynamicBody(body);
        body.linearVelocity.x = copiedVelocity.x;
        body.linearVelocity.y = copiedVelocity.y;
        return true;
    }

    SetAngularVelocity(entityId, radiansPerSecond) {
        if (!Number.isFinite(radiansPerSecond)) {
            throw new TypeError("Physics angular velocity must be a finite number.");
        }
        const body = this._bodies.get(entityId);
        if (!body || body.bodyType !== PhysicsBodyType.Dynamic) {
            return false;
        }
        this._WakeDynamicBody(body);
        body.angularVelocity = radiansPerSecond;
        return true;
    }

    DrainEvents() {
        const events = this._events;
        this._events = [];
        return events;
    }

    Clear() {
        this.SynchronizeBodies([]);
        this._pipeline.Clear();
        this._contactEventSnapshots.clear();
        this._events.length = 0;
        this._movedStaticBodies.clear();
        this._movedKinematicBodies.clear();

        const scratch = this._scratch;
        scratch.bodies.length = 0;
        scratch.solverBodies.length = 0;
        scratch.solverContacts.length = 0;
        scratch.movedBodies.length = 0;
        scratch.results.length = 0;
    }

    Raycast(options) {
        return RaycastPhysics2D(this._broadphase.GetTrees(), options);
    }

    Overlap(options) {
        return OverlapPhysics2D(this._broadphase.GetTrees(), options);
    }

    ShapeCast(options) {
        return ShapeCastPhysics2D(this._broadphase.GetTrees(), options);
    }

    Step(deltaTime, options = null) {
        const profiler = options?.profiler ?? null;
        if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
            throw new RangeError("Physics step delta time must be positive.");
        }

        const bodies = this._CollectStepBodies();

        ProfileScope(
            profiler,
            "physics2d.pairs",
            this._profilePairs,
            "physics",
        );

        this._WakeContactsForMovedBodies();

        ProfileScope(
            profiler,
            "physics2d.collide",
            this._profileCollide,
            "physics",
        );

        this._WakeContactsForMovedStaticBodies();
        this._movedStaticBodies.clear();
        this._movedKinematicBodies.clear();
        this._WakeIslandsAndCaptureSnapshots();

        const solverBodies = this._CollectSolverBodies(bodies);
        const solverContacts = this._CollectSolverContacts();

        this._stepDeltaTime = deltaTime;
        this._stepSolverBodies = solverBodies;
        this._stepSolverContacts = solverContacts;
        ProfileScope(profiler, "physics2d.solve", this._profileSolve, "physics");

        this._RefreshSolvedBodies(solverBodies);

        this._UpdateSleepingBodies(bodies, profiler);
        this._UpdateStepEvents(profiler);

        return this._CollectStepResults(solverBodies);
    }

    _CollectStepBodies() {
        const bodies = this._scratch.bodies;
        bodies.length = 0;
        for (const body of this._bodies.values()) {
            bodies.push(body);
        }
        return bodies;
    }

    _WakeContactsForMovedBodies() {
        for (const contact of this._pipeline.GetContacts()) {
            const involvesMovedStatic =
                this._movedStaticBodies.has(contact.bodyA) ||
                this._movedStaticBodies.has(contact.bodyB);
            const involvesMovedKinematic =
                this._movedKinematicBodies.has(contact.bodyA) ||
                this._movedKinematicBodies.has(contact.bodyB);
            if (
                (!involvesMovedStatic && !involvesMovedKinematic) ||
                (!contact.touching && !this._IsContactTouching(contact))
            ) {
                continue;
            }
            this._WakeDynamicBody(contact.bodyA);
            this._WakeDynamicBody(contact.bodyB);
        }
    }

    _WakeContactsForMovedStaticBodies() {
        for (const contact of this._pipeline.GetContacts()) {
            if (!contact.touching) {
                continue;
            }
            if (this._movedStaticBodies.has(contact.bodyA)) {
                this._WakeDynamicBody(contact.bodyB);
            }
            if (this._movedStaticBodies.has(contact.bodyB)) {
                this._WakeDynamicBody(contact.bodyA);
            }
        }
    }

    _WakeIslandsAndCaptureSnapshots() {
        const wokenBodies = this._islands.WakeTouching(
            this._pipeline.GetContacts(),
        );
        for (const body of wokenBodies) {
            WakeBody(body);
        }
        for (const contact of this._pipeline.GetContacts()) {
            if (contact.touching) {
                const snapshot = this._contactEventSnapshots.get(contact);
                this._contactEventSnapshots.set(
                    contact,
                    CaptureContactEventSnapshot(contact, snapshot),
                );
            } else if (!contact.stoppedTouching) {
                this._contactEventSnapshots.delete(contact);
            }
        }
    }

    _CollectSolverBodies(bodies) {
        const solverBodies = this._scratch.solverBodies;
        solverBodies.length = 0;
        for (const body of bodies) {
            if (
                body.bodyType === PhysicsBodyType.Kinematic ||
                IsAwakeDynamic(body)
            ) {
                solverBodies.push(body);
            }
        }
        return solverBodies;
    }

    _CollectSolverContacts() {
        const solverContacts = this._scratch.solverContacts;
        solverContacts.length = 0;
        for (const contact of this._pipeline.GetContacts()) {
            if (IsSolverContact(contact)) {
                solverContacts.push(contact);
            }
        }
        return solverContacts;
    }

    _RefreshSolvedBodies(solverBodies) {
        const movedBodies = this._scratch.movedBodies;
        movedBodies.length = 0;
        for (const body of solverBodies) {
            if (body.bodyType === PhysicsBodyType.Kinematic) {
                const moved = HasBodyMoved(body);
                this._SnapKinematicBody(body);
                if (moved) {
                    this._RefreshBodyColliders(body);
                    this._movedKinematicBodies.add(body);
                }
                continue;
            }
            if (HasBodyMoved(body)) {
                movedBodies.push(body);
                this._RefreshBodyColliders(body);
            }
        }
    }

    _RefreshBodyColliders(body) {
        for (const collider of body.colliders) {
            this._broadphase.RefreshCollider(collider);
        }
    }

    _UpdateSleepingBodies(bodies, profiler) {
        this._stepBodies = bodies;
        const sleepingBodies = ProfileScope(
            profiler,
            "physics2d.sleep",
            this._profileSleep,
            "physics",
        );
        for (const body of sleepingBodies) {
            UpdateInverseMassAndInertia(body);
        }
    }

    _UpdateStepEvents(profiler) {
        ProfileScope(profiler, "physics2d.events", this._profileEvents, "physics");
    }

    _CaptureStepEvents() {
        const endedContacts = this._pipeline.DrainEndedContacts();
        this._events = CreateCollisionEvents(
            this._pipeline.GetContacts(),
            endedContacts,
            this._contactEventSnapshots,
        );
        for (const contact of this._pipeline.GetContacts()) {
            if (!contact.touching) {
                this._contactEventSnapshots.delete(contact);
            }
        }
        for (const contact of endedContacts) {
            this._contactEventSnapshots.delete(contact);
        }
    }

    _CollectStepResults(solverBodies) {
        const results = this._scratch.results;
        results.length = 0;
        for (const body of solverBodies) {
            if (body.bodyType !== PhysicsBodyType.Dynamic) {
                continue;
            }
            results.push({
                entityId: body.entityId,
                position: new Vector2(
                    body.transform.p.x,
                    body.transform.p.y,
                ),
                rotation: GetRotAngle2D(body.transform.q),
                linearVelocity: new Vector2(
                    body.linearVelocity.x,
                    body.linearVelocity.y,
                ),
                angularVelocity: body.angularVelocity,
            });
        }
        return results.slice();
    }

    _WakeDynamicBody(body) {
        if (body?.bodyType !== PhysicsBodyType.Dynamic) {
            return;
        }
        const wokenBodies = this._islands.WakeBody(body);
        for (const member of wokenBodies) {
            WakeBody(member);
        }
        WakeBody(body);
    }

    _IsContactTouching(contact) {
        InvMulTransforms2D(
            contact.bodyA.transform,
            contact.bodyB.transform,
            this._contactCheckTransform,
        );
        const manifold = this._contactCheckManifold;
        CollideShapes2D(
            contact.colliderA.geometry,
            contact.colliderB.geometry,
            this._contactCheckTransform,
            manifold,
        );
        if (!contact.isTrigger) {
            return manifold.pointCount > 0;
        }
        for (let index = 0; index < manifold.pointCount; index += 1) {
            if (manifold.points[index].separation < 0) {
                return true;
            }
        }
        return false;
    }

    _AddRuntimeBody(body) {
        for (const collider of body.colliders) {
            this._broadphase.AddCollider(collider);
        }
    }

    _AddRuntimeColliders(body) {
        for (const collider of body.colliders) {
            this._broadphase.AddCollider(collider);
        }
    }

    _RemoveRuntimeColliders(body) {
        for (const collider of body.colliders) {
            for (const contact of this._pipeline.GetContacts()) {
                if (!contact.touching) {
                    continue;
                }
                const other = contact.colliderA === collider
                    ? contact.bodyB
                    : contact.colliderB === collider ? contact.bodyA : null;
                if (other === null) {
                    continue;
                }
                this._WakeDynamicBody(other);
                if (!this._contactEventSnapshots.has(contact)) {
                    this._contactEventSnapshots.set(
                        contact,
                        CaptureContactEventSnapshot(contact),
                    );
                }
            }
            this._pipeline.RemoveCollider(collider);
            this._broadphase.RemoveCollider(collider);
        }
    }

    _RemoveRuntimeBody(body) {
        this._RemoveRuntimeColliders(body);
        this._WakeDynamicBody(body);
        this._islands.RemoveBody(body);
    }

    _SnapKinematicBody(body) {
        body.transform.p.x = body.kinematicTarget.p.x;
        body.transform.p.y = body.kinematicTarget.p.y;
        body.transform.q.c = body.kinematicTarget.q.c;
        body.transform.q.s = body.kinematicTarget.q.s;
        body.center.x = body.transform.p.x;
        body.center.y = body.transform.p.y;
        RotateVector2D(body.transform.q, body.localCenter, body.center);
        body.center.x += body.transform.p.x;
        body.center.y += body.transform.p.y;
    }
}
