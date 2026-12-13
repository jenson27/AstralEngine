import assert from "node:assert/strict";
import test from "node:test";

import { PhysicsWorld2D } from "../../../src/physics/2d/physics-world-2d.js";

const deltaTime = 1 / 60;
const gravity = 9.81;

function CreateGround(halfWidth = 6) {
    return {
        entityId: "ground",
        bodyType: "static",
        mass: 1,
        position: [0, -0.5],
        colliders: [
            {
                shape: "box",
                halfExtents: [halfWidth, 0.5],
                radius: 0,
                friction: 0.6,
                restitution: 0,
            },
        ],
    };
}

function CreateBox(entityId, position, rotation = 0) {
    return {
        entityId,
        bodyType: "dynamic",
        mass: 1,
        position,
        rotation,
        colliders: [
            {
                shape: "box",
                halfExtents: [0.5, 0.5],
                radius: 0,
                friction: 0.6,
                restitution: 0,
            },
        ],
    };
}

function CaptureResult(result) {
    return {
        entityId: result.entityId,
        position: result.position.ToArray(),
        rotation: result.rotation,
        linearVelocity: result.linearVelocity.ToArray(),
        angularVelocity: result.angularVelocity,
    };
}

function CreateInitialResult(body) {
    return {
        entityId: body.entityId,
        position: [...body.position],
        rotation: body.rotation ?? 0,
        linearVelocity: [0, 0],
        angularVelocity: 0,
    };
}

function RunBoxArrangement(createBodies) {
    const bodies = createBodies();
    const world = new PhysicsWorld2D();
    world.SynchronizeBodies(bodies);

    const latest = new Map(
        bodies.slice(1).map((body) => [
            body.entityId,
            CreateInitialResult(body),
        ]),
    );
    const observedEntities = new Set();
    const trace = [];

    for (let step = 0; step < 600; step += 1) {
        const results = world.Step(deltaTime).map(CaptureResult);
        trace.push(results);
        for (const result of results) {
            latest.set(result.entityId, result);
            observedEntities.add(result.entityId);
        }
    }

    return {
        states: [...latest.values()],
        trace,
        observedEntities,
    };
}

function CreatePyramidBodies() {
    const bodies = [CreateGround(6)];

    for (let row = 0; row < 10; row += 1) {
        const boxCount = 10 - row;
        for (let index = 0; index < boxCount; index += 1) {
            bodies.push(
                CreateBox(
                    "pyramid-" + row + "-" + index,
                    [index - (boxCount - 1) / 2, 0.5 + row],
                ),
            );
        }
    }

    return bodies;
}

function RunPyramidScenario() {
    return RunBoxArrangement(CreatePyramidBodies);
}

function CreateStackBodies() {
    const bodies = [CreateGround(3)];
    for (let index = 0; index < 10; index += 1) {
        bodies.push(CreateBox("stack-" + index, [0, 0.5 + index]));
    }
    return bodies;
}

function RunStackScenario() {
    return RunBoxArrangement(CreateStackBodies);
}

function GetSpeed(state) {
    return Math.hypot(
        state.linearVelocity[0],
        state.linearVelocity[1],
    );
}

function Dot(left, right) {
    return left.x * right.x + left.y * right.y;
}

function RunRamp(friction, stepCount) {
    const angle = Math.PI / 6;
    const downhill = {
        x: -Math.cos(angle),
        y: -Math.sin(angle),
    };
    const normal = {
        x: -Math.sin(angle),
        y: Math.cos(angle),
    };
    const initialPosition = [
        normal.x * 0.75,
        normal.y * 0.75,
    ];
    const ramp = {
        entityId: "ramp",
        bodyType: "static",
        mass: 1,
        position: [0, 0],
        rotation: angle,
        colliders: [
            {
                shape: "box",
                halfExtents: [10, 0.25],
                radius: 0,
                friction,
                restitution: 0,
            },
        ],
    };
    const box = {
        entityId: "slider",
        bodyType: "dynamic",
        mass: 1,
        position: initialPosition,
        rotation: angle,
        colliders: [
            {
                shape: "box",
                halfExtents: [0.5, 0.5],
                radius: 0,
                friction,
                restitution: 0,
            },
        ],
    };
    const world = new PhysicsWorld2D();
    world.SynchronizeBodies([ramp, box]);

    let latest = {
        position: initialPosition,
        linearVelocity: [0, 0],
    };
    for (let step = 0; step < stepCount; step += 1) {
        const result = world
            .Step(deltaTime)
            .find((entry) => entry.entityId === "slider");
        if (result) {
            latest = {
                position: result.position.ToArray(),
                linearVelocity: result.linearVelocity.ToArray(),
            };
        }
    }

    return {
        displacement: Dot(
            {
                x: latest.position[0] - initialPosition[0],
                y: latest.position[1] - initialPosition[1],
            },
            downhill,
        ),
        acceleration: Dot(
            {
                x: latest.linearVelocity[0],
                y: latest.linearVelocity[1],
            },
            downhill,
        ) / (stepCount * deltaTime),
    };
}

