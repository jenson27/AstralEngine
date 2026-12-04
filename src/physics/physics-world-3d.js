import { ValidateColliderShape3D } from "../components/collider-set-3d.js";
import { PhysicsBodyType } from "../components/physics-body-3d.js";
import {
    Add3,
    Cross3,
    Dot3,
    EulerFromQuaternion,
    GetAngularVelocityBetweenQuaternions,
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
import {
    CreatePhysicsShapeProxy,
    FindContacts,
    FindEarliestStaticSphereImpact,
} from "./physics-collision-3d.js";
import { GetCookedColliderGeometry } from "./physics-shape-cooker-3d.js";
import { ProfileScope } from "../diagnostics/profiling/profiler.js";
import {
    CreatePhysicsBroadphase,
    PhysicsBroadphaseStrategy,
} from "./physics-broadphase-3d.js";
import {
    OverlapPhysicsWorld,
    RaycastPhysicsWorld,
    ShapeCastPhysicsWorld,
} from "./physics-query-3d.js";

const SOLVER_ITERATIONS = 8;
const POSITION_SLOP = 0.0001;
const POSITION_CORRECTION = 1;
const POSITION_ITERATIONS = 8;
const RESTITUTION_THRESHOLD = 1;
const WARM_START_DISTANCE = 0.02;
const SLEEP_LINEAR_SPEED = 0.05;
const SLEEP_ANGULAR_SPEED = 0.05;
const SLEEP_DELAY = 0.5;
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
    const normalized = {
        shape: collider.shape,
        offset: [...(collider.offset ?? [0, 0, 0])],
        rotation: [...(collider.rotation ?? [0, 0, 0])],
        friction: collider.friction ?? 0.5,
        restitution: collider.restitution ?? 0,
        isTrigger: collider.isTrigger ?? false,
        layer: collider.layer ?? 0,
        collisionMask: collider.collisionMask ?? 0xffffffff,
    };
    if (collider.shape === "sphere") {
        normalized.radius = collider.radius;
    } else if (collider.shape === "box") {
        normalized.halfExtents = [...collider.halfExtents];
    } else {
        normalized.cookedGeometry = GetCookedColliderGeometry(collider);
        normalized.vertices = normalized.cookedGeometry.vertices;
        if (collider.shape === "staticMesh") {
            normalized.indices = normalized.cookedGeometry.indices;
        }
    }
    return normalized;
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
        throw new TypeError(
            "Physics body type must be static, dynamic, or kinematic.",
        );
    }
    if (!Number.isFinite(body.mass) || body.mass <= 0) {
        throw new RangeError("Physics body mass must be greater than zero.");
    }
    if (!Array.isArray(body.colliders) || body.colliders.length === 0) {
        throw new TypeError("Physics bodies must have at least one collider.");
    }
    const ccdEnabled = body.ccdEnabled ?? false;
    const allowSleep = body.allowSleep ?? true;
    if (typeof ccdEnabled !== "boolean") {
        throw new TypeError("Physics body CCD setting must be a boolean.");
    }
    if (typeof allowSleep !== "boolean") {
        throw new TypeError("Physics body sleep setting must be a boolean.");
    }

    const colliders = body.colliders.map(NormalizeCollider);
    if (
        body.bodyType !== PhysicsBodyType.Static &&
        colliders.some((collider) => collider.shape === "staticMesh")
    ) {
        throw new TypeError("Static mesh colliders require a static body.");
    }

    return {
        entityId: body.entityId,
        bodyType: body.bodyType,
        mass: body.mass,
        ccdEnabled,
        allowSleep,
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
        colliders,
    };
}

function GetColliderVolume(collider) {
    if (collider.shape === "sphere") {
        return (4 / 3) * Math.PI * collider.radius ** 3;
    }
    if (collider.shape === "convex") {
        return collider.cookedGeometry.volume;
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
        const center = colliderCenter(colliders[index]);
        for (let axis = 0; axis < 3; axis += 1) {
            localCenterOfMass[axis] += center[axis] * weight;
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
            const [x, y, z] = GetColliderHalfExtents(collider);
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
            Subtract3(colliderCenter(collider), localCenterOfMass),
        );
    }

    return {
        localCenterOfMass,
        inverseInertiaLocal: InvertMatrix3(inertia),
    };
}

