import assert from "node:assert/strict";
import test from "node:test";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Quaternion } from "../../src/math/quaternion.js";
import { Vector3 } from "../../src/math/vector3.js";

test("builds the same transform matrix from Euler angles and a quaternion", () => {
    const position = new Vector3(2, -3, 4);
    const rotation = new Vector3(0.4, -0.8, 1.1);
    const scale = new Vector3(2, 3, 0.5);
    const quaternion = Quaternion.FromEuler(rotation);
    const eulerMatrix = Matrix4.FromTRS(
        position,
        rotation,
        scale,
    ).elements;
    const quaternionMatrix = Matrix4.FromQuaternionTRS(
        position,
        quaternion,
        scale,
    ).elements;

    for (let index = 0; index < 16; index += 1) {
        assert.ok(
            Math.abs(eulerMatrix[index] - quaternionMatrix[index]) < 1e-6,
        );
    }
});

test("transforms directions by rotation and scale without translation", () => {
    const matrix = Matrix4.FromTRS(
        new Vector3(100, 200, 300),
        new Vector3(0, 0, Math.PI / 2),
        new Vector3(2, 3, 4),
    );

    const result = matrix.TransformDirection(new Vector3(1, 2, 3));

    assert.ok(Math.abs(result.x + 6) < 1e-6);
    assert.ok(Math.abs(result.y - 2) < 1e-6);
    assert.ok(Math.abs(result.z - 12) < 1e-6);
});

test("transforms points with translation and keeps directions translation-free", () => {
    const matrix = Matrix4.FromTRS(
        new Vector3(5, 6, 7),
        new Vector3(),
        new Vector3(2, 3, 4),
    );
    const point = new Vector3(1, 2, 3);
    const out = new Vector3();

    assert.equal(matrix.TransformPointInto(point, out), out);
    assert.deepEqual(out.ToArray(), [7, 12, 19]);
    assert.deepEqual(matrix.TransformPoint(point).ToArray(), [7, 12, 19]);

    assert.equal(matrix.TransformPointInto(point, point), point);
    assert.deepEqual(point.ToArray(), [7, 12, 19]);

    const direction = new Vector3(1, 2, 3);
    matrix.TransformDirectionInto(direction, direction);
    assert.deepEqual(direction.ToArray(), [2, 6, 12]);
});

test("transforms a direction when the output aliases the input", () => {
    const matrix = Matrix4.FromTRS(
        new Vector3(100, 200, 300),
        new Vector3(0, 0, Math.PI / 2),
        new Vector3(2, 3, 4),
    );
    const direction = new Vector3(1, 2, 3);

    assert.equal(matrix.TransformDirectionInto(direction, direction), direction);
    assert.ok(Math.abs(direction.x + 6) < 1e-6);
    assert.ok(Math.abs(direction.y - 2) < 1e-6);
    assert.ok(Math.abs(direction.z - 12) < 1e-6);
});

test("slerps between orientations while keeping a unit quaternion", () => {
    const start = Quaternion.FromEuler(new Vector3());
    const end = Quaternion.FromEuler(new Vector3(1.1, -1.2, 0.7));
    const middle = start.Slerp(end, 0.5);

    assert.ok(Math.abs(Math.hypot(...middle.ToArray()) - 1) < 1e-10);
});

test("multiplies parent world matrix by child local matrix", () => {
    const parentWorld = Matrix4.FromTRS(
        new Vector3(5, 0, 0),
        new Vector3(0, Math.PI / 2, 0),
        new Vector3(2, 2, 2),
    );
    const childLocal = Matrix4.FromTRS(
        new Vector3(0, 0, -1),
        new Vector3(),
        new Vector3(1, 1, 1),
    );
    const world = parentWorld.Multiply(childLocal).elements;

    assert.ok(Math.abs(world[12] - 3) < 1e-6);
    assert.ok(Math.abs(world[13]) < 1e-6);
    assert.ok(Math.abs(world[14]) < 1e-6);
});

test("supports reusing an input matrix as the output", () => {
    const unitScale = new Vector3(1, 1, 1);
    const left = Matrix4.FromTRS(new Vector3(5, 0, 0), new Vector3(), unitScale);
    const right = Matrix4.FromTRS(new Vector3(0, 2, 0), new Vector3(), unitScale);

    assert.equal(left.MultiplyInto(right, left), left);
    assert.deepEqual(Array.from(left.elements.slice(12, 15)), [5, 2, 0]);
});

test("inverts a camera world matrix into its view matrix", () => {
    const worldMatrix = Matrix4.FromTRS(
        new Vector3(5, 3, -2),
        new Vector3(0.2, 0.5, -0.3),
        new Vector3(2, 3, 4),
    );
    const viewMatrix = Matrix4.ViewFromWorld(worldMatrix);
    const identity = worldMatrix.Multiply(viewMatrix).elements;

    for (let index = 0; index < 16; index += 1) {
        const expected = index % 5 === 0 ? 1 : 0;
        assert.ok(Math.abs(identity[index] - expected) < 1e-5);
    }
});

