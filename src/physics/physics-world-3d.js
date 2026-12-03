import { ValidateColliderShape3D } from "../components/collider-set-3d.js";
import { PhysicsBodyType } from "../components/physics-body-3d.js";
import {
    Add3,
    Cross3,
    Dot3,
    EulerFromQuaternion,
    InverseRotate3,
    InvertMatrix3,
    Length3,
    MultiplyMatrix3Vector3,
    Normalize3,
    QuaternionFromEuler,
    Rotate3,
    RotateInertiaTensor,
    Scale3,
    Subtract3,
    IntegrateQuaternion,
} from "./physics-math-3d.js";
import { FindContacts } from "./physics-collision-3d.js";

const SOLVER_ITERATIONS = 8;
const POSITION_SLOP = 0.0001;
const POSITION_CORRECTION = 1;
const POSITION_ITERATIONS = 8;
const RESTITUTION_THRESHOLD = 1;
const WARM_START_DISTANCE = 0.02;

function ReadVector3(value, name) {
    if (
        !Array.isArray(value) ||
        value.length !== 3 ||
        !value.every(Number.isFinite)
    ) {
        throw new TypeError(name + " must contain three finite numbers.");
    }
    return [...value];
}

function NormalizeCollider(collider, index) {
    ValidateColliderShape3D(collider, index);
    return {
        shape: collider.shape,
        offset: [...(collider.offset ?? [0, 0, 0])],
        rotation: [...(collider.rotation ?? [0, 0, 0])],
        friction: collider.friction ?? 0.5,
        restitution: collider.restitution ?? 0,
        ...(collider.shape === "sphere"
            ? { radius: collider.radius }
            : { halfExtents: [...collider.halfExtents] }),
    };
}

function CreateBodyDescriptor(body) {
    if (!body || typeof body !== "object") {
        throw new TypeError("Physics bodies must be objects.");
    }
    if (
        typeof body.entityId !== "string" ||
        body.entityId.trim() === ""
    ) {
        throw new TypeError("Physics bodies must have a non-empty entity ID.");
    }
    if (!Object.values(PhysicsBodyType).includes(body.bodyType)) {
        throw new TypeError("Physics body type must be static or dynamic.");
    }
    if (!Number.isFinite(body.mass) || body.mass <= 0) {
        throw new RangeError("Physics body mass must be greater than zero.");
    }
    if (!Array.isArray(body.colliders) || body.colliders.length === 0) {
        throw new TypeError("Physics bodies must have at least one collider.");
    }

    return {
        entityId: body.entityId,
        bodyType: body.bodyType,
        mass: body.mass,
        position: ReadVector3(body.position, "Physics body position"),
        rotation: QuaternionFromEuler(
            ReadVector3(body.rotation ?? [0, 0, 0], "Physics body rotation"),
        ),
        linearVelocity: ReadVector3(
            body.linearVelocity ?? [0, 0, 0],
            "Physics body linear velocity",
        ),
        angularVelocity: ReadVector3(
            body.angularVelocity ?? [0, 0, 0],
            "Physics body angular velocity",
        ),
        colliders: body.colliders.map(NormalizeCollider),
    };
}

function GetColliderVolume(collider) {
    if (collider.shape === "sphere") {
        return (4 / 3) * Math.PI * collider.radius ** 3;
    }
    return (
        8 *
        collider.halfExtents[0] *
        collider.halfExtents[1] *
        collider.halfExtents[2]
    );
}

function AddParallelAxisInertia(inertia, mass, displacement) {
    const [x, y, z] = displacement;
    inertia[0] += mass * (y * y + z * z);
    inertia[1] -= mass * x * y;
    inertia[2] -= mass * x * z;
    inertia[3] -= mass * x * y;
    inertia[4] += mass * (x * x + z * z);
    inertia[5] -= mass * y * z;
    inertia[6] -= mass * x * z;
    inertia[7] -= mass * y * z;
    inertia[8] += mass * (x * x + y * y);
}

function ComputeMassProperties(mass, colliders) {
    const volumes = colliders.map(GetColliderVolume);
    const totalVolume = volumes.reduce((sum, volume) => sum + volume, 0);
    const localCenterOfMass = [0, 0, 0];
    for (let index = 0; index < colliders.length; index += 1) {
        const weight = volumes[index] / totalVolume;
        for (let axis = 0; axis < 3; axis += 1) {
            localCenterOfMass[axis] +=
                colliders[index].offset[axis] * weight;
        }
    }

    const inertia = new Array(9).fill(0);
    for (let index = 0; index < colliders.length; index += 1) {
        const collider = colliders[index];
        const shapeMass = (mass * volumes[index]) / totalVolume;
        let shapeInertia;
        if (collider.shape === "sphere") {
            const moment = (2 / 5) * shapeMass * collider.radius ** 2;
            shapeInertia = [moment, 0, 0, 0, moment, 0, 0, 0, moment];
        } else {
            const [x, y, z] = collider.halfExtents;
            shapeInertia = [
                (shapeMass / 3) * (y * y + z * z),
                0,
                0,
                0,
                (shapeMass / 3) * (x * x + z * z),
                0,
                0,
                0,
                (shapeMass / 3) * (x * x + y * y),
            ];
            shapeInertia = RotateInertiaTensor(
                shapeInertia,
                QuaternionFromEuler(collider.rotation),
            );
        }

        for (let component = 0; component < 9; component += 1) {
            inertia[component] += shapeInertia[component];
        }
        AddParallelAxisInertia(
            inertia,
            shapeMass,
            Subtract3(collider.offset, localCenterOfMass),
        );
    }

    return {
        localCenterOfMass,
        inverseInertiaLocal: InvertMatrix3(inertia),
    };
}

