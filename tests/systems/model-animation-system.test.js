import assert from "node:assert/strict";
import test from "node:test";
import { Camera } from "../../src/components/graphics/camera.js";
import { ModelAnimator } from "../../src/components/graphics/model-animator.js";
import { ModelRenderer } from "../../src/components/graphics/model-renderer.js";
import { Transform } from "../../src/components/transform.js";
import { AssetHandle } from "../../src/core/assets/asset-handle.js";
import { Scene } from "../../src/core/scene/scene.js";
import { AstralLogger } from "../../src/diagnostics/logger.js";
import { AnimationClip } from "../../src/graphics/animation/animation-clip.js";
import { Material } from "../../src/graphics/material.js";
import { Mesh } from "../../src/graphics/mesh.js";
import { ModelAsset } from "../../src/graphics/model-asset.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Vector3 } from "../../src/math/vector3.js";
import { SystemPhase } from "../../src/core/scene/system-scheduler.js";
import { ModelAnimationSnapshotSystem } from "../../src/systems/model-animation-snapshot-system.js";
import { ModelAnimationSystem } from "../../src/systems/model-animation-system.js";
import { ModelPoseSystem } from "../../src/systems/model-pose-system.js";
import { RenderSystem } from "../../src/systems/render-system.js";
import { TransformHierarchySystem } from "../../src/systems/transform-hierarchy-system.js";

const ENTITY_ID = "00000000-0000-4000-8000-000000000010";
const CAMERA_ID = "00000000-0000-4000-8000-000000000001";

function CreateLoadedHandle(assetId, asset) {
    const handle = new AssetHandle(assetId);
    handle._Replace(asset);
    return handle;
}

function CreateClip(name, duration, start, end) {
    return new AnimationClip(name, [
        {
            nodeIndex: 0,
            path: "translation",
            interpolation: "LINEAR",
            times: new Float32Array(duration === 0 ? [0] : [0, duration]),
            values: new Float32Array(
                duration === 0 ? [start, 0, 0] : [start, 0, 0, end, 0, 0],
            ),
        },
    ]);
}

function CreateModel({
    duration = 1,
    name = "Move",
    clips = [],
    includeDefaultClip = true,
    nodeCount = 1,
    restTranslation = 0,
} = {}) {
    const mesh = new Mesh(
        new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        new Float32Array([0, 0, 1, 0, 0, 1]),
    );
    const material = new Material({ bitmap: {} });
    const defaultClips = includeDefaultClip
        ? [CreateClip(name, duration, 0, 1)]
        : [];
    const primitiveTransform = Matrix4.Identity();
    primitiveTransform.elements[12] = restTranslation;
    return new ModelAsset(
        [{ mesh, material, transform: primitiveTransform, nodeIndex: 0 }],
        [],
        {
            nodes: Array.from(
                { length: nodeCount },
                (_, index) => ({
                    name: `Animated node ${index}`,
                    parentIndex: -1,
                    translation: [index === 0 ? restTranslation : 0, 0, 0],
                    rotation: [0, 0, 0, 1],
                    scale: [1, 1, 1],
                    matrix: null,
                }),
            ),
            clips: [...defaultClips, ...clips],
        },
    );
}

function CreateSkinnedModel() {
    const mesh = new Mesh(
        new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        new Float32Array([0, 0, 1, 0, 0, 1]),
        null,
        null,
        {
            joints: new Uint16Array(12),
            weights: new Float32Array([
                1, 0, 0, 0,
                1, 0, 0, 0,
                1, 0, 0, 0,
            ]),
        },
    );
    const inverseBindMatrix = Matrix4.Identity();
    inverseBindMatrix.elements[12] = -2;
    return new ModelAsset(
        [{
            mesh,
            material: new Material({ bitmap: {} }),
            transform: Matrix4.FromTRSInto(
                new Vector3(3, 0, 0),
                new Vector3(0, 0, 0),
                new Vector3(1, 1, 1),
                new Matrix4(),
            ),
            nodeIndex: 0,
            skinIndex: 0,
        }],
        [],
        {
            nodes: [
                {
                    name: "Mesh node",
                    parentIndex: -1,
                    translation: [3, 0, 0],
                    rotation: [0, 0, 0, 1],
                    scale: [1, 1, 1],
                    matrix: null,
                },
                {
                    name: "Joint",
                    parentIndex: -1,
                    translation: [2, 0, 0],
                    rotation: [0, 0, 0, 1],
                    scale: [1, 1, 1],
                    matrix: null,
                },
            ],
            skins: [{
                name: "One joint",
                jointNodeIndices: [1],
                inverseBindMatrices: new Float32Array(inverseBindMatrix.elements),
            }],
            clips: [new AnimationClip("Move", [{
                nodeIndex: 1,
                path: "translation",
                interpolation: "LINEAR",
                times: new Float32Array([0, 1]),
                values: new Float32Array([2, 0, 0, 4, 0, 0]),
            }])],
        },
    );
}

