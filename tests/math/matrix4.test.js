import assert from "node:assert/strict";
import test from "node:test";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Quaternion } from "../../src/math/quaternion.js";

test("builds the same transform matrix from Euler angles and a quaternion", () => {
    const position = [2, -3, 4];
    const rotation = [0.4, -0.8, 1.1];
    const scale = [2, 3, 0.5];
    const quaternion = Quaternion.FromEuler(rotation);
    const eulerMatrix = Matrix4.FromTRS(
        position,
        rotation,
        scale,
    );
    const quaternionMatrix = Matrix4.FromQuaternionTRS(
        position,
        quaternion,
        scale,
    );

    for (let index = 0; index < 16; index += 1) {
        assert.ok(
            Math.abs(eulerMatrix[index] - quaternionMatrix[index]) < 1e-6,
        );
    }
});

test("slerps between orientations while keeping a unit quaternion", () => {
    const start = Quaternion.FromEuler([0, 0, 0]);
    const end = Quaternion.FromEuler([1.1, -1.2, 0.7]);
    const middle = Quaternion.Slerp(start, end, 0.5);

    assert.ok(Math.abs(Math.hypot(...middle) - 1) < 1e-10);
});

test("multiplies parent world matrix by child local matrix", () => {
    const parentWorld = Matrix4.FromTRS(
        [5, 0, 0],
        [0, Math.PI / 2, 0],
        [2, 2, 2],
    );
    const childLocal = Matrix4.FromTRS(
        [0, 0, -1],
        [0, 0, 0],
        [1, 1, 1],
    );
    const world = Matrix4.Multiply(parentWorld, childLocal);

    assert.ok(Math.abs(world[12] - 3) < 1e-6);
    assert.ok(Math.abs(world[13]) < 1e-6);
    assert.ok(Math.abs(world[14]) < 1e-6);
});

test("supports reusing an input matrix as the output", () => {
    const left = Matrix4.FromTRS([5, 0, 0], [0, 0, 0], [1, 1, 1]);
    const right = Matrix4.FromTRS([0, 2, 0], [0, 0, 0], [1, 1, 1]);

    assert.equal(Matrix4.Multiply(left, right, left), left);
    assert.deepEqual(Array.from(left.slice(12, 15)), [5, 2, 0]);
});

test("inverts a camera world matrix into its view matrix", () => {
    const worldMatrix = Matrix4.FromTRS(
        [5, 3, -2],
        [0.2, 0.5, -0.3],
        [2, 3, 4],
    );
    const viewMatrix = Matrix4.ViewFromWorld(worldMatrix);
    const identity = Matrix4.Multiply(worldMatrix, viewMatrix);

    for (let index = 0; index < 16; index += 1) {
        const expected = index % 5 === 0 ? 1 : 0;
        assert.ok(Math.abs(identity[index] - expected) < 1e-5);
    }
});

test("rejects a singular camera world matrix", () => {
    const worldMatrix = Matrix4.FromTRS(
        [0, 0, 0],
        [0, 0, 0],
        [1, 0, 1],
    );

    assert.throws(
        () => Matrix4.ViewFromWorld(worldMatrix),
        /must be invertible/,
    );
});

test("builds identity, projection, and normal matrices", () => {
    assert.deepEqual(
        Array.from(Matrix4.Identity()),
        [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    );

    const perspective = Matrix4.Perspective(Math.PI / 2, 2, 1, 10);
    assert.ok(Math.abs(perspective[0] - 0.5) < 1e-6);
    assert.ok(Math.abs(perspective[5] - 1) < 1e-6);
    assert.ok(Math.abs(perspective[11] + 1) < 1e-6);

    const orthographic = Matrix4.Orthographic(4, 2, 1, 11);
    assert.ok(Math.abs(orthographic[0] - 0.125) < 1e-6);
    assert.ok(Math.abs(orthographic[5] - 0.25) < 1e-6);
    assert.ok(Math.abs(orthographic[10] + 0.1) < 1e-6);

    const world = Matrix4.FromTRS([0, 0, 0], [0, 0, 0], [2, 3, 4]);
    const normal = Matrix4.NormalFromWorld(world);
    assert.ok(Math.abs(normal[0] - 0.5) < 1e-6);
    assert.ok(Math.abs(normal[5] - 1 / 3) < 1e-6);
    assert.ok(Math.abs(normal[10] - 0.25) < 1e-6);

    const shearedWorld = new Float32Array([
        1, 0, 0, 0,
        2, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    ]);
    const shearedNormal = Matrix4.NormalFromWorld(shearedWorld);
    assert.ok(Math.abs(shearedNormal[1] + 2) < 1e-6);
    assert.ok(Math.abs(shearedNormal[8]) < 1e-6);
});

test("creates a view matrix from position and Euler rotation", () => {
    const position = [5, 3, -2];
    const rotation = [0.2, 0.5, -0.3];
    const viewFromTransform = Matrix4.ViewFromTransform(position, rotation);
    const world = Matrix4.FromTRS(position, rotation, [1, 1, 1]);
    const viewFromWorld = Matrix4.ViewFromWorld(world);

    for (let index = 0; index < 16; index += 1) {
        assert.ok(
            Math.abs(viewFromTransform[index] - viewFromWorld[index]) < 1e-6,
        );
    }
});
