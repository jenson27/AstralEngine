import { Vector3 } from "../../../math/vector3.js";
function ValidateVector3(value, name) {
    if (
        !Array.isArray(value) ||
        value.length !== 3 ||
        !value.every(Number.isFinite)
    ) {
        throw new TypeError(`${name} must contain three finite numbers.`);
    }
}

function ValidateBounds(bounds, name) {
    if (!bounds || typeof bounds !== "object") {
        throw new TypeError(`${name} bounds must be an object.`);
    }
    ValidateVector3(bounds.minimum, `${name} minimum bounds`);
    ValidateVector3(bounds.maximum, `${name} maximum bounds`);
    if (bounds.minimum.some((value, axis) => value > bounds.maximum[axis])) {
        throw new RangeError(`${name} bounds minimum must not exceed maximum.`);
    }
}

function ValidateVertices(vertices, name, minimumCount) {
    if (!Array.isArray(vertices) || vertices.length < minimumCount) {
        throw new TypeError(`${name} needs at least ${minimumCount} vertices.`);
    }
    vertices.forEach((vertex, index) =>
        ValidateVector3(vertex, `${name} vertex ${index}`),
    );
}

function ValidatePrimitiveIndex(value, name) {
    if (!Number.isSafeInteger(value) || value < 0) {
        throw new TypeError(`${name} must be a non-negative safe integer.`);
    }
}

function ValidateConvexHull(hull, index) {
    const name = `Convex hull ${index}`;
    if (!hull || typeof hull !== "object") {
        throw new TypeError(`${name} must be an object.`);
    }
    ValidatePrimitiveIndex(hull.sourcePrimitiveIndex, `${name} source primitive index`);
    ValidateVertices(hull.vertices, name, 4);
    if (!Array.isArray(hull.faces) || hull.faces.length < 4) {
        throw new TypeError(`${name} needs at least four triangle faces.`);
    }
    hull.faces.forEach((face, faceIndex) => {
        if (
            !Array.isArray(face) ||
            face.length !== 3 ||
            !face.every(
                (vertexIndex) =>
                    Number.isSafeInteger(vertexIndex) &&
                    vertexIndex >= 0 &&
                    vertexIndex < hull.vertices.length,
            )
        ) {
            throw new TypeError(`${name} face ${faceIndex} must contain three valid vertex indices.`);
        }
    });
    ValidateBounds(hull.bounds, name);
    if (!Number.isFinite(hull.volume) || hull.volume <= 0) {
        throw new RangeError(`${name} volume must be greater than zero.`);
    }
    ValidateVector3(hull.centerOfMass, `${name} center of mass`);
}

function ValidateBvh(node, triangleCount, visitedTriangles, name) {
    if (!node || typeof node !== "object") {
        throw new TypeError(`${name} node must be an object.`);
    }
    ValidateBounds(node.bounds, name);
    if (Array.isArray(node.triangleIndices)) {
        if (
            node.triangleIndices.length === 0 ||
            node.triangleIndices.length > 8 ||
            !node.triangleIndices.every(
                (index) =>
                    Number.isSafeInteger(index) &&
                    index >= 0 &&
                    index < triangleCount,
            )
        ) {
            throw new TypeError(`${name} leaf must contain one to eight valid triangle indices.`);
        }
        for (const index of node.triangleIndices) {
            if (visitedTriangles.has(index)) {
                throw new TypeError(`${name} contains a duplicate triangle index.`);
            }
            visitedTriangles.add(index);
        }
        return;
    }
    if (!node.left || !node.right) {
        throw new TypeError(`${name} internal node must have left and right children.`);
    }
    ValidateBvh(node.left, triangleCount, visitedTriangles, `${name} left`);
    ValidateBvh(node.right, triangleCount, visitedTriangles, `${name} right`);
}

function ValidateStaticMesh(mesh, index) {
    const name = `Static mesh ${index}`;
    if (!mesh || typeof mesh !== "object") {
        throw new TypeError(`${name} must be an object.`);
    }
    ValidatePrimitiveIndex(mesh.sourcePrimitiveIndex, `${name} source primitive index`);
    ValidateVertices(mesh.vertices, name, 3);
    if (
        !Array.isArray(mesh.indices) ||
        mesh.indices.length < 3 ||
        mesh.indices.length % 3 !== 0 ||
        !mesh.indices.every(
            (vertexIndex) =>
                Number.isSafeInteger(vertexIndex) &&
                vertexIndex >= 0 &&
                vertexIndex < mesh.vertices.length,
        )
    ) {
        throw new TypeError(`${name} indices must contain valid triangles.`);
    }
    const triangleCount = mesh.indices.length / 3;
    if (mesh.triangleCount !== triangleCount) {
        throw new RangeError(`${name} triangle count does not match its indices.`);
    }
    ValidateBounds(mesh.bounds, name);
    const visitedTriangles = new Set();
    ValidateBvh(mesh.bvh, triangleCount, visitedTriangles, `${name} BVH`);
    if (visitedTriangles.size !== triangleCount) {
        throw new RangeError(`${name} BVH must contain every triangle exactly once.`);
    }
}

