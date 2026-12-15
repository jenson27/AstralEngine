// Portions ported from Box3D v0.1.0 (https://github.com/erincatto/box3d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.
import { Vector3 } from "../../../math/vector3.js";

import { GetBodyOrigin } from "../physics-body-state-3d.js";
import {
    CreatePhysicsShapeProxy,
    FindEarliestStaticSphereImpact,
} from "../collision/physics-collision-3d.js";
import { ProfileScope } from "../../../diagnostics/profiling/profiler.js";
import { PhysicsBodyType } from "../physics-domain-3d.js";

const SOLVER_ITERATIONS = 8;
const POSITION_SLOP = 0.0001;
const POSITION_CORRECTION = 1;
const POSITION_ITERATIONS = 8;
const RESTITUTION_THRESHOLD = 1;
const WARM_START_DISTANCE = 0.02;

// Work vectors for one solver call. They are never returned or stored.
const LEFT_VELOCITY_SCRATCH = new Vector3();
const RELATIVE_VELOCITY_SCRATCH = new Vector3();
const IMPULSE_SCRATCH = new Vector3();
const SCALED_IMPULSE_SCRATCH = new Vector3();
const ANGULAR_IMPULSE_SCRATCH = new Vector3();
const ANGULAR_LEVER_SCRATCH = new Vector3();
const ANGULAR_CHANGE_SCRATCH = new Vector3();
const TANGENT_SCRATCH = new Vector3();
const TANGENT_STEP_SCRATCH = new Vector3();
const PREVIOUS_TANGENT_IMPULSE_SCRATCH = new Vector3();
const APPLIED_TANGENT_IMPULSE_SCRATCH = new Vector3();
const LEFT_MOVEMENT_SCRATCH = new Vector3();
const RIGHT_MOVEMENT_SCRATCH = new Vector3();
const DISPLACEMENT_SCRATCH = new Vector3();
const SCALED_DISPLACEMENT_SCRATCH = new Vector3();
function WriteVelocityAtPoint(body, lever, out) {
    body.angularVelocity.CrossInto(lever, out);
    return body.linearVelocity.AddInto(out, out);
}

function WriteRelativeVelocity(contact, out) {
    WriteVelocityAtPoint(
        contact.left,
        contact.leftLever,
        LEFT_VELOCITY_SCRATCH,
    );
    WriteVelocityAtPoint(contact.right, contact.rightLever, out);
    return out.SubtractInto(LEFT_VELOCITY_SCRATCH, out);
}

function GetEffectiveMass(body, lever, axis) {
    if (body.inverseMass === 0) {
        return 0;
    }
    lever.CrossInto(axis, ANGULAR_LEVER_SCRATCH);
    body.inverseInertiaWorld.TransformVectorInto(
        ANGULAR_LEVER_SCRATCH,
        ANGULAR_CHANGE_SCRATCH,
    );
    return ANGULAR_CHANGE_SCRATCH.CrossInto(
        lever,
        ANGULAR_CHANGE_SCRATCH,
    ).Dot(axis);
}

function GetImpulseDenominator(contact, axis) {
    return (
        contact.left.inverseMass +
        contact.right.inverseMass +
        GetEffectiveMass(contact.left, contact.leftLever, axis) +
        GetEffectiveMass(contact.right, contact.rightLever, axis)
    );
}

function ApplyImpulseToBody(body, impulse, lever, direction) {
    if (body.inverseMass === 0) {
        return;
    }
    impulse.ScaleInto(
        body.inverseMass * direction,
        SCALED_IMPULSE_SCRATCH,
    );
    body.linearVelocity.AddInto(
        SCALED_IMPULSE_SCRATCH,
        body.linearVelocity,
    );
    impulse.ScaleInto(direction, SCALED_IMPULSE_SCRATCH);
    lever.CrossInto(SCALED_IMPULSE_SCRATCH, ANGULAR_IMPULSE_SCRATCH);
    body.inverseInertiaWorld.TransformVectorInto(
        ANGULAR_IMPULSE_SCRATCH,
        ANGULAR_IMPULSE_SCRATCH,
    );
    body.angularVelocity.AddInto(
        ANGULAR_IMPULSE_SCRATCH,
        body.angularVelocity,
    );
}

function ApplyContactImpulse(contact, impulse) {
    ApplyImpulseToBody(contact.left, impulse, contact.leftLever, -1);
    ApplyImpulseToBody(contact.right, impulse, contact.rightLever, 1);
}

function GetLocalAnchor(body, worldPoint) {
    const origin = GetBodyOrigin(body);
    return body.rotation.InverseRotate(worldPoint.Subtract(origin));
}

