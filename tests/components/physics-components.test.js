import assert from "node:assert/strict";
import test from "node:test";
import { ColliderSet3D } from "../../src/components/collider-set-3d.js";
import { PhysicsBody3D, PhysicsBodyType } from "../../src/components/physics-body-3d.js";
import { CreateSceneComponentRegistry } from "../../src/components/register-scene-components.js";

test("validates physics body settings and copies velocity", () => {
    const velocity = [1, 2, 3];
    const body = new PhysicsBody3D({
        bodyType: PhysicsBodyType.Dynamic,
        mass: 2,
        linearVelocity: velocity,
    });

    velocity[0] = 9;
    assert.deepEqual(body.linearVelocity.ToArray(), [1, 2, 3]);
    assert.throws(
        () => body.SetSettings({ bodyType: "other", mass: 1, linearVelocity: [0, 0, 0] }),
        /body type/,
    );
    assert.throws(
        () => new PhysicsBody3D({ mass: 0 }),
        /mass must be greater than zero/,
    );
});

test("validates and copies sphere and box collider shapes", () => {
    const shapes = [
        { shape: "sphere", radius: 0.75, offset: [1, 0, 0] },
        { shape: "box", halfExtents: [1, 2, 3], offset: [0, 1, 0] },
    ];
    const colliders = new ColliderSet3D(shapes);

    shapes[0].offset[0] = 9;
    assert.equal(colliders.shapes[0].offset.x, 1);
    assert.throws(() => colliders.SetShapes([]), /at least one shape/);
    assert.throws(
        () => new ColliderSet3D([{ shape: "box", halfExtents: [1, 0, 1] }]),
        /positive finite numbers/,
    );
});

test("keeps collider shape snapshots immutable until SetShapes replaces them", () => {
    const colliderSet = new ColliderSet3D([
        {
            shape: "convex",
            vertices: [
                [0, 0, 0],
                [1, 0, 0],
                [0, 1, 0],
                [0, 0, 1],
            ],
        },
    ]);
    const firstShapes = colliderSet.shapes;

    assert.ok(Object.isFrozen(firstShapes));
    assert.ok(Object.isFrozen(firstShapes[0]));
    assert.ok(Object.isFrozen(firstShapes[0].vertices));
    assert.ok(Object.isFrozen(firstShapes[0].vertices[0]));
    assert.throws(() => {
        firstShapes[0].vertices[0].x = 9;
    }, TypeError);
    assert.throws(() => {
        colliderSet.shapes = [];
    }, TypeError);

    colliderSet.SetShapes([
        { shape: "sphere", radius: 0.75 },
    ]);

    assert.notEqual(colliderSet.shapes, firstShapes);
    assert.equal(colliderSet.shapes[0].radius, 0.75);
    assert.ok(Object.isFrozen(colliderSet.shapes[0]));
});

test("registers physics components for versioned scene save and load", () => {
    const registry = CreateSceneComponentRegistry();
    const body = registry.CreateComponent("physicsBody3D", {
        bodyType: "dynamic",
        mass: 2,
        linearVelocity: [1, 2, 3],
        ccdEnabled: true,
        allowSleep: false,
    });
    const colliders = registry.CreateComponent("colliderSet3D", {
        shapes: [
            { shape: "sphere", radius: 0.75, offset: [0, 0, 0] },
            { shape: "box", halfExtents: [1, 2, 3], offset: [1, 0, 0] },
            {
                shape: "convex",
                vertices: [
                    [0, 0, 0],
                    [1, 0, 0],
                    [0, 1, 0],
                    [0, 0, 1],
                ],
            },
            {
                shape: "staticMesh",
                vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]],
                indices: [0, 1, 2],
            },
        ],
    });

    assert.deepEqual(registry.SerializeComponent(body.component), {
        typeId: "physicsBody3D",
        version: 1,
        data: {
            bodyType: "dynamic",
            mass: 2,
            linearVelocity: [1, 2, 3],
            angularVelocity: [0, 0, 0],
            ccdEnabled: true,
            allowSleep: false,
        },
    });
    assert.deepEqual(registry.SerializeComponent(colliders.component), {
        typeId: "colliderSet3D",
        version: 1,
        data: {
            shapes: [
                {
                    shape: "sphere",
                    radius: 0.75,
                    offset: [0, 0, 0],
                    rotation: [0, 0, 0],
                    friction: 0.5,
                    restitution: 0,
                    isTrigger: false,
                    layer: 0,
                    collisionMask: 0xffffffff,
                },
                {
                    shape: "box",
                    halfExtents: [1, 2, 3],
                    offset: [1, 0, 0],
                    rotation: [0, 0, 0],
                    friction: 0.5,
                    restitution: 0,
                    isTrigger: false,
                    layer: 0,
                    collisionMask: 0xffffffff,
                },
                {
                    shape: "convex",
                    offset: [0, 0, 0],
                    rotation: [0, 0, 0],
                    friction: 0.5,
                    restitution: 0,
                    isTrigger: false,
                    layer: 0,
                    collisionMask: 0xffffffff,
                    vertices: [
                        [0, 0, 0],
                        [1, 0, 0],
                        [0, 1, 0],
                        [0, 0, 1],
                    ],
                },
                {
                    shape: "staticMesh",
                    offset: [0, 0, 0],
                    rotation: [0, 0, 0],
                    friction: 0.5,
                    restitution: 0,
                    isTrigger: false,
                    layer: 0,
                    collisionMask: 0xffffffff,
                    vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]],
                    indices: [0, 1, 2],
                },
            ],
        },
    });
});

test("loads version 1 physics component data with new defaults", () => {
    const registry = CreateSceneComponentRegistry();
    const body = registry.DeserializeComponent({
        typeId: "physicsBody3D",
        version: 1,
        data: {
            bodyType: "dynamic",
            mass: 1,
            linearVelocity: [0, 0, 0],
        },
    }).component;
    const colliders = registry.DeserializeComponent({
        typeId: "colliderSet3D",
        version: 1,
        data: {
            shapes: [
                { shape: "box", halfExtents: [1, 1, 1], offset: [0, 0, 0] },
            ],
        },
    }).component;

    assert.deepEqual(body.angularVelocity.ToArray(), [0, 0, 0]);
    assert.equal(body.ccdEnabled, false);
    assert.equal(body.allowSleep, true);
    assert.deepEqual(colliders.shapes[0].rotation.ToArray(), [0, 0, 0]);
    assert.equal(colliders.shapes[0].friction, 0.5);
    assert.equal(colliders.shapes[0].restitution, 0);
    assert.equal(colliders.shapes[0].isTrigger, false);
});
