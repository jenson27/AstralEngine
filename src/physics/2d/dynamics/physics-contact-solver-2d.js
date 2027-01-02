// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import { MaxManifoldPoints2D, Pi2D } from "../physics-constants-2d.js";

function CreateContactConstraint2D() {
    return {
        bodyA: null,
        bodyB: null,
        normal: { x: 0, y: 0 },
        friction: 0,
        restitution: 0,
        softness: { biasRate: 0, massScale: 0, impulseScale: 0 },
        pointCount: 0,
        inverseMassA: 0,
        inverseInertiaA: 0,
        inverseMassB: 0,
        inverseInertiaB: 0,
        points: Array.from({ length: MaxManifoldPoints2D }, () => ({
            manifoldPoint: null,
            anchorA: { x: 0, y: 0 },
            anchorB: { x: 0, y: 0 },
            baseSeparation: 0,
            normalMass: 0,
            tangentMass: 0,
            normalImpulse: 0,
            tangentImpulse: 0,
            totalNormalImpulse: 0,
            restitutionImpulse: 0,
            relativeVelocity: 0,
        })),
    };
}

export function CreateContactConstraintPool2D(count = 0) {
    const pool = [];
    EnsureContactConstraintPool2D(pool, count);
    return pool;
}

export function EnsureContactConstraintPool2D(pool, count) {
    while (pool.length < count) {
        pool.push(CreateContactConstraint2D());
    }
}

export function MakeSoftness2D(hertz, dampingRatio, h, out) {
    if (hertz === 0) {
        out.biasRate = 0;
        out.massScale = 0;
        out.impulseScale = 0;
        return out;
    }

    const omega = 2 * Pi2D * hertz;
    const a1 = 2 * dampingRatio + h * omega;
    const a2 = h * omega * a1;
    const impulseScale = 1 / (1 + a2);

    out.biasRate = omega / a1;
    out.massScale = a2 * impulseScale;
    out.impulseScale = impulseScale;
    return out;
}

function PrepareContactConstraintPoints2D(constraint, manifold, warmStartScale) {
    for (let pointIndex = 0; pointIndex < constraint.pointCount; pointIndex += 1) {
        const manifoldPoint = manifold.points[pointIndex];
        const point = constraint.points[pointIndex];
        point.manifoldPoint = manifoldPoint;
        point.anchorA.x = manifoldPoint.anchorA.x;
        point.anchorA.y = manifoldPoint.anchorA.y;
        point.anchorB.x = manifoldPoint.anchorB.x;
        point.anchorB.y = manifoldPoint.anchorB.y;
        point.baseSeparation = manifoldPoint.separation -
            (point.anchorB.x - point.anchorA.x) * constraint.normal.x -
            (point.anchorB.y - point.anchorA.y) * constraint.normal.y;

        const normalA = point.anchorA.x * constraint.normal.y -
            point.anchorA.y * constraint.normal.x;
        const normalB = point.anchorB.x * constraint.normal.y -
            point.anchorB.y * constraint.normal.x;
        const normalK = constraint.inverseMassA + constraint.inverseMassB +
            constraint.inverseInertiaA * normalA * normalA +
            constraint.inverseInertiaB * normalB * normalB;
        point.normalMass = normalK > 0 ? 1 / normalK : 0;

        const tangentA = -point.anchorA.x * constraint.normal.x -
            point.anchorA.y * constraint.normal.y;
        const tangentB = -point.anchorB.x * constraint.normal.x -
            point.anchorB.y * constraint.normal.y;
        const tangentK = constraint.inverseMassA + constraint.inverseMassB +
            constraint.inverseInertiaA * tangentA * tangentA +
            constraint.inverseInertiaB * tangentB * tangentB;
        point.tangentMass = tangentK > 0 ? 1 / tangentK : 0;

        point.normalImpulse = warmStartScale * manifoldPoint.normalImpulse;
        point.tangentImpulse = warmStartScale * manifoldPoint.tangentImpulse;
        point.totalNormalImpulse = 0;
        point.restitutionImpulse = 0;
        point.relativeVelocity = GetRelativeNormalVelocity(constraint, point);
        manifoldPoint.normalVelocity = point.relativeVelocity;
    }
}

