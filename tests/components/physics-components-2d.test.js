import assert from "node:assert/strict";
import test from "node:test";

import { ColliderSet2D, IsColliderSetSnapshot2D } from "../../src/components/collider-set-2d.js";
import { PhysicsBody2D } from "../../src/components/physics-body-2d.js";
import { CreateSceneComponentRegistry } from "../../src/components/register-scene-components.js";
import { Transform } from "../../src/components/transform.js";

test("PhysicsBody2D uses documented defaults and copies linear velocity", () => {
    const body = new PhysicsBody2D();

    assert.equal(body.bodyType, "dynamic");
    assert.equal(body.mass, 1);
    assert.deepEqual(body.linearVelocity.ToArray(), [0, 0]);
    assert.equal(body.angularVelocity, 0);
    assert.equal(body.gravityScale, 1);
    assert.equal(body.linearDamping, 0);
    assert.equal(body.angularDamping, 0);
    assert.equal(body.fixedRotation, false);
    assert.equal(body.allowSleep, true);
    assert.equal(PhysicsBody2D.CanBeDisabled, false);

    const velocity = [3, -4];
    body.SetSettings({ linearVelocity: velocity });
    velocity[0] = 9;

    assert.deepEqual(body.linearVelocity.ToArray(), [3, -4]);
});

test("PhysicsBody2D rejects invalid settings fields", () => {
    for (const [settings, message] of [
        [{ bodyType: "other" }, /Physics body type must be static, dynamic, or kinematic\./],
        [{ mass: 0 }, /Physics body mass must be greater than zero\./],
        [{ linearVelocity: [0] }, /Physics body linear velocity must contain two finite numbers\./],
        [{ angularVelocity: Number.NaN }, /Physics body angular velocity must be a finite number\./],
        [{ gravityScale: Number.POSITIVE_INFINITY }, /Physics body gravity scale must be a finite number\./],
        [{ linearDamping: -1 }, /Physics body linear damping must be a non-negative finite number\./],
        [{ angularDamping: -1 }, /Physics body angular damping must be a non-negative finite number\./],
        [{ fixedRotation: 1 }, /Physics body fixed rotation setting must be a boolean\./],
        [{ allowSleep: 1 }, /Physics body sleep setting must be a boolean\./],
    ]) {
        assert.throws(() => new PhysicsBody2D(settings), message);
    }
});

test("ColliderSet2D defaults to a marked, frozen circle snapshot", () => {
    const colliderSet = new ColliderSet2D();

    assert.equal(ColliderSet2D.CanBeDisabled, false);
    assert.deepEqual(colliderSet.shapes, [
        {
            shape: "circle",
            offset: [0, 0],
            rotation: 0,
            friction: 0.6,
            restitution: 0,
            isTrigger: false,
            layer: 0,
            collisionMask: 0xffffffff,
            radius: 0.5,
        },
    ]);
    assert.ok(Object.isFrozen(colliderSet.shapes));
    assert.ok(Object.isFrozen(colliderSet.shapes[0]));
    assert.ok(IsColliderSetSnapshot2D(colliderSet.shapes));
});

test("ColliderSet2D replaces each frozen snapshot and rejects invalid shapes", () => {
    const input = [{ shape: "circle", radius: 1 }];
    const colliderSet = new ColliderSet2D(input);
    const firstShapes = colliderSet.shapes;

    colliderSet.SetShapes(input);
    const secondShapes = colliderSet.shapes;
    colliderSet.SetShapes(input);
    const thirdShapes = colliderSet.shapes;

    assert.notStrictEqual(secondShapes, firstShapes);
    assert.notStrictEqual(thirdShapes, secondShapes);
    assert.ok(Object.isFrozen(secondShapes));
    assert.ok(Object.isFrozen(secondShapes[0]));
    assert.ok(IsColliderSetSnapshot2D(secondShapes));
    assert.throws(() => new ColliderSet2D([]), /at least one shape/);
    assert.throws(
        () => new ColliderSet2D(new Array(1)),
        /must be an object/,
    );

    for (const [shape, message] of [
        [{ shape: "unknown" }, /must be a circle, capsule, box, polygon, or segment/],
        [{ shape: "circle", radius: 1, extra: true }, /has unknown field extra/],
        [{ shape: "circle", radius: 1, offset: [0] }, /offset must contain two finite numbers/],
        [{ shape: "circle", radius: 1, rotation: Number.NaN }, /rotation must be a finite number/],
        [{ shape: "circle", radius: 1, friction: -1 }, /friction must be a non-negative finite number/],
        [{ shape: "circle", radius: 1, restitution: 2 }, /restitution must be from zero to one/],
        [{ shape: "circle", radius: 1, isTrigger: 1 }, /isTrigger must be a boolean/],
        [{ shape: "circle", radius: 1, layer: 32 }, /layer must be an integer from 0 to 31/],
        [{ shape: "circle", radius: 1, collisionMask: -1 }, /collision mask must be a 32-bit unsigned integer/],
        [{ shape: "circle", radius: 0 }, /radius must be greater than zero/],
        [{ shape: "capsule", center1: [0, 0], center2: [0, 0], radius: 1 }, /capsule centers must be more than 0\.005 m apart/],
        [{ shape: "box", halfExtents: [1, 0], radius: 0 }, /half extents must contain two positive finite numbers/],
        [{ shape: "polygon", vertices: [[0, 0], [1, 0]], radius: 0 }, /polygon needs 3 to 8 vertices/],
        [{ shape: "polygon", vertices: [[0, 0], [1, 0], [2, 0]], radius: 0 }, /polygon vertices must form a valid convex hull/],
        [{ shape: "segment", point1: [0, 0], point2: [0, 0] }, /segment points must be more than 0\.005 m apart/],
    ]) {
        assert.throws(() => new ColliderSet2D([shape]), message);
    }
});

