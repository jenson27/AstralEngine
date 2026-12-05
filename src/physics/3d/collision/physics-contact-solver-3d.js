import { Matrix3 } from "../../../math/matrix3.js";
import { Quaternion } from "../../../math/quaternion.js";
import { Vector3 } from "../../../math/vector3.js";

import {
    GetBodyOrigin,
    UpdateInverseMassAndInertia,
    WakeBody,
} from "../physics-body-state-3d.js";
import {
    CreatePhysicsShapeProxy,
    FindEarliestStaticSphereImpact,
} from "./physics-collision-3d.js";
import { ProfileScope } from "../../../diagnostics/profiling/profiler.js";
import { PhysicsBodyType } from "../../../components/physics-body-3d.js";

const SOLVER_ITERATIONS = 8;
const POSITION_SLOP = 0.0001;
const POSITION_CORRECTION = 1;
const POSITION_ITERATIONS = 8;
const RESTITUTION_THRESHOLD = 1;
const WARM_START_DISTANCE = 0.02;
const SLEEP_LINEAR_SPEED = 0.05;
const SLEEP_ANGULAR_SPEED = 0.05;
const SLEEP_DELAY = 0.5;

function GetVelocityAtPoint(body, point) {
    return Vector3.Add(
        body.linearVelocity,
        Vector3.Cross(body.angularVelocity, Vector3.Subtract(point, body.position)),
    );
}

function GetEffectiveMass(body, lever, axis) {
    if (body.inverseMass === 0) {
        return 0;
    }
    const angularLever = Vector3.Cross(lever, axis);
    const angularChange = Matrix3.TransformVector(
        body.inverseInertiaWorld,
        angularLever,
    );
    return Vector3.Dot(Vector3.Cross(angularChange, lever), axis);
}

function GetImpulseDenominator(contact, axis) {
    const leftLever = Vector3.Subtract(contact.point, contact.left.position);
    const rightLever = Vector3.Subtract(contact.point, contact.right.position);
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
    body.linearVelocity = Vector3.Add(
        body.linearVelocity,
        Vector3.Scale(impulse, body.inverseMass * direction),
    );
    const angularImpulse = Matrix3.TransformVector(
        body.inverseInertiaWorld,
        Vector3.Cross(lever, Vector3.Scale(impulse, direction)),
    );
    body.angularVelocity = Vector3.Add(body.angularVelocity, angularImpulse);
}

function ApplyContactImpulse(contact, impulse) {
    ApplyImpulseToBody(
        contact.left,
        impulse,
        Vector3.Subtract(contact.point, contact.left.position),
        -1,
    );
    ApplyImpulseToBody(
        contact.right,
        impulse,
        Vector3.Subtract(contact.point, contact.right.position),
        1,
    );
}

function GetLocalAnchor(body, worldPoint) {
    const origin = GetBodyOrigin(body);
    return Quaternion.InverseRotate(body.rotation, Vector3.Subtract(worldPoint, origin));
}

