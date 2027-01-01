import assert from "node:assert/strict";
import test from "node:test";

import { Vector2 } from "../../../src/math/vector2.js";
import { ColliderSet2D } from "../../../src/components/collider-set-2d.js";
import { ValidatePhysicsBody2DSettings } from "../../../src/physics/2d/physics-body-rules-2d.js";
import {
    NormalizeColliderShape2D,
    ValidateColliderShape2D,
} from "../../../src/physics/2d/physics-collider-rules-2d.js";

test("validates 2D body settings", () => {
    assert.doesNotThrow(() =>
        ValidatePhysicsBody2DSettings({
            bodyType: "dynamic",
            mass: 2,
            linearVelocity: [3, -4],
            angularVelocity: 1.5,
            gravityScale: 0,
            linearDamping: 0.25,
            angularDamping: 0.5,
            fixedRotation: false,
            allowSleep: true,
        }),
    );
    assert.throws(
        () => ValidatePhysicsBody2DSettings({ bodyType: "other", mass: 1, linearVelocity: [0, 0] }),
        /Physics body type must be static, dynamic, or kinematic\./,
    );
    assert.throws(
        () => ValidatePhysicsBody2DSettings({ bodyType: "dynamic", mass: 0, linearVelocity: [0, 0] }),
        /Physics body mass must be greater than zero\./,
    );
    assert.throws(
        () => ValidatePhysicsBody2DSettings({ bodyType: "dynamic", mass: 1, linearVelocity: [0, 0, 0] }),
        /Physics body linear velocity must contain two finite numbers\./,
    );
    assert.throws(
        () => ValidatePhysicsBody2DSettings({ bodyType: "dynamic", mass: 1, linearVelocity: [0, 0], angularVelocity: Number.NaN }),
        /Physics body angular velocity must be a finite number\./,
    );
    assert.throws(
        () => ValidatePhysicsBody2DSettings({ bodyType: "dynamic", mass: 1, linearVelocity: [0, 0], linearDamping: -1 }),
        /Physics body linear damping must be a non-negative finite number\./,
    );
});

test("validates supported collider shapes and their dimensions", () => {
    for (const shape of [
        { shape: "circle", radius: 0.5 },
        { shape: "capsule", center1: [0, 0], center2: [0, 2], radius: 0.5 },
        { shape: "box", halfExtents: [1, 2], radius: 0 },
        { shape: "polygon", vertices: [[0, 0], [1, 0], [0, 1]], radius: 0 },
        { shape: "segment", point1: [0, 0], point2: [1, 0] },
    ]) {
        assert.doesNotThrow(() => ValidateColliderShape2D(shape, 0));
    }

    assert.throws(
        () => ValidateColliderShape2D({ shape: "unknown" }, 2),
        /Collider shape 2 must be a circle, capsule, box, polygon, or segment\./,
    );
    assert.throws(
        () => ValidateColliderShape2D({ shape: "circle", radius: 1, extra: true }, 1),
        /Collider shape 1 has unknown field extra\./,
    );
    assert.throws(
        () => ValidateColliderShape2D({ shape: "circle", radius: 0 }, 0),
        /Collider shape 0 radius must be greater than zero\./,
    );
    assert.throws(
        () => ValidateColliderShape2D({ shape: "capsule", center1: [1, 1], center2: [1, 1], radius: 1 }, 0),
        /Collider shape 0 capsule centers must be more than 0.005 m apart\./,
    );
    assert.throws(
        () => ValidateColliderShape2D({ shape: "box", halfExtents: [1, 0], radius: 0 }, 0),
        /Collider shape 0 half extents must contain two positive finite numbers\./,
    );
    assert.throws(
        () => ValidateColliderShape2D({ shape: "polygon", vertices: [[0, 0], [1, 0]], radius: 0 }, 0),
        /Collider shape 0 polygon needs 3 to 8 vertices\./,
    );
    assert.throws(
        () => ValidateColliderShape2D({ shape: "segment", point1: [0, 0], point2: [0, 0] }, 0),
        /Collider shape 0 segment points must be more than 0.005 m apart\./,
    );
});

