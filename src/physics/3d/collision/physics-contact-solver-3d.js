import {
    Add3,
    Cross3,
    Dot3,
    IntegrateQuaternion,
    InverseRotate3,
    Length3,
    MultiplyMatrix3Vector3,
    Rotate3,
    RotateInertiaTensor,
    Scale3,
    Subtract3,
} from "../physics-math-3d.js";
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
    return Add3(
        body.linearVelocity,
        Cross3(body.angularVelocity, Subtract3(point, body.position)),
    );
}

function GetEffectiveMass(body, lever, axis) {
    if (body.inverseMass === 0) {
        return 0;
    }
    const angularLever = Cross3(lever, axis);
    const angularChange = MultiplyMatrix3Vector3(
        body.inverseInertiaWorld,
        angularLever,
    );
    return Dot3(Cross3(angularChange, lever), axis);
}

function GetImpulseDenominator(contact, axis) {
    const leftLever = Subtract3(contact.point, contact.left.position);
    const rightLever = Subtract3(contact.point, contact.right.position);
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
    body.linearVelocity = Add3(
        body.linearVelocity,
        Scale3(impulse, body.inverseMass * direction),
    );
    const angularImpulse = MultiplyMatrix3Vector3(
        body.inverseInertiaWorld,
        Cross3(lever, Scale3(impulse, direction)),
    );
    body.angularVelocity = Add3(body.angularVelocity, angularImpulse);
}

function ApplyContactImpulse(contact, impulse) {
    ApplyImpulseToBody(
        contact.left,
        impulse,
        Subtract3(contact.point, contact.left.position),
        -1,
    );
    ApplyImpulseToBody(
        contact.right,
        impulse,
        Subtract3(contact.point, contact.right.position),
        1,
    );
}

function GetLocalAnchor(body, worldPoint) {
    const origin = GetBodyOrigin(body);
    return InverseRotate3(body.rotation, Subtract3(worldPoint, origin));
}

function PrepareContacts(contacts, previousCache, deltaTime) {
    const usedWarmStarts = new Map();
    for (const contact of contacts) {
        const relativeVelocity = Subtract3(
            GetVelocityAtPoint(contact.right, contact.point),
            GetVelocityAtPoint(contact.left, contact.point),
        );
        const initialNormalVelocity = Dot3(relativeVelocity, contact.normal);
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
            if (Dot3(cached.normal, contact.normal) < 0.9) {
                continue;
            }
            const leftDistance = Length3(
                Subtract3(cached.leftAnchor, contact.leftAnchor),
            );
            const rightDistance = Length3(
                Subtract3(cached.rightAnchor, contact.rightAnchor),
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
            const tangentImpulse = Subtract3(
                cached.tangentImpulse,
                Scale3(
                    contact.normal,
                    Dot3(cached.tangentImpulse, contact.normal),
                ),
            );
            const maximumFriction = contact.friction * contact.normalImpulse;
            const tangentLength = Length3(tangentImpulse);
            contact.tangentImpulse =
                tangentLength > maximumFriction && tangentLength > 0
                    ? Scale3(tangentImpulse, maximumFriction / tangentLength)
                    : tangentImpulse;
            ApplyContactImpulse(
                contact,
                Add3(
                    Scale3(contact.normal, contact.normalImpulse),
                    contact.tangentImpulse,
                ),
            );
        }
    }
}

function SolveContact(contact) {
    const relativeVelocity = Subtract3(
        GetVelocityAtPoint(contact.right, contact.point),
        GetVelocityAtPoint(contact.left, contact.point),
    );
    const normalVelocity = Dot3(relativeVelocity, contact.normal);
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
                Scale3(contact.normal, appliedNormalImpulse),
            );
        }
    }

    const updatedRelativeVelocity = Subtract3(
        GetVelocityAtPoint(contact.right, contact.point),
        GetVelocityAtPoint(contact.left, contact.point),
    );
    const updatedNormalVelocity = Dot3(
        updatedRelativeVelocity,
        contact.normal,
    );
    const tangentVelocity = Subtract3(
        updatedRelativeVelocity,
        Scale3(contact.normal, updatedNormalVelocity),
    );
    const tangentSpeed = Length3(tangentVelocity);
    if (tangentSpeed <= 1e-8 || contact.normalImpulse === 0) {
        return;
    }

    const tangent = Scale3(tangentVelocity, 1 / tangentSpeed);
    const tangentDenominator = GetImpulseDenominator(contact, tangent);
    if (tangentDenominator <= 0) {
        return;
    }

    const deltaTangentImpulse =
        -Dot3(updatedRelativeVelocity, tangent) / tangentDenominator;
    const previousTangentImpulse = contact.tangentImpulse;
    const candidateTangentImpulse = Add3(
        previousTangentImpulse,
        Scale3(tangent, deltaTangentImpulse),
    );
    const maximumFriction = contact.friction * contact.normalImpulse;
    const candidateLength = Length3(candidateTangentImpulse);
    contact.tangentImpulse =
        candidateLength > maximumFriction
            ? Scale3(candidateTangentImpulse, maximumFriction / candidateLength)
            : candidateTangentImpulse;
    const appliedTangentImpulse = Subtract3(
        contact.tangentImpulse,
        previousTangentImpulse,
    );
    if (Length3(appliedTangentImpulse) > 0) {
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
            const leftMovement = Subtract3(
                contact.left.position,
                startPositions.get(contact.left),
            );
            const rightMovement = Subtract3(
                contact.right.position,
                startPositions.get(contact.right),
            );
            const relativeMovement = Dot3(
                Subtract3(rightMovement, leftMovement),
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
            const displacement = Scale3(contact.normal, correction);
            contact.left.position = Subtract3(
                contact.left.position,
                Scale3(displacement, contact.left.inverseMass),
            );
            contact.right.position = Add3(
                contact.right.position,
                Scale3(displacement, contact.right.inverseMass),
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
        const acceleration = Add3(
            gravity,
            Scale3(body.force, body.inverseMass),
        );
        body.linearVelocity = Add3(
            body.linearVelocity,
            Scale3(acceleration, deltaTime),
        );
        body.force = [0, 0, 0];
        const displacement = Scale3(body.linearVelocity, deltaTime);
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
            const distance = Length3(displacement);
            const impactFraction = Math.min(
                1,
                impact.fraction + 1e-4 / Math.max(distance, 1e-4),
            );
            body.position = Add3(
                body.position,
                Scale3(displacement, impactFraction),
            );
            const inwardSpeed = Dot3(body.linearVelocity, impact.normal);
            if (inwardSpeed > 0) {
                body.linearVelocity = Subtract3(
                    body.linearVelocity,
                    Scale3(impact.normal, inwardSpeed),
                );
            }
        } else {
            body.position = Add3(body.position, displacement);
        }
        body.rotation = IntegrateQuaternion(
            body.rotation,
            body.angularVelocity,
            deltaTime,
        );
        body.inverseInertiaWorld = RotateInertiaTensor(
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
        (Length3(body.linearVelocity) > 1e-8 ||
            Length3(body.angularVelocity) > 1e-8)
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
            Length3(body.linearVelocity) > SLEEP_LINEAR_SPEED ||
            Length3(body.angularVelocity) > SLEEP_ANGULAR_SPEED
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