test("inverts an affine matrix with rotation, scale, and translation", () => {
    const matrix = Matrix4.FromTRS(
        new Vector3(5, -3, 2),
        new Vector3(0.4, -0.8, 1.1),
        new Vector3(2, 3, 0.5),
    );
    const inverse = new Matrix4();

    assert.equal(Matrix4.InvertAffineInto(matrix, inverse), inverse);

    const identity = inverse.Multiply(matrix).elements;
    for (let index = 0; index < 16; index += 1) {
        const expected = index % 5 === 0 ? 1 : 0;
        assert.ok(Math.abs(identity[index] - expected) < 1e-6);
    }
});

test("rejects a singular camera world matrix", () => {
    const worldMatrix = Matrix4.FromTRS(
        new Vector3(),
        new Vector3(),
        new Vector3(1, 0, 1),
    );

    assert.throws(
        () => Matrix4.ViewFromWorld(worldMatrix),
        {
            name: "RangeError",
            message: "Camera world matrix must be invertible.",
        },
    );
});

test("returns null for a singular affine matrix without changing output", () => {
    const matrix = Matrix4.FromTRS(
        new Vector3(),
        new Vector3(),
        new Vector3(1, 0, 1),
    );
    const out = Matrix4.FromTRS(
        new Vector3(3, 4, 5),
        new Vector3(),
        new Vector3(2, 2, 2),
    );
    const before = out.ToArray();

    assert.equal(Matrix4.InvertAffineInto(matrix, out), null);
    assert.deepEqual(out.ToArray(), before);
});

test("rejects an output that aliases the world matrix", () => {
    const worldMatrix = Matrix4.FromTRS(
        new Vector3(1, 2, 3),
        new Vector3(0.1, 0.2, 0.3),
        new Vector3(1, 1, 1),
    );

    assert.throws(
        () => Matrix4.ViewFromWorldInto(worldMatrix, worldMatrix),
        /must not alias/,
    );
    assert.throws(
        () => Matrix4.InvertAffineInto(worldMatrix, worldMatrix),
        /must not alias/,
    );
    assert.throws(
        () => Matrix4.NormalFromWorldInto(worldMatrix, worldMatrix),
        /must not alias/,
    );
});

test("builds identity, projection, and normal matrices", () => {
    assert.deepEqual(
        Array.from(Matrix4.Identity().elements),
        [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    );

    const perspective = Matrix4.Perspective(Math.PI / 2, 2, 1, 10).elements;
    assert.ok(Math.abs(perspective[0] - 0.5) < 1e-6);
    assert.ok(Math.abs(perspective[5] - 1) < 1e-6);
    assert.ok(Math.abs(perspective[11] + 1) < 1e-6);

    const orthographic = Matrix4.Orthographic(4, 2, 1, 11).elements;
    assert.ok(Math.abs(orthographic[0] - 0.125) < 1e-6);
    assert.ok(Math.abs(orthographic[5] - 0.25) < 1e-6);
    assert.ok(Math.abs(orthographic[10] + 0.1) < 1e-6);

    const world = Matrix4.FromTRS(
        new Vector3(),
        new Vector3(),
        new Vector3(2, 3, 4),
    );
    const normal = Matrix4.NormalFromWorld(world).elements;
    assert.ok(Math.abs(normal[0] - 0.5) < 1e-6);
    assert.ok(Math.abs(normal[5] - 1 / 3) < 1e-6);
    assert.ok(Math.abs(normal[10] - 0.25) < 1e-6);

    const shearedWorld = Matrix4.FromArray([
        1, 0, 0, 0,
        2, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    ]);
    const shearedNormal = Matrix4.NormalFromWorld(shearedWorld).elements;
    assert.ok(Math.abs(shearedNormal[1] + 2) < 1e-6);
    assert.ok(Math.abs(shearedNormal[8]) < 1e-6);
});

test("creates a view matrix from position and Euler rotation", () => {
    const position = new Vector3(5, 3, -2);
    const rotation = new Vector3(0.2, 0.5, -0.3);
    const viewFromTransform = Matrix4.ViewFromTransform(position, rotation).elements;
    const world = Matrix4.FromTRS(position, rotation, new Vector3(1, 1, 1));
    const viewFromWorld = Matrix4.ViewFromWorld(world).elements;

    for (let index = 0; index < 16; index += 1) {
        assert.ok(
            Math.abs(viewFromTransform[index] - viewFromWorld[index]) < 1e-6,
        );
    }
});

test("copies and clones matrices without sharing storage", () => {
    const source = Matrix4.FromTRS(
        new Vector3(1, 2, 3),
        new Vector3(),
        new Vector3(1, 1, 1),
    );
    const clone = source.Clone();
    assert.notEqual(clone.elements, source.elements);
    assert.deepEqual(clone.ToArray(), source.ToArray());

    const target = new Matrix4();
    assert.equal(target.CopyFrom(source), target);
    assert.deepEqual(target.ToArray(), source.ToArray());
});
