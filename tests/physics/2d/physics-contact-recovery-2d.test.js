import assert from "node:assert/strict";
import test from "node:test";

import { LinearSlop2D } from "../../../src/physics/2d/physics-constants-2d.js";
import { DefaultWorldSettings2D } from "../../../src/physics/2d/physics-types-2d.js";
import { PhysicsWorld2D } from "../../../src/physics/2d/physics-world-2d.js";

test("an overlapping box recovers without overshooting the ground", () => {
    const world = new PhysicsWorld2D();
    world.SynchronizeBodies([
        {
            entityId: "ground",
            bodyType: "static",
            mass: 1,
            position: [0, -0.5],
            colliders: [{ shape: "box", halfExtents: [5, 0.5], radius: 0 }],
        },
        {
            entityId: "box",
            bodyType: "dynamic",
            mass: 1,
            position: [0, 0.4],
            colliders: [{ shape: "box", halfExtents: [0.5, 0.5], radius: 0 }],
        },
    ]);

    // b2MakeSoft uses omega = 2*pi*(2*contactHertz), a1 = 2*damping + h*omega,
    // and biasRate = omega/a1. With h = deltaTime/subStepCount, the overlap
    // shrinks by approximately h*massScale*biasRate per substep. The time
    // to reduce 0.1 m to 2*slop is approximately log(0.1/(2*slop)) /
    // (massScale*biasRate), which is well below 30 steps with the defaults.
    const h = (1 / 60) / DefaultWorldSettings2D.subStepCount;
    const omega = 2 * Math.PI * (2 * DefaultWorldSettings2D.contactHertz);
    const a1 = 2 * DefaultWorldSettings2D.contactDampingRatio + h * omega;
    const a2 = h * omega * a1;
    const decayTime = Math.log(0.1 / (2 * LinearSlop2D)) /
        ((a2 / (1 + a2)) * (omega / a1));
    assert.ok(decayTime < 30 / 60);

    let centerY = 0.4;
    for (let step = 1; step <= 120; step += 1) {
        const result = world.Step(1 / 60).find((body) => body.entityId === "box");
        if (result) {
            centerY = result.position.y;
        }
        assert.ok(centerY <= 0.5 + LinearSlop2D, `step ${step}: center y = ${centerY}`);
        if (step === 30) {
            assert.ok(Math.abs(centerY - 0.5) <= 2 * LinearSlop2D, `center y = ${centerY}`);
        }
    }
});
