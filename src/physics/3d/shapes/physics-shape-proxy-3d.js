import { ValidateColliderShape3D } from "../physics-domain-3d.js";
import { GetBodyOrigin } from "../physics-body-state-3d.js";
import { GetCookedColliderGeometry } from "./physics-shape-cooker-3d.js";
import { Quaternion } from "../../../math/quaternion.js";
import { Bounds3 } from "../../../math/bounds3.js";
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
    const center = GetBodyOrigin(body).Add(
        body.rotation.Rotate(collider.offset ?? new Vector3()),
    );
    const orientation = body.rotation.Multiply(
        Quaternion.FromEuler(collider.rotation ?? new Vector3()),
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
        proxy.minimum = new Vector3(
            center.x - radius,
            center.y - radius,
            center.z - radius,
        );
        proxy.maximum = new Vector3(
            center.x + radius,
            center.y + radius,
            center.z + radius,
        );
        return proxy;
    }

    if (collider.shape === "convex") {
        const cookedGeometry =
            collider.cookedGeometry ?? GetCookedColliderGeometry(collider);
        proxy.cookedGeometry = cookedGeometry;
        proxy.polyFaces = cookedGeometry.faces;
        proxy.polyVertices = cookedGeometry.vertices.map((vertex) =>
            center.Add(orientation.Rotate(vertex)),
        );
        proxy.center = GetVerticesCenter(proxy.polyVertices);
        Object.assign(proxy, Bounds3.FromPoints(proxy.polyVertices));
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
        orientation.Rotate(new Vector3(1, 0, 0)),
        orientation.Rotate(new Vector3(0, 1, 0)),
        orientation.Rotate(new Vector3(0, 0, 1)),
    ];
    const worldExtents = new Vector3();
    for (let axis = 0; axis < 3; axis += 1) {
        for (let localAxis = 0; localAxis < 3; localAxis += 1) {
            worldExtents.SetAxis(
                axis,
                worldExtents.GetAxis(axis) +
                    Math.abs(proxy.axes[localAxis].GetAxis(axis)) *
                    proxy.halfExtents.GetAxis(localAxis),
            );
        }
    }
    proxy.minimum = center.Subtract(worldExtents);
    proxy.maximum = center.Add(worldExtents);
    proxy.polyVertices = CreateBoxVertices(
        center,
        orientation,
        proxy.halfExtents,
    );
    proxy.polyFaces = BOX_FACE_INDICES;
    return proxy;
}

const ZERO_VECTOR = Object.freeze(new Vector3(0, 0, 0));
const ZERO_ROTATION = Object.freeze(new Vector3(0, 0, 0));
const UNIT_AXES = [
    Object.freeze(new Vector3(1, 0, 0)),
    Object.freeze(new Vector3(0, 1, 0)),
    Object.freeze(new Vector3(0, 0, 1)),
];

function CreateVectorBuffer() {
    return new Vector3();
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
        quaternion.x,
        quaternion.y,
        quaternion.z,
        quaternion.w,
    );
    const x =
        !Number.isFinite(length) || length <= 1e-12
            ? 0
            : quaternion.x / length;
    const y =
        !Number.isFinite(length) || length <= 1e-12
            ? 0
            : quaternion.y / length;
    const z =
        !Number.isFinite(length) || length <= 1e-12
            ? 0
            : quaternion.z / length;
    const w =
        !Number.isFinite(length) || length <= 1e-12
            ? 1
            : quaternion.w / length;
    const vectorX = vector.x;
    const vectorY = vector.y;
    const vectorZ = vector.z;
    const tx = 2 * (y * vectorZ - z * vectorY);
    const ty = 2 * (z * vectorX - x * vectorZ);
    const tz = 2 * (x * vectorY - y * vectorX);

    return out.Set(
        vectorX + w * tx + y * tz - z * ty,
        vectorY + w * ty + z * tx - x * tz,
        vectorZ + w * tz + x * ty - y * tx,
    );
}

function WriteProxyCenter(proxy, body, collider) {
    RotateVectorInto(
        body.rotation,
        body.localCenterOfMass,
        proxy._rotatedCenterOfMass,
    );
    body.position.SubtractInto(
        proxy._rotatedCenterOfMass,
        proxy._originBuffer,
    );
    RotateVectorInto(
        body.rotation,
        collider.offset ?? ZERO_VECTOR,
        proxy._rotatedOffset,
    );
    proxy._originBuffer.AddInto(proxy._rotatedOffset, proxy.center);
}

function WriteBoundsFromVertices(vertices, minimum, maximum) {
    minimum.Set(Infinity, Infinity, Infinity);
    maximum.Set(-Infinity, -Infinity, -Infinity);
    for (const vertex of vertices) {
        minimum.Set(
            Math.min(minimum.x, vertex.x),
            Math.min(minimum.y, vertex.y),
            Math.min(minimum.z, vertex.z),
        );
        maximum.Set(
            Math.max(maximum.x, vertex.x),
            Math.max(maximum.y, vertex.y),
            Math.max(maximum.z, vertex.z),
        );
    }
}

