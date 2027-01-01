import assert from "node:assert/strict";
import test from "node:test";

import { CreateIslandManager2D } from "../../../src/physics/2d/dynamics/physics-islands-2d.js";

const sleepSettings = { enableSleep: true };

function CreateBody({
    bodyType = "dynamic",
    sleepTime = 0.6,
    allowSleep = true,
    linearVelocity = { x: 1, y: -2 },
    angularVelocity = 0.25,
} = {}) {
    return {
        bodyType,
        isAwake: true,
        allowSleep,
        sleepTime,
        sleepGroupId: -1,
        linearVelocity: { ...linearVelocity },
        angularVelocity,
    };
}

function CreateContact(bodyA, bodyB, { touching = true, isTrigger = false } = {}) {
    return { bodyA, bodyB, touching, isTrigger };
}

test("sleeps touching dynamic bodies together after the sleep threshold", () => {
    const manager = CreateIslandManager2D();
    const left = CreateBody({ sleepTime: 0.7 });
    const right = CreateBody({ sleepTime: 0.5 });

    const slept = manager.UpdateSleep(
        [left, right],
        [CreateContact(left, right)],
        sleepSettings,
    );

    assert.deepEqual(slept, [left, right]);
    assert.equal(left.isAwake, false);
    assert.equal(right.isAwake, false);
    assert.equal(left.sleepGroupId, right.sleepGroupId);
    assert.deepEqual(left.linearVelocity, { x: 0, y: 0 });
    assert.equal(left.angularVelocity, 0);
    assert.deepEqual(right.linearVelocity, { x: 0, y: 0 });
    assert.equal(right.angularVelocity, 0);
});

test("keeps a touching island awake until every body reaches the threshold", () => {
    const manager = CreateIslandManager2D();
    const left = CreateBody({ sleepTime: 0.8 });
    const right = CreateBody({ sleepTime: 0.49 });

    assert.deepEqual(
        manager.UpdateSleep(
            [left, right],
            [CreateContact(left, right)],
            sleepSettings,
        ),
        [],
    );
    assert.equal(left.isAwake, true);
    assert.equal(right.isAwake, true);
    assert.equal(left.sleepGroupId, -1);
    assert.equal(right.sleepGroupId, -1);
});

test("keeps an island awake when one body disallows sleep", () => {
    const manager = CreateIslandManager2D();
    const left = CreateBody();
    const right = CreateBody({ allowSleep: false });

    assert.deepEqual(
        manager.UpdateSleep(
            [left, right],
            [CreateContact(left, right)],
            sleepSettings,
        ),
        [],
    );
    assert.equal(left.isAwake, true);
    assert.equal(right.isAwake, true);
});

test("lets bodies on the same static ground sleep in separate groups", () => {
    const manager = CreateIslandManager2D();
    const left = CreateBody();
    const right = CreateBody();
    const ground = CreateBody({ bodyType: "static" });

    manager.UpdateSleep(
        [left, right, ground],
        [
            CreateContact(left, ground),
            CreateContact(right, ground),
        ],
        sleepSettings,
    );

    assert.equal(left.isAwake, false);
    assert.equal(right.isAwake, false);
    assert.notEqual(left.sleepGroupId, right.sleepGroupId);
});

test("ignores trigger and non-touching contacts when building islands", () => {
    const manager = CreateIslandManager2D();
    const left = CreateBody();
    const right = CreateBody();

    manager.UpdateSleep(
        [left, right],
        [
            CreateContact(left, right, { isTrigger: true }),
            CreateContact(left, right, { touching: false }),
        ],
        sleepSettings,
    );

    assert.notEqual(left.sleepGroupId, right.sleepGroupId);
});

test("WakeBody wakes only the body group it belongs to", () => {
    const manager = CreateIslandManager2D();
    const leftA = CreateBody();
    const leftB = CreateBody();
    const rightA = CreateBody();
    const rightB = CreateBody();

    manager.UpdateSleep(
        [leftA, leftB, rightA, rightB],
        [
            CreateContact(leftA, leftB),
            CreateContact(rightA, rightB),
        ],
        sleepSettings,
    );

    manager.WakeBody(leftA);

    assert.equal(leftA.isAwake, true);
    assert.equal(leftB.isAwake, true);
    assert.equal(leftA.sleepTime, 0);
    assert.equal(leftB.sleepTime, 0);
    assert.equal(leftA.sleepGroupId, -1);
    assert.equal(leftB.sleepGroupId, -1);
    assert.equal(rightA.isAwake, false);
    assert.equal(rightB.isAwake, false);
});

test("WakeBody retains a sleeping group when later updates contain awake bodies only", () => {
    const manager = CreateIslandManager2D();
    const left = CreateBody();
    const right = CreateBody();

    manager.UpdateSleep(
        [left, right],
        [CreateContact(left, right)],
        sleepSettings,
    );
    manager.UpdateSleep([], [], sleepSettings);
    manager.WakeBody(left);

    assert.equal(left.isAwake, true);
    assert.equal(right.isAwake, true);
    assert.equal(left.sleepGroupId, -1);
    assert.equal(right.sleepGroupId, -1);
});

