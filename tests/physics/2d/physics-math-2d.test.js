import assert from "node:assert/strict";
import test from "node:test";

import {
    AabbContains2D,
    AabbOverlaps2D,
    AabbPerimeter2D,
    AabbUnion2D,
    Cross2D,
    CrossSV2D,
    CrossVS2D,
    GetRotAngle2D,
    IntegrateRotation2D,
    InvMulRot2D,
    InvMulTransforms2D,
    InvRotateVector2D,
    InvTransformPoint2D,
    LeftPerp2D,
    MakeRot2D,
    MulRot2D,
    MulTransforms2D,
    RelativeAngle2D,
    RightPerp2D,
    RotateVector2D,
    TransformPoint2D,
} from "../../../src/physics/2d/physics-math-2d.js";

const Near = (actual, expected, tolerance = 1e-12) =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not near ${expected}`);

test("makes and reads rotations and integrates rotation in place", () => {
    const rotation = { c: 0, s: 0 };
    assert.strictEqual(MakeRot2D(Math.PI / 2, rotation), rotation);
    Near(rotation.c, 0, 1e-4);
    Near(rotation.s, 1, 1e-4);
    Near(GetRotAngle2D(rotation), Math.PI / 2, 1e-4);

    const integrated = { c: 1, s: 0 };
    assert.strictEqual(IntegrateRotation2D(integrated, 1, integrated), integrated);
    Near(integrated.c, Math.SQRT1_2);
    Near(integrated.s, Math.SQRT1_2);
});

test("multiplies rotations and computes relative angles", () => {
    const quarterTurn = { c: 0, s: 1 };
    const halfTurn = { c: -1, s: 0 };
    const product = { c: 0, s: 0 };
    assert.strictEqual(MulRot2D(quarterTurn, quarterTurn, product), product);
    assert.deepEqual(product, halfTurn);

    const relative = { c: 0, s: 0 };
    InvMulRot2D(quarterTurn, halfTurn, relative);
    assert.deepEqual(relative, quarterTurn);
    Near(RelativeAngle2D(quarterTurn, halfTurn), Math.PI / 2, 1e-4);
});

test("rotates vectors, computes perpendiculars, and supports aliased outputs", () => {
    const rotation = { c: 0, s: 1 };
    const vector = { x: 2, y: 3 };
    assert.strictEqual(RotateVector2D(rotation, vector, vector), vector);
    assert.deepEqual(vector, { x: -3, y: 2 });

    const inverse = { x: 0, y: 0 };
    InvRotateVector2D(rotation, vector, inverse);
    assert.deepEqual(inverse, { x: 2, y: 3 });
    assert.deepEqual(CrossSV2D(2, { x: 3, y: 4 }, { x: 0, y: 0 }), { x: -8, y: 6 });
    assert.deepEqual(CrossVS2D({ x: 3, y: 4 }, 2, { x: 0, y: 0 }), { x: 8, y: -6 });
    assert.equal(Cross2D({ x: 3, y: 4 }, { x: 2, y: 1 }), -5);
    assert.deepEqual(LeftPerp2D({ x: 3, y: 4 }, { x: 0, y: 0 }), { x: -4, y: 3 });
    assert.deepEqual(RightPerp2D({ x: 3, y: 4 }, { x: 0, y: 0 }), { x: 4, y: -3 });
});

test("transforms points and composes transforms in place", () => {
    const transform = { p: { x: 5, y: -2 }, q: { c: 0, s: 1 } };
    const point = { x: 2, y: 3 };
    assert.strictEqual(TransformPoint2D(transform, point, point), point);
    assert.deepEqual(point, { x: 2, y: 0 });

    const local = { x: 2, y: 3 };
    InvTransformPoint2D(transform, point, local);
    assert.deepEqual(local, { x: 2, y: 3 });

    const left = { p: { x: 5, y: -2 }, q: { c: 0, s: 1 } };
    const right = { p: { x: 2, y: 3 }, q: { c: 0, s: 1 } };
    MulTransforms2D(left, right, left);
    assert.deepEqual(left, { p: { x: 2, y: 0 }, q: { c: -1, s: 0 } });

    const relative = { p: { x: 0, y: 0 }, q: { c: 0, s: 0 } };
    InvMulTransforms2D(
        { p: { x: 5, y: -2 }, q: { c: 0, s: 1 } },
        { p: { x: 2, y: 0 }, q: { c: -1, s: 0 } },
        relative,
    );
    assert.deepEqual(relative, { p: { x: 2, y: 3 }, q: { c: 0, s: 1 } });
});

test("tests and combines axis-aligned bounds", () => {
    const first = { lowerBound: { x: 0, y: 1 }, upperBound: { x: 3, y: 4 } };
    const touching = { lowerBound: { x: 3, y: 3 }, upperBound: { x: 5, y: 5 } };
    const separate = { lowerBound: { x: 3.01, y: 4 }, upperBound: { x: 5, y: 5 } };

    assert.equal(AabbOverlaps2D(first, touching), true);
    assert.equal(AabbOverlaps2D(first, separate), false);
    assert.equal(AabbContains2D(first, { lowerBound: { x: 1, y: 2 }, upperBound: { x: 3, y: 4 } }), true);
    assert.equal(AabbContains2D(first, touching), false);
    assert.strictEqual(AabbUnion2D(first, touching, first), first);
    assert.deepEqual(first, { lowerBound: { x: 0, y: 1 }, upperBound: { x: 5, y: 5 } });
    assert.equal(AabbPerimeter2D(first), 18);
});

for (const [name, apply, expected] of [
    ["left perpendicular", (v) => LeftPerp2D(v, v), { x: -4, y: 3 }],
    ["right perpendicular", (v) => RightPerp2D(v, v), { x: 4, y: -3 }],
    ["scalar-vector cross product", (v) => CrossSV2D(2, v, v), { x: -8, y: 6 }],
    ["vector-scalar cross product", (v) => CrossVS2D(v, 2, v), { x: 8, y: -6 }],
]) {
    test(`${name} supports an aliased output`, () => {
        const vector = { x: 3, y: 4 };
        assert.strictEqual(apply(vector), vector);
        assert.deepEqual(vector, expected);
    });
}

test("rotation helpers support aliased outputs", () => {
    for (const outputIndex of [0, 1]) {
        const a = { c: 0, s: 1 };
        const b = { c: 0, s: 1 };
        const out = [a, b][outputIndex];
        assert.strictEqual(MulRot2D(a, b, out), out);
        assert.deepEqual(out, { c: -1, s: 0 });

        const first = { c: 0, s: 1 };
        const second = { c: -1, s: 0 };
        const inverseOut = [first, second][outputIndex];
        assert.strictEqual(InvMulRot2D(first, second, inverseOut), inverseOut);
        assert.deepEqual(inverseOut, { c: 0, s: 1 });
    }

    const vector = { x: 2, y: 3 };
    assert.strictEqual(InvRotateVector2D({ c: 0, s: 1 }, vector, vector), vector);
    assert.deepEqual(vector, { x: 3, y: -2 });
});

test("inverse transform helpers support aliased outputs", () => {
    const transform = { p: { x: 5, y: -2 }, q: { c: 0, s: 1 } };
    const point = { x: 2, y: 0 };
    assert.strictEqual(InvTransformPoint2D(transform, point, point), point);
    assert.deepEqual(point, { x: 2, y: 3 });

    for (const outputIndex of [0, 1]) {
        const a = { p: { x: 5, y: -2 }, q: { c: 0, s: 1 } };
        const b = { p: { x: 2, y: 0 }, q: { c: -1, s: 0 } };
        const out = [a, b][outputIndex];
        assert.strictEqual(InvMulTransforms2D(a, b, out), out);
        assert.deepEqual(out, { p: { x: 2, y: 3 }, q: { c: 0, s: 1 } });
    }
});

test("transform multiplication supports the second input as output", () => {
    const a = { p: { x: 1, y: 2 }, q: { c: 0, s: 1 } };
    const b = { p: { x: 3, y: 0 }, q: { c: 0, s: 1 } };
    assert.strictEqual(MulTransforms2D(a, b, b), b);
    assert.deepEqual(b, { p: { x: 1, y: 5 }, q: { c: -1, s: 0 } });
});

test("bounds union supports the second input as output", () => {
    const a = { lowerBound: { x: 0, y: 0 }, upperBound: { x: 1, y: 1 } };
    const b = { lowerBound: { x: -1, y: 0.5 }, upperBound: { x: 0.5, y: 2 } };
    assert.strictEqual(AabbUnion2D(a, b, b), b);
    assert.deepEqual(b, { lowerBound: { x: -1, y: 0 }, upperBound: { x: 1, y: 2 } });
});
