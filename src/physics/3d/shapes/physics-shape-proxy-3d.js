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

const ZERO_VECTOR = [0, 0, 0];
const ZERO_ROTATION = [0, 0, 0];
const UNIT_AXES = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
];

function CreateVectorBuffer() {
    return [0, 0, 0];
}

function EnsureVertexBuffers(buffers, count) {
    while (buffers.length < count) {
        buffers.push(CreateVectorBuffer());
    }
}

function BindPolyVertexBuffers(proxy, count) {
    const view = proxy._polyVertexView;
    view.length = count;
    for (let index = 0; index < count; index += 1) {
        view[index] = proxy._polyVertexBuffers[index];
    }
    proxy.polyVertices = view;
}

function RotateVectorInto(quaternion, vector, out) {
    const length = Math.hypot(
        quaternion[0],
        quaternion[1],
        quaternion[2],
        quaternion[3],
    );
    const x =
        !Number.isFinite(length) || length <= 1e-12
            ? 0
            : quaternion[0] / length;
    const y =
        !Number.isFinite(length) || length <= 1e-12
            ? 0
            : quaternion[1] / length;
    const z =
        !Number.isFinite(length) || length <= 1e-12
            ? 0
            : quaternion[2] / length;
    const w =
        !Number.isFinite(length) || length <= 1e-12
            ? 1
            : quaternion[3] / length;
    const vectorX = vector[0];
    const vectorY = vector[1];
    const vectorZ = vector[2];
    const tx = 2 * (y * vectorZ - z * vectorY);
    const ty = 2 * (z * vectorX - x * vectorZ);
    const tz = 2 * (x * vectorY - y * vectorX);

    out[0] = vectorX + w * tx + y * tz - z * ty;
    out[1] = vectorY + w * ty + z * tx - x * tz;
    out[2] = vectorZ + w * tz + x * ty - y * tx;
    return out;
}

function WriteProxyCenter(proxy, body, collider) {
    RotateVectorInto(
        body.rotation,
        body.localCenterOfMass,
        proxy._rotatedCenterOfMass,
    );
    Vector3.Subtract(
        body.position,
        proxy._rotatedCenterOfMass,
        proxy._originBuffer,
    );
    RotateVectorInto(
        body.rotation,
        collider.offset ?? ZERO_VECTOR,
        proxy._rotatedOffset,
    );
    Vector3.Add(proxy._originBuffer, proxy._rotatedOffset, proxy.center);
}

function WriteBoundsFromVertices(vertices, minimum, maximum) {
    minimum[0] = Infinity;
    minimum[1] = Infinity;
    minimum[2] = Infinity;
    maximum[0] = -Infinity;
    maximum[1] = -Infinity;
    maximum[2] = -Infinity;
    for (const vertex of vertices) {
        for (let axis = 0; axis < 3; axis += 1) {
            minimum[axis] = Math.min(minimum[axis], vertex[axis]);
            maximum[axis] = Math.max(maximum[axis], vertex[axis]);
        }
    }
}

function WriteBoxVertices(proxy, halfExtents) {
    EnsureVertexBuffers(proxy._polyVertexBuffers, 8);
    let index = 0;
    for (const z of [-1, 1]) {
        for (const y of [-1, 1]) {
            for (const x of [-1, 1]) {
                const localVertex = proxy._localVertex;
                localVertex[0] = x * halfExtents[0];
                localVertex[1] = y * halfExtents[1];
                localVertex[2] = z * halfExtents[2];
                RotateVectorInto(
                    proxy.orientation,
                    localVertex,
                    proxy._rotatedVertex,
                );
                Vector3.Add(
                    proxy.center,
                    proxy._rotatedVertex,
                    proxy._polyVertexBuffers[index],
                );
                index += 1;
            }
        }
    }
    BindPolyVertexBuffers(proxy, index);
}

function WriteConvexVertices(proxy, vertices) {
    EnsureVertexBuffers(proxy._polyVertexBuffers, vertices.length);
    let centerX = 0;
    let centerY = 0;
    let centerZ = 0;
    for (let index = 0; index < vertices.length; index += 1) {
        RotateVectorInto(
            proxy.orientation,
            vertices[index],
            proxy._rotatedVertex,
        );
        const worldVertex = proxy._polyVertexBuffers[index];
        Vector3.Add(proxy.center, proxy._rotatedVertex, worldVertex);
        centerX += worldVertex[0];
        centerY += worldVertex[1];
        centerZ += worldVertex[2];
    }
    proxy.center[0] = centerX / vertices.length;
    proxy.center[1] = centerY / vertices.length;
    proxy.center[2] = centerZ / vertices.length;
    BindPolyVertexBuffers(proxy, vertices.length);
}

