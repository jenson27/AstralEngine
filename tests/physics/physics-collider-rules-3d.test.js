import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "../../src/math/vector3.js";
import {
    NormalizeColliderShape3D,
    NormalizeColliderWithoutGeometry3D,
} from "../../src/physics/3d/physics-collider-rules-3d.js";

test("normalizes collider shapes from arrays and Vector3 values", () => {
    const arrayInput = {
        shape: "box",
        halfExtents: [1, 2, 3],
        offset: [4, 5, 6],
        rotation: [0.1, 0.2, 0.3],
    };
    const vectorInput = {
        ...arrayInput,
        halfExtents: new Vector3(1, 2, 3),
        offset: new Vector3(4, 5, 6),
        rotation: new Vector3(0.1, 0.2, 0.3),
    };
    const arrayResult = NormalizeColliderShape3D(arrayInput, 0);
    const vectorResult = NormalizeColliderShape3D(vectorInput, 0);

    assert.deepEqual(vectorResult, arrayResult);
    for (const field of ["halfExtents", "offset", "rotation"]) {
        assert.notStrictEqual(arrayResult[field], arrayInput[field]);
        assert.notStrictEqual(vectorResult[field], vectorInput[field]);
    }

    const arrayVertices = [
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
    ];
    const vectorVertices = arrayVertices.map((values) => Vector3.FromArray(values));
    const arrayConvex = NormalizeColliderShape3D({
        shape: "convex",
        vertices: arrayVertices,
    }, 0);
    const vectorConvex = NormalizeColliderShape3D({
        shape: "convex",
        vertices: vectorVertices,
    }, 0);
    assert.deepEqual(vectorConvex, arrayConvex);
    assert.ok(arrayConvex.vertices.every((vertex) => vertex instanceof Vector3));
    for (let index = 0; index < arrayVertices.length; index += 1) {
        assert.notStrictEqual(arrayConvex.vertices[index], arrayVertices[index]);
        assert.notStrictEqual(vectorConvex.vertices[index], vectorVertices[index]);
    }

    assert.deepEqual(NormalizeColliderShape3D({
        shape: "sphere",
        radius: 1,
    }, 0), {
        shape: "sphere",
        radius: 1,
        offset: new Vector3(),
        rotation: new Vector3(),
        friction: 0.5,
        restitution: 0,
        isTrigger: false,
        layer: 0,
        collisionMask: 0xffffffff,
    });

    assert.throws(
        () => NormalizeColliderShape3D({
            shape: "box",
            halfExtents: [1, 0, 1],
        }, 0),
        /half extents must contain three positive finite numbers/,
    );
    assert.throws(
        () => NormalizeColliderShape3D({
            shape: "sphere",
            radius: 1,
            offset: [Number.NaN, 0, 0],
        }, 0),
        /offset must contain three finite numbers/,
    );
    assert.throws(
        () => NormalizeColliderShape3D({
            shape: "convex",
            vertices: [
                [Number.NaN, 0, 0],
                [1, 0, 0],
                [0, 1, 0],
                [0, 0, 1],
            ],
        }, 0),
        /vertex 0 must contain three finite numbers/,
    );

    const physicsAssetId = "physics:test";
    const physicsAssetHandle = {
        AssetId: physicsAssetId,
        Current: {
            type: "astral-physics-collider",
            version: 1,
            convexHulls: [{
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
            staticMeshes: [],
        },
    };
    const cookedResult = NormalizeColliderShape3D({
        shape: "convex",
        physicsAssetId,
        geometryIndex: 0,
        physicsAssetHandle,
    }, 0);

    assert.equal(cookedResult.physicsAssetId, physicsAssetId);
    assert.equal(cookedResult.geometryIndex, 0);
    assert.equal(cookedResult.physicsAssetHandle, physicsAssetHandle);
    assert.equal(Object.hasOwn(cookedResult, "vertices"), false);
});

test("normalizes body colliders without copying geometry", () => {
    const vertices = [
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
    ];
    const convex = NormalizeColliderWithoutGeometry3D({
        shape: "convex",
        vertices,
        indices: [0, 1, 2],
        offset: [1, 2, 3],
        rotation: [0.1, 0.2, 0.3],
        friction: 0.25,
        restitution: 0.75,
        isTrigger: true,
        layer: 2,
        collisionMask: 16,
    }, 0);

    for (const field of [
        "shape",
        "offset",
        "rotation",
        "friction",
        "restitution",
        "isTrigger",
        "layer",
        "collisionMask",
    ]) {
        assert.equal(Object.hasOwn(convex, field), true);
    }
    assert.equal(Object.hasOwn(convex, "vertices"), false);
    assert.equal(Object.hasOwn(convex, "indices"), false);
    assert.deepEqual(convex.offset.ToArray(), [1, 2, 3]);
    assert.deepEqual(convex.rotation.ToArray(), [0.1, 0.2, 0.3]);

    const staticMesh = NormalizeColliderWithoutGeometry3D({
        shape: "staticMesh",
        vertices: vertices.slice(0, 3),
        indices: [0, 1, 2],
    }, 1);
    assert.equal(Object.hasOwn(staticMesh, "vertices"), false);
    assert.equal(Object.hasOwn(staticMesh, "indices"), false);

    const physicsAssetId = "physics:test";
    const physicsAssetHandle = {
        AssetId: physicsAssetId,
        Current: {
            type: "astral-physics-collider",
            version: 1,
            convexHulls: [{
                vertices,
                faces: [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]],
                bounds: { minimum: [0, 0, 0], maximum: [1, 1, 1] },
                volume: 1 / 6,
                centerOfMass: [0.25, 0.25, 0.25],
            }],
            staticMeshes: [],
        },
    };
    const cooked = NormalizeColliderWithoutGeometry3D({
        shape: "convex",
        physicsAssetId,
        geometryIndex: 0,
        physicsAssetHandle,
    }, 2);
    for (const field of [
        "physicsAssetId",
        "geometryIndex",
        "physicsAssetHandle",
    ]) {
        assert.equal(Object.hasOwn(cooked, field), false);
    }

    const inputHalfExtents = new Vector3(1, 2, 3);
    const box = NormalizeColliderWithoutGeometry3D({
        shape: "box",
        halfExtents: inputHalfExtents,
    }, 3);
    assert.ok(box.halfExtents instanceof Vector3);
    assert.notStrictEqual(box.halfExtents, inputHalfExtents);

    const sphere = NormalizeColliderWithoutGeometry3D({
        shape: "sphere",
        radius: 1.5,
    }, 4);
    assert.equal(sphere.radius, 1.5);

    assert.throws(() => NormalizeColliderWithoutGeometry3D({
        shape: "convex",
        vertices: [[Number.NaN, 0, 0], ...vertices.slice(1)],
    }, 5), /vertex 0 must contain three finite numbers/);
});
