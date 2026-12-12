import assert from "node:assert/strict";
import test from "node:test";
import { Camera } from "../../src/components/graphics/camera.js";
import { SpriteAnimator } from "../../src/components/graphics/sprite-animator.js";
import { SpriteRenderer } from "../../src/components/graphics/sprite-renderer.js";
import { Transform } from "../../src/components/transform.js";
import { MeshRenderer } from "../../src/components/graphics/mesh-renderer.js";
import { ModelRenderer } from "../../src/components/graphics/model-renderer.js";
import { Material } from "../../src/graphics/material.js";
import { CreateCubeMesh } from "../../src/graphics/primitives/cube.js";
import { ModelAsset } from "../../src/graphics/model-asset.js";
import { Scene } from "../../src/core/scene/scene.js";
import { AssetHandle } from "../../src/core/assets/asset-handle.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Vector3 } from "../../src/math/vector3.js";
import { ComputeEntityRenderBounds } from "../../src/editor/viewport/entity-render-bounds.js";

function AddTransform(scene, position = new Vector3()) {
    const entityId = scene.EntityManager.CreateEntity();
    const transform = new Transform();
    transform.position.CopyFrom(position);
    transform.UpdateWorldMatrix(null, 1);
    scene.EntityManager.AddComponent(entityId, Transform, transform);
    return entityId;
}

function CreateMeshRenderer(mesh) {
    const meshHandle = new AssetHandle("mesh:bounds-test");
    meshHandle._Replace(mesh);
    const materialHandle = new AssetHandle("material:bounds-test");
    materialHandle._Replace(new Material(null));
    const materialsBySlot = Object.fromEntries(
        mesh.Submeshes.map(({ materialSlot }) => [materialSlot, materialHandle]),
    );
    return new MeshRenderer(meshHandle, materialsBySlot);
}

test("returns the mesh bounds transformed to world space", () => {
    const scene = new Scene("entity-render-bounds-test");
    const entityId = AddTransform(scene, new Vector3(5, 0, 0));
    scene.EntityManager.AddComponent(
        entityId,
        MeshRenderer,
        CreateMeshRenderer(CreateCubeMesh(1)),
    );

    const bounds = ComputeEntityRenderBounds(
        scene,
        entityId,
        Matrix4.Identity(),
    );

    assert.deepEqual(bounds.minimum.ToArray(), [4.5, -0.5, -0.5]);
    assert.deepEqual(bounds.maximum.ToArray(), [5.5, 0.5, 0.5]);
});

test("returns model asset bounds transformed to world space", () => {
    const scene = new Scene("entity-render-bounds-test");
    const entityId = AddTransform(scene, new Vector3(5, 0, 0));
    const model = new ModelAsset([
        {
            mesh: CreateCubeMesh(1),
            material: new Material(null),
            transform: Matrix4.Identity(),
        },
    ]);
    const modelHandle = new AssetHandle("model:bounds-test");
    modelHandle._Replace(model);
    scene.EntityManager.AddComponent(
        entityId,
        ModelRenderer,
        new ModelRenderer(modelHandle),
    );

    const bounds = ComputeEntityRenderBounds(
        scene,
        entityId,
        Matrix4.Identity(),
    );

    assert.deepEqual(bounds.minimum.ToArray(), [4.5, -0.5, -0.5]);
    assert.deepEqual(bounds.maximum.ToArray(), [5.5, 0.5, 0.5]);
});

test("returns null for an inactive entity", () => {
    const scene = new Scene("entity-render-bounds-test");
    const entityId = AddTransform(scene);
    scene.EntityManager.AddComponent(
        entityId,
        MeshRenderer,
        CreateMeshRenderer(CreateCubeMesh(1)),
    );
    scene.EntityManager.SetEntityActive(entityId, false);

    assert.equal(
        ComputeEntityRenderBounds(scene, entityId, Matrix4.Identity()),
        null,
    );
});

test("skips a disabled mesh renderer", () => {
    const scene = new Scene("entity-render-bounds-test");
    const entityId = AddTransform(scene);
    scene.EntityManager.AddComponent(
        entityId,
        MeshRenderer,
        CreateMeshRenderer(CreateCubeMesh(1)),
    );
    scene.EntityManager.SetComponentEnabled(entityId, MeshRenderer, false);

    assert.equal(
        ComputeEntityRenderBounds(scene, entityId, Matrix4.Identity()),
        null,
    );
});

test("returns null for an entity with only a camera", () => {
    const scene = new Scene("entity-render-bounds-test");
    const entityId = AddTransform(scene);
    scene.EntityManager.AddComponent(entityId, Camera, new Camera());

    assert.equal(
        ComputeEntityRenderBounds(scene, entityId, Matrix4.Identity()),
        null,
    );
});

test("includes the four sprite billboard corners in its bounds", () => {
    const scene = new Scene("entity-render-bounds-test");
    const entityId = AddTransform(scene, new Vector3(3, 2, 1));
    const animation = {
        DefaultClip: "default",
        GetClip: () => ({ steps: [{ frame: 0 }] }),
        Grid: { frameWidth: 16, frameHeight: 8 },
        PixelsPerUnit: 8,
        Pivot: [0.25, 0.5],
    };
    scene.EntityManager.AddComponent(
        entityId,
        SpriteRenderer,
        new SpriteRenderer(),
    );
    scene.EntityManager.AddComponent(
        entityId,
        SpriteAnimator,
        new SpriteAnimator({ AssetId: "animation:bounds-test", Current: animation }),
    );

    const bounds = ComputeEntityRenderBounds(
        scene,
        entityId,
        Matrix4.Identity(),
    );

    assert.deepEqual(bounds.minimum.ToArray(), [2.5, 1.5, 1]);
    assert.deepEqual(bounds.maximum.ToArray(), [4.5, 2.5, 1]);
});
