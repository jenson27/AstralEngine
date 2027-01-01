import assert from "node:assert/strict";
import test from "node:test";

import { PhysicsWorld2D } from "../../../src/physics/2d/physics-world-2d.js";
import { LinearSlop2D } from "../../../src/physics/2d/physics-constants-2d.js";

function Body(entityId, overrides = {}) {
    return {
        entityId,
        bodyType: "dynamic",
        mass: 1,
        position: [0, 0],
        rotation: 0,
        linearVelocity: [0, 0],
        angularVelocity: 0,
        gravityScale: 1,
        linearDamping: 0,
        angularDamping: 0,
        fixedRotation: false,
        allowSleep: true,
        colliders: [{ shape: "circle", radius: 0.5 }],
        ...overrides,
    };
}

test("a free-falling body matches analytic velocity", () => {
    const world = new PhysicsWorld2D();
    const deltaTime = 1 / 60;
    world.SynchronizeBodies([Body("ball")]);

    const [result] = world.Step(deltaTime);

    assert.equal(result.entityId, "ball");
    assert.ok(Math.abs(result.linearVelocity.y - (-9.81 * deltaTime)) < 1e-9);
});

test("a box comes to rest on ground", () => {
    const world = new PhysicsWorld2D();
    const floor = Body("floor", {
        bodyType: "static",
        position: [0, -1],
        colliders: [{ shape: "box", halfExtents: [5, 0.5], radius: 0 }],
    });
    const box = Body("box", {
        position: [0, 2],
        colliders: [{ shape: "box", halfExtents: [0.5, 0.5], radius: 0 }],
    });
    world.SynchronizeBodies([floor, box]);

    let result = [];
    for (let index = 0; index < 120; index += 1) {
        result = world.Step(1 / 60);
    }

    assert.deepEqual(result, []);
    const overlap = world.Overlap({
        shape: { shape: "circle", radius: 0.01 },
        position: [0, 0],
    });
    assert.equal(overlap.length, 1);
    assert.equal(overlap[0].entityId, "box");
    const hit = world.Raycast({
        origin: [0, 2],
        direction: [0, -1],
        maxDistance: 4,
    });
    const restHeight = -1 + 0.5 + 0.5;
    const centerY = 2 - hit.distance - 0.5;
    assert.ok(Math.abs(centerY - restHeight) <= 2 * LinearSlop2D);
});

test("events go begin, stay, end in the correct order", () => {
    const world = new PhysicsWorld2D({ gravity: [0, 0] });
    const staticCollider = [{ shape: "circle", radius: 0.5 }];
    const dynamicCollider = [{ shape: "circle", radius: 0.5 }];
    const staticBody = Body("static", {
        bodyType: "static",
        colliders: staticCollider,
        allowSleep: false,
    });
    const dynamicBody = Body("dynamic", {
        position: [0.8, 0],
        colliders: dynamicCollider,
        allowSleep: false,
    });
    world.SynchronizeBodies([staticBody, dynamicBody]);
    world.Step(0.1);
    assert.deepEqual(world.DrainEvents().map((event) => event.type), ["contact-begin"]);

    world.SynchronizeBodies([staticBody, dynamicBody]);
    world.Step(0.1);
    assert.deepEqual(world.DrainEvents().map((event) => event.type), ["contact-stay"]);

    staticBody.position = [3, 0];
    world.SynchronizeBodies([staticBody, dynamicBody]);
    world.Step(0.1);
    assert.deepEqual(world.DrainEvents().map((event) => event.type), ["contact-end"]);
});

test("a trigger gives trigger events and no collision response", () => {
    const world = new PhysicsWorld2D({ gravity: [0, 0] });
    const trigger = Body("trigger", {
        bodyType: "static",
        colliders: [{ shape: "circle", radius: 1, isTrigger: true }],
    });
    const body = Body("body", {
        linearVelocity: [2, 0],
        colliders: [{ shape: "circle", radius: 0.5 }],
    });
    world.SynchronizeBodies([trigger, body]);

    const [result] = world.Step(0.1);

    assert.equal(world.DrainEvents()[0].type, "trigger-begin");
    assert.ok(Math.abs(result.linearVelocity.x - 2) < 1e-12);
});