function MeasureFirstBounceHeight(restitution) {
    const groundPositionY = -0.5;
    const groundHalfHeight = 0.5;
    const ballRadius = 0.5;
    const ballRestHeight =
        groundPositionY + groundHalfHeight + ballRadius;
    const world = new PhysicsWorld2D();
    world.SynchronizeBodies([
        {
            entityId: "ground",
            bodyType: "static",
            mass: 1,
            position: [0, groundPositionY],
            colliders: [
                {
                    shape: "box",
                    halfExtents: [10, groundHalfHeight],
                    radius: 0,
                    restitution: 0,
                },
            ],
        },
        {
            entityId: "ball",
            bodyType: "dynamic",
            mass: 1,
            position: [0, 2.5],
            allowSleep: false,
            colliders: [
                {
                    shape: "circle",
                    radius: ballRadius,
                    restitution,
                },
            ],
        },
    ]);

    let ballY = 2.5;
    let observedFirstImpact = false;
    let maximumY = -Infinity;
    let impactCount = 0;

    for (let step = 1; step <= 180; step += 1) {
        const result = world
            .Step(deltaTime)
            .find((entry) => entry.entityId === "ball");
        if (result) {
            ballY = result.position.y;
        }

        let hitSecondImpact = false;
        for (const event of world.DrainEvents()) {
            const isGroundBallPair =
                (event.entityA === "ground" && event.entityB === "ball") ||
                (event.entityA === "ball" && event.entityB === "ground");
            if (event.type !== "contact-begin" || !isGroundBallPair) {
                continue;
            }

            impactCount += 1;
            if (impactCount === 1) {
                observedFirstImpact = true;
            } else {
                hitSecondImpact = true;
            }
        }

        if (observedFirstImpact) {
            maximumY = Math.max(maximumY, ballY);
        }
        if (hitSecondImpact) {
            break;
        }
    }

    assert.equal(observedFirstImpact, true, "The circle must hit the ground.");
    return Math.max(0, maximumY - ballRestHeight);
}

test("a 10-row pyramid stays stable after 600 steps", () => {
    const pyramid = RunPyramidScenario();
    assert.equal(pyramid.states.length, 55);
    assert.ok(
        pyramid.observedEntities.has("pyramid-9-0"),
        "The top box must produce a physics result while settling.",
    );

    for (const box of pyramid.states) {
        assert.ok(
            pyramid.observedEntities.has(box.entityId),
            box.entityId + " must produce a physics result.",
        );
        assert.ok(GetSpeed(box) < 0.01, box.entityId + " speed must stay below 0.01 m/s.");
        assert.ok(Math.abs(box.rotation) < 0.02, box.entityId + " angle must stay below 0.02 rad.");
    }

    const topBox = pyramid.states.find(
        (box) => box.entityId === "pyramid-9-0",
    );
    assert.ok(
        Math.abs(topBox.position[1] - 9.5) < 0.1,
        "The top box must stay within 0.1 m of its initial height.",
    );
});

test("a 10-box stack stays stable and keeps each box within 0.05 m on x", () => {
    const stack = RunStackScenario();
    assert.equal(stack.states.length, 10);
    assert.ok(
        stack.observedEntities.has("stack-9"),
        "The top box must move while settling.",
    );

    for (let index = 0; index < stack.states.length; index += 1) {
        const box = stack.states[index];
        const expectedY = 0.5 + index;
        assert.ok(GetSpeed(box) < 0.01, box.entityId + " speed must stay below 0.01 m/s.");
        assert.ok(Math.abs(box.rotation) < 0.02, box.entityId + " angle must stay below 0.02 rad.");
        assert.ok(Math.abs(box.position[0]) < 0.05, box.entityId + " must move less than 0.05 m on x.");
        assert.ok(
            Math.abs(box.position[1] - expectedY) < 0.1,
            box.entityId + " must stay within 0.1 m of its initial height.",
        );
    }
});

test("a 30-degree ramp matches the two friction scenarios", () => {
    const highFriction = RunRamp(0.7, 120);
    assert.ok(Math.abs(highFriction.displacement) < 0.05);

    const lowFriction = RunRamp(0.2, 60);
    const expectedAcceleration =
        gravity * (Math.sin(Math.PI / 6) - 0.2 * Math.cos(Math.PI / 6));
    assert.ok(
        Math.abs(lowFriction.acceleration - expectedAcceleration) <=
            expectedAcceleration * 0.05,
        "Downhill acceleration must be within 5% of the Coulomb-friction result.",
    );
});

