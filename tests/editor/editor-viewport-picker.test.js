import assert from "node:assert/strict";
import test from "node:test";
import { MeshRenderer } from "../../src/components/graphics/mesh-renderer.js";
import { ModelRenderer } from "../../src/components/graphics/model-renderer.js";
import { SpriteAnimator } from "../../src/components/graphics/sprite-animator.js";
import { SpriteRenderer } from "../../src/components/graphics/sprite-renderer.js";
import { Transform } from "../../src/components/transform.js";
import { AssetHandle } from "../../src/core/assets/asset-handle.js";
import { Scene } from "../../src/core/scene/scene.js";
import { EditorCamera } from "../../src/editor/viewport/editor-camera.js";
import { EditorViewportPicker } from "../../src/editor/viewport/editor-viewport-picker.js";
import { PlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";
import { Material } from "../../src/graphics/material.js";
import { ModelAsset } from "../../src/graphics/model-asset.js";
import { CreateCubeMesh } from "../../src/graphics/primitives/cube.js";
import { SpriteAnimationAsset } from "../../src/graphics/sprite-animation-asset.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Vector2 } from "../../src/math/vector2.js";
import { Vector3 } from "../../src/math/vector3.js";

function CreateLoadedHandle(assetId, asset) {
    const handle = new AssetHandle(assetId);
    handle._Replace(asset);
    return handle;
}

function CreateFixture() {
    const scene = new Scene("editor-viewport-picker-test");
    scene.Initialize();
    const camera = new EditorCamera({
        position: new Vector3(0, 0, 10),
        yaw: 0,
        pitch: 0,
    });
    const canvas = { clientWidth: 800, clientHeight: 600 };
    const cameras = {
        Find(candidateScene) {
            return candidateScene === scene ? camera : null;
        },
    };
    const sceneManager = { ActiveScene: scene };
    const playMode = { State: PlayModeState.Edit };

    return {
        canvas,
        cameras,
        picker: new EditorViewportPicker({
            canvas,
            cameras,
            sceneManager,
            playMode,
        }),
        scene,
        camera,
        playMode,
        sceneManager,
    };
}

function AddMeshEntity(
    fixture,
    entityId,
    {
        position = new Vector3(),
        rotation = new Vector3(),
        scale = new Vector3(1, 1, 1),
    } = {},
) {
    const { scene } = fixture;
    const transform = new Transform();
    transform.position.CopyFrom(position);
    transform.rotation.CopyFrom(rotation);
    transform.scale.CopyFrom(scale);
    transform.UpdateWorldMatrix(null, 1);
    scene.EntityManager.CreateEntity(entityId, "Pickable mesh");
    scene.EntityManager.AddComponent(entityId, Transform, transform);

    const mesh = CreateCubeMesh(1);
    const meshHandle = CreateLoadedHandle(`mesh:${entityId}`, mesh);
    const materialHandle = CreateLoadedHandle(
        `material:${entityId}`,
        new Material(null),
    );
    scene.EntityManager.AddComponent(
        entityId,
        MeshRenderer,
        new MeshRenderer(meshHandle, {
            side: materialHandle,
            top: materialHandle,
            bottom: materialHandle,
        }),
    );
    return entityId;
}

function AddModelEntity(fixture, entityId, primitivePosition) {
    const { scene } = fixture;
    const transform = new Transform();
    transform.UpdateWorldMatrix(null, 1);
    scene.EntityManager.CreateEntity(entityId, "Pickable model");
    scene.EntityManager.AddComponent(entityId, Transform, transform);

    const model = new ModelAsset([
        {
            mesh: CreateCubeMesh(1),
            material: new Material(null),
            transform: Matrix4.FromTRS(
                primitivePosition,
                new Vector3(),
                new Vector3(1, 1, 1),
            ),
        },
    ]);
    const modelHandle = CreateLoadedHandle(`model:${entityId}`, model);
    scene.EntityManager.AddComponent(
        entityId,
        ModelRenderer,
        new ModelRenderer(modelHandle),
    );
    return entityId;
}

function CreateSpriteAnimation() {
    return new SpriteAnimationAsset(
        {
            version: 1,
            textureAssetId: "texture:sprite-sheet",
            grid: { frameWidth: 2, frameHeight: 2, columns: 1 },
            pixelsPerUnit: 1,
            pivot: [0.5, 0.5],
            defaultClip: "idle",
            eventToClip: {},
            clips: {
                idle: { frames: [{ frame: 0, durationMs: 100 }] },
            },
        },
        { bitmap: {}, width: 2, height: 2 },
    );
}

function AddSpriteEntity(fixture, entityId) {
    const { scene } = fixture;
    const transform = new Transform();
    transform.UpdateWorldMatrix(null, 1);
    scene.EntityManager.CreateEntity(entityId, "Pickable sprite");
    scene.EntityManager.AddComponent(entityId, Transform, transform);
    scene.EntityManager.AddComponent(
        entityId,
        SpriteRenderer,
        new SpriteRenderer(),
    );
    const animationHandle = CreateLoadedHandle(
        `animation:${entityId}`,
        CreateSpriteAnimation(),
    );
    scene.EntityManager.AddComponent(
        entityId,
        SpriteAnimator,
        new SpriteAnimator(animationHandle),
    );
    return entityId;
}

test("Pick returns the unit cube under the centre pixel", (t) => {
    const fixture = CreateFixture();
    t.after(() => fixture.scene.Dispose());
    const entityId = AddMeshEntity(
        fixture,
        "00000000-0000-4000-8000-000000000001",
    );

    assert.equal(fixture.picker.Pick(400, 300), entityId);
});

test("Pick returns the nearer of two cubes on the ray", (t) => {
    const fixture = CreateFixture();
    t.after(() => fixture.scene.Dispose());
    AddMeshEntity(
        fixture,
        "00000000-0000-4000-8000-000000000002",
    );
    const nearerEntityId = AddMeshEntity(
        fixture,
        "00000000-0000-4000-8000-000000000003",
        { position: new Vector3(0, 0, 4) },
    );

    assert.equal(fixture.picker.Pick(400, 300), nearerEntityId);
});

test("Pick finds a rotated and scaled cube at its projected centre", (t) => {
    const fixture = CreateFixture();
    t.after(() => fixture.scene.Dispose());
    const entityId = AddMeshEntity(
        fixture,
        "00000000-0000-4000-8000-000000000004",
        {
            rotation: new Vector3(0, Math.PI / 4, 0),
            scale: new Vector3(2, 2, 2),
        },
    );

    assert.equal(fixture.picker.Pick(400, 300), entityId);
});

test("Pick returns null for a pixel off every object", (t) => {
    const fixture = CreateFixture();
    t.after(() => fixture.scene.Dispose());
    AddMeshEntity(
        fixture,
        "00000000-0000-4000-8000-000000000005",
    );

    assert.equal(fixture.picker.Pick(0, 0), null);
});

test("Pick skips an inactive mesh entity", (t) => {
    const fixture = CreateFixture();
    t.after(() => fixture.scene.Dispose());
    const entityId = AddMeshEntity(
        fixture,
        "00000000-0000-4000-8000-000000000006",
    );
    fixture.scene.SetEntityActive(entityId, false);

    assert.equal(fixture.picker.Pick(400, 300), null);
});

test("Pick skips a disabled MeshRenderer", (t) => {
    const fixture = CreateFixture();
    t.after(() => fixture.scene.Dispose());
    const entityId = AddMeshEntity(
        fixture,
        "00000000-0000-4000-8000-000000000007",
    );
    fixture.scene.SetComponentEnabled(entityId, MeshRenderer, false);

    assert.equal(fixture.picker.Pick(400, 300), null);
});

test("Pick skips an entity with a zero scale", (t) => {
    const fixture = CreateFixture();
    t.after(() => fixture.scene.Dispose());
    AddMeshEntity(
        fixture,
        "00000000-0000-4000-8000-000000000008",
        { scale: new Vector3(0, 0, 0) },
    );

    assert.doesNotThrow(() => assert.equal(fixture.picker.Pick(400, 300), null));
});

test("Pick returns null outside Edit mode", (t) => {
    const fixture = CreateFixture();
    t.after(() => fixture.scene.Dispose());
    AddMeshEntity(
        fixture,
        "00000000-0000-4000-8000-000000000009",
    );
    fixture.playMode.State = PlayModeState.Playing;

    assert.equal(fixture.picker.Pick(400, 300), null);
});

test("Pick returns null without an active scene", (t) => {
    const fixture = CreateFixture();
    t.after(() => fixture.scene.Dispose());
    fixture.sceneManager.ActiveScene = null;

    assert.equal(fixture.picker.Pick(400, 300), null);
});

test("Pick returns null without a cached editor camera", (t) => {
    const fixture = CreateFixture();
    t.after(() => fixture.scene.Dispose());
    fixture.cameras.Find = () => null;

    assert.equal(fixture.picker.Pick(400, 300), null);
});

test("Pick returns null when the canvas has no positive size", (t) => {
    const fixture = CreateFixture();
    t.after(() => fixture.scene.Dispose());
    fixture.canvas.clientWidth = 0;

    assert.equal(fixture.picker.Pick(400, 300), null);
});

test("Pick returns null when the canvas height is not positive", (t) => {
    const fixture = CreateFixture();
    t.after(() => fixture.scene.Dispose());
    fixture.canvas.clientHeight = 0;

    assert.equal(fixture.picker.Pick(400, 300), null);
});

test("constructor checks its dependencies by shape", (t) => {
    const fixture = CreateFixture();
    t.after(() => fixture.scene.Dispose());
    const dependencies = {
        canvas: fixture.canvas,
        cameras: fixture.cameras,
        sceneManager: fixture.sceneManager,
        playMode: fixture.playMode,
    };
    const invalidDependencies = [
        { ...dependencies, canvas: {} },
        { ...dependencies, cameras: {} },
        { ...dependencies, sceneManager: {} },
        { ...dependencies, playMode: {} },
    ];

    for (const invalid of invalidDependencies) {
        assert.throws(() => new EditorViewportPicker(invalid), TypeError);
    }
});

test("Pick finds a model primitive at its translated position", (t) => {
    const fixture = CreateFixture();
    t.after(() => fixture.scene.Dispose());
    const primitivePosition = new Vector3(3, 0, 0);
    const entityId = AddModelEntity(
        fixture,
        "00000000-0000-4000-8000-000000000010",
        primitivePosition,
    );
    const screen = new Vector2();
    assert.equal(
        fixture.camera.WorldToScreenInto(
            primitivePosition,
            800,
            600,
            screen,
        ),
        true,
    );

    assert.equal(fixture.picker.Pick(Math.round(screen.x), 300), entityId);
});

test("Pick hits a sprite centre and misses just outside its rectangle", (t) => {
    const fixture = CreateFixture();
    t.after(() => fixture.scene.Dispose());
    const entityId = AddSpriteEntity(
        fixture,
        "00000000-0000-4000-8000-000000000011",
    );

    assert.equal(fixture.picker.Pick(400, 300), entityId);
    assert.equal(fixture.picker.Pick(455, 300), null);
});