function CreateScene({
    initialClip = "Move",
    loop = true,
    speed = 1,
    duration = 1,
    clips = [],
    model: suppliedModel = null,
} = {}) {
    const calls = [];
    const renderer = { SetRenderItems: (...args) => calls.push(args) };
    const scene = new Scene("model-animation-system-test");
    const camera = scene.EntityManager.CreateEntity(CAMERA_ID, "Camera");
    scene.EntityManager.AddComponent(camera, Transform, new Transform());
    scene.EntityManager.AddComponent(camera, Camera, new Camera());
    scene.SetActiveCameraEntity(camera);

    const entityId = scene.EntityManager.CreateEntity(ENTITY_ID, "Animated model");
    const model = suppliedModel ?? CreateModel({ duration, clips });
    const modelHandle = CreateLoadedHandle("model:animated", model);
    const modelRenderer = new ModelRenderer(modelHandle);
    const animator = new ModelAnimator({ initialClip, loop, speed });
    scene.EntityManager.AddComponent(entityId, Transform, new Transform());
    scene.EntityManager.AddComponent(
        entityId,
        ModelRenderer,
        modelRenderer,
    );
    scene.EntityManager.AddComponent(entityId, ModelAnimator, animator);

    const snapshotSystem = new ModelAnimationSnapshotSystem();
    const animationSystem = new ModelAnimationSystem();
    let simulationEnabled = true;
    scene.AddSystem(SystemPhase.FixedUpdate, snapshotSystem);
    scene.AddSystem(SystemPhase.FixedUpdate, {
        ProfileName: "ModelAnimationSystem",
        Initialize: (currentScene) => animationSystem.Initialize(currentScene),
        FixedUpdate(currentScene, context) {
            if (simulationEnabled) {
                animationSystem.FixedUpdate(currentScene, context);
            }
        },
        Shutdown: () => animationSystem.Shutdown(),
    });
    scene.AddSystem(
        SystemPhase.PrepareRender,
        new TransformHierarchySystem(),
    );
    scene.AddSystem(SystemPhase.PrepareRender, new ModelPoseSystem());
    scene.AddSystem(
        SystemPhase.PrepareRender,
        new RenderSystem(renderer),
    );
    scene.Initialize();
    return {
        calls,
        entityId,
        api: animationSystem.API,
        model,
        modelHandle,
        modelRenderer,
        animator,
        scene,
        SetSimulationEnabled(value) {
            simulationEnabled = value;
        },
        FixedUpdate(deltaTime) {
            scene.FixedUpdate(deltaTime, deltaTime);
        },
        Render(alpha = 1) {
            scene.PrepareRender(alpha, 1);
            return calls.at(-1)[0];
        },
    };
}

test("model animation API is frozen and Play applies in the same fixed step", () => {
    const fixture = CreateScene({
        initialClip: null,
        clips: [CreateClip("Step Scale", 1, 2, 3)],
    });
    try {
        assert.ok(Object.isFrozen(fixture.api));
        assert.deepEqual(Object.keys(fixture.api), ["Play", "Stop", "GetState"]);

        fixture.api.Play(fixture.entityId, "Step Scale");
        fixture.FixedUpdate(0.25);

        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: "Step Scale",
            time: 0.25,
            duration: 1,
            loopCount: 0,
            isPlaying: true,
        });
        assert.equal(fixture.Render()[0].modelMatrix.elements[12], 2.25);
    } finally {
        fixture.scene.Dispose();
    }
});

test("a reload keeps the current clip and clamps its time to the new duration", () => {
    const fixture = CreateScene({ loop: false });
    try {
        fixture.FixedUpdate(0.75);
        fixture.modelHandle._Replace(CreateModel({ duration: 0.5 }));
        fixture.FixedUpdate(0);

        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: "Move",
            time: 0.5,
            duration: 0.5,
            loopCount: 0,
            isPlaying: false,
        });
        assert.equal(fixture.Render(0)[0].modelMatrix.elements[12], 1);
    } finally {
        fixture.scene.Dispose();
    }
});

test("a looping reload keeps its wrapped time and loop count", () => {
    const fixture = CreateScene();
    try {
        fixture.FixedUpdate(2.5);
        fixture.modelHandle._Replace(CreateModel({ duration: 1 }));
        fixture.FixedUpdate(0);

        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: "Move",
            time: 0.5,
            duration: 1,
            loopCount: 2,
            isPlaying: true,
        });
        assert.equal(fixture.Render(0)[0].modelMatrix.elements[12], 0.5);
    } finally {
        fixture.scene.Dispose();
    }
});

test("a shorter looping reload clamps its wrapped phase to the new duration", () => {
    const fixture = CreateScene();
    try {
        fixture.FixedUpdate(2.5);
        fixture.modelHandle._Replace(CreateModel({ duration: 0.25 }));
        fixture.FixedUpdate(0);

        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: "Move",
            time: 0,
            duration: 0.25,
            loopCount: 3,
            isPlaying: true,
        });
        assert.equal(fixture.Render(0)[0].modelMatrix.elements[12], 0);
    } finally {
        fixture.scene.Dispose();
    }
});

test("a longer reload resumes an ended non-looping clip", () => {
    const fixture = CreateScene({ loop: false });
    try {
        fixture.FixedUpdate(1.25);
        assert.equal(fixture.api.GetState(fixture.entityId).isPlaying, false);

        fixture.modelHandle._Replace(CreateModel({ duration: 2 }));
        fixture.FixedUpdate(0);
        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: "Move",
            time: 1,
            duration: 2,
            loopCount: 0,
            isPlaying: true,
        });

        fixture.FixedUpdate(1);
        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: "Move",
            time: 2,
            duration: 2,
            loopCount: 0,
            isPlaying: false,
        });
        assert.equal(fixture.Render()[0].modelMatrix.elements[12], 1);
    } finally {
        fixture.scene.Dispose();
    }
});