test("the layer filter stops a collision", () => {
    const world = new PhysicsWorld2D({ gravity: [0, 0] });
    const left = Body("left", {
        bodyType: "static",
        colliders: [{ shape: "circle", radius: 1, layer: 0, collisionMask: 1 }],
    });
    const right = Body("right", {
        colliders: [{ shape: "circle", radius: 1, layer: 1, collisionMask: 2 }],
    });
    world.SynchronizeBodies([left, right]);
    world.Step(0.1);

    assert.deepEqual(world.DrainEvents(), []);
});

test("commands return false for static and missing bodies", () => {
    const world = new PhysicsWorld2D({ gravity: [0, 0] });
    world.SynchronizeBodies([Body("static", { bodyType: "static" })]);

    assert.equal(world.ApplyForce("static", [1, 0]), false);
    assert.equal(world.ApplyImpulse("static", [1, 0]), false);
    assert.equal(world.SetLinearVelocity("static", [1, 0]), false);
    assert.equal(world.SetAngularVelocity("static", 1), false);
    assert.equal(world.ApplyForce("missing", [1, 0]), false);
    assert.equal(world.ApplyImpulse("missing", [1, 0]), false);
    assert.equal(world.SetLinearVelocity("missing", [1, 0]), false);
    assert.equal(world.SetAngularVelocity("missing", 1), false);
});

test("kinematic velocity comes from the pose change", () => {
    const world = new PhysicsWorld2D({ gravity: [0, 0] });
    const platform = Body("platform", {
        bodyType: "kinematic",
        position: [-0.5, 0],
        colliders: [{ shape: "box", halfExtents: [0.25, 2], radius: 0 }],
    });
    const box = Body("box", {
        position: [0, 0],
        fixedRotation: true,
        colliders: [{ shape: "box", halfExtents: [0.25, 0.25], radius: 0 }],
    });
    world.SynchronizeBodies([platform, box]);
    world.Step(0.1);
    platform.position = [-0.3, 0];
    world.SynchronizeBodies([platform, box], 0.1);
    assert.ok(Math.abs(world.Raycast({
        origin: [-2, 0],
        direction: [1, 0],
        maxDistance: 4,
    }).distance - 1.25) < 1e-9);

    const result = world.Step(0.1).find((entry) => entry.entityId === "box");
    assert.ok(result);
    const platformVelocity = (-0.3 - (-0.5)) / 0.1;
    assert.ok(Math.abs(result.linearVelocity.x - platformVelocity) < 1e-9);
    assert.ok(Math.abs(world.Raycast({
        origin: [-2, 0],
        direction: [1, 0],
        maxDistance: 4,
    }).distance - 1.45) < 1e-9);
});

test("a resting box falls asleep, and an impulse wakes it", () => {
    const world = new PhysicsWorld2D();
    const floor = Body("floor", {
        bodyType: "static",
        position: [0, -1],
        colliders: [{ shape: "box", halfExtents: [5, 0.5], radius: 0 }],
    });
    const box = Body("box", {
        position: [0, 2],
        colliders: [{ shape: "box", halfExtents: [0.5, 0.5], radius: 0 }],
    });
    world.SynchronizeBodies([floor, box]);
    for (let index = 0; index < 120; index += 1) {
        world.Step(1 / 60);
    }
    assert.deepEqual(world.Step(1 / 60), []);
    assert.equal(world.ApplyImpulse("box", [1, 0]), true);
    const [result] = world.Step(1 / 60);
    assert.equal(result.entityId, "box");
    assert.ok(result.linearVelocity.x > 0.5);
});

test("a moved static collider wakes a sleeping body that it touches", () => {
    const world = new PhysicsWorld2D({ gravity: [0, 0] });
    const obstacle = Body("obstacle", {
        bodyType: "static",
        position: [5, 0],
    });
    const sleeper = Body("sleeper");
    world.SynchronizeBodies([obstacle, sleeper]);
    for (let index = 0; index < 60; index += 1) {
        world.Step(1 / 60);
    }
    assert.deepEqual(world.Step(1 / 60), []);

    obstacle.position = [0.8, 0];
    world.SynchronizeBodies([obstacle, sleeper]);
    world.Step(1 / 60);
    const events = world.DrainEvents();

    assert.deepEqual(events.map((event) => event.type), [
        "contact-begin",
    ]);
});