function PrepareContactConstraint2D(
    contact,
    stamps,
    stepNumber,
    pool,
    constraintCount,
    warmStartScale,
    contactSoftness,
    staticSoftness,
    preparation,
) {
    if (!contact.touching || contact.isTrigger || contact.manifold.pointCount === 0) {
        return false;
    }

    const bodyA = GetAwakeBody(contact.bodyA, stamps, stepNumber);
    const bodyB = GetAwakeBody(contact.bodyB, stamps, stepNumber);
    if (bodyA?.bodyType !== "dynamic" && bodyB?.bodyType !== "dynamic") {
        return false;
    }

    const manifold = contact.manifold;
    const constraint = pool[constraintCount];
    constraint.bodyA = bodyA;
    constraint.bodyB = bodyB;
    constraint.normal.x = manifold.normal.x;
    constraint.normal.y = manifold.normal.y;
    constraint.friction = contact.friction;
    constraint.restitution = contact.restitution;
    if (constraint.restitution > 0) {
        preparation.anyRestitution = true;
    }
    constraint.softness = bodyA === null || bodyB === null ? staticSoftness : contactSoftness;
    constraint.pointCount = manifold.pointCount;
    constraint.inverseMassA = bodyA === null ? 0 : bodyA.inverseMass;
    constraint.inverseInertiaA = bodyA === null ? 0 : bodyA.inverseInertia;
    constraint.inverseMassB = bodyB === null ? 0 : bodyB.inverseMass;
    constraint.inverseInertiaB = bodyB === null ? 0 : bodyB.inverseInertia;

    PrepareContactConstraintPoints2D(constraint, manifold, warmStartScale);
    return true;
}

export function PrepareContactConstraints2D(
    contacts,
    stamps,
    stepNumber,
    pool,
    contactSoftness,
    staticSoftness,
    enableWarmStarting,
    preparation,
) {
    EnsureContactConstraintPool2D(pool, contacts.length);
    const warmStartScale = enableWarmStarting ? 1 : 0;
    let constraintCount = 0;
    preparation.anyRestitution = false;

    for (let contactIndex = 0; contactIndex < contacts.length; contactIndex += 1) {
        const prepared = PrepareContactConstraint2D(
            contacts[contactIndex],
            stamps,
            stepNumber,
            pool,
            constraintCount,
            warmStartScale,
            contactSoftness,
            staticSoftness,
            preparation,
        );
        if (prepared) {
            constraintCount += 1;
        }
    }

    return constraintCount;
}

function GetAwakeBody(body, stamps, stepNumber) {
    if (
        body === null ||
        body === undefined ||
        body.isAwake === false ||
        body.bodyType === "static" ||
        stamps.get(body) !== stepNumber
    ) {
        return null;
    }
    return body;
}

export function WarmStartContactConstraints2D(pool, constraintCount) {
    for (let constraintIndex = 0; constraintIndex < constraintCount; constraintIndex += 1) {
        const constraint = pool[constraintIndex];

        for (let pointIndex = 0; pointIndex < constraint.pointCount; pointIndex += 1) {
            const point = constraint.points[pointIndex];
            point.totalNormalImpulse += point.normalImpulse;
            ApplyPointImpulse(
                constraint,
                point,
                point.normalImpulse,
                point.tangentImpulse,
            );
        }
    }
}

export function PushContactConstraints2D(pool, constraintCount, inverseH, contactSpeed) {
    for (let constraintIndex = 0; constraintIndex < constraintCount; constraintIndex += 1) {
        const constraint = pool[constraintIndex];
        const softness = constraint.softness;

        for (let pointIndex = 0; pointIndex < constraint.pointCount; pointIndex += 1) {
            const point = constraint.points[pointIndex];
            const separation = GetCurrentSeparation(constraint, point);
            let velocityBias;
            let massScale;
            let impulseScale;

            if (separation > 0) {
                velocityBias = separation * inverseH;
                massScale = 1;
                impulseScale = 0;
            } else {
                velocityBias = Math.max(
                    softness.massScale * softness.biasRate * separation,
                    -contactSpeed,
                );
                massScale = softness.massScale;
                impulseScale = softness.impulseScale;
            }

            const relativeVelocity = GetRelativeNormalVelocity(constraint, point);
            const impulse = Math.max(
                -point.normalMass * (massScale * relativeVelocity + velocityBias) -
                    impulseScale * point.normalImpulse,
                -point.normalImpulse,
            );
            point.normalImpulse += impulse;
            point.totalNormalImpulse += impulse;
            ApplyPointImpulse(constraint, point, impulse, 0);
        }
    }
}