function PrepareContacts(contacts, previousCache, deltaTime) {
    const usedWarmStarts = new Map();
    for (const contact of contacts) {
        const relativeVelocity = Vector3.Subtract(
            GetVelocityAtPoint(contact.right, contact.point),
            GetVelocityAtPoint(contact.left, contact.point),
        );
        const initialNormalVelocity = Vector3.Dot(relativeVelocity, contact.normal);
        contact.restitutionVelocity =
            initialNormalVelocity < -RESTITUTION_THRESHOLD
                ? -contact.restitution * initialNormalVelocity
                : 0;
        contact.leftAnchor = GetLocalAnchor(contact.left, contact.point);
        contact.rightAnchor = GetLocalAnchor(contact.right, contact.point);
        contact.normalImpulse = 0;
        contact.tangentImpulse = [0, 0, 0];

        const cachedContacts = previousCache.get(contact.key) ?? [];
        const used = usedWarmStarts.get(contact.key) ?? new Set();
        let closest = -1;
        let closestDistance = WARM_START_DISTANCE ** 2;
        for (let index = 0; index < cachedContacts.length; index += 1) {
            if (used.has(index)) {
                continue;
            }
            const cached = cachedContacts[index];
            if (Vector3.Dot(cached.normal, contact.normal) < 0.9) {
                continue;
            }
            const leftDistance = Vector3.Length(
                Vector3.Subtract(cached.leftAnchor, contact.leftAnchor),
            );
            const rightDistance = Vector3.Length(
                Vector3.Subtract(cached.rightAnchor, contact.rightAnchor),
            );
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
            const tangentImpulse = Vector3.Subtract(
                cached.tangentImpulse,
                Vector3.Scale(
                    contact.normal,
                    Vector3.Dot(cached.tangentImpulse, contact.normal),
                ),
            );
            const maximumFriction = contact.friction * contact.normalImpulse;
            const tangentLength = Vector3.Length(tangentImpulse);
            contact.tangentImpulse =
                tangentLength > maximumFriction && tangentLength > 0
                    ? Vector3.Scale(tangentImpulse, maximumFriction / tangentLength)
                    : tangentImpulse;
            ApplyContactImpulse(
                contact,
                Vector3.Add(
                    Vector3.Scale(contact.normal, contact.normalImpulse),
                    contact.tangentImpulse,
                ),
            );
        }
    }
}

function SolveContact(contact) {
    const relativeVelocity = Vector3.Subtract(
        GetVelocityAtPoint(contact.right, contact.point),
        GetVelocityAtPoint(contact.left, contact.point),
    );
    const normalVelocity = Vector3.Dot(relativeVelocity, contact.normal);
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
                Vector3.Scale(contact.normal, appliedNormalImpulse),
            );
        }
    }

    const updatedRelativeVelocity = Vector3.Subtract(
        GetVelocityAtPoint(contact.right, contact.point),
        GetVelocityAtPoint(contact.left, contact.point),
    );
    const updatedNormalVelocity = Vector3.Dot(
        updatedRelativeVelocity,
        contact.normal,
    );
    const tangentVelocity = Vector3.Subtract(
        updatedRelativeVelocity,
        Vector3.Scale(contact.normal, updatedNormalVelocity),
    );
    const tangentSpeed = Vector3.Length(tangentVelocity);
    if (tangentSpeed <= 1e-8 || contact.normalImpulse === 0) {
        return;
    }

    const tangent = Vector3.Scale(tangentVelocity, 1 / tangentSpeed);
    const tangentDenominator = GetImpulseDenominator(contact, tangent);
    if (tangentDenominator <= 0) {
        return;
    }

    const deltaTangentImpulse =
        -Vector3.Dot(updatedRelativeVelocity, tangent) / tangentDenominator;
    const previousTangentImpulse = contact.tangentImpulse;
    const candidateTangentImpulse = Vector3.Add(
        previousTangentImpulse,
        Vector3.Scale(tangent, deltaTangentImpulse),
    );
    const maximumFriction = contact.friction * contact.normalImpulse;
    const candidateLength = Vector3.Length(candidateTangentImpulse);
    contact.tangentImpulse =
        candidateLength > maximumFriction
            ? Vector3.Scale(candidateTangentImpulse, maximumFriction / candidateLength)
            : candidateTangentImpulse;
    const appliedTangentImpulse = Vector3.Subtract(
        contact.tangentImpulse,
        previousTangentImpulse,
    );
    if (Vector3.Length(appliedTangentImpulse) > 0) {
        ApplyContactImpulse(contact, appliedTangentImpulse);
    }
}

