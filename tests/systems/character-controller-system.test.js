import assert from "node:assert/strict";
import test from "node:test";
import { CharacterController3D } from "../../src/components/character-controller-3d.js";
import { ColliderSet3D } from "../../src/components/collider-set-3d.js";
import { PhysicsBody3D } from "../../src/components/physics-body-3d.js";
import { Transform } from "../../src/components/transform.js";
import { CreateBrowserSceneManager } from "../../src/browser/browser-scene-runtime.js";
import { Scene } from "../../src/core/scene/scene.js";
import { SystemPhase } from "../../src/core/scene/system-scheduler.js";
import { CharacterControllerSystem3D } from "../../src/systems/character-controller-system-3d.js";
import { PhysicsSystem3D } from "../../src/systems/physics-system-3d.js";
import { SpriteActionRegistry } from "../../src/systems/sprite-action-registry.js";

function AddStaticBox(scene, position, halfExtents) {
    const entityId = scene.EntityManager.CreateEntity();
    const transform = new Transform();
    transform.position.Set(...position);
    scene.EntityManager.AddComponent(entityId, Transform, transform);
    scene.EntityManager.AddComponent(
        entityId,
        PhysicsBody3D,
        new PhysicsBody3D({ bodyType: "static" }),
    );
    scene.EntityManager.AddComponent(
        entityId,
        ColliderSet3D,
        new ColliderSet3D([{ shape: "box", halfExtents }]),
    );
    return { entityId, transform };
}

test("CharacterControllerSystem3D stands on static ground on the first fixed step", () => {
    const scene = new Scene("controller-first-step");
    AddStaticBox(scene, [0, -0.5, 0], [10, 0.5, 10]);

    const playerId = scene.EntityManager.CreateEntity();
    const playerTransform = new Transform();
    const controller = new CharacterController3D();
    scene.EntityManager.AddComponent(playerId, Transform, playerTransform);
    scene.EntityManager.AddComponent(playerId, CharacterController3D, controller);

    const physicsSystem = new PhysicsSystem3D();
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
        assert.equal(controller.IsGrounded, true);
        assert.ok(Math.abs(playerTransform.position.y) < 1e-4);
    } finally {
        scene.Dispose();
    }
});

