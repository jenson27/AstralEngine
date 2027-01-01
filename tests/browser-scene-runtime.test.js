import assert from "node:assert/strict";
import test from "node:test";
import { AngularVelocity } from "../src/components/angular-velocity.js";
import { Camera } from "../src/components/graphics/camera.js";
import { CameraController } from "../src/components/graphics/camera-controller.js";
import { Transform } from "../src/components/transform.js";
import { CreateBrowserSceneManager } from "../src/browser/browser-scene-runtime.js";
import { SystemPhase } from "../src/core/scene/system-scheduler.js";
import { Profiler } from "../src/diagnostics/profiling/profiler.js";
import { Matrix4 } from "../src/math/matrix4.js";
import { SpriteActionRegistry } from "../src/systems/sprite-action-registry.js";

const CAMERA_ID = "00000000-0000-4000-8000-000000000001";
const ROTATING_ENTITY_ID = "00000000-0000-4000-8000-000000000002";
const PHYSICS_2D_ENTITY_ID = "00000000-0000-4000-8000-000000000003";

function CreateAudioMixer() {
    return {
        Play: () => null,
        Stop: () => false,
        StopOwner: () => 0,
    };
}

function CreateAssetRuntime(catalog) {
    return {
        catalog,
        manager: {
            async Acquire(assetId) {
                const asset = { buffer: { duration: 1, numberOfChannels: 1 } };
                const handle = { AssetId: assetId, Current: asset };
                return {
                    Asset: asset,
                    Handle: handle,
                    Release() {},
                };
            },
        },
    };
}