function colliderCenter(collider) {
    if (collider.shape !== "convex") {
        return [...collider.offset];
    }
    return Add3(
        collider.offset,
        Rotate3(
            QuaternionFromEuler(collider.rotation),
            collider.cookedGeometry.centerOfMass,
        ),
    );
}

function GetColliderHalfExtents(collider) {
    if (collider.shape === "box") {
        return collider.halfExtents;
    }
    const { minimum, maximum } = collider.cookedGeometry.bounds;
    return maximum.map((value, axis) => (value - minimum[axis]) * 0.5);
}

function CreateEmptyMassProperties() {
    return {
        localCenterOfMass: [0, 0, 0],
        inverseInertiaLocal: new Array(9).fill(0),
    };
}

function GetBodyOrigin(body) {
    return Subtract3(
        body.position,
        Rotate3(body.rotation, body.localCenterOfMass),
    );
}

function CreateRuntimeBody(descriptor) {
    const massProperties = descriptor.bodyType === PhysicsBodyType.Static
        ? CreateEmptyMassProperties()
        : ComputeMassProperties(descriptor.mass, descriptor.colliders);
    const body = {
        entityId: descriptor.entityId,
        bodyType: descriptor.bodyType,
        mass: descriptor.mass,
        ccdEnabled: descriptor.ccdEnabled,
        allowSleep: descriptor.allowSleep,
        sleeping: false,
        sleepTimer: 0,
        position: [...descriptor.position],
        rotation: [...descriptor.rotation],
        linearVelocity: [...descriptor.linearVelocity],
        angularVelocity: [...descriptor.angularVelocity],
        force: [0, 0, 0],
        colliders: descriptor.colliders,
        ...massProperties,
    };
    body.position = Add3(
        body.position,
        Rotate3(body.rotation, body.localCenterOfMass),
    );
    if (body.bodyType === PhysicsBodyType.Static) {
        body.linearVelocity = [0, 0, 0];
        body.angularVelocity = [0, 0, 0];
    }
    UpdateInverseMassAndInertia(body);
    return body;
}

function UpdateInverseMassAndInertia(body) {
    if (body.bodyType !== PhysicsBodyType.Dynamic) {
        body.inverseMass = 0;
        body.inverseInertiaLocal = new Array(9).fill(0);
        body.inverseInertiaWorld = new Array(9).fill(0);
        return;
    }
    if (body.sleeping) {
        body.inverseMass = 0;
        body.inverseInertiaWorld = new Array(9).fill(0);
        return;
    }

    body.inverseMass = 1 / body.mass;
    body.inverseInertiaWorld = RotateInertiaTensor(
        body.inverseInertiaLocal,
        body.rotation,
    );
}

function WakeBody(body) {
    if (body.bodyType !== PhysicsBodyType.Dynamic) {
        return;
    }
    body.sleeping = false;
    body.sleepTimer = 0;
    UpdateInverseMassAndInertia(body);
}

