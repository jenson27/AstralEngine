import {
    IsColliderSetSnapshot,
    PhysicsBodyType,
    ValidateColliderShape3D,
} from "./physics-domain-3d.js";
import { Matrix3 } from "../../math/matrix3.js";
import { Quaternion } from "../../math/quaternion.js";
import { Vector3 } from "../../math/vector3.js";
import { ReadVector3 } from "../../math/vector-input.js";

import { GetCookedColliderGeometry } from "./shapes/physics-shape-cooker-3d.js";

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

function HaveColliderAssetGeometriesChanged(colliders, normalizedColliders) {
    for (let index = 0; index < colliders.length; index += 1) {
        const collider = colliders[index];
        if (
            collider?.physicsAssetHandle &&
            GetCookedColliderGeometry(collider) !==
                normalizedColliders[index].cookedGeometry
        ) {
            return true;
        }
    }
    return false;
}

function ValidateBodyDescriptorInput(body) {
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
}

function HasColliderDataChanged(colliderDefinitions, currentBody) {
    return (
        !currentBody ||
        !IsColliderSetSnapshot(colliderDefinitions) ||
        currentBody.colliderDefinitions !== colliderDefinitions ||
        HaveColliderAssetGeometriesChanged(
            colliderDefinitions,
            currentBody.colliders,
        )
    );
}

export function CreateBodyDescriptor(body, currentBody = null) {
    ValidateBodyDescriptorInput(body);

    const ccdEnabled = body.ccdEnabled ?? false;
    const allowSleep = body.allowSleep ?? true;
    if (typeof ccdEnabled !== "boolean") {
        throw new TypeError("Physics body CCD setting must be a boolean.");
    }
    if (typeof allowSleep !== "boolean") {
        throw new TypeError("Physics body sleep setting must be a boolean.");
    }

    const colliderDefinitions = body.colliders;
    const colliderDataChanged = HasColliderDataChanged(
        colliderDefinitions,
        currentBody,
    );
    const colliders = colliderDataChanged
        ? body.colliders.map(NormalizeCollider)
        : currentBody.colliders;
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
        rotation: Quaternion.FromEuler(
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
        colliderDefinitions,
        colliderDataChanged,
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
            shapeInertia = Matrix3.RotateInertiaTensor(
                shapeInertia,
                Quaternion.FromEuler(collider.rotation),
            );
        }

        for (let component = 0; component < 9; component += 1) {
            inertia[component] += shapeInertia[component];
        }
        AddParallelAxisInertia(
            inertia,
            shapeMass,
            Vector3.Subtract(colliderCenter(collider), localCenterOfMass),
        );
    }

    return {
        localCenterOfMass,
        inverseInertiaLocal: Matrix3.Invert(inertia),
    };
}

function colliderCenter(collider) {
    if (collider.shape !== "convex") {
        return [...collider.offset];
    }
    return Vector3.Add(
        collider.offset,
        Quaternion.Rotate(
            Quaternion.FromEuler(collider.rotation),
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

export function GetBodyOrigin(body) {
    return Vector3.Subtract(
        body.position,
        Quaternion.Rotate(body.rotation, body.localCenterOfMass),
    );
}

export function CreateRuntimeBody(descriptor) {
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
        colliderDefinitions: descriptor.colliderDefinitions,
        ...massProperties,
    };
    body.position = Vector3.Add(
        body.position,
        Quaternion.Rotate(body.rotation, body.localCenterOfMass),
    );
    if (body.bodyType === PhysicsBodyType.Static) {
        body.linearVelocity = [0, 0, 0];
        body.angularVelocity = [0, 0, 0];
    }
    UpdateInverseMassAndInertia(body);
    return body;
}

export function UpdateInverseMassAndInertia(body) {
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
    body.inverseInertiaWorld = Matrix3.RotateInertiaTensor(
        body.inverseInertiaLocal,
        body.rotation,
    );
}

export function WakeBody(body) {
    if (body.bodyType !== PhysicsBodyType.Dynamic) {
        return;
    }
    body.sleeping = false;
    body.sleepTimer = 0;
    UpdateInverseMassAndInertia(body);
}

export function SynchronizeRuntimeBody(body, descriptor, deltaTime) {
    const oldOrigin = GetBodyOrigin(body);
    const oldRotation = [...body.rotation];
    const massChanged = body.mass !== descriptor.mass;
    const massPropertiesChanged =
        massChanged || descriptor.colliderDataChanged;
    if (massPropertiesChanged) {
        const massProperties = body.bodyType === PhysicsBodyType.Static
            ? CreateEmptyMassProperties()
            : ComputeMassProperties(descriptor.mass, descriptor.colliders);
        body.localCenterOfMass = massProperties.localCenterOfMass;
        body.inverseInertiaLocal = massProperties.inverseInertiaLocal;
    }
    body.mass = descriptor.mass;
    body.ccdEnabled = descriptor.ccdEnabled;
    body.allowSleep = descriptor.allowSleep;
    body.colliders = descriptor.colliders;
    body.colliderDefinitions = descriptor.colliderDefinitions;

    if (
        body.bodyType === PhysicsBodyType.Static ||
        body.bodyType === PhysicsBodyType.Kinematic
    ) {
        body.position = [...descriptor.position];
        body.rotation = [...descriptor.rotation];
        body.position = Vector3.Add(
            body.position,
            Quaternion.Rotate(body.rotation, body.localCenterOfMass),
        );
        if (body.bodyType === PhysicsBodyType.Kinematic) {
            if (Number.isFinite(deltaTime) && deltaTime > 0) {
                const newOrigin = [...descriptor.position];
                body.linearVelocity = Vector3.Scale(
                    Vector3.Subtract(newOrigin, oldOrigin),
                    1 / deltaTime,
                );
                body.angularVelocity = Quaternion.AngularVelocity(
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
        body.position = Vector3.Add(
            oldOrigin,
            Quaternion.Rotate(body.rotation, body.localCenterOfMass),
        );
    }
    if (massChanged || descriptor.colliderDataChanged || !body.allowSleep) {
        WakeBody(body);
    }
    UpdateInverseMassAndInertia(body);
}
