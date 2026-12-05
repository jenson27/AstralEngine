import assert from "node:assert/strict";
import test from "node:test";
import { Quaternion } from "../../src/math/quaternion.js";

function AssertClose(actual, expected, epsilon = 1e-6) {
    assert.equal(actual.length, expected.length);
    for (let index = 0; index < actual.length; index += 1) {
        assert.ok(Math.abs(actual[index] - expected[index]) < epsilon);
    }
}

test("converts Euler angles, rotates vectors, and interpolates orientations", () => {
    const quarterTurn = Quaternion.FromEuler([0, 0, Math.PI / 2]);
    AssertClose(quarterTurn, [0, 0, Math.SQRT1_2, Math.SQRT1_2]);
    AssertClose(Quaternion.Rotate(quarterTurn, [1, 0, 0]), [0, 1, 0]);
    AssertClose(Quaternion.InverseRotate(quarterTurn, [0, 1, 0]), [1, 0, 0]);

    const out = new Array(4);
    assert.equal(Quaternion.Normalize([0, 0, 0, 2], out), out);
    AssertClose(out, [0, 0, 0, 1]);

    const middle = Quaternion.Slerp(
        Quaternion.FromEuler([0, 0, 0]),
        Quaternion.FromEuler([0, 0, Math.PI]),
        0.5,
    );
    AssertClose(middle, [0, 0, Math.SQRT1_2, Math.SQRT1_2]);
});

test("composes rotations and reports angular motion", () => {
    const quarterTurn = Quaternion.FromEuler([0, 0, Math.PI / 2]);
    AssertClose(Quaternion.ToEuler(quarterTurn), [0, 0, Math.PI / 2]);
    AssertClose(Quaternion.Multiply(quarterTurn, quarterTurn), [0, 0, 1, 0]);
    AssertClose(
        Quaternion.Conjugate(quarterTurn),
        [0, 0, -Math.SQRT1_2, Math.SQRT1_2],
    );
    AssertClose(Quaternion.Axes(quarterTurn)[0], [0, 1, 0]);
    AssertClose(Quaternion.Axes(quarterTurn)[1], [-1, 0, 0]);

    const integrated = Quaternion.Integrate([0, 0, 0, 1], [0, 0, 1], 0.1);
    assert.ok(Math.abs(Math.hypot(...integrated) - 1) < 1e-12);
    assert.ok(
        Math.abs(2 * Math.atan2(integrated[2], integrated[3]) - 0.1) < 1e-3,
    );
    AssertClose(
        Quaternion.AngularVelocity(
            [0, 0, 0, 1],
            quarterTurn,
            2,
        ),
        [0, 0, Math.PI / 4],
    );

    assert.throws(() => Quaternion.Slerp(quarterTurn, quarterTurn, 2), /alpha/);
});