export function SolveContactConstraints2D(
    pool,
    constraintCount,
    inverseH,
) {
    for (let constraintIndex = 0; constraintIndex < constraintCount; constraintIndex += 1) {
        const constraint = pool[constraintIndex];

        for (let pointIndex = 0; pointIndex < constraint.pointCount; pointIndex += 1) {
            const point = constraint.points[pointIndex];
            const separation = GetCurrentSeparation(constraint, point);
            const velocityBias = separation > 0 ? separation * inverseH : 0;
            const relativeVelocity = GetRelativeNormalVelocity(constraint, point);
            const impulse = Math.max(
                -point.normalMass * (relativeVelocity + velocityBias),
                -point.normalImpulse,
            );
            point.normalImpulse += impulse;
            point.totalNormalImpulse += impulse;
            ApplyPointImpulse(constraint, point, impulse, 0);
        }

        for (let pointIndex = 0; pointIndex < constraint.pointCount; pointIndex += 1) {
            const point = constraint.points[pointIndex];
            const relativeVelocity = GetRelativeTangentVelocity(constraint, point);
            const maximumFriction = constraint.friction * point.normalImpulse;
            const impulse = Math.min(
                maximumFriction - point.tangentImpulse,
                Math.max(
                    -maximumFriction - point.tangentImpulse,
                    -point.tangentMass * relativeVelocity,
                ),
            );
            point.tangentImpulse += impulse;
            ApplyPointImpulse(constraint, point, 0, impulse);
        }
    }
}

export function ApplyContactRestitution2D(
    pool,
    constraintCount,
    inverseH,
    restitutionThreshold,
    enableRestitutionPropagation,
) {
    for (let constraintIndex = 0; constraintIndex < constraintCount; constraintIndex += 1) {
        const constraint = pool[constraintIndex];
        if (!enableRestitutionPropagation && constraint.restitution === 0) {
            continue;
        }

        for (let pointIndex = 0; pointIndex < constraint.pointCount; pointIndex += 1) {
            const point = constraint.points[pointIndex];
            const compressionImpulse = point.totalNormalImpulse - point.restitutionImpulse;
            const armed = constraint.restitution > 0 &&
                point.relativeVelocity < -restitutionThreshold &&
                compressionImpulse > 0;
            const separation = GetCurrentSeparation(constraint, point);
            const velocityBias = armed
                ? constraint.restitution * point.relativeVelocity
                : separation > 0 ? separation * inverseH : 0;
            const relativeVelocity = GetRelativeNormalVelocity(constraint, point);
            let impulse = -point.normalMass * (relativeVelocity + velocityBias);
            impulse = Math.max(point.normalImpulse + impulse, 0) - point.normalImpulse;

            const approachImpulse = Math.min(
                Math.max(-point.normalMass * relativeVelocity, 0),
                Math.max(impulse, 0),
            );
            if (armed) {
                const allowance = constraint.restitution *
                    (compressionImpulse + approachImpulse) -
                    point.restitutionImpulse;
                impulse = Math.min(
                    impulse,
                    approachImpulse + Math.max(allowance, 0),
                );
            }

            point.normalImpulse += impulse;
            point.restitutionImpulse += impulse - approachImpulse;
            point.totalNormalImpulse += impulse;
            ApplyPointImpulse(constraint, point, impulse, 0);
        }
    }
}

export function StoreContactImpulses2D(pool, constraintCount) {
    for (let constraintIndex = 0; constraintIndex < constraintCount; constraintIndex += 1) {
        const constraint = pool[constraintIndex];

        for (let pointIndex = 0; pointIndex < constraint.pointCount; pointIndex += 1) {
            const point = constraint.points[pointIndex];
            point.manifoldPoint.normalImpulse = point.normalImpulse;
            point.manifoldPoint.tangentImpulse = point.tangentImpulse;
            point.manifoldPoint.totalNormalImpulse = point.totalNormalImpulse;
        }
    }
}

function GetRelativeNormalVelocity(constraint, point) {
    const bodyA = constraint.bodyA;
    const bodyB = constraint.bodyB;
    const normal = constraint.normal;
    const velocityAX = bodyA === null ? 0 : bodyA.linearVelocity.x;
    const velocityAY = bodyA === null ? 0 : bodyA.linearVelocity.y;
    const velocityBX = bodyB === null ? 0 : bodyB.linearVelocity.x;
    const velocityBY = bodyB === null ? 0 : bodyB.linearVelocity.y;
    const angularVelocityA = bodyA === null ? 0 : bodyA.angularVelocity;
    const angularVelocityB = bodyB === null ? 0 : bodyB.angularVelocity;
    const normalA = point.anchorA.x * normal.y - point.anchorA.y * normal.x;
    const normalB = point.anchorB.x * normal.y - point.anchorB.y * normal.x;

    return (velocityBX - velocityAX) * normal.x +
        (velocityBY - velocityAY) * normal.y +
        angularVelocityB * normalB -
        angularVelocityA * normalA;
}

