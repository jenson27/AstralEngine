import assert from "node:assert/strict";
import test from "node:test";
import { Quaternion } from "../../src/math/quaternion.js";
import { Vector3 } from "../../src/math/vector3.js";

function AssertClose(actual, expected, epsilon = 1e-6) {
    const values = actual.ToArray();
    assert.equal(values.length, expected.length);
    for (let index = 0; index < values.length; index += 1) {
        assert.ok(Math.abs(values[index] - expected[index]) < epsilon);
    }
}

test("converts Euler angles, rotates vectors, and interpolates orientations", () => {
    const quarterTurn = Quaternion.FromEuler(new Vector3(0, 0, Math.PI / 2));
    AssertClose(quarterTurn, [0, 0, Math.SQRT1_2, Math.SQRT1_2]);
    AssertClose(quarterTurn.Rotate(new Vector3(1, 0, 0)), [0, 1, 0]);
    AssertClose(quarterTurn.InverseRotate(new Vector3(0, 1, 0)), [1, 0, 0]);

    const out = new Quaternion();
    assert.equal(new Quaternion(0, 0, 0, 2).NormalizeInto(out), out);
    AssertClose(out, [0, 0, 0, 1]);
    AssertClose(new Quaternion(0, 0, 0, 0).Normalize(), [0, 0, 0, 1]);

    const middle = Quaternion.FromEuler(new Vector3()).Slerp(
        Quaternion.FromEuler(new Vector3(0, 0, Math.PI)),
        0.5,
    );
    AssertClose(middle, [0, 0, Math.SQRT1_2, Math.SQRT1_2]);
});

test("rotates vectors around an axis with the right-hand rule", () => {
    const positive = Quaternion.FromAxisAngle(Vector3.UnitY, Math.PI / 2);
    AssertClose(
        positive.Rotate(new Vector3(1, 0, 0)),
        [0, 0, -1],
        1e-12,
    );

    const out = new Quaternion();
    assert.equal(
        Quaternion.FromAxisAngleInto(Vector3.UnitY, -Math.PI / 2, out),
        out,
    );
    AssertClose(out.Rotate(new Vector3(1, 0, 0)), [0, 0, 1], 1e-12);
});

test("composes rotations and reports angular motion", () => {
    const quarterTurn = Quaternion.FromEuler(new Vector3(0, 0, Math.PI / 2));
    AssertClose(quarterTurn.ToEuler(), [0, 0, Math.PI / 2]);
    AssertClose(quarterTurn.Multiply(quarterTurn), [0, 0, 1, 0]);
    AssertClose(quarterTurn.Conjugate(), [0, 0, -Math.SQRT1_2, Math.SQRT1_2]);
    AssertClose(quarterTurn.Axes()[0], [0, 1, 0]);
    AssertClose(quarterTurn.Axes()[1], [-1, 0, 0]);

    const integrated = new Quaternion().Integrate(new Vector3(0, 0, 1), 0.1);
    assert.ok(Math.abs(Math.hypot(...integrated.ToArray()) - 1) < 1e-12);
    assert.ok(
        Math.abs(2 * Math.atan2(integrated.z, integrated.w) - 0.1) < 1e-3,
    );
    AssertClose(
        Quaternion.AngularVelocity(new Quaternion(), quarterTurn, 2),
        [0, 0, Math.PI / 4],
    );

    assert.throws(() => quarterTurn.Slerp(quarterTurn, 2), /alpha/);
    assert.throws(
        () => Quaternion.AngularVelocity(new Quaternion(), quarterTurn, 0),
        /delta time must be positive/,
    );
});

test("writes results into a reusable output, even when it is an input", () => {
    const quarterTurn = Quaternion.FromEuler(new Vector3(0, 0, Math.PI / 2));
    const rotation = quarterTurn.Clone();

    assert.equal(rotation.MultiplyInto(quarterTurn, rotation), rotation);
    AssertClose(rotation, [0, 0, 1, 0]);

    const vector = new Vector3(1, 0, 0);
    assert.equal(quarterTurn.RotateInto(vector, vector), vector);
    AssertClose(vector, [0, 1, 0]);
});
