// Portions ported from Box3D v0.1.0 (https://github.com/erincatto/box3d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.
import { Matrix3 } from "../../../math/matrix3.js";
import { Quaternion } from "../../../math/quaternion.js";
import { Vector3 } from "../../../math/vector3.js";

function GetColliderVolume(collider) {
    if (collider.shape === "sphere") {
        return (4 / 3) * Math.PI * collider.radius ** 3;
    }
    if (collider.shape === "convex") {
        return collider.cookedGeometry.volume;
    }
    return (
        8 *
        collider.halfExtents.x *
        collider.halfExtents.y *
        collider.halfExtents.z
    );
}

function AddParallelAxisInertia(inertia, mass, displacement) {
    const { x, y, z } = displacement;
    const elements = inertia.elements;
    elements[0] += mass * (y * y + z * z);
    elements[1] -= mass * x * y;
    elements[2] -= mass * x * z;
    elements[3] -= mass * x * y;
    elements[4] += mass * (x * x + z * z);
    elements[5] -= mass * y * z;
    elements[6] -= mass * x * z;
    elements[7] -= mass * y * z;
    elements[8] += mass * (x * x + y * y);
}

function GetColliderCenter(collider) {
    if (collider.shape !== "convex") {
        return collider.offset.Clone();
    }
    return collider.offset.Add(
        Quaternion.FromEuler(collider.rotation).Rotate(
            collider.cookedGeometry.centerOfMass,
        ),
    );
}

function GetColliderHalfExtents(collider) {
    if (collider.shape === "box") {
        return collider.halfExtents;
    }
    const { minimum, maximum } = collider.cookedGeometry.bounds;
    return maximum.Subtract(minimum).Scale(0.5);
}

/** Computes a body's center of mass and inverse local inertia. */
export function ComputeMassProperties3D(mass, colliders) {
    const volumes = colliders.map(GetColliderVolume);
    const totalVolume = volumes.reduce((sum, volume) => sum + volume, 0);
    const localCenterOfMass = new Vector3();
    for (let index = 0; index < colliders.length; index += 1) {
        const weight = volumes[index] / totalVolume;
        const center = GetColliderCenter(colliders[index]);
        localCenterOfMass.Set(
            localCenterOfMass.x + center.x * weight,
            localCenterOfMass.y + center.y * weight,
            localCenterOfMass.z + center.z * weight,
        );
    }

    const inertia = Matrix3.Zero();
    for (let index = 0; index < colliders.length; index += 1) {
        const collider = colliders[index];
        const shapeMass = (mass * volumes[index]) / totalVolume;
        let shapeInertia;
        if (collider.shape === "sphere") {
            const moment = (2 / 5) * shapeMass * collider.radius ** 2;
            shapeInertia = Matrix3.FromArray(
                [moment, 0, 0, 0, moment, 0, 0, 0, moment],
            );
        } else {
            const { x, y, z } = GetColliderHalfExtents(collider);
            shapeInertia = Matrix3.FromArray([
                (shapeMass / 3) * (y * y + z * z),
                0,
                0,
                0,
                (shapeMass / 3) * (x * x + z * z),
                0,
                0,
                0,
                (shapeMass / 3) * (x * x + y * y),
            ]);
            shapeInertia = shapeInertia.RotateInertiaTensor(
                Quaternion.FromEuler(collider.rotation),
            );
        }

        for (let component = 0; component < 9; component += 1) {
            inertia.elements[component] += shapeInertia.elements[component];
        }
        AddParallelAxisInertia(
            inertia,
            shapeMass,
            GetColliderCenter(collider).Subtract(localCenterOfMass),
        );
    }

    return {
        localCenterOfMass,
        inverseInertiaLocal: inertia.Invert(),
    };
}