function GetRelativeTangentVelocity(constraint, point) {
    const bodyA = constraint.bodyA;
    const bodyB = constraint.bodyB;
    const normal = constraint.normal;
    const velocityAX = bodyA === null ? 0 : bodyA.linearVelocity.x;
    const velocityAY = bodyA === null ? 0 : bodyA.linearVelocity.y;
    const velocityBX = bodyB === null ? 0 : bodyB.linearVelocity.x;
    const velocityBY = bodyB === null ? 0 : bodyB.linearVelocity.y;
    const angularVelocityA = bodyA === null ? 0 : bodyA.angularVelocity;
    const angularVelocityB = bodyB === null ? 0 : bodyB.angularVelocity;
    const tangentA = -point.anchorA.x * normal.x - point.anchorA.y * normal.y;
    const tangentB = -point.anchorB.x * normal.x - point.anchorB.y * normal.y;

    return (velocityBX - velocityAX) * normal.y -
        (velocityBY - velocityAY) * normal.x +
        angularVelocityB * tangentB -
        angularVelocityA * tangentA;
}

function GetCurrentSeparation(constraint, point) {
    const bodyA = constraint.bodyA;
    const bodyB = constraint.bodyB;
    const deltaRotationA = bodyA === null ? null : bodyA.deltaRotation;
    const deltaRotationB = bodyB === null ? null : bodyB.deltaRotation;
    const rotatedAX = deltaRotationA === null
        ? point.anchorA.x
        : deltaRotationA.c * point.anchorA.x - deltaRotationA.s * point.anchorA.y;
    const rotatedAY = deltaRotationA === null
        ? point.anchorA.y
        : deltaRotationA.s * point.anchorA.x + deltaRotationA.c * point.anchorA.y;
    const rotatedBX = deltaRotationB === null
        ? point.anchorB.x
        : deltaRotationB.c * point.anchorB.x - deltaRotationB.s * point.anchorB.y;
    const rotatedBY = deltaRotationB === null
        ? point.anchorB.y
        : deltaRotationB.s * point.anchorB.x + deltaRotationB.c * point.anchorB.y;
    const deltaPositionAX = bodyA === null ? 0 : bodyA.deltaPosition.x;
    const deltaPositionAY = bodyA === null ? 0 : bodyA.deltaPosition.y;
    const deltaPositionBX = bodyB === null ? 0 : bodyB.deltaPosition.x;
    const deltaPositionBY = bodyB === null ? 0 : bodyB.deltaPosition.y;

    return point.baseSeparation +
        (deltaPositionBX - deltaPositionAX + rotatedBX - rotatedAX) * constraint.normal.x +
        (deltaPositionBY - deltaPositionAY + rotatedBY - rotatedAY) * constraint.normal.y;
}

function ApplyPointImpulse(constraint, point, normalImpulse, tangentImpulse) {
    const normal = constraint.normal;
    const impulseX = normalImpulse * normal.x + tangentImpulse * normal.y;
    const impulseY = normalImpulse * normal.y - tangentImpulse * normal.x;
    const angularImpulseA = point.anchorA.x * impulseY - point.anchorA.y * impulseX;
    const angularImpulseB = point.anchorB.x * impulseY - point.anchorB.y * impulseX;
    const bodyA = constraint.bodyA;
    const bodyB = constraint.bodyB;

    if (bodyA !== null && bodyA.bodyType === "dynamic") {
        bodyA.linearVelocity.x -= constraint.inverseMassA * impulseX;
        bodyA.linearVelocity.y -= constraint.inverseMassA * impulseY;
        bodyA.angularVelocity -= constraint.inverseInertiaA * angularImpulseA;
    }
    if (bodyB !== null && bodyB.bodyType === "dynamic") {
        bodyB.linearVelocity.x += constraint.inverseMassB * impulseX;
        bodyB.linearVelocity.y += constraint.inverseMassB * impulseY;
        bodyB.angularVelocity += constraint.inverseInertiaB * angularImpulseB;
    }
}