test("Play before the first step keeps its fade", () => {
    const fixture = CreateScene({
        initialClip: null,
        clips: [CreateClip("Other", 1, 2, 4)],
    });
    try {
        fixture.api.Play(fixture.entityId, "Other", { fadeSeconds: 0.5 });
        fixture.FixedUpdate(0.25);

        assert.equal(fixture.api.GetState(fixture.entityId).time, 0.25);
        assert.equal(fixture.Render()[0].modelMatrix.elements[12], 1.25);
    } finally {
        fixture.scene.Dispose();
    }
});

test("a missing clip warns once per model and starts at zero when restored", () => {
    const entries = [];
    const removeSink = AstralLogger.AddSink((entry) => entries.push(entry));
    const fixture = CreateScene();
    try {
        fixture.FixedUpdate(0.25);
        fixture.modelHandle._Replace(CreateModel({ includeDefaultClip: false }));
        fixture.FixedUpdate(0);
        fixture.Render();
        fixture.FixedUpdate(0);
        fixture.Render();

        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: "Move",
            time: 0,
            duration: 0,
            loopCount: 0,
            isPlaying: false,
        });
        assert.equal(fixture.Render()[0].modelMatrix.elements[12], 0);
        let warnings = entries.filter(
            (entry) => entry.message === "Model animation clip was not found.",
        );
        assert.equal(warnings.length, 1);
        assert.equal(warnings[0].details.clipName, "Move");

        fixture.modelHandle._Replace(CreateModel({ includeDefaultClip: false }));
        fixture.Render();
        warnings = entries.filter(
            (entry) => entry.message === "Model animation clip was not found.",
        );
        assert.equal(warnings.length, 2);

        fixture.modelHandle._Replace(CreateModel({ duration: 2 }));
        fixture.Render();
        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: "Move",
            time: 0,
            duration: 2,
            loopCount: 0,
            isPlaying: true,
        });
        fixture.FixedUpdate(0.25);
        assert.equal(fixture.Render()[0].modelMatrix.elements[12], 0.125);
    } finally {
        removeSink();
        fixture.scene.Dispose();
    }
});

test("a model reload ends a running fade at its target", () => {
    const fixture = CreateScene({ clips: [CreateClip("Other", 1, 2, 4)] });
    try {
        fixture.FixedUpdate(0.25);
        fixture.api.Play(fixture.entityId, "Other", { fadeSeconds: 0.5 });
        fixture.FixedUpdate(0.25);

        fixture.modelHandle._Replace(CreateModel({
            duration: 2,
            clips: [CreateClip("Other", 2, 4, 8)],
        }));
        fixture.FixedUpdate(0);

        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: "Other",
            time: 0.25,
            duration: 2,
            loopCount: 0,
            isPlaying: true,
        });
        assert.equal(fixture.Render(0)[0].modelMatrix.elements[12], 4.5);
    } finally {
        fixture.scene.Dispose();
    }
});

test("SetModelHandle uses a pose with the new model node count", () => {
    const fixture = CreateScene({ initialClip: null });
    try {
        assert.equal(fixture.Render()[0].modelMatrix.elements[12], 0);

        fixture.modelRenderer.SetModelHandle(CreateLoadedHandle(
            "model:replacement",
            CreateModel({
                includeDefaultClip: false,
                nodeCount: 3,
                restTranslation: 5,
            }),
        ));
        const renderItems = fixture.Render();

        assert.equal(renderItems.length, 1);
        assert.equal(renderItems[0].modelMatrix.elements[12], 5);
    } finally {
        fixture.scene.Dispose();
    }
});

test("EvaluatePose uses a reloaded model while simulation is disabled", () => {
    const fixture = CreateScene({ initialClip: null });
    try {
        fixture.SetSimulationEnabled(false);
        fixture.modelHandle._Replace(CreateModel({
            includeDefaultClip: false,
            nodeCount: 2,
            restTranslation: 4,
        }));

        assert.equal(fixture.Render(0)[0].modelMatrix.elements[12], 4);
        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: null,
            time: 0,
            duration: 0,
            loopCount: 0,
            isPlaying: false,
        });
    } finally {
        fixture.scene.Dispose();
    }
});

test("repeated Play keeps the playhead, updates options, and restart resets it", () => {
    const fixture = CreateScene();
    try {
        fixture.FixedUpdate(0.25);
        fixture.api.Play(fixture.entityId, "Move", { loop: false, speed: 2 });
        fixture.FixedUpdate(0.25);

        assert.equal(fixture.api.GetState(fixture.entityId).time, 0.75);
        fixture.FixedUpdate(0.75);
        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: "Move",
            time: 1,
            duration: 1,
            loopCount: 0,
            isPlaying: false,
        });

        fixture.api.Play(fixture.entityId, "Move", {
            loop: false,
            speed: 0.5,
            restart: true,
        });
        fixture.FixedUpdate(0.2);
        assert.equal(fixture.api.GetState(fixture.entityId).time, 0.1);
        assert.equal(fixture.api.GetState(fixture.entityId).isPlaying, true);
    } finally {
        fixture.scene.Dispose();
    }
});

test("repeated Play can stop looping from the wrapped playhead", () => {
    const fixture = CreateScene();
    try {
        fixture.FixedUpdate(2.5);
        fixture.api.Play(fixture.entityId, "Move", { loop: false });
        fixture.FixedUpdate(0.1);

        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: "Move",
            time: 0.6,
            duration: 1,
            loopCount: 0,
            isPlaying: true,
        });

        fixture.FixedUpdate(0.4);
        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: "Move",
            time: 1,
            duration: 1,
            loopCount: 0,
            isPlaying: false,
        });
    } finally {
        fixture.scene.Dispose();
    }
});

