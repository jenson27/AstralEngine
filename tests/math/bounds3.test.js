import assert from "node:assert/strict";
import test from "node:test";

import { Bounds3 } from "../../src/math/bounds3.js";

test("gets the minimum and maximum corners from points", () => {
    assert.deepEqual(
        Bounds3.FromPoints([[2, -1, 5], [-3, 4, 0], [1, 2, 8]]),
        { minimum: [-3, -1, 0], maximum: [2, 4, 8] },
    );
});

test("unions two bounds without changing their inputs", () => {
    const left = { minimum: [-2, 0, 1], maximum: [1, 3, 4] };
    const right = { minimum: [0, -1, 2], maximum: [5, 2, 8] };

    assert.deepEqual(Bounds3.Union(left, right), {
        minimum: [-2, -1, 1],
        maximum: [5, 3, 8],
    });
    assert.deepEqual(left, { minimum: [-2, 0, 1], maximum: [1, 3, 4] });
});

test("treats bounds that touch as overlapping", () => {
    const left = { minimum: [0, 0, 0], maximum: [1, 1, 1] };
    const touching = { minimum: [1, 0, 0], maximum: [2, 1, 1] };
    const separated = { minimum: [1.01, 0, 0], maximum: [2, 1, 1] };

    assert.equal(Bounds3.Overlaps(left, touching), true);
    assert.equal(Bounds3.Overlaps(left, separated), false);
});

test("gets the eight corners in stable axis order", () => {
    const bounds = { minimum: [0, 1, 2], maximum: [3, 4, 5] };

    assert.deepEqual(Bounds3.GetCorners(bounds), [
        [0, 1, 2], [0, 1, 5], [0, 4, 2], [0, 4, 5],
        [3, 1, 2], [3, 1, 5], [3, 4, 2], [3, 4, 5],
    ]);
});