function PrepareContacts(contacts, previousCache, deltaTime) {
    const usedWarmStarts = new Map();
    for (const contact of contacts) {
        // Body positions and inertia do not change during the velocity iterations,
        // so the levers and the normal denominator are computed once per step.
        contact.leftLever = contact.point.Subtract(contact.left.position);
        contact.rightLever = contact.point.Subtract(contact.right.position);
        contact.normalDenominator = GetImpulseDenominator(contact, contact.normal);
        const initialNormalVelocity = WriteRelativeVelocity(
            contact,
            RELATIVE_VELOCITY_SCRATCH,
        ).Dot(contact.normal);
        contact.restitutionVelocity =
            initialNormalVelocity < -RESTITUTION_THRESHOLD
                ? -contact.restitution * initialNormalVelocity
                : 0;
        contact.leftAnchor = GetLocalAnchor(contact.left, contact.point);
        contact.rightAnchor = GetLocalAnchor(contact.right, contact.point);
        contact.normalImpulse = 0;
        contact.tangentImpulse = new Vector3();

        const cachedContacts = previousCache.get(contact.key) ?? [];
        const used = usedWarmStarts.get(contact.key) ?? new Set();
        let closest = -1;
        let closestDistance = WARM_START_DISTANCE ** 2;
        for (let index = 0; index < cachedContacts.length; index += 1) {
            if (used.has(index)) {
                continue;
            }
            const cached = cachedContacts[index];
            if (cached.normal.Dot(contact.normal) < 0.9) {
                continue;
            }
            const leftDistance = cached.leftAnchor.Subtract(
                contact.leftAnchor,
            ).Length();
            const rightDistance = cached.rightAnchor.Subtract(
                contact.rightAnchor,
            ).Length();
            const distance =
                leftDistance * leftDistance + rightDistance * rightDistance;
            if (distance < closestDistance) {
                closest = index;
                closestDistance = distance;
            }
        }

        if (closest >= 0) {
            used.add(closest);
            usedWarmStarts.set(contact.key, used);
            const cached = cachedContacts[closest];
            contact.normalImpulse = cached.normalImpulse;
            const tangentImpulse = cached.tangentImpulse.Subtract(
                contact.normal.Scale(
                    cached.tangentImpulse.Dot(contact.normal),
                ),
            );
            const maximumFriction = contact.friction * contact.normalImpulse;
            const tangentLength = tangentImpulse.Length();
            contact.tangentImpulse =
                tangentLength > maximumFriction && tangentLength > 0
                    ? tangentImpulse.Scale(maximumFriction / tangentLength)
                    : tangentImpulse;
            ApplyContactImpulse(
                contact,
                contact.normal
                    .ScaleInto(contact.normalImpulse, IMPULSE_SCRATCH)
                    .AddInto(contact.tangentImpulse, IMPULSE_SCRATCH),
            );
        }
    }
}

function SolveContact(contact) {
    const normalVelocity = WriteRelativeVelocity(
        contact,
        RELATIVE_VELOCITY_SCRATCH,
    ).Dot(contact.normal);
    const normalDenominator = contact.normalDenominator;
    if (normalDenominator > 0) {
        const deltaNormalImpulse =
            (contact.restitutionVelocity - normalVelocity) /
            normalDenominator;
        const previousNormalImpulse = contact.normalImpulse;
        contact.normalImpulse = Math.max(
            previousNormalImpulse + deltaNormalImpulse,
            0,
        );
        const appliedNormalImpulse =
            contact.normalImpulse - previousNormalImpulse;
        if (appliedNormalImpulse !== 0) {
            ApplyContactImpulse(
                contact,
                contact.normal.ScaleInto(
                    appliedNormalImpulse,
                    IMPULSE_SCRATCH,
                ),
            );
        }
    }

    const updatedRelativeVelocity = WriteRelativeVelocity(
        contact,
        RELATIVE_VELOCITY_SCRATCH,
    );
    const updatedNormalVelocity = updatedRelativeVelocity.Dot(contact.normal);
    const tangent = contact.normal.ScaleInto(
        updatedNormalVelocity,
        TANGENT_SCRATCH,
    );
    updatedRelativeVelocity.SubtractInto(tangent, tangent);
    const tangentSpeed = tangent.Length();
    if (tangentSpeed <= 1e-8 || contact.normalImpulse === 0) {
        return;
    }

    tangent.ScaleInto(1 / tangentSpeed, tangent);
    const tangentDenominator = GetImpulseDenominator(contact, tangent);
    if (tangentDenominator <= 0) {
        return;
    }

    const deltaTangentImpulse =
        -updatedRelativeVelocity.Dot(tangent) / tangentDenominator;
    // Each contact owns its tangentImpulse, so it is updated in place.
    const previousTangentImpulse =
        PREVIOUS_TANGENT_IMPULSE_SCRATCH.CopyFrom(contact.tangentImpulse);
    previousTangentImpulse.AddInto(
        tangent.ScaleInto(deltaTangentImpulse, TANGENT_STEP_SCRATCH),
        contact.tangentImpulse,
    );
    const maximumFriction = contact.friction * contact.normalImpulse;
    const candidateLength = contact.tangentImpulse.Length();
    if (candidateLength > maximumFriction) {
        contact.tangentImpulse.ScaleInto(
            maximumFriction / candidateLength,
            contact.tangentImpulse,
        );
    }
    const appliedTangentImpulse = contact.tangentImpulse.SubtractInto(
        previousTangentImpulse,
        APPLIED_TANGENT_IMPULSE_SCRATCH,
    );
    if (appliedTangentImpulse.Length() > 0) {
        ApplyContactImpulse(contact, appliedTangentImpulse);
    }
}