function WriteStaticMeshBounds(proxy, bounds) {
    const minimum = proxy.minimum;
    const maximum = proxy.maximum;
    minimum[0] = Infinity;
    minimum[1] = Infinity;
    minimum[2] = Infinity;
    maximum[0] = -Infinity;
    maximum[1] = -Infinity;
    maximum[2] = -Infinity;

    for (let xIndex = 0; xIndex < 2; xIndex += 1) {
        for (let yIndex = 0; yIndex < 2; yIndex += 1) {
            for (let zIndex = 0; zIndex < 2; zIndex += 1) {
                const localVertex = proxy._localVertex;
                localVertex[0] =
                    xIndex === 0 ? bounds.minimum[0] : bounds.maximum[0];
                localVertex[1] =
                    yIndex === 0 ? bounds.minimum[1] : bounds.maximum[1];
                localVertex[2] =
                    zIndex === 0 ? bounds.minimum[2] : bounds.maximum[2];
                RotateVectorInto(
                    proxy.orientation,
                    localVertex,
                    proxy._rotatedVertex,
                );
                Vector3.Add(
                    proxy.center,
                    proxy._rotatedVertex,
                    proxy._worldVertex,
                );
                for (let axis = 0; axis < 3; axis += 1) {
                    minimum[axis] = Math.min(
                        minimum[axis],
                        proxy._worldVertex[axis],
                    );
                    maximum[axis] = Math.max(
                        maximum[axis],
                        proxy._worldVertex[axis],
                    );
                }
            }
        }
    }
}

function CreatePhysicsShapeProxyBuffers() {
    return {
        body: null,
        collider: null,
        colliderIndex: -1,
        center: CreateVectorBuffer(),
        orientation: [0, 0, 0, 1],
        minimum: CreateVectorBuffer(),
        maximum: CreateVectorBuffer(),
        axes: null,
        halfExtents: null,
        polyVertices: null,
        polyFaces: null,
        cookedGeometry: null,
        friction: 0.5,
        restitution: 0,
        isTrigger: false,
        _originBuffer: CreateVectorBuffer(),
        _rotatedCenterOfMass: CreateVectorBuffer(),
        _rotatedOffset: CreateVectorBuffer(),
        _localOrientation: [0, 0, 0, 1],
        _axesBuffers: [
            CreateVectorBuffer(),
            CreateVectorBuffer(),
            CreateVectorBuffer(),
        ],
        _worldExtents: CreateVectorBuffer(),
        _localVertex: CreateVectorBuffer(),
        _rotatedVertex: CreateVectorBuffer(),
        _worldVertex: CreateVectorBuffer(),
        _polyVertexBuffers: [],
        _polyVertexView: [],
    };
}

export function CreatePhysicsShapeProxyRecord(
    body,
    collider,
    colliderIndex,
    validateCollider = false,
) {
    return UpdatePhysicsShapeProxyRecord(
        CreatePhysicsShapeProxyBuffers(),
        body,
        collider,
        colliderIndex,
        validateCollider,
    );
}

export function UpdatePhysicsShapeProxyRecord(
    proxy,
    body,
    collider,
    colliderIndex,
    validateCollider = false,
) {
    if (validateCollider) {
        ValidateColliderShape3D(collider, colliderIndex);
    }

    proxy.body = body;
    proxy.collider = collider;
    proxy.colliderIndex = colliderIndex;
    WriteProxyCenter(proxy, body, collider);
    Quaternion.FromEuler(
        collider.rotation ?? ZERO_ROTATION,
        proxy._localOrientation,
    );
    Quaternion.Multiply(
        body.rotation,
        proxy._localOrientation,
        proxy.orientation,
    );
    proxy.friction = collider.friction ?? 0.5;
    proxy.restitution = collider.restitution ?? 0;
    proxy.isTrigger = collider.isTrigger ?? false;
    proxy.axes = null;
    proxy.halfExtents = null;
    proxy.polyVertices = null;
    proxy.polyFaces = null;
    proxy.cookedGeometry = null;

    if (collider.shape === "sphere") {
        const radius = collider.radius;
        for (let axis = 0; axis < 3; axis += 1) {
            proxy.minimum[axis] = proxy.center[axis] - radius;
            proxy.maximum[axis] = proxy.center[axis] + radius;
        }
        return proxy;
    }

    if (collider.shape === "convex") {
        const cookedGeometry =
            collider.cookedGeometry ?? GetCookedColliderGeometry(collider);
        proxy.cookedGeometry = cookedGeometry;
        proxy.polyFaces = cookedGeometry.faces;
        WriteConvexVertices(proxy, cookedGeometry.vertices);
        WriteBoundsFromVertices(
            proxy.polyVertices,
            proxy.minimum,
            proxy.maximum,
        );
        return proxy;
    }

    if (collider.shape === "staticMesh") {
        const cookedGeometry =
            collider.cookedGeometry ?? GetCookedColliderGeometry(collider);
        proxy.cookedGeometry = cookedGeometry;
        WriteStaticMeshBounds(proxy, cookedGeometry.bounds);
        return proxy;
    }

    proxy.halfExtents = collider.halfExtents;
    proxy.axes = proxy._axesBuffers;
    for (let axis = 0; axis < 3; axis += 1) {
        RotateVectorInto(
            proxy.orientation,
            UNIT_AXES[axis],
            proxy.axes[axis],
        );
    }
    for (let axis = 0; axis < 3; axis += 1) {
        proxy._worldExtents[axis] = 0;
        for (let localAxis = 0; localAxis < 3; localAxis += 1) {
            proxy._worldExtents[axis] +=
                Math.abs(proxy.axes[localAxis][axis]) *
                proxy.halfExtents[localAxis];
        }
        proxy.minimum[axis] = proxy.center[axis] - proxy._worldExtents[axis];
        proxy.maximum[axis] = proxy.center[axis] + proxy._worldExtents[axis];
    }
    WriteBoxVertices(proxy, proxy.halfExtents);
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
