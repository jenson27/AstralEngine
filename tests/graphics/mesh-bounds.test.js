import assert from "node:assert/strict";
import test from "node:test";
import { Material } from "../../src/graphics/material.js";
import { CreateCubeMesh } from "../../src/graphics/primitives/cube.js";
import { Mesh } from "../../src/graphics/mesh.js";
import { ModelAsset } from "../../src/graphics/model-asset.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Ray3 } from "../../src/math/ray3.js";
import { Vector3 } from "../../src/math/vector3.js";

test("Mesh.LocalBounds caches and freezes its copied positions", () => {
    const cubeBounds = CreateCubeMesh(2).LocalBounds;

    assert.deepEqual(cubeBounds.minimum.ToArray(), [-1, -1, -1]);
    assert.deepEqual(cubeBounds.maximum.ToArray(), [1, 1, 1]);
    assert.ok(Object.isFrozen(cubeBounds));
    assert.ok(Object.isFrozen(cubeBounds.minimum));
    assert.ok(Object.isFrozen(cubeBounds.maximum));

    const positions = new Float32Array([
        -1, -1, 0,
        1, -1, 0,
        0, 1, 0,
    ]);
    const mesh = new Mesh(positions, new Float32Array(6));
    positions[0] = 10;

    assert.deepEqual(mesh.LocalBounds.minimum.ToArray(), [-1, -1, 0]);
    assert.deepEqual(mesh.LocalBounds.maximum.ToArray(), [1, 1, 0]);
});

test("Mesh.IntersectRay returns the nearest cube hit parameter", () => {
    const mesh = CreateCubeMesh(2);
    const ray = new Ray3(
        new Vector3(0, 0, 5),
        new Vector3(0, 0, -1),
    );

    assert.equal(mesh.IntersectRay(ray), 4);
});

test("Mesh.IntersectRay finds the far face from inside and returns null on a miss", () => {
    const mesh = CreateCubeMesh(2);
    const insideRay = new Ray3(
        new Vector3(0, 0, 0),
        new Vector3(0, 0, -1),
    );
    const missRay = new Ray3(
        new Vector3(3, 0, 5),
        new Vector3(0, 0, -1),
    );

    assert.equal(mesh.IntersectRay(insideRay), 1);
    assert.equal(mesh.IntersectRay(missRay), null);
});

test("Mesh.IntersectRay matches indexed and non-indexed triangle data", () => {
    const positions = new Float32Array([
        -1, -1, 0,
        1, -1, 0,
        0, 1, 0,
    ]);
    const uvs = new Float32Array(6);
    const nonIndexedMesh = new Mesh(positions, uvs);
    const indexedMesh = new Mesh(
        positions,
        uvs,
        null,
        new Uint16Array([0, 1, 2]),
    );
    const ray = new Ray3(
        new Vector3(0, 0, 5),
        new Vector3(0, 0, -1),
    );

    assert.equal(nonIndexedMesh.IntersectRay(ray), 5);
    assert.equal(indexedMesh.IntersectRay(ray), 5);
});

test("ModelAsset.LocalBounds applies each primitive transform", () => {
    const asset = new ModelAsset([
        {
            mesh: CreateCubeMesh(1),
            material: new Material(null),
            transform: Matrix4.FromTRS(
                new Vector3(3, 0, 0),
                new Vector3(),
                new Vector3(1, 1, 1),
            ),
        },
    ]);
    const bounds = asset.LocalBounds;

    assert.deepEqual(bounds.minimum.ToArray(), [2.5, -0.5, -0.5]);
    assert.deepEqual(bounds.maximum.ToArray(), [3.5, 0.5, 0.5]);
    assert.ok(Object.isFrozen(bounds));
    assert.ok(Object.isFrozen(bounds.minimum));
    assert.ok(Object.isFrozen(bounds.maximum));
});