function GetBodyOrigin(body) {
    return Subtract3(
        body.position,
        Rotate3(body.rotation, body.localCenterOfMass),
    );
}

function CreateRuntimeBody(descriptor) {
    const massProperties = ComputeMassProperties(
        descriptor.mass,
        descriptor.colliders,
    );
    const body = {
        entityId: descriptor.entityId,
        bodyType: descriptor.bodyType,
        mass: descriptor.mass,
        position: [...descriptor.position],
        rotation: [...descriptor.rotation],
        linearVelocity: [...descriptor.linearVelocity],
        angularVelocity: [...descriptor.angularVelocity],
        colliders: descriptor.colliders,
        ...massProperties,
    };
    body.position = Add3(
        body.position,
        Rotate3(body.rotation, body.localCenterOfMass),
    );
    UpdateInverseMassAndInertia(body);
    return body;
}

function UpdateInverseMassAndInertia(body) {
    if (body.bodyType === PhysicsBodyType.Static) {
        body.inverseMass = 0;
        body.inverseInertiaLocal = new Array(9).fill(0);
        body.inverseInertiaWorld = new Array(9).fill(0);
        return;
    }

    body.inverseMass = 1 / body.mass;
    body.inverseInertiaWorld = RotateInertiaTensor(
        body.inverseInertiaLocal,
        body.rotation,
    );
}

function SynchronizeRuntimeBody(body, descriptor) {
    const oldOrigin = GetBodyOrigin(body);
    const massProperties = ComputeMassProperties(
        descriptor.mass,
        descriptor.colliders,
    );
    body.mass = descriptor.mass;
    body.colliders = descriptor.colliders;
    body.localCenterOfMass = massProperties.localCenterOfMass;
    body.inverseInertiaLocal = massProperties.inverseInertiaLocal;

    if (body.bodyType === PhysicsBodyType.Static) {
        body.position = [...descriptor.position];
        body.rotation = [...descriptor.rotation];
        body.position = Add3(
            body.position,
            Rotate3(body.rotation, body.localCenterOfMass),
        );
        body.linearVelocity = [...descriptor.linearVelocity];
        body.angularVelocity = [...descriptor.angularVelocity];
    } else {
        body.position = Add3(
            oldOrigin,
            Rotate3(body.rotation, body.localCenterOfMass),
        );
    }
    UpdateInverseMassAndInertia(body);
}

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

function IntegrateDynamicBodies(bodies, gravity, deltaTime) {
    for (const body of bodies) {
        if (body.bodyType !== PhysicsBodyType.Dynamic) {
            continue;
        }
        body.linearVelocity = Add3(
            body.linearVelocity,
            Scale3(gravity, deltaTime),
        );
        body.position = Add3(
            body.position,
            Scale3(body.linearVelocity, deltaTime),
        );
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

function CreateContactCache(contacts) {
    const cache = new Map();
    for (const contact of contacts) {
        let points = cache.get(contact.key);
        if (!points) {
            points = [];
            cache.set(contact.key, points);
        }
        points.push({
            leftAnchor: contact.leftAnchor,
            rightAnchor: contact.rightAnchor,
            normal: contact.normal,
            normalImpulse: contact.normalImpulse,
            tangentImpulse: contact.tangentImpulse,
        });
    }
    return cache;
}

function CreateStepResults(bodies) {
    return bodies.map((body) => ({
        entityId: body.entityId,
        position: GetBodyOrigin(body),
        rotation: EulerFromQuaternion(body.rotation),
        linearVelocity: [...body.linearVelocity],
        angularVelocity: [...body.angularVelocity],
    }));
}

export class PhysicsWorld3D {
    constructor({ gravity = [0, -9.81, 0] } = {}) {
        this._gravity = ReadVector3(gravity, "Physics world gravity");
        this._bodies = new Map();
        this._contactCache = new Map();
    }

    SynchronizeBodies(descriptors) {
        if (!Array.isArray(descriptors)) {
            throw new TypeError("Physics world bodies must be an array.");
        }

        const synchronized = new Map();
        for (const descriptorInput of descriptors) {
            const descriptor = CreateBodyDescriptor(descriptorInput);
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
            SynchronizeRuntimeBody(current, descriptor);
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
    }

    Step(deltaTime, legacyDeltaTime) {
        if (Array.isArray(deltaTime)) {
            this.SynchronizeBodies(deltaTime);
            deltaTime = legacyDeltaTime;
        }
        if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
            throw new RangeError("Physics step delta time must be positive.");
        }

        const bodies = [...this._bodies.values()];
        IntegrateDynamicBodies(bodies, this._gravity, deltaTime);
        const contacts = FindContacts(bodies);
        PrepareContacts(contacts, this._contactCache, deltaTime);
        for (let iteration = 0; iteration < SOLVER_ITERATIONS; iteration += 1) {
            for (const contact of contacts) {
                SolveContact(contact);
            }
        }
        CorrectPenetrations(contacts);
        this._contactCache = CreateContactCache(contacts);
        return CreateStepResults(bodies);
    }
}