test("a kinematic move wakes a sleeper when its collider reaches the body", () => {
    const world = new PhysicsWorld2D({ gravity: [0, 0] });
    const platform = Body("platform", {
        bodyType: "kinematic",
        position: [5, 0],
    });
    const sleeper = Body("sleeper");
    world.SynchronizeBodies([platform, sleeper]);
    for (let index = 0; index < 60; index += 1) {
        world.Step(1 / 60);
    }
    assert.deepEqual(world.Step(1 / 60), []);

    platform.position = [0.8, 0];
    world.SynchronizeBodies([platform, sleeper], 0.1);
    world.Step(0.1);
    world.DrainEvents();
    world.SynchronizeBodies([platform, sleeper], 0.1);
    world.Step(0.1);

    assert.deepEqual(world.DrainEvents().map((event) => event.type), [
        "contact-begin",
    ]);
});

test("a collider change rebuilds the body", () => {
    const world = new PhysicsWorld2D({ gravity: [0, 0] });
    const body = Body("body", {
        colliders: [{ shape: "circle", radius: 1 }],
    });
    world.SynchronizeBodies([body]);
    assert.equal(world.Raycast({
        origin: [-3, 0],
        direction: [1, 0],
        maxDistance: 10,
    }).distance, 2);

    body.colliders = [{ shape: "circle", radius: 0.25 }];
    world.SynchronizeBodies([body]);
    assert.equal(world.Raycast({
        origin: [-3, 0],
        direction: [1, 0],
        maxDistance: 10,
    }).distance, 2.75);
});

test("removing a body gives end events", () => {
    const world = new PhysicsWorld2D({ gravity: [0, 0] });
    const staticBody = Body("static", { bodyType: "static" });
    const dynamicBody = Body("dynamic", { position: [0.8, 0] });
    world.SynchronizeBodies([staticBody, dynamicBody]);
    world.Step(0.1);
    world.DrainEvents();

    world.SynchronizeBodies([staticBody]);
    world.Step(0.1);
    assert.deepEqual(world.DrainEvents().map((event) => event.type), ["contact-end"]);
});

test("collider rebuild end events keep the last contact point", () => {
    const world = new PhysicsWorld2D({ gravity: [0, 0] });
    const dynamic = Body("dynamic", {
        allowSleep: false,
        colliders: [{ shape: "circle", radius: 0.5 }],
    });
    const fixed = Body("fixed", {
        bodyType: "static",
        position: [0.8, 0],
    });
    world.SynchronizeBodies([dynamic, fixed]);
    world.Step(0.1);
    const [begin] = world.DrainEvents();

    dynamic.colliders = [{
        shape: "circle",
        radius: 0.5,
        offset: [2, 0],
    }];
    world.SynchronizeBodies([dynamic, fixed]);
    world.Step(0.1);
    const [end] = world.DrainEvents();

    assert.equal(begin.type, "contact-begin");
    assert.equal(end.type, "contact-end");
    assert.equal(end.points[0].position.x, begin.points[0].position.x);
});

test("fixedRotation keeps the angle", () => {
    const world = new PhysicsWorld2D({ gravity: [0, 0] });
    world.SynchronizeBodies([Body("body", {
        linearVelocity: [1, 0],
        angularVelocity: 2,
        fixedRotation: true,
    })]);

    const [result] = world.Step(0.1);

    assert.equal(result.rotation, 0);
    assert.ok(Math.abs(result.position.x - 0.1) < 1e-9);
});

test("a dynamic body without area throws", () => {
    const world = new PhysicsWorld2D();
    assert.throws(
        () => world.SynchronizeBodies([Body("body", {
            colliders: [{ shape: "segment", point1: [0, 0], point2: [1, 0] }],
        })]),
        RangeError,
    );
});