function ValidatePhysicsColliderAssetFields(asset) {
    if (
        !asset ||
        typeof asset !== "object" ||
        Array.isArray(asset) ||
        asset.type !== "astral-physics-collider" ||
        asset.version !== 1
    ) {
        throw new TypeError("Physics collider asset must use format version 1.");
    }
    if (
        !asset.source ||
        typeof asset.source.glbAssetId !== "string" ||
        asset.source.glbAssetId.trim() === "" ||
        !/^[a-f0-9]{64}$/.test(asset.source.sha256 ?? "")
    ) {
        throw new TypeError("Physics collider source must identify a GLB asset and SHA-256 hash.");
    }
    if (!Array.isArray(asset.convexHulls) || !Array.isArray(asset.staticMeshes)) {
        throw new TypeError("Physics collider asset must contain hull and mesh arrays.");
    }
    if (asset.convexHulls.length + asset.staticMeshes.length === 0) {
        throw new TypeError("Physics collider asset must contain cooked geometry.");
    }
}

function ValidateColliderGeometryCollection(geometries, validateGeometry, primitiveIndices) {
    for (const [index, geometry] of geometries.entries()) {
        validateGeometry(geometry, index);
        if (primitiveIndices.has(geometry.sourcePrimitiveIndex)) {
            throw new TypeError("A GLB primitive can produce only one cooked collider shape.");
        }
        primitiveIndices.add(geometry.sourcePrimitiveIndex);
    }
}

export function ValidatePhysicsColliderAsset3D(asset) {
    ValidatePhysicsColliderAssetFields(asset);

    const primitiveIndices = new Set();
    ValidateColliderGeometryCollection(asset.convexHulls, ValidateConvexHull, primitiveIndices);
    ValidateColliderGeometryCollection(asset.staticMeshes, ValidateStaticMesh, primitiveIndices);

    return asset;
}

function MapBoundsVectors(bounds, mapVector) {
    return {
        minimum: mapVector(bounds.minimum),
        maximum: mapVector(bounds.maximum),
    };
}

function MapBvhNodeVectors(node, mapVector) {
    const bounds = MapBoundsVectors(node.bounds, mapVector);
    if (Array.isArray(node.triangleIndices)) {
        return { ...node, bounds };
    }
    return {
        ...node,
        bounds,
        left: MapBvhNodeVectors(node.left, mapVector),
        right: MapBvhNodeVectors(node.right, mapVector),
    };
}

// Returns a copy of a convex hull with each vector passed through mapVector.
export function MapConvexHullVectors3D(hull, mapVector) {
    return {
        ...hull,
        vertices: hull.vertices.map((vertex) => mapVector(vertex)),
        bounds: MapBoundsVectors(hull.bounds, mapVector),
        centerOfMass: mapVector(hull.centerOfMass),
    };
}

// Returns a copy of a static mesh with each vector passed through mapVector.
export function MapStaticMeshVectors3D(mesh, mapVector) {
    return {
        ...mesh,
        vertices: mesh.vertices.map((vertex) => mapVector(vertex)),
        bounds: MapBoundsVectors(mesh.bounds, mapVector),
        bvh: MapBvhNodeVectors(mesh.bvh, mapVector),
    };
}

// Converts an [x, y, z] array from a cooked file to a Vector3.
export function ToRuntimeVector3(values) {
    return Vector3.FromArray(values);
}

// Converts a Vector3 to an [x, y, z] array for a cooked file.
export function ToJsonVector3(vector) {
    return vector.ToArray();
}

// Converts a validated JSON asset to the in-memory form with Vector3 values.
// Faces, indices, and scalar fields stay unchanged.
export function CreateRuntimePhysicsColliderAsset3D(asset) {
    return {
        ...asset,
        convexHulls: asset.convexHulls.map((hull) =>
            MapConvexHullVectors3D(hull, ToRuntimeVector3),
        ),
        staticMeshes: asset.staticMeshes.map((mesh) =>
            MapStaticMeshVectors3D(mesh, ToRuntimeVector3),
        ),
    };
}
export function GetPhysicsColliderGeometry3D(asset, shape, geometryIndex) {
    if (
        !asset ||
        asset.type !== "astral-physics-collider" ||
        asset.version !== 1
    ) {
        throw new TypeError("Physics collider geometry requires a version 1 asset.");
    }
    if (!Number.isSafeInteger(geometryIndex) || geometryIndex < 0) {
        throw new RangeError("Physics collider geometry index must be a non-negative integer.");
    }
    const collection = shape === "convex"
        ? asset.convexHulls
        : shape === "staticMesh"
            ? asset.staticMeshes
            : null;
    if (!collection) {
        throw new TypeError("Cooked collider shape must be convex or static mesh.");
    }
    const geometry = collection[geometryIndex];
    if (!geometry) {
        throw new RangeError(`Physics collider ${shape} index ${geometryIndex} does not exist.`);
    }
    return geometry;
}