test("circle restitution matches the first-bounce height bounds", () => {
    const zeroRestitutionHeight = MeasureFirstBounceHeight(0);
    assert.ok(zeroRestitutionHeight < 0.05);

    const halfRestitutionHeight = MeasureFirstBounceHeight(0.5);
    const expectedHalfRestitutionHeight = 0.25 * 2;
    assert.ok(
        Math.abs(halfRestitutionHeight - expectedHalfRestitutionHeight) <=
            expectedHalfRestitutionHeight * 0.25,
    );

    const fullRestitutionHeight = MeasureFirstBounceHeight(1);
    assert.ok(fullRestitutionHeight >= 0.8 * 2);
    assert.ok(fullRestitutionHeight <= 2 + 0.05);
});

test("a resting box sleeps under sideways gravity and an impulse wakes it", () => {
    const world = new PhysicsWorld2D();
    const ground = {
        entityId: "ground",
        bodyType: "static",
        mass: 1,
        position: [0, -1],
        colliders: [
            {
                shape: "box",
                halfExtents: [5, 0.5],
                radius: 0,
            },
        ],
    };
    const box = {
        entityId: "box",
        bodyType: "dynamic",
        mass: 1,
        position: [0, 2],
        colliders: [
            {
                shape: "box",
                halfExtents: [0.5, 0.5],
                radius: 0,
            },
        ],
    };
    world.SynchronizeBodies([ground, box]);

    let observedFall = false;
    let observedGroundContact = false;
    let quietSteps = 0;
    let sleptByTwoSeconds = false;
    for (let step = 1; step <= 120; step += 1) {
        const results = world.Step(deltaTime);
        const boxResult = results.find((result) => result.entityId === "box");
        if (boxResult && boxResult.position.y < 1.99) {
            observedFall = true;
        }

        const events = world.DrainEvents();
        if (
            events.some(
                (event) =>
                    event.type === "contact-begin" &&
                    ((event.entityA === "ground" && event.entityB === "box") ||
                        (event.entityA === "box" && event.entityB === "ground")),
            )
        ) {
            observedGroundContact = true;
        }

        if (observedGroundContact && results.length === 0) {
            quietSteps += 1;
        } else {
            quietSteps = 0;
        }
        if (quietSteps >= 30) {
            sleptByTwoSeconds = true;
        }
    }
    assert.equal(observedFall, true, "The box must fall before sleep is inferred.");
    assert.equal(observedGroundContact, true, "The box must contact the ground.");
    assert.equal(sleptByTwoSeconds, true, "The box must sleep within two seconds.");

    for (let step = 0; step < 120; step += 1) {
        assert.deepEqual(world.Step(deltaTime), []);
    }

    const controlGround = {
        entityId: "control-ground",
        bodyType: "static",
        mass: 1,
        position: [100, -1],
        colliders: [
            {
                shape: "box",
                halfExtents: [50, 0.5],
                radius: 0,
                friction: 0,
            },
        ],
    };
    const controlBody = {
        entityId: "control",
        bodyType: "dynamic",
        mass: 1,
        position: [100, 0],
        allowSleep: false,
        colliders: [
            {
                shape: "box",
                halfExtents: [0.5, 0.5],
                radius: 0,
                friction: 0,
            },
        ],
    };
    world.SynchronizeBodies([ground, box, controlGround, controlBody]);
    world.SetGravity([9.81, 0]);

    let controlResult = null;
    for (let step = 0; step < 60; step += 1) {
        const results = world.Step(deltaTime);
        assert.equal(
            results.some((result) => result.entityId === "box"),
            false,
            "The sleeping box must not produce a movement result.",
        );
        controlResult = results.find((result) => result.entityId === "control");
    }
    assert.ok(controlResult);
    assert.ok(controlResult.position.x > 100);
    assert.ok(
        world.Overlap({
            shape: { shape: "circle", radius: 0.01 },
            position: [0, 0],
        }).some((hit) => hit.entityId === "box"),
        "The sleeping box must stay at its original pose under sideways gravity.",
    );

    world.SetGravity([0, -gravity]);
    assert.equal(world.ApplyImpulse("box", [1, 0]), true);
    const wakeResult = world
        .Step(deltaTime)
        .find((result) => result.entityId === "box");
    assert.ok(wakeResult);
    assert.ok(wakeResult.linearVelocity.x > 0.5);
});

test("two pyramid runs produce deep-equal results for every step", () => {
    assert.deepEqual(
        RunPyramidScenario().trace,
        RunPyramidScenario().trace,
    );
});
