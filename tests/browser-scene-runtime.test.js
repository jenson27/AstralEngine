import assert from "node:assert/strict";
import test from "node:test";
import { AngularVelocity } from "../src/components/angular-velocity.js";
import { Camera } from "../src/components/graphics/camera.js";
import { CameraController } from "../src/components/graphics/camera-controller.js";
import { Transform } from "../src/components/transform.js";
import { CreateBrowserSceneManager } from "../src/browser/browser-scene-runtime.js";
import { SystemPhase } from "../src/core/scene/system-scheduler.js";
import { Matrix4 } from "../src/math/matrix4.js";
import { SpriteActionRegistry } from "../src/systems/sprite-action-registry.js";

const CAMERA_ID = "00000000-0000-4000-8000-000000000001";
const ROTATING_ENTITY_ID = "00000000-0000-4000-8000-000000000002";

function CreateSceneData() {
    return {
        format: "astral-scene",
        version: 1,
        name: "simulation-gate-test",
        assets: [],
        activeCameraEntityId: CAMERA_ID,
        entities: [
            {
                id: CAMERA_ID,
                components: [
                    {
                        typeId: "transform",
                        version: 1,
                        data: {
                            position: [0, 0, 5],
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
                id: ROTATING_ENTITY_ID,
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
                        typeId: "angularVelocity",
                        version: 1,
                        data: { x: 0, y: 0, z: 1 },
                    },
                ],
            },
        ],
    };
}

function CreateSceneManager({
    isSimulationEnabled = undefined,
    getViewCamera = undefined,
    gameSystems = [],
    inputManager = null,
} = {}) {
    return CreateBrowserSceneManager({
        renderer: {
            ClearRenderItems() {},
            SetRenderItems() {},
        },
        inputManager: inputManager ?? {
            IsActionDown: () => false,
            GetPointerDelta: () => ({ x: 0, y: 0 }),
            IsPointerLocked: () => false,
            WasActionPressed: () => false,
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
            CreateSystems() {
                return gameSystems;
            },
        },
        ...(isSimulationEnabled === undefined
            ? {}
            : { isSimulationEnabled }),
        ...(getViewCamera === undefined ? {} : { getViewCamera }),
    });
}

async function LoadTestScene(sceneManager) {
    return sceneManager.LoadSceneData(CreateSceneData());
}

function CreateMoveForwardInputManager() {
    return {
        IsActionDown(actionName) {
            return actionName === "moveForward";
        },
        GetPointerDelta: () => ({ x: 0, y: 0 }),
        IsPointerLocked: () => false,
        WasActionPressed: () => false,
    };
}

function AddCameraController(scene) {
    scene.EntityManager.AddComponent(
        CAMERA_ID,
        CameraController,
        new CameraController({
            movementSpeed: 2,
            runMultiplier: 3,
            lookSensitivity: 0.002,
            maxPitchRadians: 1.5,
        }),
    );
}

test("browser scene manager simulates angular velocity without a gate", async () => {
    const sceneManager = CreateSceneManager();

    try {
        const scene = await LoadTestScene(sceneManager);
        const transform = scene.EntityManager.GetComponent(
            ROTATING_ENTITY_ID,
            Transform,
        );

        sceneManager.FixedUpdate(0.5, 0.5);

        assert.equal(transform.rotation.z, 0.5);
    } finally {
        await sceneManager.Dispose();
    }
});

test("browser scene manager gates simulation and fixed-update game systems", async () => {
    let gameUpdateCount = 0;
    const sceneManager = CreateSceneManager({
        isSimulationEnabled: () => false,
        gameSystems: [
            {
                phase: SystemPhase.FixedUpdate,
                system: {
                    FixedUpdate() {
                        gameUpdateCount += 1;
                    },
                },
            },
        ],
    });

    try {
        const scene = await LoadTestScene(sceneManager);
        const transform = scene.EntityManager.GetComponent(
            ROTATING_ENTITY_ID,
            Transform,
        );

        sceneManager.FixedUpdate(0.5, 0.5);

        assert.deepEqual(transform.rotation.ToArray(), [0, 0, 0]);
        assert.equal(gameUpdateCount, 0);
    } finally {
        await sceneManager.Dispose();
    }
});

test("browser scene manager flushes deferred work while simulation is gated", async () => {
    const sceneManager = CreateSceneManager({
        isSimulationEnabled: () => false,
    });

    try {
        const scene = await LoadTestScene(sceneManager);
        const transform = scene.EntityManager.GetComponent(
            ROTATING_ENTITY_ID,
            Transform,
        );
        scene.DestroyEntity(ROTATING_ENTITY_ID);

        sceneManager.FixedUpdate(1 / 60, 1 / 60);

        assert.deepEqual(transform.rotation.ToArray(), [0, 0, 0]);
        assert.throws(
            () => scene.EntityManager.GetEntityName(ROTATING_ENTITY_ID),
            /does not exist/i,
        );
    } finally {
        await sceneManager.Dispose();
    }
});

test("simulation gate receives the active scene", async () => {
    const receivedScenes = [];
    const sceneManager = CreateSceneManager({
        isSimulationEnabled(scene) {
            receivedScenes.push(scene);
            return false;
        },
    });

    try {
        const scene = await LoadTestScene(sceneManager);

        sceneManager.FixedUpdate(1 / 60, 1 / 60);

        assert.ok(receivedScenes.length > 0);
        assert.ok(receivedScenes.every((receivedScene) => receivedScene === scene));
    } finally {
        await sceneManager.Dispose();
    }
});

test("gated angular velocity keeps its profiler scope name", async () => {
    const receivedScenes = [];
    const sceneManager = CreateSceneManager({
        isSimulationEnabled(scene) {
            receivedScenes.push(scene);
            return false;
        },
    });
    const scopes = [];
    const endedScopes = [];

    try {
        const scene = await LoadTestScene(sceneManager);

        sceneManager.FixedUpdate(1 / 60, 1 / 60, {
            profiler: {
                BeginScope(name) {
                    scopes.push(name);
                    return name;
                },
                EndScope(name) {
                    endedScopes.push(name);
                },
            },
        });

        assert.ok(scopes.includes("fixed-update:AngularVelocitySystem"));
        assert.ok(endedScopes.includes("fixed-update:AngularVelocitySystem"));
        assert.ok(receivedScenes.includes(scene));
    } finally {
        await sceneManager.Dispose();
    }
});

test("browser scene manager rejects a non-function simulation gate", () => {
    assert.throws(
        () => CreateSceneManager({ isSimulationEnabled: false }),
        TypeError,
    );
});

test("browser scene manager passes the view camera provider to render preparation", async () => {
    const receivedScenes = [];
    const sceneManager = CreateSceneManager({
        getViewCamera(scene) {
            receivedScenes.push(scene);
            return {
                camera: new Camera(),
                worldMatrix: Matrix4.Identity(),
            };
        },
    });

    try {
        const scene = await LoadTestScene(sceneManager);

        sceneManager.PrepareRender(1, 1);

        assert.deepEqual(receivedScenes, [scene]);
    } finally {
        await sceneManager.Dispose();
    }
});

test("browser scene manager rejects a non-function view camera provider", () => {
    assert.throws(
        () => CreateSceneManager({ getViewCamera: false }),
        {
            name: "TypeError",
            message: "View camera provider must be a function or null.",
        },
    );
});

test("browser scene manager gates camera control with simulation", async () => {
    const sceneManager = CreateSceneManager({
        isSimulationEnabled: () => false,
        inputManager: CreateMoveForwardInputManager(),
    });

    try {
        const scene = await LoadTestScene(sceneManager);
        AddCameraController(scene);
        const position = scene.EntityManager
            .GetComponent(CAMERA_ID, Transform)
            .position;
        const before = [position.x, position.y, position.z];

        sceneManager.FixedUpdate(0.5, 0.5);

        assert.deepEqual([position.x, position.y, position.z], before);
    } finally {
        await sceneManager.Dispose();
    }
});

test("browser scene manager keeps camera control without a simulation gate", async () => {
    const sceneManager = CreateSceneManager({
        inputManager: CreateMoveForwardInputManager(),
    });

    try {
        const scene = await LoadTestScene(sceneManager);
        AddCameraController(scene);
        const position = scene.EntityManager
            .GetComponent(CAMERA_ID, Transform)
            .position;
        const beforeZ = position.z;

        sceneManager.FixedUpdate(0.5, 0.5);

        assert.ok(position.z < beforeZ);
    } finally {
        await sceneManager.Dispose();
    }
});
