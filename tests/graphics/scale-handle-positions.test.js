import assert from "node:assert/strict";
import test from "node:test";
import {
    CreateCenterCubePositions,
    CreateScaleHandlePositions,
} from "../../src/graphics/primitives/scale-handle.js";

test("CreateScaleHandlePositions creates a shaft and cube from y 0 to 1", () => {
    const positions = CreateScaleHandlePositions();
    let minimumY = Infinity;
    let maximumY = -Infinity;

    assert.ok(positions instanceof Float32Array);
    assert.equal(positions.length % 9, 0);

    for (let index = 0; index < positions.length; index += 3) {
        const x = positions[index];
        const y = positions[index + 1];
        const z = positions[index + 2];

        minimumY = Math.min(minimumY, y);
        maximumY = Math.max(maximumY, y);

        if (y < 0.85) {
            assert.ok(Math.hypot(x, z) <= 0.02 + 1e-6);
        }

        if (y >= 0.85) {
            assert.ok(Math.abs(x) <= 0.075 + 1e-6);
            assert.ok(Math.abs(z) <= 0.075 + 1e-6);
        }
    }

    assert.equal(minimumY, 0);
    assert.equal(maximumY, 1);
});

test("CreateCenterCubePositions centers every coordinate at plus or minus 0.08", () => {
    const positions = CreateCenterCubePositions();

    assert.ok(positions instanceof Float32Array);

    for (const coordinate of positions) {
        assert.equal(Math.abs(coordinate), Math.fround(0.08));
    }
});

test("CreateCenterCubePositions rejects an invalid size", () => {
    assert.throws(
        () => CreateCenterCubePositions({ size: 0 }),
        { name: "RangeError", message: "Cube size must be a positive number." },
    );
});

test("CreateScaleHandlePositions rejects invalid dimensions and segment counts", () => {
    const invalidOptions = [
        [
            { shaftRadius: 0 },
            "Scale handle shaft radius must be a positive finite number.",
        ],
        [
            { shaftLength: NaN },
            "Scale handle shaft length must be a positive finite number.",
        ],
        [
            { cubeSize: -1 },
            "Scale handle cube size must be a positive finite number.",
        ],
        [
            { radialSegments: 2 },
            "Scale handle radial segments must be an integer of at least 3.",
        ],
    ];

    for (const [options, message] of invalidOptions) {
        assert.throws(
            () => CreateScaleHandlePositions(options),
            { name: "RangeError", message },
        );
    }
});
