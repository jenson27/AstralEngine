import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "../../src/math/vector3.js";
import {
    CreateRuntimePhysicsColliderAsset3D,
    MapConvexHullVectors3D,
    MapStaticMeshVectors3D,
    ToJsonVector3,
    ToRuntimeVector3,
} from "../../src/physics/3d/shapes/physics-collider-asset-3d.js";

function CreateJsonAsset() {
    return {
        type: "astral-physics-collider",
        version: 1,
        source: {
            glbAssetId: "model:test",
            sha256: "a".repeat(64),
        },
        convexHulls: [{
            sourcePrimitiveIndex: 0,
            vertices: [
                [0, 0, 0],
                [1, 0, 0],
                [0, 1, 0],
                [0, 0, 1],
            ],
            faces: [
                [0, 2, 1],
                [0, 1, 3],
                [0, 3, 2],
                [1, 2, 3],
            ],
            bounds: {
                minimum: [0, 0, 0],
                maximum: [1, 1, 1],
            },
            volume: 1 / 6,
            centerOfMass: [0.25, 0.25, 0.25],
        }],
        staticMeshes: [{
            sourcePrimitiveIndex: 1,
            vertices: [
                [0, 0, 0],
                [1, 0, 0],
                [0, 1, 0],
                [2, 0, 0],
                [3, 0, 0],
                [2, 1, 0],
            ],
            indices: [0, 1, 2, 3, 4, 5],
            bounds: {
                minimum: [0, 0, 0],
                maximum: [3, 1, 0],
            },
            bvh: {
                bounds: {
                    minimum: [0, 0, 0],
                    maximum: [3, 1, 0],
                },
                left: {
                    bounds: {
                        minimum: [0, 0, 0],
                        maximum: [1, 1, 0],
                    },
                    triangleIndices: [0],
                },
                right: {
                    bounds: {
                        minimum: [2, 0, 0],
                        maximum: [3, 1, 0],
                    },
                    triangleIndices: [1],
                },
            },
            triangleCount: 2,
        }],
    };
}

function AssertRuntimeBounds(bounds, jsonBounds) {
    assert.ok(bounds.minimum instanceof Vector3);
    assert.ok(bounds.maximum instanceof Vector3);
    assert.deepEqual(bounds.minimum.ToArray(), jsonBounds.minimum);
    assert.deepEqual(bounds.maximum.ToArray(), jsonBounds.maximum);
}

function AssertRuntimeBvhVectors(node, jsonNode) {
    AssertRuntimeBounds(node.bounds, jsonNode.bounds);
    if (Array.isArray(jsonNode.triangleIndices)) {
        assert.deepEqual(node.triangleIndices, jsonNode.triangleIndices);
        return;
    }
    AssertRuntimeBvhVectors(node.left, jsonNode.left);
    AssertRuntimeBvhVectors(node.right, jsonNode.right);
}

function AssertRuntimeHullVectors(hull, jsonHull) {
    assert.ok(hull.vertices.every((vertex) => vertex instanceof Vector3));
    assert.deepEqual(hull.vertices.map((vertex) => vertex.ToArray()), jsonHull.vertices);
    AssertRuntimeBounds(hull.bounds, jsonHull.bounds);
    assert.ok(hull.centerOfMass instanceof Vector3);
    assert.deepEqual(hull.centerOfMass.ToArray(), jsonHull.centerOfMass);
}

function AssertRuntimeMeshVectors(mesh, jsonMesh) {
    assert.ok(mesh.vertices.every((vertex) => vertex instanceof Vector3));
    assert.deepEqual(mesh.vertices.map((vertex) => vertex.ToArray()), jsonMesh.vertices);
    AssertRuntimeBounds(mesh.bounds, jsonMesh.bounds);
    AssertRuntimeBvhVectors(mesh.bvh, jsonMesh.bvh);
}

test("maps cooked collider vectors to runtime values and back without changing JSON", () => {
    const asset = CreateJsonAsset();
    const originalJson = JSON.stringify(asset);
    const jsonHull = asset.convexHulls[0];
    const jsonMesh = asset.staticMeshes[0];

    const runtimeHull = MapConvexHullVectors3D(jsonHull, ToRuntimeVector3);
    const runtimeMesh = MapStaticMeshVectors3D(jsonMesh, ToRuntimeVector3);
    AssertRuntimeHullVectors(runtimeHull, jsonHull);
    AssertRuntimeMeshVectors(runtimeMesh, jsonMesh);

    const mappedHull = MapConvexHullVectors3D(runtimeHull, ToJsonVector3);
    const mappedMesh = MapStaticMeshVectors3D(runtimeMesh, ToJsonVector3);
    assert.deepEqual(mappedHull, jsonHull);
    assert.deepEqual(mappedMesh, jsonMesh);
    assert.notStrictEqual(mappedHull, jsonHull);
    assert.notStrictEqual(mappedHull.vertices, jsonHull.vertices);
    assert.notStrictEqual(mappedHull.vertices[0], jsonHull.vertices[0]);
    assert.notStrictEqual(mappedHull.bounds.minimum, jsonHull.bounds.minimum);
    assert.notStrictEqual(mappedHull.centerOfMass, jsonHull.centerOfMass);
    assert.notStrictEqual(mappedMesh, jsonMesh);
    assert.notStrictEqual(mappedMesh.vertices, jsonMesh.vertices);
    assert.notStrictEqual(mappedMesh.bvh, jsonMesh.bvh);
    assert.notStrictEqual(mappedMesh.bvh.left, jsonMesh.bvh.left);
    assert.notStrictEqual(mappedMesh.bvh.right, jsonMesh.bvh.right);

    const runtimeAsset = CreateRuntimePhysicsColliderAsset3D(asset);
    AssertRuntimeHullVectors(runtimeAsset.convexHulls[0], jsonHull);
    AssertRuntimeMeshVectors(runtimeAsset.staticMeshes[0], jsonMesh);
    assert.deepEqual(runtimeAsset, {
        ...asset,
        convexHulls: [runtimeHull],
        staticMeshes: [runtimeMesh],
    });
    assert.equal(JSON.stringify(asset), originalJson);
});