test("a new clip snaps the previous playhead", () => {
    const fixture = CreateScene({
        clips: [CreateClip("Step Scale", 1, 2, 3)],
    });
    try {
        fixture.FixedUpdate(0.75);
        fixture.api.Play(fixture.entityId, "Step Scale");
        fixture.FixedUpdate(0.25);

        assert.equal(fixture.api.GetState(fixture.entityId).clipName, "Step Scale");
        assert.equal(fixture.Render(0)[0].modelMatrix.elements[12], 2);
        assert.equal(fixture.Render(1)[0].modelMatrix.elements[12], 2.25);
    } finally {
        fixture.scene.Dispose();
    }
});

test("fades from the rest pose to a clip", () => {
    const fixture = CreateScene({ initialClip: null });
    try {
        fixture.api.Play(fixture.entityId, "Move", { fadeSeconds: 0.5 });
        fixture.FixedUpdate(0.25);

        assert.equal(fixture.api.GetState(fixture.entityId).clipName, "Move");
        assert.equal(fixture.Render()[0].modelMatrix.elements[12], 0.125);
    } finally {
        fixture.scene.Dispose();
    }
});

test("Play with fadeSeconds 0.3 blends clips at the midpoint while the source advances", () => {
    const fixture = CreateScene({ clips: [CreateClip("Other", 1, 2, 4)] });
    try {
        fixture.FixedUpdate(0.25);
        fixture.api.Play(fixture.entityId, "Other", { fadeSeconds: 0.3 });
        fixture.FixedUpdate(0.15);

        assert.equal(fixture.api.GetState(fixture.entityId).clipName, "Other");
        assert.equal(fixture.api.GetState(fixture.entityId).time, 0.15);
        assert.ok(Math.abs(fixture.Render()[0].modelMatrix.elements[12] - 1.35) < 1e-6);
    } finally {
        fixture.scene.Dispose();
    }
});

test("keeps the source clip speed when Play changes the target speed", () => {
    const fixture = CreateScene({
        speed: 0.5,
        clips: [CreateClip("Other", 1, 2, 4)],
    });
    try {
        fixture.FixedUpdate(0.25);
        fixture.api.Play(fixture.entityId, "Other", {
            speed: 2,
            fadeSeconds: 0.5,
        });
        fixture.FixedUpdate(0.25);

        assert.equal(fixture.Render()[0].modelMatrix.elements[12], 1.625);
    } finally {
        fixture.scene.Dispose();
    }
});

test("a completed fade holds the target pose after its source is dropped", () => {
    const fixture = CreateScene({ clips: [CreateClip("Other", 1, 2, 4)] });
    try {
        fixture.FixedUpdate(0.25);
        fixture.api.Play(fixture.entityId, "Other", { fadeSeconds: 0.25 });
        fixture.FixedUpdate(0.25);

        assert.equal(fixture.Render(1)[0].modelMatrix.elements[12], 2.5);
        fixture.FixedUpdate(0);
        assert.equal(fixture.Render(0)[0].modelMatrix.elements[12], 2.5);
    } finally {
        fixture.scene.Dispose();
    }
});

test("an interrupted fade starts at the current blended pose", () => {
    const fixture = CreateScene({ clips: [
        CreateClip("Other", 1, 2, 4),
        CreateClip("Third", 1, 4, 6),
    ] });
    try {
        fixture.FixedUpdate(0.25);
        fixture.api.Play(fixture.entityId, "Other", { fadeSeconds: 0.5 });
        fixture.FixedUpdate(0.25);
        const poseBeforeInterrupt = fixture.Render(1)[0].modelMatrix.elements[12];

        fixture.api.Play(fixture.entityId, "Third", { fadeSeconds: 0.5 });
        fixture.FixedUpdate(0.25);

        assert.equal(fixture.Render(0)[0].modelMatrix.elements[12], poseBeforeInterrupt);
    } finally {
        fixture.scene.Dispose();
    }
});

test("Stop interrupting a fade starts at the current blended pose", () => {
    const fixture = CreateScene({ clips: [CreateClip("Other", 1, 2, 4)] });
    try {
        fixture.FixedUpdate(0.25);
        fixture.api.Play(fixture.entityId, "Other", { fadeSeconds: 0.5 });
        fixture.FixedUpdate(0.25);
        const poseBeforeStop = fixture.Render(1)[0].modelMatrix.elements[12];

        fixture.api.Stop(fixture.entityId, { fadeSeconds: 0.5 });
        fixture.FixedUpdate(0.25);

        assert.equal(fixture.api.GetState(fixture.entityId).clipName, null);
        assert.equal(fixture.Render(0)[0].modelMatrix.elements[12], poseBeforeStop);
    } finally {
        fixture.scene.Dispose();
    }
});

test("Stop fades the current clip to the rest pose", () => {
    const fixture = CreateScene();
    try {
        fixture.FixedUpdate(0.5);
        fixture.api.Stop(fixture.entityId, { fadeSeconds: 0.5 });
        fixture.FixedUpdate(0.25);

        assert.equal(fixture.api.GetState(fixture.entityId).clipName, null);
        assert.equal(fixture.Render()[0].modelMatrix.elements[12], 0.375);

        fixture.FixedUpdate(0.25);
        assert.equal(fixture.Render()[0].modelMatrix.elements[12], 0);
    } finally {
        fixture.scene.Dispose();
    }
});