test("validates collider materials, transforms, and filters", () => {
    assert.doesNotThrow(() =>
        ValidateColliderShape2D({
            shape: "circle",
            radius: 1,
            offset: [2, -3],
            rotation: Math.PI / 4,
            friction: 0.6,
            restitution: 1,
            isTrigger: true,
            layer: 31,
            collisionMask: 0xffffffff,
        }, 4),
    );
    assert.throws(
        () => ValidateColliderShape2D({ shape: "circle", radius: 1, friction: -0.1 }, 0),
        /Collider shape 0 friction must be a non-negative finite number\./,
    );
    assert.throws(
        () => ValidateColliderShape2D({ shape: "circle", radius: 1, restitution: 1.1 }, 0),
        /Collider shape 0 restitution must be from zero to one\./,
    );
    assert.throws(
        () => ValidateColliderShape2D({ shape: "circle", radius: 1, layer: 32 }, 0),
        /Collider shape 0 layer must be an integer from 0 to 31\./,
    );
    assert.throws(
        () => ValidateColliderShape2D({ shape: "circle", radius: 1, collisionMask: -1 }, 0),
        /Collider shape 0 collision mask must be a 32-bit unsigned integer\./,
    );
});

test("normalizes colliders with defaults into independent deep-frozen values", () => {
    const vertices = [[0, 0], [2, 0], [0, 2]];
    const normalized = NormalizeColliderShape2D({
        shape: "polygon",
        vertices,
        radius: 0.01,
    });

    assert.deepEqual(normalized, {
        shape: "polygon",
        offset: [0, 0],
        rotation: 0,
        friction: 0.6,
        restitution: 0,
        isTrigger: false,
        layer: 0,
        collisionMask: 0xffffffff,
        vertices: [[0, 0], [2, 0], [0, 2]],
        radius: 0.01,
    });
    assert.notStrictEqual(normalized.vertices, vertices);
    assert.notStrictEqual(normalized.vertices[0], vertices[0]);
    assert.ok(Object.isFrozen(normalized));
    assert.ok(Object.isFrozen(normalized.offset));
    assert.ok(Object.isFrozen(normalized.vertices));
    assert.ok(Object.isFrozen(normalized.vertices[0]));
    assert.throws(() => {
        normalized.vertices[0][0] = 5;
    }, TypeError);
});

test("normalizes every collider type without adding unrelated shape fields", () => {
    assert.deepEqual(NormalizeColliderShape2D({ shape: "circle", radius: 1 }), {
        shape: "circle", offset: [0, 0], rotation: 0, friction: 0.6,
        restitution: 0, isTrigger: false, layer: 0, collisionMask: 0xffffffff,
        radius: 1,
    });
    assert.deepEqual(NormalizeColliderShape2D({
        shape: "capsule", center1: [0, 0], center2: [0, 1], radius: 0.25,
    }).center2, [0, 1]);
    assert.deepEqual(NormalizeColliderShape2D({
        shape: "box", halfExtents: [1, 2], radius: 0.1,
    }).halfExtents, [1, 2]);
    assert.deepEqual(NormalizeColliderShape2D({
        shape: "segment", point1: [0, 0], point2: [1, 0],
    }).point2, [1, 0]);
});

test("capsule centers must be farther apart than the linear slop", () => {
    const create = (distance) => new ColliderSet2D([{
        shape: "capsule", center1: [0, 0], center2: [distance, 0], radius: 1,
    }]);

    for (const distance of [0.004, 0.005]) {
        assert.throws(() => create(distance), {
            name: "RangeError",
            message: "Collider shape 0 capsule centers must be more than 0.005 m apart.",
        });
    }
    assert.doesNotThrow(() => create(0.006));
});

test("segment points must be farther apart than the linear slop", () => {
    const create = (distance) => new ColliderSet2D([{
        shape: "segment", point1: [0, 0], point2: [distance, 0],
    }]);

    for (const distance of [0.004, 0.005]) {
        assert.throws(() => create(distance), {
            name: "RangeError",
            message: "Collider shape 0 segment points must be more than 0.005 m apart.",
        });
    }
    assert.doesNotThrow(() => create(0.006));
});

test("invalid polygon hulls identify the collider shape", () => {
    assert.throws(() => new ColliderSet2D([
        { shape: "circle", radius: 1 },
        { shape: "polygon", vertices: [[0, 0], [1, 0], [2, 0]], radius: 0 },
    ]), {
        name: "RangeError",
        message: "Collider shape 1 polygon vertices must form a valid convex hull.",
    });
});

test("accepts finite 2D body velocity forms", () => {
    for (const linearVelocity of [[1, 2], new Vector2(1, 2), { x: 1, y: 2 }]) {
        assert.doesNotThrow(() => ValidatePhysicsBody2DSettings({
            bodyType: "dynamic", mass: 1, linearVelocity,
        }));
    }
});

test("rejects invalid 2D body velocities", () => {
    for (const linearVelocity of [[1, 2, 3], [1], { x: 1 }, { x: NaN, y: 0 }]) {
        assert.throws(() => ValidatePhysicsBody2DSettings({
            bodyType: "dynamic", mass: 1, linearVelocity,
        }), {
            name: "TypeError",
            message: "Physics body linear velocity must contain two finite numbers.",
        });
    }
});
