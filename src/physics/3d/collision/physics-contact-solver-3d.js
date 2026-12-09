import { Vector3 } from "../../../math/vector3.js";

import { GetBodyOrigin } from "../physics-body-state-3d.js";
import {
    CreatePhysicsShapeProxy,
    FindEarliestStaticSphereImpact,
} from "./physics-collision-3d.js";
import { ProfileScope } from "../../../diagnostics/profiling/profiler.js";
import { PhysicsBodyType } from "../physics-domain-3d.js";

const SOLVER_ITERATIONS = 8;
const POSITION_SLOP = 0.0001;
const POSITION_CORRECTION = 1;
const POSITION_ITERATIONS = 8;
const RESTITUTION_THRESHOLD = 1;
const WARM_START_DISTANCE = 0.02;
function GetVelocityAtPoint(body, point) {
    return body.linearVelocity.Add(
        body.angularVelocity.Cross(point.Subtract(body.position)),
    );
}

function GetEffectiveMass(body, lever, axis) {
    if (body.inverseMass === 0) {
        return 0;
    }
    const angularLever = lever.Cross(axis);
    const angularChange = body.inverseInertiaWorld.TransformVector(
        angularLever,
    );
    return angularChange.Cross(lever).Dot(axis);
}

function GetImpulseDenominator(contact, axis) {
    const leftLever = contact.point.Subtract(contact.left.position);
    const rightLever = contact.point.Subtract(contact.right.position);
    return (
        contact.left.inverseMass +
        contact.right.inverseMass +
        GetEffectiveMass(contact.left, leftLever, axis) +
        GetEffectiveMass(contact.right, rightLever, axis)
    );
}

function ApplyImpulseToBody(body, impulse, lever, direction) {
    if (body.inverseMass === 0) {
        return;
    }
    body.linearVelocity = body.linearVelocity.Add(
        impulse.Scale(body.inverseMass * direction),
    );
    const angularImpulse = body.inverseInertiaWorld.TransformVector(
        lever.Cross(impulse.Scale(direction)),
    );
    body.angularVelocity = body.angularVelocity.Add(angularImpulse);
}

function ApplyContactImpulse(contact, impulse) {
    ApplyImpulseToBody(
        contact.left,
        impulse,
        contact.point.Subtract(contact.left.position),
        -1,
    );
    ApplyImpulseToBody(
        contact.right,
        impulse,
        contact.point.Subtract(contact.right.position),
        1,
    );
}

function GetLocalAnchor(body, worldPoint) {
    const origin = GetBodyOrigin(body);
    return body.rotation.InverseRotate(worldPoint.Subtract(origin));
}

function PrepareContacts(contacts, previousCache, deltaTime) {
    const usedWarmStarts = new Map();
    for (const contact of contacts) {
        const relativeVelocity = GetVelocityAtPoint(
            contact.right,
            contact.point,
        ).Subtract(GetVelocityAtPoint(contact.left, contact.point));
        const initialNormalVelocity = relativeVelocity.Dot(contact.normal);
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
                contact.normal.Scale(contact.normalImpulse).Add(
                    contact.tangentImpulse,
                ),
            );
        }
    }
}

function SolveContact(contact) {
    const relativeVelocity = GetVelocityAtPoint(
        contact.right,
        contact.point,
    ).Subtract(GetVelocityAtPoint(contact.left, contact.point));
    const normalVelocity = relativeVelocity.Dot(contact.normal);
    const normalDenominator = GetImpulseDenominator(
        contact,
        contact.normal,
    );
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
                contact.normal.Scale(appliedNormalImpulse),
            );
        }
    }

    const updatedRelativeVelocity = GetVelocityAtPoint(
        contact.right,
        contact.point,
    ).Subtract(GetVelocityAtPoint(contact.left, contact.point));
    const updatedNormalVelocity = updatedRelativeVelocity.Dot(
        contact.normal,
    );
    const tangentVelocity = updatedRelativeVelocity.Subtract(
        contact.normal.Scale(updatedNormalVelocity),
    );
    const tangentSpeed = tangentVelocity.Length();
    if (tangentSpeed <= 1e-8 || contact.normalImpulse === 0) {
        return;
    }

    const tangent = tangentVelocity.Scale(1 / tangentSpeed);
    const tangentDenominator = GetImpulseDenominator(contact, tangent);
    if (tangentDenominator <= 0) {
        return;
    }

    const deltaTangentImpulse =
        -updatedRelativeVelocity.Dot(tangent) / tangentDenominator;
    const previousTangentImpulse = contact.tangentImpulse;
    const candidateTangentImpulse = previousTangentImpulse.Add(
        tangent.Scale(deltaTangentImpulse),
    );
    const maximumFriction = contact.friction * contact.normalImpulse;
    const candidateLength = candidateTangentImpulse.Length();
    contact.tangentImpulse =
        candidateLength > maximumFriction
            ? candidateTangentImpulse.Scale(maximumFriction / candidateLength)
            : candidateTangentImpulse;
    const appliedTangentImpulse = contact.tangentImpulse.Subtract(
        previousTangentImpulse,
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
            const leftMovement = contact.left.position.Subtract(
                startPositions.get(contact.left),
            );
            const rightMovement = contact.right.position.Subtract(
                startPositions.get(contact.right),
            );
            const relativeMovement = rightMovement.Subtract(leftMovement).Dot(
                contact.normal,
            );
            const remainingPenetration =
                contact.penetration - relativeMovement - POSITION_SLOP;
            if (remainingPenetration <= 0) {
                continue;
            }

            const correction =
                (POSITION_CORRECTION * remainingPenetration) /
                (inverseMassSum * contact.manifoldPointCount);
            const displacement = contact.normal.Scale(correction);
            contact.left.position = contact.left.position.Subtract(
                displacement.Scale(contact.left.inverseMass),
            );
            contact.right.position = contact.right.position.Add(
                displacement.Scale(contact.right.inverseMass),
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
        body.linearVelocity = body.linearVelocity.Add(
            acceleration.Scale(deltaTime),
        );
        body.force = new Vector3();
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
            body.position = body.position.Add(
                displacement.Scale(impactFraction),
            );
        } else {
            body.position = body.position.Add(displacement);
        }
        body.rotation = body.rotation.Integrate(
            body.angularVelocity,
            deltaTime,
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