function CorrectPenetrations(contacts) {
    if (contacts.length === 0) {
        return;
    }
    const startPositions = new Map();
    for (const contact of contacts) {
        startPositions.set(contact.left, contact.left.position.Clone());
        startPositions.set(contact.right, contact.right.position.Clone());
    }

    for (let iteration = 0; iteration < POSITION_ITERATIONS; iteration += 1) {
        for (const contact of contacts) {
            const inverseMassSum =
                contact.left.inverseMass + contact.right.inverseMass;
            if (inverseMassSum === 0) {
                continue;
            }
            contact.left.position.SubtractInto(
                startPositions.get(contact.left),
                LEFT_MOVEMENT_SCRATCH,
            );
            contact.right.position.SubtractInto(
                startPositions.get(contact.right),
                RIGHT_MOVEMENT_SCRATCH,
            );
            const relativeMovement = RIGHT_MOVEMENT_SCRATCH.SubtractInto(
                LEFT_MOVEMENT_SCRATCH,
                RIGHT_MOVEMENT_SCRATCH,
            ).Dot(contact.normal);
            const remainingPenetration =
                contact.penetration - relativeMovement - POSITION_SLOP;
            if (remainingPenetration <= 0) {
                continue;
            }

            const correction =
                (POSITION_CORRECTION * remainingPenetration) /
                (inverseMassSum * contact.manifoldPointCount);
            const displacement = contact.normal.ScaleInto(
                correction,
                DISPLACEMENT_SCRATCH,
            );
            displacement.ScaleInto(
                contact.left.inverseMass,
                SCALED_DISPLACEMENT_SCRATCH,
            );
            contact.left.position.SubtractInto(
                SCALED_DISPLACEMENT_SCRATCH,
                contact.left.position,
            );
            displacement.ScaleInto(
                contact.right.inverseMass,
                SCALED_DISPLACEMENT_SCRATCH,
            );
            contact.right.position.AddInto(
                SCALED_DISPLACEMENT_SCRATCH,
                contact.right.position,
            );
        }
    }
}

export function IntegrateDynamicBodies(
    bodies,
    gravity,
    deltaTime,
    metrics,
    queryAabb,
) {
    for (const body of bodies) {
        if (
            body.bodyType !== PhysicsBodyType.Dynamic ||
            body.sleeping
        ) {
            continue;
        }
        const acceleration = gravity.Add(
            body.force.Scale(body.inverseMass),
        );
        body.linearVelocity.AddInto(
            acceleration.Scale(deltaTime),
            body.linearVelocity,
        );
        body.force.Set(0, 0, 0);
        const displacement = body.linearVelocity.Scale(deltaTime);
        const hasSphereSweep = body.ccdEnabled && body.colliders.some(
            (collider) =>
                collider.shape === "sphere" && !collider.isTrigger,
        );
        const ccdStartTime = metrics && hasSphereSweep
            ? performance.now()
            : 0;
        const impact = hasSphereSweep
            ? FindEarliestStaticSphereImpact(
                body,
                bodies,
                displacement,
                metrics,
                queryAabb,
                true,
            )
            : null;
        if (metrics && hasSphereSweep) {
            metrics["physics.ccd.sweeps"] += 1;
            metrics["physics.ccd.ms"] += performance.now() - ccdStartTime;
            if (impact) {
                metrics["physics.ccd.hits"] += 1;
            }
        }
        if (impact) {
            const distance = displacement.Length();
            const impactFraction = Math.min(
                1,
                impact.fraction + 1e-4 / Math.max(distance, 1e-4),
            );
            body.position.AddInto(
                displacement.Scale(impactFraction),
                body.position,
            );
        } else {
            body.position.AddInto(displacement, body.position);
        }
        body.rotation.IntegrateInto(
            body.angularVelocity,
            deltaTime,
            body.rotation,
        );
        body.inverseInertiaWorld = body.inverseInertiaLocal.RotateInertiaTensor(
            body.rotation,
        );
    }
}

export function SolveContacts(contacts, previousCache, deltaTime) {
    PrepareContacts(contacts, previousCache, deltaTime);
    for (let iteration = 0; iteration < SOLVER_ITERATIONS; iteration += 1) {
        for (const contact of contacts) {
            SolveContact(contact);
        }
    }
    CorrectPenetrations(contacts);
}
