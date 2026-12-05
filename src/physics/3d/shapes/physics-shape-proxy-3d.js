import { ValidateColliderShape3D } from "../../../components/collider-set-3d.js";
import { GetBodyOrigin } from "../physics-body-state-3d.js";
import { GetCookedColliderGeometry } from "./physics-shape-cooker-3d.js";
import { Quaternion } from "../../../math/quaternion.js";
import { Vector3 } from "../../../math/vector3.js";


const BOX_FACE_INDICES = [
    [0, 2, 3, 1],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [2, 6, 7, 3],
    [0, 4, 6, 2],
    [1, 3, 7, 5],
];

export function CreatePhysicsShapeProxy(
    body,
    collider,
    colliderIndex,
    validateCollider = true,
) {
    if (validateCollider) {
        ValidateColliderShape3D(collider, colliderIndex);
    }
    const center = Vector3.Add(
        GetBodyOrigin(body),
        Quaternion.Rotate(body.rotation, collider.offset ?? [0, 0, 0]),
    );
    const orientation = Quaternion.Multiply(
        body.rotation,
        Quaternion.FromEuler(collider.rotation ?? [0, 0, 0]),
    );
    const proxy = {
        body,
        collider,
        colliderIndex,
        center,
        orientation,
        friction: collider.friction ?? 0.5,
        restitution: collider.restitution ?? 0,
        isTrigger: collider.isTrigger ?? false,
    };

    if (collider.shape === "sphere") {
        const radius = collider.radius;
        proxy.minimum = center.map((value) => value - radius);
        proxy.maximum = center.map((value) => value + radius);
        return proxy;
    }

    if (collider.shape === "convex") {
        const cookedGeometry =
            collider.cookedGeometry ?? GetCookedColliderGeometry(collider);
        proxy.cookedGeometry = cookedGeometry;
        proxy.polyFaces = cookedGeometry.faces;
        proxy.polyVertices = cookedGeometry.vertices.map((vertex) =>
            Vector3.Add(center, Quaternion.Rotate(orientation, vertex)),
        );
        proxy.center = GetVerticesCenter(proxy.polyVertices);
        Object.assign(proxy, GetWorldBounds(proxy.polyVertices));
        return proxy;
    }

    if (collider.shape === "staticMesh") {
        const cookedGeometry =
            collider.cookedGeometry ?? GetCookedColliderGeometry(collider);
        proxy.cookedGeometry = cookedGeometry;
        Object.assign(
            proxy,
            TransformBounds(cookedGeometry.bounds, center, orientation),
        );
        return proxy;
    }

    proxy.halfExtents = collider.halfExtents;
    proxy.axes = [
        Quaternion.Rotate(orientation, [1, 0, 0]),
        Quaternion.Rotate(orientation, [0, 1, 0]),
        Quaternion.Rotate(orientation, [0, 0, 1]),
    ];
    const worldExtents = [0, 0, 0];
    for (let axis = 0; axis < 3; axis += 1) {
        for (let localAxis = 0; localAxis < 3; localAxis += 1) {
            worldExtents[axis] +=
                Math.abs(proxy.axes[localAxis][axis]) *
                proxy.halfExtents[localAxis];
        }
    }
    proxy.minimum = center.map((value, axis) => value - worldExtents[axis]);
    proxy.maximum = center.map((value, axis) => value + worldExtents[axis]);
    proxy.polyVertices = CreateBoxVertices(
        center,
        orientation,
        proxy.halfExtents,
    );
    proxy.polyFaces = BOX_FACE_INDICES;
    return proxy;
}

function GetVerticesCenter(vertices) {
    return Vector3.Scale(
        vertices.reduce((sum, vertex) => Vector3.Add(sum, vertex), [0, 0, 0]),
        1 / vertices.length,
    );
}

export function GetWorldBounds(vertices) {
    const minimum = [Infinity, Infinity, Infinity];
    const maximum = [-Infinity, -Infinity, -Infinity];
    for (const vertex of vertices) {
        for (let axis = 0; axis < 3; axis += 1) {
            minimum[axis] = Math.min(minimum[axis], vertex[axis]);
            maximum[axis] = Math.max(maximum[axis], vertex[axis]);
        }
    }
    return { minimum, maximum };
}

function CreateBoxVertices(center, orientation, halfExtents) {
    const vertices = [];
    for (const z of [-1, 1]) {
        for (const y of [-1, 1]) {
            for (const x of [-1, 1]) {
                vertices.push(
                    Vector3.Add(
                        center,
                        Quaternion.Rotate(orientation, [
                            x * halfExtents[0],
                            y * halfExtents[1],
                            z * halfExtents[2],
                        ]),
                    ),
                );
            }
        }
    }
    return vertices;
}

export function GetBoundsCorners(bounds) {
    const corners = [];
    for (const x of [bounds.minimum[0], bounds.maximum[0]]) {
        for (const y of [bounds.minimum[1], bounds.maximum[1]]) {
            for (const z of [bounds.minimum[2], bounds.maximum[2]]) {
                corners.push([x, y, z]);
            }
        }
    }
    return corners;
}

function TransformBounds(bounds, center, orientation) {
    return GetWorldBounds(
        GetBoundsCorners(bounds).map((corner) =>
            Vector3.Add(center, Quaternion.Rotate(orientation, corner)),
        ),
    );
}

export function OverlapsOnAllAxes(left, right) {
    for (let axis = 0; axis < 3; axis += 1) {
        if (
            left.maximum[axis] < right.minimum[axis] ||
            right.maximum[axis] < left.minimum[axis]
        ) {
            return false;
        }
    }
    return true;
}
