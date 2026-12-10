import assert from "node:assert/strict";
import test from "node:test";
import { CreateArrowPositions } from "../../src/graphics/primitives/arrow.js";

test("CreateArrowPositions creates an arrow with the requested bounds and radii", () => {
    const positions = CreateArrowPositions();
    let minimumY = Infinity;
    let maximumY = -Infinity;

    assert.ok(positions instanceof Float32Array);
    assert.equal(positions.length % 9, 0);

    for (let index = 0; index < positions.length; index += 3) {
        const radius = Math.hypot(positions[index], positions[index + 2]);
        const y = positions[index + 1];

        minimumY = Math.min(minimumY, y);
        maximumY = Math.max(maximumY, y);
        assert.ok(radius <= 0.07 + 1e-6);
        if (y < 0.8) {
            assert.ok(radius <= 0.02 + 1e-6);
        }
    }

    assert.equal(minimumY, 0);
    assert.equal(maximumY, 1);
});

test("CreateArrowPositions validates positive dimensions and segment count", () => {
    const invalidOptions = [
        [{ shaftRadius: 0 }, "Arrow shaft radius must be a positive finite number."],
        [{ shaftLength: NaN }, "Arrow shaft length must be a positive finite number."],
        [{ headRadius: Infinity }, "Arrow head radius must be a positive finite number."],
        [{ headLength: -1 }, "Arrow head length must be a positive finite number."],
        [{ radialSegments: 2 }, "Arrow radial segments must be an integer of at least 3."],
    ];

    for (const [options, message] of invalidOptions) {
        assert.throws(
            () => CreateArrowPositions(options),
            { name: "RangeError", message },
        );
    }
});