test("a collider change without dynamic area keeps the current body intact", () => {
    const world = new PhysicsWorld2D({ gravity: [0, 0] });
    const body = Body("body");
    world.SynchronizeBodies([body]);
    body.colliders = [{
        shape: "segment",
        point1: [0, 0],
        point2: [1, 0],
    }];

    assert.throws(() => world.SynchronizeBodies([body]), RangeError);
    assert.equal(world.Raycast({
        origin: [-3, 0],
        direction: [1, 0],
        maxDistance: 10,
    }).distance, 2.5);
});

function RunDeterministicWorld() {
    const world = new PhysicsWorld2D();
    const floor = Body("floor", {
        bodyType: "static",
        position: [0, -1],
        colliders: [{ shape: "box", halfExtents: [5, 0.5], radius: 0 }],
    });
    const box = Body("box", {
        position: [0, 2],
        colliders: [{ shape: "box", halfExtents: [0.5, 0.5], radius: 0 }],
    });
    world.SynchronizeBodies([floor, box]);
    const frames = [];
    for (let index = 0; index < 90; index += 1) {
        frames.push({
            results: world.Step(1 / 60),
            events: world.DrainEvents(),
        });
    }
    return frames;
}

test("two identical runs give deep-equal results", () => {
    assert.deepEqual(RunDeterministicWorld(), RunDeterministicWorld());
});

for (const change of ["remove static", "replace collider", "remove kinematic", "change type"]) {
    test("a sleeping box falls after support " + change, () => {
        const world = new PhysicsWorld2D();
        const support = Body("support", {
            bodyType: change === "remove kinematic" ? "kinematic" : "static",
            position: [0, -1],
            colliders: [{ shape: "box", halfExtents: [5, 0.5], radius: 0 }],
        });
        const box = Body("box", {
            position: [0, 2],
            colliders: [{ shape: "box", halfExtents: [0.5, 0.5], radius: 0 }],
        });
        world.SynchronizeBodies([support, box]);
        let lastY = null;
        for (let index = 0; index < 120; index += 1) {
            const result = world.Step(1 / 60).find((entry) => entry.entityId === "box");
            if (result) {
                lastY = result.position.y;
            }
        }
        assert.notEqual(lastY, null);
        assert.deepEqual(world.Step(1 / 60), []);

        if (change === "replace collider") {
            support.colliders = [{
                shape: "box", halfExtents: [5, 0.5], radius: 0, offset: [20, 0],
            }];
            world.SynchronizeBodies([support, box]);
        } else if (change === "change type") {
            support.bodyType = "kinematic";
            support.position = [20, -1];
            world.SynchronizeBodies([support, box]);
        } else {
            world.SynchronizeBodies([box]);
        }

        let result;
        for (let index = 0; index < 30; index += 1) {
            result = world.Step(1 / 60).find((entry) => entry.entityId === "box");
        }
        assert.ok(result);
        const h = 1 / 240;
        const n = 120;
        const drop = 9.81 * h * h * n * (n + 1) / 2;
        assert.ok(Math.abs(lastY - result.position.y - drop) < 1e-9);
    });
}

test("synchronization checks mass before linear velocity", () => {
    for (const [mass, name, message] of [
        [0, "RangeError", "Physics body mass must be greater than zero."],
        [1, "TypeError", "Physics body linear velocity must contain two finite numbers."],
    ]) {
        const world = new PhysicsWorld2D();
        assert.throws(
            () => world.SynchronizeBodies([Body("body", { mass, linearVelocity: [1] })]),
            { name, message },
        );
    }
});

test("a dynamic body keeps its physics-owned velocity across syncs", () => {
    const world = new PhysicsWorld2D({ gravity: [0, -10] });
    const body = Body("body", { linearVelocity: [2, 0] });
    world.SynchronizeBodies([body]);
    world.Step(0.1);

    body.linearVelocity = [99, 99];
    world.SynchronizeBodies([body]);
    const [result] = world.Step(0.1);
    assert.ok(Math.abs(result.linearVelocity.x - 2) < 1e-9);
    assert.ok(Math.abs(result.linearVelocity.y + 2) < 1e-9);
});