function WriteBoxVertices(proxy, halfExtents) {
    EnsureVertexBuffers(proxy._polyVertexBuffers, 8);
    let index = 0;
    for (const z of [-1, 1]) {
        for (const y of [-1, 1]) {
            for (const x of [-1, 1]) {
                const localVertex = proxy._localVertex;
                localVertex.Set(
                    x * halfExtents.x,
                    y * halfExtents.y,
                    z * halfExtents.z,
                );
                RotateVectorInto(
                    proxy.orientation,
                    localVertex,
                    proxy._rotatedVertex,
                );
                proxy.center.AddInto(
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
        proxy.center.AddInto(proxy._rotatedVertex, worldVertex);
        centerX += worldVertex.x;
        centerY += worldVertex.y;
        centerZ += worldVertex.z;
    }
    proxy.center.Set(
        centerX / vertices.length,
        centerY / vertices.length,
        centerZ / vertices.length,
    );
    BindPolyVertexBuffers(proxy, vertices.length);
}

function WriteStaticMeshBounds(proxy, bounds) {
    const minimum = proxy.minimum;
    const maximum = proxy.maximum;
    minimum.Set(Infinity, Infinity, Infinity);
    maximum.Set(-Infinity, -Infinity, -Infinity);

    for (let xIndex = 0; xIndex < 2; xIndex += 1) {
        for (let yIndex = 0; yIndex < 2; yIndex += 1) {
            for (let zIndex = 0; zIndex < 2; zIndex += 1) {
                const localVertex = proxy._localVertex;
                localVertex.Set(
                    xIndex === 0 ? bounds.minimum.x : bounds.maximum.x,
                    yIndex === 0 ? bounds.minimum.y : bounds.maximum.y,
                    zIndex === 0 ? bounds.minimum.z : bounds.maximum.z,
                );
                RotateVectorInto(
                    proxy.orientation,
                    localVertex,
                    proxy._rotatedVertex,
                );
                proxy.center.AddInto(
                    proxy._rotatedVertex,
                    proxy._worldVertex,
                );
                minimum.Set(
                    Math.min(minimum.x, proxy._worldVertex.x),
                    Math.min(minimum.y, proxy._worldVertex.y),
                    Math.min(minimum.z, proxy._worldVertex.z),
                );
                maximum.Set(
                    Math.max(maximum.x, proxy._worldVertex.x),
                    Math.max(maximum.y, proxy._worldVertex.y),
                    Math.max(maximum.z, proxy._worldVertex.z),
                );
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
        orientation: new Quaternion(0, 0, 0, 1),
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
        _localOrientation: new Quaternion(0, 0, 0, 1),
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
    Quaternion.FromEulerInto(
        collider.rotation ?? ZERO_ROTATION,
        proxy._localOrientation,
    );
    body.rotation.MultiplyInto(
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
        return UpdateSphereProxyRecord(proxy, collider);
    }

    if (collider.shape === "convex") {
        return UpdateConvexProxyRecord(proxy, collider);
    }

    if (collider.shape === "staticMesh") {
        return UpdateStaticMeshProxyRecord(proxy, collider);
    }

    return UpdateBoxProxyRecord(proxy, collider);
}

function UpdateSphereProxyRecord(proxy, collider) {
    const radius = collider.radius;
    proxy.minimum.Set(
        proxy.center.x - radius,
        proxy.center.y - radius,
        proxy.center.z - radius,
    );
    proxy.maximum.Set(
        proxy.center.x + radius,
        proxy.center.y + radius,
        proxy.center.z + radius,
    );
    return proxy;
}

function UpdateConvexProxyRecord(proxy, collider) {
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

function UpdateStaticMeshProxyRecord(proxy, collider) {
    const cookedGeometry =
        collider.cookedGeometry ?? GetCookedColliderGeometry(collider);
    proxy.cookedGeometry = cookedGeometry;
    WriteStaticMeshBounds(proxy, cookedGeometry.bounds);
    return proxy;
}

function UpdateBoxProxyRecord(proxy, collider) {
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
        proxy._worldExtents.SetAxis(axis, 0);
        for (let localAxis = 0; localAxis < 3; localAxis += 1) {
            proxy._worldExtents.SetAxis(
                axis,
                proxy._worldExtents.GetAxis(axis) +
                    Math.abs(proxy.axes[localAxis].GetAxis(axis)) *
                    proxy.halfExtents.GetAxis(localAxis),
            );
        }
        proxy.minimum.SetAxis(
            axis,
            proxy.center.GetAxis(axis) - proxy._worldExtents.GetAxis(axis),
        );
        proxy.maximum.SetAxis(
            axis,
            proxy.center.GetAxis(axis) + proxy._worldExtents.GetAxis(axis),
        );
    }
    WriteBoxVertices(proxy, proxy.halfExtents);
    proxy.polyFaces = BOX_FACE_INDICES;
    return proxy;
}

function GetVerticesCenter(vertices) {
    return vertices.reduce(
        (sum, vertex) => sum.Add(vertex),
        new Vector3(),
    ).Scale(1 / vertices.length);
}

function CreateBoxVertices(center, orientation, halfExtents) {
    const vertices = [];
    for (const z of [-1, 1]) {
        for (const y of [-1, 1]) {
            for (const x of [-1, 1]) {
                vertices.push(
                    center.Add(
                        orientation.Rotate(new Vector3(
                            x * halfExtents.x,
                            y * halfExtents.y,
                            z * halfExtents.z,
                        )),
                    ),
                );
            }
        }
    }
    return vertices;
}

function TransformBounds(bounds, center, orientation) {
    return Bounds3.FromPoints(
        Bounds3.GetCorners(bounds).map((corner) =>
            center.Add(orientation.Rotate(corner)),
        ),
    );
}