function CorrectPenetrations(contacts) {
    if (contacts.length === 0) {
        return;
    }
    const startPositions = new Map();
    for (const contact of contacts) {
        startPositions.set(contact.left, [...contact.left.position]);
        startPositions.set(contact.right, [...contact.right.position]);
    }

    for (let iteration = 0; iteration < POSITION_ITERATIONS; iteration += 1) {
        for (const contact of contacts) {
            const inverseMassSum =
                contact.left.inverseMass + contact.right.inverseMass;
            if (inverseMassSum === 0) {
                continue;
            }
            const leftMovement = Vector3.Subtract(
                contact.left.position,
                startPositions.get(contact.left),
            );
            const rightMovement = Vector3.Subtract(
                contact.right.position,
                startPositions.get(contact.right),
            );
            const relativeMovement = Vector3.Dot(
                Vector3.Subtract(rightMovement, leftMovement),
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
            const displacement = Vector3.Scale(contact.normal, correction);
            contact.left.position = Vector3.Subtract(
                contact.left.position,
                Vector3.Scale(displacement, contact.left.inverseMass),
            );
            contact.right.position = Vector3.Add(
                contact.right.position,
                Vector3.Scale(displacement, contact.right.inverseMass),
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
        const acceleration = Vector3.Add(
            gravity,
            Vector3.Scale(body.force, body.inverseMass),
        );
        body.linearVelocity = Vector3.Add(
            body.linearVelocity,
            Vector3.Scale(acceleration, deltaTime),
        );
        body.force = [0, 0, 0];
        const displacement = Vector3.Scale(body.linearVelocity, deltaTime);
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
            const distance = Vector3.Length(displacement);
            const impactFraction = Math.min(
                1,
                impact.fraction + 1e-4 / Math.max(distance, 1e-4),
            );
            body.position = Vector3.Add(
                body.position,
                Vector3.Scale(displacement, impactFraction),
            );
            const inwardSpeed = Vector3.Dot(body.linearVelocity, impact.normal);
            if (inwardSpeed > 0) {
                body.linearVelocity = Vector3.Subtract(
                    body.linearVelocity,
                    Vector3.Scale(impact.normal, inwardSpeed),
                );
            }
        } else {
            body.position = Vector3.Add(body.position, displacement);
        }
        body.rotation = Quaternion.Integrate(
            body.rotation,
            body.angularVelocity,
            deltaTime,
        );
        body.inverseInertiaWorld = Matrix3.RotateInertiaTensor(
            body.inverseInertiaLocal,
            body.rotation,
        );
    }
}

function IsContactWakeSource(body) {
    if (
        body.bodyType === PhysicsBodyType.Dynamic &&
        !body.sleeping
    ) {
        return true;
    }
    return (
        body.bodyType === PhysicsBodyType.Kinematic &&
        (Vector3.Length(body.linearVelocity) > 1e-8 ||
            Vector3.Length(body.angularVelocity) > 1e-8)
    );
}

export function WakeBodiesInActiveContacts(contacts) {
    for (const contact of contacts) {
        if (contact.isTrigger) {
            continue;
        }
        if (contact.left.sleeping && IsContactWakeSource(contact.right)) {
            WakeBody(contact.left);
        }
        if (contact.right.sleeping && IsContactWakeSource(contact.left)) {
            WakeBody(contact.right);
        }
    }
}

export function UpdateSleepingBodies(bodies, deltaTime) {
    for (const body of bodies) {
        if (body.bodyType !== PhysicsBodyType.Dynamic || !body.allowSleep) {
            body.sleepTimer = 0;
            continue;
        }
        if (
            Vector3.Length(body.linearVelocity) > SLEEP_LINEAR_SPEED ||
            Vector3.Length(body.angularVelocity) > SLEEP_ANGULAR_SPEED
        ) {
            body.sleepTimer = 0;
            continue;
        }

        body.sleepTimer += deltaTime;
        if (body.sleepTimer < SLEEP_DELAY || body.sleeping) {
            continue;
        }
        body.sleeping = true;
        body.sleepTimer = 0;
        body.linearVelocity = [0, 0, 0];
        body.angularVelocity = [0, 0, 0];
        UpdateInverseMassAndInertia(body);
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
