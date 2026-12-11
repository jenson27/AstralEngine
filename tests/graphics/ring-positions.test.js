import assert from "node:assert/strict";
import test from "node:test";
import { CreateRingPositions } from "../../src/graphics/primitives/ring.js";

test("CreateRingPositions creates a torus around the Y axis", () => {
    const radius = 1;
    const tubeRadius = 0.02;
    const positions = CreateRingPositions({ radius, tubeRadius });

    assert.ok(positions instanceof Float32Array);
    assert.equal(positions.length % 9, 0);

    for (let index = 0; index < positions.length; index += 3) {
        const radialDistance = Math.hypot(
            positions[index],
            positions[index + 2],
        );
        assert.ok(radialDistance >= radius - tubeRadius - 1e-6);
        assert.ok(radialDistance <= radius + tubeRadius + 1e-6);
        assert.ok(Math.abs(positions[index + 1]) <= tubeRadius + 1e-6);
    }
});

test("CreateRingPositions validates dimensions and segment counts", () => {
    const invalidOptions = [
        [{ radius: 0 }, "Ring radius must be a positive finite number."],
        [{ tubeRadius: NaN }, "Ring tube radius must be a positive finite number."],
        [{ radialSegments: 2 }, "Ring radial segments must be an integer of at least 3."],
        [{ tubeSegments: 2 }, "Ring tube segments must be an integer of at least 3."],
    ];

    for (const [options, message] of invalidOptions) {
        assert.throws(
            () => CreateRingPositions(options),
            { name: "RangeError", message },
        );
    }
});