test("repeated Play of the target does not restart its fade", () => {
    const fixture = CreateScene({ clips: [CreateClip("Other", 1, 2, 4)] });
    try {
        fixture.FixedUpdate(0.25);
        fixture.api.Play(fixture.entityId, "Other", { fadeSeconds: 0.5 });
        fixture.FixedUpdate(0.25);
        fixture.api.Play(fixture.entityId, "Other", { fadeSeconds: 0.5 });
        fixture.FixedUpdate(0.25);

        assert.equal(fixture.Render()[0].modelMatrix.elements[12], 3);
    } finally {
        fixture.scene.Dispose();
    }
});

test("interpolates fade progress with render alpha", () => {
    const fixture = CreateScene({
        initialClip: null,
        clips: [CreateClip("Static", 0, 2, 2)],
    });
    try {
        fixture.api.Play(fixture.entityId, "Static", {
            loop: false,
            fadeSeconds: 1,
        });
        fixture.FixedUpdate(0.5);

        assert.equal(fixture.Render(0)[0].modelMatrix.elements[12], 0);
        assert.equal(fixture.Render(0.5)[0].modelMatrix.elements[12], 0.5);
        assert.equal(fixture.Render(1)[0].modelMatrix.elements[12], 1);
    } finally {
        fixture.scene.Dispose();
    }
});

test("a paused simulation holds the current fade pose", () => {
    const fixture = CreateScene({
        initialClip: null,
        clips: [CreateClip("Static", 0, 2, 2)],
    });
    try {
        fixture.api.Play(fixture.entityId, "Static", {
            loop: false,
            fadeSeconds: 1,
        });
        fixture.FixedUpdate(0.25);
        fixture.SetSimulationEnabled(false);
        fixture.FixedUpdate(0.5);

        assert.equal(fixture.Render(0.1)[0].modelMatrix.elements[12], 0.5);
        assert.equal(fixture.Render(0.9)[0].modelMatrix.elements[12], 0.5);
    } finally {
        fixture.scene.Dispose();
    }
});

test("fadeSeconds zero switches to the target at once", () => {
    const fixture = CreateScene({ clips: [CreateClip("Other", 1, 2, 4)] });
    try {
        fixture.FixedUpdate(0.25);
        fixture.api.Play(fixture.entityId, "Other", { fadeSeconds: 0 });
        fixture.FixedUpdate(0);

        assert.equal(fixture.Render(0)[0].modelMatrix.elements[12], 2);
        assert.equal(fixture.Render(1)[0].modelMatrix.elements[12], 2);
    } finally {
        fixture.scene.Dispose();
    }
});

test("Play before the first fixed step replaces the initial clip", () => {
    const fixture = CreateScene({ clips: [CreateClip("Step Scale", 1, 2, 3)] });
    try {
        fixture.api.Play(fixture.entityId, "Step Scale");
        fixture.FixedUpdate(0.25);

        assert.equal(fixture.api.GetState(fixture.entityId).clipName, "Step Scale");
        assert.equal(fixture.Render()[0].modelMatrix.elements[12], 2.25);
    } finally {
        fixture.scene.Dispose();
    }
});

test("Stop keeps the animator at rest and returns a playing clip to rest", () => {
    const fixture = CreateScene();
    try {
        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: null,
            time: 0,
            duration: 0,
            loopCount: 0,
            isPlaying: false,
        });
        fixture.api.Stop(fixture.entityId);
        fixture.FixedUpdate(0.25);
        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: null,
            time: 0,
            duration: 0,
            loopCount: 0,
            isPlaying: false,
        });

        fixture.api.Play(fixture.entityId, "Move");
        fixture.FixedUpdate(0.25);
        fixture.api.Stop(fixture.entityId);
        fixture.FixedUpdate(0.25);

        assert.deepEqual(fixture.api.GetState(fixture.entityId), {
            clipName: null,
            time: 0,
            duration: 0,
            loopCount: 0,
            isPlaying: false,
        });
        assert.equal(fixture.Render()[0].modelMatrix.elements[12], 0);
    } finally {
        fixture.scene.Dispose();
    }
});

test("GetState returns null before initialization, for absent animators, and after shutdown", () => {
    const system = new ModelAnimationSystem();
    assert.equal(system.API.GetState(ENTITY_ID), null);

    const fixture = CreateScene({ initialClip: null });
    assert.deepEqual(fixture.api.GetState(fixture.entityId), {
        clipName: null,
        time: 0,
        duration: 0,
        loopCount: 0,
        isPlaying: false,
    });
    const stateCopy = fixture.api.GetState(fixture.entityId);
    stateCopy.time = 99;
    assert.equal(fixture.api.GetState(fixture.entityId).time, 0);
    assert.equal(
        fixture.api.GetState("00000000-0000-4000-8000-000000000099"),
        null,
    );

    fixture.scene.Dispose();
    assert.equal(fixture.api.GetState(fixture.entityId), null);
});

test("GetState stops exposing an animator after its entity is destroyed", () => {
    const fixture = CreateScene();
    try {
        fixture.scene.EntityManager.DestroyEntity(fixture.entityId);
        fixture.FixedUpdate(1 / 60);

        assert.equal(fixture.api.GetState(fixture.entityId), null);
    } finally {
        fixture.scene.Dispose();
    }
});

