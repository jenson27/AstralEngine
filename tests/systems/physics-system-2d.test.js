import assert from "node:assert/strict";
import test from "node:test";
import { CharacterController3D } from "../../src/components/character-controller-3d.js";
import { ColliderSet2D } from "../../src/components/collider-set-2d.js";
import { ColliderSet3D } from "../../src/components/collider-set-3d.js";
import { Parent } from "../../src/components/parent.js";
import { PhysicsBody2D } from "../../src/components/physics-body-2d.js";
import { PhysicsBody3D } from "../../src/components/physics-body-3d.js";
import { Transform } from "../../src/components/transform.js";
import { Scene } from "../../src/core/scene/scene.js";
import { SceneManager } from "../../src/core/scene/scene-manager.js";
import { SystemPhase } from "../../src/core/scene/system-scheduler.js";
import { PhysicsWorld2D } from "../../src/physics/2d/physics-world-2d.js";
import { PhysicsSystem2D } from "../../src/systems/physics-system-2d.js";

function AddPhysicsBody(scene, settings = {}) {
    const entityManager = scene.EntityManager;
    const entityId = entityManager.CreateEntity();
    const transform = new Transform();
    transform.position.Set(...(settings.position ?? [0, 0, 0]));
    transform.rotation.Set(...(settings.rotation ?? [0, 0, 0]));
    transform.scale.Set(...(settings.scale ?? [1, 1, 1]));
    const physicsBody = new PhysicsBody2D({
        bodyType: settings.bodyType ?? "dynamic",
        mass: settings.mass ?? 1,
        linearVelocity: settings.linearVelocity ?? [0, 0],
        angularVelocity: settings.angularVelocity ?? 0,
        gravityScale: settings.gravityScale ?? 1,
        linearDamping: settings.linearDamping ?? 0,
        angularDamping: settings.angularDamping ?? 0,
        fixedRotation: settings.fixedRotation ?? false,
        allowSleep: settings.allowSleep ?? false,
    });
    const colliderSet = new ColliderSet2D(
        settings.colliders ?? [{ shape: "circle", radius: 0.5 }],
    );
    entityManager.AddComponent(entityId, Transform, transform);
    entityManager.AddComponent(entityId, PhysicsBody2D, physicsBody);
    entityManager.AddComponent(entityId, ColliderSet2D, colliderSet);
    return { entityId, transform, physicsBody, colliderSet };
}

function CreatePhysicsScene({ bodies = [], world } = {}) {
    const scene = new Scene("physics-system-2d-test");
    const physicsBodies = bodies.map((settings) =>
        AddPhysicsBody(scene, settings),
    );
    const physicsSystem = new PhysicsSystem2D({
        world: world ?? new PhysicsWorld2D(),
    });
    scene.AddSystem(SystemPhase.FixedUpdate, physicsSystem);
    scene.Initialize();
    return { scene, physicsSystem, bodies: physicsBodies };
}

test("writes 2D physics results into XY and rotation Z only", () => {
    const { scene, bodies: [body] } = CreatePhysicsScene({
        bodies: [
            {
                position: [2, 3, 7],
                rotation: [0.2, 0.4, 0.3],
                scale: [2, 3, 4],
                linearVelocity: [1, 0],
                angularVelocity: 1,
            },
        ],
    });

    try {
        scene.FixedUpdate(0.5, 0.5);

        assert.ok(body.transform.position.x > 2);
        assert.ok(body.transform.position.y < 3);
        assert.equal(body.transform.position.z, 7);
        assert.ok(body.transform.rotation.z > 0.3);
        assert.equal(body.transform.rotation.x, 0.2);
        assert.equal(body.transform.rotation.y, 0.4);
        assert.deepEqual(body.transform.scale.ToArray(), [2, 3, 4]);
    } finally {
        scene.Dispose();
    }
});

test("applies queued commands before the 2D physics step", () => {
    const { scene, physicsSystem, bodies: [body] } = CreatePhysicsScene({
        bodies: [{}],
        world: new PhysicsWorld2D({ gravity: [0, 0] }),
    });

    try {
        physicsSystem.API.SetLinearVelocity(body.entityId, [1, 0]);
        physicsSystem.API.ApplyImpulse(body.entityId, [1, 0]);
        physicsSystem.API.ApplyForce(body.entityId, [1, 0]);
        physicsSystem.API.SetAngularVelocity(body.entityId, 1);
        physicsSystem.API.SetGravity([0, -9.81]);
        assert.deepEqual(physicsSystem.API.GetGravity().ToArray(), [0, -9.81]);

        scene.FixedUpdate(0.5, 0.5);

        assert.ok(body.transform.position.x > 0.5);
        assert.ok(body.transform.position.y < 0);
        assert.ok(body.transform.rotation.z > 0);
        assert.ok(body.physicsBody.linearVelocity.x > 1);
        assert.deepEqual(physicsSystem.API.GetGravity().ToArray(), [0, -9.81]);
    } finally {
        scene.Dispose();
    }
});

