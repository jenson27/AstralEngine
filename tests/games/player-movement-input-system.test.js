import assert from "node:assert/strict";
import test from "node:test";
import { Camera } from "../../src/components/graphics/camera.js";
import { CharacterController3D } from "../../src/components/character-controller-3d.js";
import { ColliderSet3D } from "../../src/components/collider-set-3d.js";
import { PhysicsBody3D } from "../../src/components/physics-body-3d.js";
import { Transform } from "../../src/components/transform.js";
import { NeutrophilGame } from "../../src/games/neutrophil/game.js";
import { Scene } from "../../src/core/scene/scene.js";
import { SystemPhase } from "../../src/core/scene/system-scheduler.js";
import { CharacterControllerSystem3D } from "../../src/systems/character-controller-system-3d.js";
import { PhysicsSystem3D } from "../../src/systems/physics-system-3d.js";

function AddStaticGround(scene) {
    const entityId = scene.EntityManager.CreateEntity();
    const transform = new Transform();
    transform.position.Set(0, -0.5, 0);
    scene.EntityManager.AddComponent(entityId, Transform, transform);
    scene.EntityManager.AddComponent(
        entityId,
        PhysicsBody3D,
        new PhysicsBody3D({ bodyType: "static" }),
    );
    scene.EntityManager.AddComponent(
        entityId,
        ColliderSet3D,
        new ColliderSet3D([{ shape: "box", halfExtents: [10, 0.5, 10] }]),
    );
}

test("WASD moves the player relative to the camera and Space jumps", () => {
    const heldActions = new Set();
    const pressedActions = new Set();
    const input = {
        IsActionDown: (actionName) => heldActions.has(actionName),
        WasActionPressed: (actionName) => pressedActions.has(actionName),
    };
    const scene = new Scene("player-movement-input");

    AddStaticGround(scene);

    const cameraId = scene.EntityManager.CreateEntity();
    const cameraTransform = new Transform();
    cameraTransform.position.Set(0, 8, 14);
    scene.EntityManager.AddComponent(cameraId, Transform, cameraTransform);
    scene.EntityManager.AddComponent(cameraId, Camera, new Camera());
    scene.SetActiveCameraEntity(cameraId);

    const playerId = scene.EntityManager.CreateEntity();
    const playerTransform = new Transform();
    const controller = new CharacterController3D({ radius: 0.4, height: 2 });
    scene.EntityManager.AddComponent(playerId, Transform, playerTransform);
    scene.EntityManager.AddComponent(
        playerId,
        CharacterController3D,
        controller,
    );

    const physicsSystem = new PhysicsSystem3D();
    const gameSystems = NeutrophilGame.CreateSystems({
        input,
        QueueSpriteAnimationEvent() {},
    });
    for (const registration of gameSystems) {
        scene.AddSystem(registration.phase, registration.system);
    }
    scene.AddSystem(
        SystemPhase.FixedUpdate,
        physicsSystem.CreateQuerySyncSystem(),
    );
    scene.AddSystem(
        SystemPhase.FixedUpdate,
        new CharacterControllerSystem3D({ physics: physicsSystem.API }),
    );
    scene.AddSystem(SystemPhase.FixedUpdate, physicsSystem);
    scene.Initialize();

    try {
        scene.FixedUpdate(1 / 60, 1 / 60);

        heldActions.add("moveForward");
        scene.FixedUpdate(1 / 60, 2 / 60);
        assert.ok(playerTransform.position.z < -0.05);

        heldActions.clear();
        pressedActions.add("jump");
        scene.FixedUpdate(1 / 60, 3 / 60);
        assert.ok(playerTransform.position.y > 0.05);
    } finally {
        scene.Dispose();
    }
});
