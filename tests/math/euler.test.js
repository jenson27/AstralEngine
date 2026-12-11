import assert from "node:assert/strict";
import test from "node:test";
import { ToEulerNearInto } from "../../src/math/euler.js";
import { Quaternion } from "../../src/math/quaternion.js";
import { Vector3 } from "../../src/math/vector3.js";

function AssertClose(actual, expected, epsilon = 1e-9) {
    const values = actual.ToArray();
    assert.equal(values.length, expected.length);
    for (let index = 0; index < values.length; index += 1) {
        assert.ok(Math.abs(values[index] - expected[index]) < epsilon);
    }
}

function ToRadians(degrees) {
    return degrees * Math.PI / 180;
}

test("keeps Euler angles near the reference across the 180 degree wrap", () => {
    const rotation = new Vector3(0, ToRadians(190), 0);
    const reference = new Vector3(0, ToRadians(170), 0);
    const out = new Vector3();

    assert.equal(
        ToEulerNearInto(Quaternion.FromEuler(rotation), reference, out),
        out,
    );
    AssertClose(out, [0, ToRadians(190), 0]);
    assert.ok(Math.abs(out.y - ToRadians(-170)) > Math.PI);
    assert.ok(Math.abs(out.x - Math.PI) > Math.PI / 2);
});

test("round trips Euler values near their reference away from gimbal lock", () => {
    let randomState = 123456789;
    function NextRandom() {
        randomState = (1664525 * randomState + 1013904223) >>> 0;
        return randomState / 0x100000000;
    }

    for (let index = 0; index < 20; index += 1) {
        const rotation = new Vector3(
            (NextRandom() * 2 - 1) * 4 * Math.PI,
            (NextRandom() * 2 - 1) * ToRadians(85),
            (NextRandom() * 2 - 1) * 4 * Math.PI,
        );
        const actual = ToEulerNearInto(
            Quaternion.FromEuler(rotation),
            rotation,
            new Vector3(),
        );

        AssertClose(actual, rotation.ToArray());
    }
});

test("preserves whole-turn shifts in the reference", () => {
    const rotation = new Vector3(0.2, -0.4, 1.1);
    const twoPi = 2 * Math.PI;
    const reference = new Vector3(
        rotation.x + twoPi,
        rotation.y,
        rotation.z - twoPi,
    );

    const actual = ToEulerNearInto(
        Quaternion.FromEuler(rotation),
        reference,
        new Vector3(),
    );

    AssertClose(actual, reference.ToArray());
});

test("both Euler forms describe the same quaternion rotation", () => {
    const candidateA = new Vector3(0.2, 0.4, -1.1);
    const candidateB = new Vector3(
        candidateA.x + Math.PI,
        Math.PI - candidateA.y,
        candidateA.z + Math.PI,
    );
    const quaternionA = Quaternion.FromEuler(candidateA);
    const quaternionB = Quaternion.FromEuler(candidateB);
    const dot =
        quaternionA.x * quaternionB.x +
        quaternionA.y * quaternionB.y +
        quaternionA.z * quaternionB.z +
        quaternionA.w * quaternionB.w;

    assert.ok(Math.abs(Math.abs(dot) - 1) < 1e-12);
});