function CreateAudioReferenceScene(assetId) {
    const sceneData = CreateSceneData();
    sceneData.assets = [assetId];
    sceneData.entities[0].components.push({
        typeId: "audioSource",
        version: 1,
        data: { audioAssetId: assetId },
    });
    return sceneData;
}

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
    game = null,
    inputManager = null,
    audioMixer = CreateAudioMixer(),
    assetRuntime = null,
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
        audioMixer,
        assetRuntime: assetRuntime ?? {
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
        game: game ?? {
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

test("browser scene manager requires an audio mixer", () => {
    assert.throws(() => CreateSceneManager({ audioMixer: null }), TypeError);
});

test("browser scene manager rejects an unknown audio asset ID", async () => {
    const assetId = "audio:missing";
    const sceneManager = CreateSceneManager({
        assetRuntime: CreateAssetRuntime({
            GetRequired(requestedAssetId) {
                throw new Error(`Unknown asset ID: ${requestedAssetId}`);
            },
        }),
    });

    await assert.rejects(
        sceneManager.LoadSceneData(CreateAudioReferenceScene(assetId)),
        (error) => error.cause?.message === `Unknown asset ID: ${assetId}`,
    );
    await sceneManager.Dispose();
});

test("browser scene manager rejects a non-audio asset for an AudioSource", async () => {
    const assetId = "audio:wrong-type";
    const sceneManager = CreateSceneManager({
        assetRuntime: CreateAssetRuntime({
            GetRequired: () => ({ typeId: "mesh" }),
        }),
    });

    await assert.rejects(
        sceneManager.LoadSceneData(CreateAudioReferenceScene(assetId)),
        (error) =>
            error.cause?.message ===
            `Asset "${assetId}" must have type "audio".`,
    );
    await sceneManager.Dispose();
});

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

test("browser scene manager passes physics and audio APIs and runs audio after sprites", async () => {
    let receivedPhysics2D = null;
    let receivedAudio = null;
    let receivedModelAnimation = null;
    let simulationEnabled = false;
    const game = {
        RegisterSceneTypes() {},
        CreateSystems({ physics2D, audio, modelAnimation }) {
            receivedPhysics2D = physics2D;
            receivedAudio = audio;
            receivedModelAnimation = modelAnimation;
            return [];
        },
    };
    const sceneManager = CreateSceneManager({
        game,
        isSimulationEnabled: () => simulationEnabled,
    });
    const sceneData = CreateSceneData();
    sceneData.entities.push({
        id: PHYSICS_2D_ENTITY_ID,
        components: [
            {
                typeId: "transform",
                version: 1,
                data: {
                    position: [0, 2, 0],
                    rotation: [0, 0, 0],
                    scale: [1, 1, 1],
                },
            },
            {
                typeId: "physicsBody2D",
                version: 1,
                data: {},
            },
            {
                typeId: "colliderSet2D",
                version: 1,
                data: {
                    shapes: [{ shape: "circle", radius: 0.5 }],
                },
            },
        ],
    });

    try {
        const scene = await sceneManager.LoadSceneData(sceneData);
        const transform = scene.EntityManager.GetComponent(
            PHYSICS_2D_ENTITY_ID,
            Transform,
        );
        assert.ok(Object.isFrozen(receivedPhysics2D));
        assert.equal(typeof receivedPhysics2D.ApplyForce, "function");
        assert.ok(Object.isFrozen(receivedAudio));
        assert.equal(typeof receivedAudio.Play, "function");
        assert.equal(typeof receivedAudio.Stop, "function");
        assert.ok(Object.isFrozen(receivedModelAnimation));
        assert.equal(typeof receivedModelAnimation.Play, "function");
        assert.equal(typeof receivedModelAnimation.Stop, "function");
        assert.equal(typeof receivedModelAnimation.GetState, "function");

        sceneManager.FixedUpdate(0.5, 0.5);
        assert.equal(transform.position.y, 2);

        simulationEnabled = true;
        const profiler = new Profiler();
        profiler.BeginFrame(1);
        sceneManager.FixedUpdate(0.5, 1, { profiler });
        sceneManager.PrepareRender(0.5, 1, { profiler });
        const frame = profiler.EndFrame();
        assert.ok(transform.position.y < 2);

        const fixedSystemNames = frame.scopes
            .filter(
                (scope) =>
                    scope.category === "system" &&
                    scope.name.startsWith("fixed-update:"),
            )
            .map((scope) => scope.name);
        const physics3DIndex = fixedSystemNames.indexOf(
            "fixed-update:PhysicsSystem3D",
        );
        const transformSnapshotIndex = fixedSystemNames.indexOf(
            "fixed-update:TransformSnapshotSystem",
        );
        const modelAnimationSnapshotIndex = fixedSystemNames.indexOf(
            "fixed-update:ModelAnimationSnapshotSystem",
        );
        const physics2DIndex = fixedSystemNames.indexOf(
            "fixed-update:PhysicsSystem2D",
        );
        const spriteAnimationIndex = fixedSystemNames.indexOf(
            "fixed-update:SpriteAnimationSystem",
        );
        const audioIndex = fixedSystemNames.indexOf(
            "fixed-update:AudioSystem",
        );
        const modelAnimationIndex = fixedSystemNames.indexOf(
            "fixed-update:ModelAnimationSystem",
        );
        assert.ok(modelAnimationSnapshotIndex > transformSnapshotIndex);
        assert.ok(physics3DIndex >= 0);
        assert.ok(physics2DIndex > physics3DIndex);
        assert.ok(spriteAnimationIndex > physics2DIndex);
        assert.ok(modelAnimationIndex > spriteAnimationIndex);
        assert.ok(audioIndex > modelAnimationIndex);
        assert.equal(audioIndex, fixedSystemNames.length - 1);

        const prepareSystemNames = frame.scopes
            .filter(
                (scope) =>
                    scope.category === "system" &&
                    scope.name.startsWith("prepare-render:"),
            )
            .map((scope) => scope.name);
        const transformHierarchyIndex = prepareSystemNames.indexOf(
            "prepare-render:TransformHierarchySystem",
        );
        const modelPoseIndex = prepareSystemNames.indexOf(
            "prepare-render:ModelPoseSystem",
        );
        const renderIndex = prepareSystemNames.indexOf(
            "prepare-render:RenderSystem",
        );
        assert.ok(modelPoseIndex > transformHierarchyIndex);
        assert.ok(renderIndex > modelPoseIndex);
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