test("model animation API validates every argument", () => {
    const fixture = CreateScene();
    const { api, entityId } = fixture;
    const otherId = "00000000-0000-4000-8000-000000000099";
    try {
        for (const [call, errorType] of [
            [() => api.Play("bad-id", "Move"), TypeError],
            [() => api.Play(entityId, ""), TypeError],
            [() => api.Play(entityId, "   "), TypeError],
            [() => api.Play(entityId, 4), TypeError],
            [() => api.Play(entityId, "Move", null), TypeError],
            [() => api.Play(entityId, "Move", []), TypeError],
            [() => api.Play(entityId, "Move", { unknown: true }), TypeError],
            [() => api.Play(entityId, "Move", { loop: 1 }), TypeError],
            [() => api.Play(entityId, "Move", { restart: 1 }), TypeError],
            [() => api.Play(entityId, "Move", { speed: "fast" }), TypeError],
            [() => api.Play(entityId, "Move", { speed: -1 }), RangeError],
            [() => api.Play(entityId, "Move", { speed: NaN }), RangeError],
            [() => api.Play(entityId, "Move", { speed: Infinity }), RangeError],
            [() => api.Play(entityId, "Move", { fadeSeconds: "slow" }), TypeError],
            [() => api.Play(entityId, "Move", { fadeSeconds: -1 }), RangeError],
            [() => api.Play(entityId, "Move", { fadeSeconds: NaN }), RangeError],
            [() => api.Play(entityId, "Move", { fadeSeconds: Infinity }), RangeError],
            [() => api.Stop("bad-id"), TypeError],
            [() => api.Stop(entityId, null), TypeError],
            [() => api.Stop(entityId, { unknown: true }), TypeError],
            [() => api.Stop(entityId, { fadeSeconds: false }), TypeError],
            [() => api.Stop(entityId, { fadeSeconds: -1 }), RangeError],
            [() => api.GetState("bad-id"), TypeError],
        ]) {
            assert.throws(call, errorType);
        }

        api.Play(otherId, "Move", { loop: false, speed: 0, fadeSeconds: 0 });
        api.Stop(otherId, { fadeSeconds: 0 });
    } finally {
        fixture.scene.Dispose();
    }
});

test("apply warnings happen once for each entity and clip name", () => {
    const fixture = CreateScene({ initialClip: null });
    const missingId = "00000000-0000-4000-8000-000000000099";
    const warnings = [];
    const removeSink = AstralLogger.AddSink((entry) => {
        if (entry.level === "WARN") {
            warnings.push(entry.details);
        }
    });
    try {
        fixture.api.Play(missingId, "Missing");
        fixture.api.Play(missingId, "Missing");
        fixture.api.Stop(missingId);
        fixture.api.Stop(missingId);
        fixture.api.Play(fixture.entityId, "Missing");
        fixture.api.Play(fixture.entityId, "Missing");
        fixture.api.Play(fixture.entityId, "Other Missing");
        fixture.FixedUpdate(0.25);

        assert.deepEqual(
            warnings.map(({ entityId, clipName }) => [entityId, clipName]),
            [
                [missingId, "Missing"],
                [missingId, null],
                [fixture.entityId, "Missing"],
                [fixture.entityId, "Other Missing"],
            ],
        );
    } finally {
        removeSink();
        fixture.scene.Dispose();
    }
});

test("queued Play copies its options", () => {
    const fixture = CreateScene({ initialClip: null });
    const options = { loop: false, speed: 0.5, restart: false };
    try {
        fixture.api.Play(fixture.entityId, "Move", options);
        options.speed = 2;
        options.loop = true;
        fixture.FixedUpdate(0.2);

        assert.equal(fixture.api.GetState(fixture.entityId).time, 0.1);
        assert.equal(fixture.api.GetState(fixture.entityId).loopCount, 0);
    } finally {
        fixture.scene.Dispose();
    }
});

test("repeated Play can end a zero-duration looping clip", () => {
    const fixture = CreateScene({ duration: 0 });
    try {
        fixture.FixedUpdate(1 / 60);
        assert.equal(fixture.api.GetState(fixture.entityId).isPlaying, true);

        fixture.api.Play(fixture.entityId, "Move", { loop: false });
        fixture.FixedUpdate(1 / 60);
        assert.equal(fixture.api.GetState(fixture.entityId).isPlaying, false);
    } finally {
        fixture.scene.Dispose();
    }
});

test("commands apply in the order that game code queues them", () => {
    const fixture = CreateScene({ initialClip: null });
    try {
        fixture.api.Play(fixture.entityId, "Move");
        fixture.api.Stop(fixture.entityId);
        fixture.FixedUpdate(0.25);
        assert.equal(fixture.api.GetState(fixture.entityId).clipName, null);

        fixture.api.Stop(fixture.entityId);
        fixture.api.Play(fixture.entityId, "Move");
        fixture.FixedUpdate(0.25);
        assert.equal(fixture.api.GetState(fixture.entityId).clipName, "Move");
        assert.equal(fixture.api.GetState(fixture.entityId).time, 0.25);
    } finally {
        fixture.scene.Dispose();
    }
});

test("plays an initial clip by one fixed step", () => {
    const fixture = CreateScene();
    try {
        fixture.FixedUpdate(1 / 60);
        const renderItems = fixture.Render();
        assert.equal(renderItems.length, 1);
        assert.ok(Math.abs(renderItems[0].modelMatrix.elements[12] - 1 / 60) < 1e-6);
    } finally {
        fixture.scene.Dispose();
    }
});