test("2D physics component metadata requires Transform", () => {
    const registry = CreateSceneComponentRegistry();
    const body = registry.CreateComponent("physicsBody2D", {});
    const colliders = registry.CreateComponent("colliderSet2D", {
        shapes: [{ shape: "circle", radius: 1 }],
    });

    assert.throws(
        () => registry.ValidateComponentTypes([body.componentType]),
        /requires "Transform"/,
    );
    assert.throws(
        () => registry.ValidateComponentTypes([colliders.componentType]),
        /requires "Transform"/,
    );
    assert.doesNotThrow(() =>
        registry.ValidateComponentTypes([
            Transform,
            body.componentType,
            colliders.componentType,
        ]),
    );
});

test("2D physics registry round-trips body fields and every collider shape", () => {
    const registry = CreateSceneComponentRegistry();
    const body = registry.CreateComponent("physicsBody2D", {
        bodyType: "dynamic",
        mass: 2,
        linearVelocity: [3, -4],
        angularVelocity: 1.25,
        gravityScale: 0.5,
        linearDamping: 0.1,
        angularDamping: 0.2,
        fixedRotation: true,
        allowSleep: false,
    });
    const bodyRecord = registry.SerializeComponent(body.component);

    assert.deepEqual(bodyRecord, {
        typeId: "physicsBody2D",
        version: 1,
        data: {
            bodyType: "dynamic",
            mass: 2,
            linearVelocity: [3, -4],
            angularVelocity: 1.25,
            gravityScale: 0.5,
            linearDamping: 0.1,
            angularDamping: 0.2,
            fixedRotation: true,
            allowSleep: false,
        },
    });
    assert.deepEqual(
        registry.SerializeComponent(registry.DeserializeComponent(bodyRecord).component),
        bodyRecord,
    );

    const colliders = registry.CreateComponent("colliderSet2D", {
        shapes: [
            {
                shape: "circle",
                radius: 0.75,
                offset: [1, -2],
                rotation: 0.25,
                friction: 0.3,
                restitution: 0.8,
                isTrigger: true,
                layer: 3,
                collisionMask: 0x7fffffff,
            },
            { shape: "capsule", center1: [-1, 0], center2: [1, 0], radius: 0.4 },
            { shape: "box", halfExtents: [0.5, 1], radius: 0.1 },
            { shape: "polygon", vertices: [[0, 0], [2, 0], [0, 2]], radius: 0.025 },
            { shape: "segment", point1: [0, -1], point2: [0, 1] },
        ],
    });
    const colliderRecord = registry.SerializeComponent(colliders.component);

    assert.deepEqual(colliderRecord, {
        typeId: "colliderSet2D",
        version: 1,
        data: {
            shapes: [
                {
                    shape: "circle",
                    offset: [1, -2],
                    rotation: 0.25,
                    friction: 0.3,
                    restitution: 0.8,
                    isTrigger: true,
                    layer: 3,
                    collisionMask: 0x7fffffff,
                    radius: 0.75,
                },
                {
                    shape: "capsule",
                    offset: [0, 0],
                    rotation: 0,
                    friction: 0.6,
                    restitution: 0,
                    isTrigger: false,
                    layer: 0,
                    collisionMask: 0xffffffff,
                    center1: [-1, 0],
                    center2: [1, 0],
                    radius: 0.4,
                },
                {
                    shape: "box",
                    offset: [0, 0],
                    rotation: 0,
                    friction: 0.6,
                    restitution: 0,
                    isTrigger: false,
                    layer: 0,
                    collisionMask: 0xffffffff,
                    halfExtents: [0.5, 1],
                    radius: 0.1,
                },
                {
                    shape: "polygon",
                    offset: [0, 0],
                    rotation: 0,
                    friction: 0.6,
                    restitution: 0,
                    isTrigger: false,
                    layer: 0,
                    collisionMask: 0xffffffff,
                    vertices: [[0, 0], [2, 0], [0, 2]],
                    radius: 0.025,
                },
                {
                    shape: "segment",
                    offset: [0, 0],
                    rotation: 0,
                    friction: 0.6,
                    restitution: 0,
                    isTrigger: false,
                    layer: 0,
                    collisionMask: 0xffffffff,
                    point1: [0, -1],
                    point2: [0, 1],
                },
            ],
        },
    });
    assert.deepEqual(
        registry.SerializeComponent(
            registry.DeserializeComponent(colliderRecord).component,
        ),
        colliderRecord,
    );
});