test("CreateBrowserSceneManager syncs game-system collider moves before CharacterControllerSystem3D", async () => {
    const cameraId = "00000000-0000-4000-8000-000000000001";
    const floorId = "00000000-0000-4000-8000-000000000002";
    const wallId = "00000000-0000-4000-8000-000000000003";
    const playerId = "00000000-0000-4000-8000-000000000004";

    let preStepRaycastHitId = null;
    let moveWallOnStep = false;

    const sceneManager = CreateBrowserSceneManager({
        renderer: {
            ClearRenderItems() {},
            SetRenderItems() {},
        },
        inputManager: {
            IsActionDown: () => false,
            GetPointerDelta: () => ({ x: 0, y: 0 }),
            IsPointerLocked: () => false,
            WasActionPressed: () => false,
        },
        audioMixer: {
            Play: () => null,
            Stop: () => false,
            StopOwner: () => 0,
        },
        assetRuntime: {
            catalog: {
                GetRequired(assetId) {
                    throw new Error(`Unexpected asset lookup: ${assetId}`);
                },
            },
            manager: {
                Acquire(assetId) {
                    throw new Error(`Unexpected asset load: ${assetId}`);
                },
            },
        },
        spriteActionRegistry: new SpriteActionRegistry(),
        game: {
            RegisterSceneTypes() {},
            CreateSystems({ physics }) {
                return [
                    {
                        phase: SystemPhase.FixedUpdate,
                        system: {
                            FixedUpdate(scene) {
                                if (!moveWallOnStep) {
                                    preStepRaycastHitId =
                                        physics.Raycast({
                                            origin: [0, 2, 0],
                                            direction: [0, -1, 0],
                                            maxDistance: 5,
                                        })?.entityId ?? null;
                                    return;
                                }
                                const wallTransform =
                                    scene.EntityManager.GetComponent(
                                        wallId,
                                        Transform,
                                    );
                                const controller =
                                    scene.EntityManager.GetComponent(
                                        playerId,
                                        CharacterController3D,
                                    );
                                wallTransform.position.Set(1.05, 1, 0);
                                controller.SetDesiredPlanarVelocity([12, 0, 0]);
                            },
                        },
                    },
                ];
            },
        },
    });

    try {
        const scene = await sceneManager.LoadSceneData({
            format: "astral-scene",
            version: 1,
            name: "runtime-query-freshness",
            assets: [],
            activeCameraEntityId: cameraId,
            entities: [
                {
                    id: cameraId,
                    components: [
                        {
                            typeId: "transform",
                            version: 1,
                            data: {
                                position: [0, 2, 5],
                                rotation: [0, 0, 0],
                                scale: [1, 1, 1],
                            },
                        },
                        {
                            typeId: "camera",
                            version: 1,
                            data: {
                                fieldOfView: Math.PI / 3,
                                nearPlane: 0.1,
                                farPlane: 100,
                            },
                        },
                    ],
                },
                {
                    id: floorId,
                    components: [
                        {
                            typeId: "transform",
                            version: 1,
                            data: {
                                position: [0, -0.5, 0],
                                rotation: [0, 0, 0],
                                scale: [1, 1, 1],
                            },
                        },
                        {
                            typeId: "physicsBody3D",
                            version: 1,
                            data: {
                                bodyType: "static",
                                mass: 1,
                                linearVelocity: [0, 0, 0],
                            },
                        },
                        {
                            typeId: "colliderSet3D",
                            version: 1,
                            data: {
                                shapes: [
                                    {
                                        shape: "box",
                                        halfExtents: [10, 0.5, 10],
                                        offset: [0, 0, 0],
                                    },
                                ],
                            },
                        },
                    ],
                },
                {
                    id: wallId,
                    components: [
                        {
                            typeId: "transform",
                            version: 1,
                            data: {
                                position: [5, 1, 0],
                                rotation: [0, 0, 0],
                                scale: [1, 1, 1],
                            },
                        },
                        {
                            typeId: "physicsBody3D",
                            version: 1,
                            data: {
                                bodyType: "kinematic",
                                mass: 1,
                                linearVelocity: [0, 0, 0],
                            },
                        },
                        {
                            typeId: "colliderSet3D",
                            version: 1,
                            data: {
                                shapes: [
                                    {
                                        shape: "box",
                                        halfExtents: [0.5, 1, 1],
                                        offset: [0, 0, 0],
                                    },
                                ],
                            },
                        },
                    ],
                },
                {
                    id: playerId,
                    components: [
                        {
                            typeId: "transform",
                            version: 1,
                            data: {
                                position: [0, 0, 0],
                                rotation: [0, 0, 0],
                                scale: [1, 1, 1],
                            },
                        },
                        {
                            typeId: "characterController3D",
                            version: 1,
                            data: {},
                        },
                    ],
                },
            ],
        });

        const playerTransform = scene.EntityManager.GetComponent(
            playerId,
            Transform,
        );
        const playerController = scene.EntityManager.GetComponent(
            playerId,
            CharacterController3D,
        );

        sceneManager.FixedUpdate(1 / 60, 1 / 60);
        assert.equal(preStepRaycastHitId, floorId);
        assert.equal(playerController.IsGrounded, true);
        assert.ok(Math.abs(playerTransform.position.y) < 1e-4);

        moveWallOnStep = true;
        sceneManager.FixedUpdate(1 / 60, 2 / 60);
        assert.ok(playerTransform.position.x < 0.05);
    } finally {
        await sceneManager.Dispose();
    }
});