test("advances by one sixtieth of a second for each fixed step", () => {
    const fixture = CreateScene();
    try {
        for (let index = 0; index < 12; index += 1) {
            fixture.FixedUpdate(1 / 60);
        }

        const renderItems = fixture.Render();
        assert.ok(
            Math.abs(renderItems[0].modelMatrix.elements[12] - 12 / 60) <
                1e-6,
        );
        assert.ok(Math.abs(fixture.animator.State.time - 12 / 60) < 1e-6);
    } finally {
        fixture.scene.Dispose();
    }
});

test("interpolates between the previous and current fixed steps", () => {
    const fixture = CreateScene();
    try {
        fixture.FixedUpdate(1 / 60);

        const renderItems = fixture.Render(0.5);
        assert.ok(
            Math.abs(renderItems[0].modelMatrix.elements[12] - 1 / 120) <
                1e-6,
        );
    } finally {
        fixture.scene.Dispose();
    }
});

test("an animator without an initial clip uses the static model path", () => {
    const fixture = CreateScene({ initialClip: null });
    const staticId = "00000000-0000-4000-8000-000000000011";
    try {
        fixture.scene.EntityManager.CreateEntity(staticId, "Static model");
        fixture.scene.EntityManager.AddComponent(
            staticId,
            Transform,
            new Transform(),
        );
        fixture.scene.EntityManager.AddComponent(
            staticId,
            ModelRenderer,
            new ModelRenderer(
                CreateLoadedHandle("model:static", fixture.model),
            ),
        );
        fixture.FixedUpdate(1 / 60);

        const renderItems = fixture.Render();
        assert.equal(renderItems.length, 2);
        assert.deepEqual(
            renderItems[0].modelMatrix.elements,
            renderItems[1].modelMatrix.elements,
        );
        assert.deepEqual(fixture.animator.State, {
            clipName: null,
            time: 0,
            duration: 0,
            loopCount: 0,
            isPlaying: false,
        });
    } finally {
        fixture.scene.Dispose();
    }
});

test("loops through the wrap without interpolating backward", () => {
    const fixture = CreateScene();
    try {
        fixture.FixedUpdate(0.75);
        fixture.FixedUpdate(0.5);

        const renderItems = fixture.Render(0.25);
        assert.ok(
            Math.abs(renderItems[0].modelMatrix.elements[12] - 0.875) <
                1e-6,
        );
        assert.ok(Math.abs(fixture.animator.State.time - 0.25) < 1e-6);
        assert.equal(fixture.animator.State.loopCount, 1);
    } finally {
        fixture.scene.Dispose();
    }
});

test("a non-looping clip holds its last pose when it ends", () => {
    const fixture = CreateScene({ loop: false });
    try {
        fixture.FixedUpdate(0.75);
        fixture.FixedUpdate(0.5);

        const renderItems = fixture.Render();
        assert.equal(renderItems[0].modelMatrix.elements[12], 1);
        assert.deepEqual(fixture.animator.State, {
            clipName: "Move",
            time: 1,
            duration: 1,
            loopCount: 0,
            isPlaying: false,
        });
    } finally {
        fixture.scene.Dispose();
    }
});

test("a zero-duration clip never wraps and ends when it is not looping", () => {
    const looping = CreateScene({ duration: 0 });
    const once = CreateScene({ duration: 0, loop: false });
    try {
        looping.FixedUpdate(1 / 60);
        once.FixedUpdate(1 / 60);

        assert.equal(looping.animator.State.time, 0);
        assert.equal(looping.animator.State.loopCount, 0);
        assert.equal(looping.animator.State.isPlaying, true);
        assert.equal(once.animator.State.time, 0);
        assert.equal(once.animator.State.isPlaying, false);
    } finally {
        looping.scene.Dispose();
        once.scene.Dispose();
    }
});

test("speed zero freezes the pose and speed two doubles playback rate", () => {
    const frozen = CreateScene({ speed: 0 });
    const doubled = CreateScene({ speed: 2 });
    try {
        frozen.FixedUpdate(0.25);
        doubled.FixedUpdate(0.25);

        assert.equal(frozen.Render()[0].modelMatrix.elements[12], 0);
        assert.equal(frozen.animator.State.time, 0);
        assert.equal(doubled.Render()[0].modelMatrix.elements[12], 0.5);
        assert.equal(doubled.animator.State.time, 0.5);
    } finally {
        frozen.scene.Dispose();
        doubled.scene.Dispose();
    }
});

test("Play changes runtime options without changing authored settings", () => {
    const fixture = CreateScene({ loop: false, speed: 0.5 });
    try {
        fixture.FixedUpdate(0.25);
        fixture.api.Play(fixture.entityId, "Move", { loop: true, speed: 2 });
        fixture.FixedUpdate(0.25);

        assert.equal(fixture.animator.Loop, false);
        assert.equal(fixture.animator.Speed, 0.5);
        assert.equal(fixture.Render()[0].modelMatrix.elements[12], 0.625);
        assert.equal(fixture.animator.State.time, 0.625);
        assert.equal(fixture.animator.State.loopCount, 0);
    } finally {
        fixture.scene.Dispose();
    }
});

test("rejects negative and non-finite fixed-step delta times", () => {
    const fixture = CreateScene();
    try {
        for (const deltaTime of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
            assert.throws(
                () => fixture.animator.Step(fixture.model, deltaTime),
                RangeError,
            );
        }
    } finally {
        fixture.scene.Dispose();
    }
});