test("drains collision events after a scene physics step", () => {
    const { scene, physicsSystem } = CreatePhysicsScene({
        bodies: [
            { bodyType: "static", position: [0, 0, 0] },
            { position: [0.8, 0, 0] },
        ],
        world: new PhysicsWorld2D({ gravity: [0, 0] }),
    });

    try {
        scene.FixedUpdate(0.1, 0.1);

        assert.deepEqual(
            physicsSystem.API.DrainEvents().map((event) => event.type),
            ["contact-begin"],
        );
        assert.deepEqual(physicsSystem.API.DrainEvents(), []);
    } finally {
        scene.Dispose();
    }
});

test("moving a static Transform affects a dynamic body", () => {
    const {
        scene,
        physicsSystem,
        bodies: [staticBody, dynamicBody],
    } = CreatePhysicsScene({
        bodies: [
            { bodyType: "static", position: [3, 0, 0] },
            { position: [0, 0, 0] },
        ],
        world: new PhysicsWorld2D({ gravity: [0, 0] }),
    });

    try {
        staticBody.transform.position.x = 0.75;
        scene.FixedUpdate(0.1, 0.1);

        const contactEvent = physicsSystem.API.DrainEvents().find(
            (event) => event.type === "contact-begin",
        );
        assert.ok(contactEvent);
        assert.ok(
            [contactEvent.entityA, contactEvent.entityB].includes(
                dynamicBody.entityId,
            ),
        );
        assert.ok(
            dynamicBody.transform.position.x < 0,
            "The dynamic body must move away from the moved static body.",
        );
    } finally {
        scene.Dispose();
    }
});

function AssertRejectsMixedPhysicsComponent(ComponentType) {
    const scene = new Scene("physics-system-2d-mixed-test");
    const body = AddPhysicsBody(scene);
    scene.EntityManager.AddComponent(
        body.entityId,
        ComponentType,
        new ComponentType(),
    );
    scene.AddSystem(
        SystemPhase.FixedUpdate,
        new PhysicsSystem2D({ world: new PhysicsWorld2D() }),
    );

    try {
        assert.throws(
            () => scene.Initialize(),
            (error) =>
                error.message.includes(body.entityId) &&
                /2D and 3D physics/.test(error.message),
        );
    } finally {
        scene.Dispose();
    }
}

for (const [componentName, ComponentType] of [
    ["PhysicsBody3D", PhysicsBody3D],
    ["ColliderSet3D", ColliderSet3D],
    ["CharacterController3D", CharacterController3D],
]) {
    test(`rejects an entity with 2D and ${componentName}`, () => {
        AssertRejectsMixedPhysicsComponent(ComponentType);
    });
}

test("scene disposal shuts down 2D physics", () => {
    const { scene, physicsSystem } = CreatePhysicsScene({
        bodies: [
            {
                bodyType: "static",
                colliders: [
                    { shape: "circle", radius: 1, isTrigger: true },
                ],
            },
            {},
        ],
        world: new PhysicsWorld2D({ gravity: [0, 0] }),
    });

    try {
        scene.FixedUpdate(0.1, 0.1);
        physicsSystem.API.SetGravity([4, 0]);
        assert.deepEqual(physicsSystem.API.GetGravity().ToArray(), [4, 0]);

        scene.Dispose();

        assert.deepEqual(physicsSystem.API.DrainEvents(), []);
        assert.deepEqual(physicsSystem.API.GetGravity().ToArray(), [0, 0]);
        assert.deepEqual(
            physicsSystem.API.Overlap({
                shape: { shape: "circle", radius: 0.01 },
                position: [0, 0],
            }),
            [],
        );
    } finally {
        scene.Dispose();
    }
});

test("reloading a scene disposes its previous 2D physics world", async () => {
    const loadedScenes = [];
    const sceneManager = new SceneManager({
        async Load() {
            const loadedScene = CreatePhysicsScene({
                bodies: [
                    {
                        linearVelocity:
                            loadedScenes.length === 0 ? [0, 0] : [1, 0],
                    },
                ],
                world: new PhysicsWorld2D({ gravity: [0, 0] }),
            });
            loadedScenes.push(loadedScene);
            return loadedScene.scene;
        },
    });

    try {
        await sceneManager.LoadScene("physics-scene");
        const previousScene = loadedScenes[0];
        previousScene.physicsSystem.API.SetGravity([4, 0]);

        const replacementScene = await sceneManager.LoadScene("physics-scene");

        assert.strictEqual(sceneManager.ActiveScene, replacementScene);
        assert.deepEqual(
            previousScene.physicsSystem.API.GetGravity().ToArray(),
            [0, 0],
        );
        assert.deepEqual(
            previousScene.physicsSystem.API.Overlap({
                shape: { shape: "circle", radius: 0.01 },
                position: [0, 0],
            }),
            [],
        );

        sceneManager.FixedUpdate(0.1, 0.1);
        assert.ok(loadedScenes[1].bodies[0].transform.position.x > 0);
    } finally {
        await sceneManager.Dispose();
    }
});

