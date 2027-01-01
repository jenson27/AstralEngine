// The fixture is a regression snapshot from this engine's PhysicsWorld2D at commit 8aa23738e9ece926d32257232da1438f0ca6a87b. The values do not come from Box2D.
// It guards against unintended changes. It does not prove correctness.
// To regenerate it, run: node tests/physics/fixtures/generate-physics-golden-2d.js. Regenerate it only after a reviewed physics change.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { RunGoldenScenario } from "./physics-golden-scenario-2d.js";

const golden = JSON.parse(
    readFileSync(
        new URL("../fixtures/physics-golden-2d.json", import.meta.url),
        "utf8",
    ),
);
const goldenTolerance = 1e-6;

function AssertWithinTolerance(actual, expected, path = "$") {
    if (typeof expected === "number") {
        assert.equal(typeof actual, "number", path + " must be numeric.");
        assert.ok(
            Math.abs(actual - expected) <= goldenTolerance,
            path + " must be within " + goldenTolerance + ".",
        );
        return;
    }

    if (Array.isArray(expected)) {
        assert.ok(Array.isArray(actual), path + " must be an array.");
        assert.equal(actual.length, expected.length, path + " length must match.");
        for (let index = 0; index < expected.length; index += 1) {
            AssertWithinTolerance(
                actual[index],
                expected[index],
                path + "[" + index + "]",
            );
        }
        return;
    }

    if (expected !== null && typeof expected === "object") {
        assert.ok(
            actual !== null &&
                typeof actual === "object" &&
                !Array.isArray(actual),
            path + " must be an object.",
        );
        assert.deepEqual(
            Object.keys(actual).sort(),
            Object.keys(expected).sort(),
            path + " keys must match.",
        );
        for (const key of Object.keys(expected)) {
            AssertWithinTolerance(
                actual[key],
                expected[key],
                path + "." + key,
            );
        }
        return;
    }

    assert.equal(actual, expected, path + " must match.");
}

test("2D mixed-scene results and events match the golden fixture", () => {
    AssertWithinTolerance(RunGoldenScenario(), golden);
});