test("edit mode shows rest pose and pause holds the last pose", () => {
    const edit = CreateScene();
    const paused = CreateScene();
    try {
        edit.SetSimulationEnabled(false);
        edit.FixedUpdate(0.5);
        edit.FixedUpdate(0.5);
        assert.equal(edit.Render(0.9)[0].modelMatrix.elements[12], 0);

        paused.FixedUpdate(0.5);
        paused.SetSimulationEnabled(false);
        paused.FixedUpdate(0.25);
        const lowAlpha = paused.Render(0.1)[0].modelMatrix.elements[12];
        const highAlpha = paused.Render(0.9)[0].modelMatrix.elements[12];
        assert.equal(lowAlpha, 0.5);
        assert.equal(highAlpha, 0.5);
    } finally {
        edit.scene.Dispose();
        paused.scene.Dispose();
    }
});

test("a disabled animator uses the static model path", () => {
    const fixture = CreateScene();
    try {
        fixture.FixedUpdate(0.5);
        fixture.scene.SetComponentEnabled(fixture.entityId, ModelAnimator, false);

        const renderItems = fixture.Render();
        assert.equal(renderItems[0].modelMatrix.elements[12], 0);
    } finally {
        fixture.scene.Dispose();
    }
});

test("an entity without an animator keeps its static model matrix", () => {
    const fixture = CreateScene();
    const staticId = "00000000-0000-4000-8000-000000000011";
    try {
        fixture.scene.EntityManager.CreateEntity(staticId, "Static model");
        fixture.scene.EntityManager.AddComponent(
            staticId,
            Transform,
            new Transform(),
        );
        fixture.scene.EntityManager.AddComponent(
            staticId,
            ModelRenderer,
            new ModelRenderer(
                CreateLoadedHandle("model:static", fixture.model),
            ),
        );
        fixture.FixedUpdate(0.5);

        const renderItems = fixture.Render();
        assert.equal(renderItems.length, 2);
        assert.equal(renderItems[0].modelMatrix.elements[12], 0.5);
        assert.equal(renderItems[1].modelMatrix.elements[12], 0);
    } finally {
        fixture.scene.Dispose();
    }
});

test("skinned primitives use the entity matrix and interpolated joint matrices", () => {
    const fixture = CreateScene({ model: CreateSkinnedModel() });
    const transform = fixture.scene.EntityManager.GetComponent(
        fixture.entityId,
        Transform,
    );
    transform.position.Set(10, 0, 0);
    try {
        fixture.FixedUpdate(0.5);

        const [renderItem] = fixture.Render();
        assert.equal(renderItem.modelMatrix.elements[12], 10);
        assert.deepEqual(
            renderItem.jointMatrices,
            new Float32Array([
                1, 0, 0, 0,
                0, 1, 0, 0,
                0, 0, 1, 0,
                1, 0, 0, 1,
            ]),
        );
    } finally {
        fixture.scene.Dispose();
    }
});

test("skinned primitives without an animator use the rest joint matrices", () => {
    const fixture = CreateScene({
        model: CreateSkinnedModel(),
        initialClip: null,
    });
    fixture.scene.EntityManager.RemoveComponent(fixture.entityId, ModelAnimator);
    try {
        const [renderItem] = fixture.Render();

        assert.equal(renderItem.modelMatrix.elements[12], 0);
        assert.deepEqual(
            renderItem.jointMatrices,
            new Float32Array([
                1, 0, 0, 0,
                0, 1, 0, 0,
                0, 0, 1, 0,
                0, 0, 0, 1,
            ]),
        );
    } finally {
        fixture.scene.Dispose();
    }
});

test("skinned primitives with a disabled animator use the rest joint matrices", () => {
    const fixture = CreateScene({ model: CreateSkinnedModel() });
    try {
        fixture.FixedUpdate(0.5);
        fixture.scene.SetComponentEnabled(fixture.entityId, ModelAnimator, false);

        const [renderItem] = fixture.Render();
        assert.deepEqual(
            renderItem.jointMatrices,
            new Float32Array([
                1, 0, 0, 0,
                0, 1, 0, 0,
                0, 0, 1, 0,
                0, 0, 0, 1,
            ]),
        );
    } finally {
        fixture.scene.Dispose();
    }
});

test("warns once when the initial clip is unknown", () => {
    const entries = [];
    const removeSink = AstralLogger.AddSink((entry) => entries.push(entry));
    const fixture = CreateScene({ initialClip: "Missing" });
    try {
        for (let index = 0; index < 10; index += 1) {
            fixture.FixedUpdate(1 / 60);
            fixture.Render();
        }

        assert.equal(
            entries.filter(
                (entry) => entry.message === "Model animation clip was not found.",
            ).length,
            1,
        );
        assert.equal(fixture.animator.State.clipName, "Missing");
        assert.equal(fixture.animator.State.isPlaying, false);
        assert.equal(fixture.calls.at(-1)[0][0].modelMatrix.elements[12], 0);
    } finally {
        removeSink();
        fixture.scene.Dispose();
    }
});

test("creates a new pose when the model instance changes", () => {
    const fixture = CreateScene();
    try {
        fixture.animator.EvaluatePose(fixture.model, 0);
        const firstPose = fixture.animator.Pose;
        fixture.animator.EvaluatePose(CreateModel(), 0);

        assert.notStrictEqual(fixture.animator.Pose, firstPose);
        assert.notStrictEqual(fixture.animator.State, fixture.animator.State);
    } finally {
        fixture.scene.Dispose();
    }
});