test("skips parented bodies at initialization and rejects them on a step", () => {
    const scene = new Scene("physics-system-2d-parented-test");
    const body = AddPhysicsBody(scene);
    const parentEntityId = scene.EntityManager.CreateEntity();
    scene.EntityManager.AddComponent(
        parentEntityId,
        Transform,
        new Transform(),
    );
    scene.EntityManager.AddComponent(
        body.entityId,
        Parent,
        new Parent(parentEntityId),
    );
    scene.AddSystem(
        SystemPhase.FixedUpdate,
        new PhysicsSystem2D({ world: new PhysicsWorld2D() }),
    );

    try {
        scene.Initialize();
        assert.throws(
            () => scene.FixedUpdate(0.1, 0.1),
            (error) =>
                error instanceof AggregateError &&
                error.errors.some(
                    (cause) =>
                        cause.message.includes(body.entityId) &&
                        /cannot have a parent/.test(cause.message),
                ),
        );
    } finally {
        scene.Dispose();
    }
});

test("shutdown clears queued commands and drained events", () => {
    const { scene, physicsSystem, bodies: [, body] } = CreatePhysicsScene({
        bodies: [
            {
                bodyType: "static",
                colliders: [
                    { shape: "circle", radius: 1, isTrigger: true },
                ],
            },
            {},
        ],
        world: new PhysicsWorld2D({ gravity: [0, 0] }),
    });

    try {
        scene.FixedUpdate(0.1, 0.1);
        assert.equal(physicsSystem.API.DrainEvents()[0]?.type, "trigger-begin");

        physicsSystem.API.SetLinearVelocity(body.entityId, [3, 0]);
        physicsSystem.API.SetGravity([4, 0]);
        physicsSystem.Shutdown();

        assert.deepEqual(physicsSystem.API.DrainEvents(), []);
        assert.deepEqual(physicsSystem.API.GetGravity().ToArray(), [0, 0]);
        const positionX = body.transform.position.x;
        scene.FixedUpdate(0.1, 0.2);
        assert.equal(body.transform.position.x, positionX);
    } finally {
        scene.Dispose();
    }
});

test("shutdown clears events before the system starts a new scene", () => {
    const { scene, physicsSystem } = CreatePhysicsScene({
        bodies: [
            { bodyType: "static", position: [0, 0, 0] },
            { position: [0.75, 0, 0] },
            { bodyType: "static", position: [10, 0, 0],
                colliders: [{ shape: "circle", radius: 0.5, isTrigger: true }] },
            { position: [10.75, 0, 0] },
        ],
        world: new PhysicsWorld2D({ gravity: [0, 0] }),
    });
    const nextScene = new Scene("physics-system-2d-next-scene");
    let sceneDisposed = false;
    try {
        scene.FixedUpdate(0.1, 0.1);
        assert.deepEqual(
            physicsSystem.API.DrainEvents().map((event) => event.type).sort(),
            ["contact-begin", "trigger-begin"],
        );
        sceneDisposed = true;
        scene.Dispose();
        nextScene.AddSystem(SystemPhase.FixedUpdate, physicsSystem);
        nextScene.Initialize();
        assert.deepEqual(physicsSystem.API.DrainEvents(), []);
        nextScene.FixedUpdate(0.1, 0.1);
        assert.deepEqual(physicsSystem.API.DrainEvents(), []);
    } finally {
        if (!sceneDisposed) {
            scene.Dispose();
        }
        nextScene.Dispose();
    }
});

test("shutdown clears pending collision events", () => {
    const { scene, physicsSystem } = CreatePhysicsScene({
        bodies: [
            { bodyType: "static", position: [0, 0, 0] },
            { position: [0.75, 0, 0] },
            {
                bodyType: "static",
                position: [10, 0, 0],
                colliders: [{ shape: "circle", radius: 0.5, isTrigger: true }],
            },
            { position: [10.75, 0, 0] },
        ],
        world: new PhysicsWorld2D({ gravity: [0, 0] }),
    });

    try {
        scene.FixedUpdate(0.1, 0.1);
    } finally {
        scene.Dispose();
    }

    assert.deepEqual(physicsSystem.API.DrainEvents(), []);
});