test("WakeTouching wakes a sleeping group touched by an awake dynamic body", () => {
    const manager = CreateIslandManager2D();
    const left = CreateBody();
    const right = CreateBody();
    const awake = CreateBody({ sleepTime: 0.25 });

    manager.UpdateSleep(
        [left, right, awake],
        [CreateContact(left, right)],
        sleepSettings,
    );

    const woken = manager.WakeTouching([CreateContact(right, awake)]);

    assert.deepEqual(woken, [left, right]);
    assert.equal(left.isAwake, true);
    assert.equal(right.isAwake, true);
    assert.equal(awake.isAwake, true);
    assert.equal(awake.sleepTime, 0.25);
});

test("WakeTouching leaves already awake dynamic bodies unchanged", () => {
    const manager = CreateIslandManager2D();
    const left = CreateBody({ sleepTime: 0.2 });
    const right = CreateBody({ sleepTime: 0.3 });

    assert.deepEqual(
        manager.WakeTouching([CreateContact(left, right)]),
        [],
    );
    assert.equal(left.sleepTime, 0.2);
    assert.equal(right.sleepTime, 0.3);
});

test("WakeTouching ignores trigger and non-touching contacts", () => {
    const manager = CreateIslandManager2D();
    const sleeping = CreateBody();
    const awake = CreateBody();
    manager.UpdateSleep([sleeping, awake], [], sleepSettings);
    const triggerContact = CreateContact(sleeping, awake, { isTrigger: true });
    const separatedContact = CreateContact(sleeping, awake, { touching: false });

    assert.deepEqual(
        manager.WakeTouching([triggerContact, separatedContact]),
        [],
    );
    assert.equal(sleeping.isAwake, false);
});

test("a moving kinematic wakes a touching sleeping group", () => {
    const manager = CreateIslandManager2D();
    const left = CreateBody();
    const right = CreateBody();
    const moving = CreateBody({
        bodyType: "kinematic",
        linearVelocity: { x: 0.25, y: 0 },
        angularVelocity: 0,
    });
    const contacts = [
        CreateContact(left, right),
        CreateContact(right, moving),
    ];

    manager.UpdateSleep([left, right, moving], contacts, sleepSettings);

    assert.deepEqual(manager.WakeTouching(contacts), [left, right]);
    assert.equal(left.isAwake, true);
    assert.equal(right.isAwake, true);
});

test("a rotating kinematic wakes a touching sleeping group", () => {
    const manager = CreateIslandManager2D();
    const body = CreateBody();
    const rotating = CreateBody({
        bodyType: "kinematic",
        linearVelocity: { x: 0, y: 0 },
        angularVelocity: 0.25,
    });

    manager.UpdateSleep([body, rotating], [], sleepSettings);

    assert.deepEqual(
        manager.WakeTouching([CreateContact(body, rotating)]),
        [body],
    );
    assert.equal(body.isAwake, true);
});

test("a stopped kinematic does not wake or join dynamic groups", () => {
    const manager = CreateIslandManager2D();
    const left = CreateBody();
    const right = CreateBody();
    const stopped = CreateBody({
        bodyType: "kinematic",
        linearVelocity: { x: 0, y: 0 },
        angularVelocity: 0,
    });
    const contacts = [
        CreateContact(left, stopped),
        CreateContact(right, stopped),
    ];

    manager.UpdateSleep([left, right, stopped], contacts, sleepSettings);

    assert.notEqual(left.sleepGroupId, right.sleepGroupId);
    assert.deepEqual(manager.WakeTouching(contacts), []);
    assert.equal(left.isAwake, false);
    assert.equal(right.isAwake, false);
});

test("RemoveBody wakes the body's group", () => {
    const manager = CreateIslandManager2D();
    const left = CreateBody();
    const right = CreateBody();

    manager.UpdateSleep(
        [left, right],
        [CreateContact(left, right)],
        sleepSettings,
    );

    manager.RemoveBody(left);

    assert.equal(left.isAwake, true);
    assert.equal(right.isAwake, true);
    assert.equal(left.sleepGroupId, -1);
    assert.equal(right.sleepGroupId, -1);
});

test("does not put bodies to sleep when world sleep is disabled", () => {
    const manager = CreateIslandManager2D();
    const body = CreateBody();

    assert.deepEqual(
        manager.UpdateSleep([body], [], { enableSleep: false }),
        [],
    );
    assert.equal(body.isAwake, true);
    assert.equal(body.sleepGroupId, -1);
});

test("WakeBody returns only the bodies in the woken group", () => {
    const manager = CreateIslandManager2D();
    const left = CreateBody();
    const middle = CreateBody();
    const right = CreateBody();
    manager.UpdateSleep(
        [left, middle, right],
        [CreateContact(left, middle)],
        sleepSettings,
    );

    assert.deepEqual(manager.WakeBody(middle), [left, middle]);
    assert.equal(right.isAwake, false);
    assert.deepEqual(manager.WakeBody(middle), []);
});