function SynchronizeRuntimeBody(body, descriptor, deltaTime) {
    const oldOrigin = GetBodyOrigin(body);
    const oldRotation = [...body.rotation];
    const massChanged = body.mass !== descriptor.mass;
    const massProperties = body.bodyType === PhysicsBodyType.Static
        ? CreateEmptyMassProperties()
        : ComputeMassProperties(descriptor.mass, descriptor.colliders);
    body.mass = descriptor.mass;
    body.ccdEnabled = descriptor.ccdEnabled;
    body.allowSleep = descriptor.allowSleep;
    body.colliders = descriptor.colliders;
    body.localCenterOfMass = massProperties.localCenterOfMass;
    body.inverseInertiaLocal = massProperties.inverseInertiaLocal;

    if (
        body.bodyType === PhysicsBodyType.Static ||
        body.bodyType === PhysicsBodyType.Kinematic
    ) {
        body.position = [...descriptor.position];
        body.rotation = [...descriptor.rotation];
        body.position = Add3(
            body.position,
            Rotate3(body.rotation, body.localCenterOfMass),
        );
        if (body.bodyType === PhysicsBodyType.Kinematic) {
            if (Number.isFinite(deltaTime) && deltaTime > 0) {
                const newOrigin = [...descriptor.position];
                body.linearVelocity = Scale3(
                    Subtract3(newOrigin, oldOrigin),
                    1 / deltaTime,
                );
                body.angularVelocity = GetAngularVelocityBetweenQuaternions(
                    oldRotation,
                    body.rotation,
                    deltaTime,
                );
            } else {
                body.linearVelocity = [...descriptor.linearVelocity];
                body.angularVelocity = [...descriptor.angularVelocity];
            }
        } else {
            body.linearVelocity = [0, 0, 0];
            body.angularVelocity = [0, 0, 0];
        }
    } else {
        body.position = Add3(
            oldOrigin,
            Rotate3(body.rotation, body.localCenterOfMass),
        );
    }
    if (massChanged || !body.allowSleep) {
        WakeBody(body);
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

function IntegrateDynamicBodies(bodies, gravity, deltaTime, metrics) {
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

function WakeBodiesInActiveContacts(contacts) {
    for (const contact of contacts) {
        if (contact.isTrigger) {
            continue;
        }
        if (
            contact.left.sleeping &&
            contact.right.bodyType === PhysicsBodyType.Dynamic &&
            !contact.right.sleeping
        ) {
            WakeBody(contact.left);
        }
        if (
            contact.right.sleeping &&
            contact.left.bodyType === PhysicsBodyType.Dynamic &&
            !contact.left.sleeping
        ) {
            WakeBody(contact.right);
        }
    }
}

function UpdateSleepingBodies(bodies, deltaTime) {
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

function CreateContactCache(solvedContacts, skippedContacts, previousCache) {
    const cache = new Map();
    for (const contact of solvedContacts) {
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
    for (const contact of skippedContacts) {
        if (cache.has(contact.key)) {
            continue;
        }
        const previousContacts = previousCache.get(contact.key);
        if (previousContacts) {
            cache.set(contact.key, previousContacts);
        }
    }
    return cache;
}

function CreateOverlapSnapshot(contacts) {
    const groups = new Map();
    for (const contact of contacts) {
        let group = groups.get(contact.key);
        if (!group) {
            group = {
                key: contact.key,
                kind: contact.isTrigger ? "trigger" : "contact",
                entityA: contact.left.entityId,
                entityB: contact.right.entityId,
                colliderA: contact.colliderA,
                colliderB: contact.colliderB,
                normal: [...contact.normal],
                points: [],
            };
            groups.set(contact.key, group);
        }
        group.points.push({
            position: [...contact.point],
            penetration: contact.penetration,
        });
    }
    return groups;
}

function CreateCollisionEvents(previousOverlaps, currentOverlaps) {
    const events = [];
    const currentEntries = [...currentOverlaps.entries()].sort(([left], [right]) =>
        left < right ? -1 : left > right ? 1 : 0,
    );
    for (const [key, overlap] of currentEntries) {
        const { key: overlapKey, ...event } = overlap;
        events.push({
            ...event,
            type: `${overlap.kind}-${previousOverlaps.has(key) ? "stay" : "begin"}`,
        });
    }
    const endedEntries = [...previousOverlaps.entries()].sort(([left], [right]) =>
        left < right ? -1 : left > right ? 1 : 0,
    );
    for (const [key, overlap] of endedEntries) {
        if (currentOverlaps.has(key)) {
            continue;
        }
        const { key: overlapKey, ...event } = overlap;
        events.push({
            ...event,
            type: `${overlap.kind}-end`,
        });
    }
    return events;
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
        body.force = Add3(body.force, vector);
        return true;
    }

    ApplyImpulse(entityId, impulse) {
        const body = this._bodies.get(entityId);
        const vector = ReadVector3(impulse, "Physics impulse");
        if (!body || body.bodyType !== PhysicsBodyType.Dynamic) {
            return false;
        }
        WakeBody(body);
        body.linearVelocity = Add3(
            body.linearVelocity,
            Scale3(vector, body.inverseMass),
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
        ProfileScope(
            profiler,
            "physics.integration",
            () => IntegrateDynamicBodies(
                bodies,
                this._gravity,
                deltaTime,
                metrics,
            ),
            "physics",
        );
        const contacts = FindContacts(bodies, {
            profiler,
            metrics,
            broadphase: this._broadphase,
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
                PrepareContacts(solverContacts, this._contactCache, deltaTime);
                for (
                    let iteration = 0;
                    iteration < SOLVER_ITERATIONS;
                    iteration += 1
                ) {
                    for (const contact of solverContacts) {
                        SolveContact(contact);
                    }
                }
                CorrectPenetrations(solverContacts);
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
