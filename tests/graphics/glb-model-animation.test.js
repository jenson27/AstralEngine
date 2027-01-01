import { AstralLogger } from "../../src/diagnostics/logger.js";
import { readFile } from "node:fs/promises";
import { ModelAsset } from "../../src/graphics/model-asset.js";
import assert from "node:assert/strict";
import test from "node:test";
import { AssetCatalog } from "../../src/core/assets/asset-catalog.js";
import { AssetLoaderRegistry } from "../../src/core/assets/asset-loader-registry.js";
import { AssetManager } from "../../src/core/assets/asset-manager.js";
import { GlbModelLoader } from "../../src/graphics/assets/glb-model-loader.js";
import { GltfAnimationFixture } from "./fixtures/gltf-animation-fixture.js";

async function LoadModel(bytes, importScale = 1) {
    const loader = new GlbModelLoader(async () => ({
        ok: true,
        arrayBuffer: async () => bytes,
    }), async () => ({ width: 1, height: 1, close() {} }));
    return loader.Load({
        id: "model:test",
        source: { kind: "glb", url: "/test.glb", importScale },
    });
}

function ReadGlbDocument(glb) {
    const jsonLength = new DataView(glb).getUint32(12, true);
    return JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, jsonLength)));
}

async function LoadRegisteredModel(assetId, fileName) {
    const manifest = JSON.parse(
        await readFile(new URL("../../assets/asset-manifest.json", import.meta.url), "utf8"),
    );
    const descriptor = manifest.assets.find((asset) => asset.id === assetId);
    assert.ok(descriptor);

    const file = await readFile(new URL(`../../assets/models/${fileName}`, import.meta.url));
    const glb = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const catalog = new AssetCatalog();
    catalog.RegisterManifest(manifest);
    const loaders = new AssetLoaderRegistry();
    loaders.Register(
        "gltf:glb",
        new GlbModelLoader(
            async (url) => {
                assert.equal(url, descriptor.source.url);
                return { ok: true, arrayBuffer: async () => glb };
            },
            async () => ({ width: 1, height: 1, close() {} }),
        ),
    );
    const manager = new AssetManager(catalog, loaders);
    const lease = await manager.Acquire(assetId);
    return { document: ReadGlbDocument(glb), lease };
}

function CreateSkinFixture({
    nodeHasSkin = true,
    jointValues = new Uint8Array(12),
    weightValues = new Float32Array(12).fill(0.25),
    jointNodes = [1],
    jointInSelectedScene = true,
} = {}) {
    const meshNode = {
        mesh: 0,
        ...(nodeHasSkin ? { skin: 0 } : {}),
        ...(jointInSelectedScene ? { children: [1] } : {}),
    };
    const fixture = new GltfAnimationFixture([meshNode, { name: "Joint" }]);
    if (jointValues !== null && weightValues !== null) {
        fixture.AddSkinAttributes(jointValues, weightValues);
    } else if (jointValues !== null) {
        fixture.document.meshes[0].primitives[0].attributes.JOINTS_0 = fixture.AddAccessor(jointValues, "VEC4");
    } else if (weightValues !== null) {
        fixture.document.meshes[0].primitives[0].attributes.WEIGHTS_0 = fixture.AddAccessor(weightValues, "VEC4");
    }
    fixture.AddSkin(jointNodes);
    return fixture;
}

function AssertMatrix(actual, expected) {
    for (let index = 0; index < 16; index += 1) {
        assert.ok(Math.abs(actual.elements[index] - expected[index]) <= 1e-5,
            `Matrix element ${index}: ${actual.elements[index]} != ${expected[index]}`);
    }
}

test("keeps selected nodes in parent-first order and builds the rest pose", async () => {
    const fixture = new GltfAnimationFixture([
        { name: "Root", translation: [3, 0, 0], children: [2, 3] },
        { name: "Outside", mesh: 0 },
        { name: "Child", mesh: 0, translation: [0, 2, 0],
            rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2], scale: [2, 3, 1] },
        { name: "Matrix", mesh: 0, matrix: [
            1, 0, 0, 0,
            0, 1, 0, 0,
            0, 0, 1, 0,
            0, 0, 4, 1,
        ] },
    ], [0]);
    const model = await LoadModel(fixture.Build(), 2);
    assert.deepEqual(model.Nodes.map(({ name, parentIndex }) => [name, parentIndex]), [
        ["Root", -1], ["Child", 0], ["Matrix", 0],
    ]);
    assert.deepEqual(model.Nodes[0].rotation, [0, 0, 0, 1]);
    assert.deepEqual(model.Nodes[0].scale, [1, 1, 1]);
    assert.equal(model.Nodes[2].translation, null);
    assert.ok(model.Nodes[2].matrix);
    assert.deepEqual(model.Primitives.map(({ nodeIndex }) => nodeIndex), [1, 2]);
    assert.deepEqual(model.Primitives.map(({ skinIndex }) => skinIndex), [null, null]);
    assert.ok(model.Primitives.every(({ mesh }) => !mesh.IsSkinned));
    AssertMatrix(model.RestPose.GetNodeMatrix(1), [
        0, 4, 0, 0,
        -6, 0, 0, 0,
        0, 0, 2, 0,
        6, 4, 0, 1,
    ]);
    AssertMatrix(model.RestPose.GetNodeMatrix(2), [
        2, 0, 0, 0,
        0, 2, 0, 0,
        0, 0, 2, 0,
        6, 0, 8, 1,
    ]);
    for (const primitive of model.Primitives) {
        AssertMatrix(model.RestPose.GetNodeMatrix(primitive.nodeIndex), primitive.transform.elements);
    }
});

test("creates one matrix node per primitive for directly constructed models", async () => {
    const fixture = new GltfAnimationFixture([{ mesh: 0, translation: [2, 3, 4] }]);
    const loaded = await LoadModel(fixture.Build());
    const model = new ModelAsset([loaded.Primitives[0], loaded.Primitives[0]]);
    assert.equal(model.Nodes.length, 2);
    assert.deepEqual(model.Primitives.map(({ nodeIndex }) => nodeIndex), [0, 1]);
    for (const primitive of model.Primitives) {
        assert.ok(model.Nodes[primitive.nodeIndex].matrix);
        AssertMatrix(model.RestPose.GetNodeMatrix(primitive.nodeIndex), primitive.transform.elements);
    }
});

test("creates independent poses and resets local values", async () => {
    const fixture = new GltfAnimationFixture([{ mesh: 0, translation: [2, 3, 4] }]);
    const model = await LoadModel(fixture.Build());
    const pose = model.CreatePose();
    assert.notStrictEqual(pose, model.RestPose);
    pose.Translations[0] = 9;
    pose.UpdateMatrices();
    assert.equal(pose.GetNodeMatrix(0).elements[12], 9);
    assert.equal(model.RestPose.GetNodeMatrix(0).elements[12], 2);
    pose.ResetToRest();
    pose.UpdateMatrices();
    AssertMatrix(pose.GetNodeMatrix(0), model.Primitives[0].transform.elements);
    assert.throws(() => pose.GetNodeMatrix(-1), RangeError);
    assert.throws(() => pose.GetNodeMatrix(1), RangeError);
});

test("rejects invalid parent and primitive node indices", async () => {
    const fixture = new GltfAnimationFixture([{ mesh: 0 }]);
    const model = await LoadModel(fixture.Build());
    assert.throws(() => new ModelAsset(model.Primitives, [], {
        nodes: [{ ...model.Nodes[0], parentIndex: 0 }],
    }), RangeError);
    assert.throws(() => new ModelAsset([{ ...model.Primitives[0], nodeIndex: 1 }], [], {
        nodes: model.Nodes,
    }), RangeError);
});

test("loads the Monokuma node tree with matching rest matrices", async () => {
    const file = await readFile(new URL("../../assets/models/Monokuma.glb", import.meta.url));
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const model = await LoadModel(bytes);
    assert.equal(model.Nodes.length, 18);
    assert.equal(model.Nodes.filter(({ matrix }) => matrix !== null).length, 7);
    for (const primitive of model.Primitives) {
        AssertMatrix(model.RestPose.GetNodeMatrix(primitive.nodeIndex), primitive.transform.elements);
    }
});

function AddAnimation(fixture, name, definitions) {
    const samplers = [];
    const channels = [];
    for (const { node = 0, path, times, values, interpolation, normalized = false } of definitions) {
        const input = fixture.AddAccessor(new Float32Array(times), "SCALAR");
        const output = fixture.AddAccessor(values instanceof Float32Array || ArrayBuffer.isView(values)
            ? values : new Float32Array(values), path === "rotation" ? "VEC4" : "VEC3", normalized);
        channels.push({ sampler: samplers.length, target: { node, path } });
        samplers.push({ input, output, ...(interpolation === undefined ? {} : { interpolation }) });
    }
    const animation = { ...(name === null ? {} : { name }), samplers, channels };
    (fixture.document.animations ??= []).push(animation);
    return animation;
}

function MoveChannel(overrides = {}) {
    return { path: "translation", times: [0, 1], values: [0, 0, 0, 4, 2, 0], ...overrides };
}

async function CaptureWarnings(run) {
    const warnings = [];
    const remove = AstralLogger.AddSink((entry) => {
        if (entry.level === "WARN") warnings.push(entry.message);
    });
    try {
        return { result: await run(), warnings };
    } finally {
        remove();
    }
}

test("loads named clips, samples the selected node, and counts key bytes", async () => {
    const fixture = new GltfAnimationFixture([{ children: [1] }, { mesh: 0 }]);
    AddAnimation(fixture, "Move", [MoveChannel({ node: 1 })]);
    const model = await LoadModel(fixture.Build());
    assert.deepEqual(model.ClipNames, ["Move"]);
    assert.ok(Object.isFrozen(model.ClipNames));
    assert.equal(model.GetClip("missing"), null);
    const pose = model.CreatePose();
    model.GetClip("Move").SampleInto(0.5, pose);
    assert.deepEqual(Array.from(pose.Translations.slice(3, 6)), [2, 1, 0]);
    assert.equal(model.MemoryUsageBytes, model.Primitives[0].mesh.MemoryUsageBytes + 8 + 24);
    assert.throws(() => new ModelAsset(model.Primitives, [], {
        clips: [model.GetClip("Move"), model.GetClip("Move")],
    }), TypeError);
});

test("loads skin joints and inverse bind matrices", async () => {
    const fixture = new GltfAnimationFixture([
        { name: "Outside" },
        { mesh: 0, skin: 0, translation: [2, 0, 0], children: [2] },
        { name: "Joint" },
    ], [1]);
    fixture.AddSkinAttributes(
        new Uint8Array(12),
        new Float32Array([
            0.5, 0.25, 0, 0,
            0.5, 0.25, 0, 0,
            0.5, 0.25, 0, 0,
        ]),
    );
    const inverseBindMatrices = new Float32Array([
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        -3, 0, 0, 1,
    ]);
    fixture.AddSkin([2], inverseBindMatrices, "Rig");

    const model = await LoadModel(fixture.Build());
    assert.equal(model.Skins.length, 1);
    assert.equal(model.Skins[0].name, "Rig");
    assert.deepEqual(model.Skins[0].jointNodeIndices, [1]);
    assert.deepEqual(Array.from(model.Skins[0].inverseBindMatrices), Array.from(inverseBindMatrices));
    assert.equal(model.Primitives[0].skinIndex, 0);
    assert.equal(model.Primitives[0].mesh.IsSkinned, true);
    assert.deepEqual(Array.from(model.Primitives[0].mesh.GetJoints()), Array(12).fill(0));
    const weights = model.Primitives[0].mesh.GetWeights();
    assert.ok(Math.abs(weights[0] - 2 / 3) < 1e-6);
    assert.ok(Math.abs(weights[1] - 1 / 3) < 1e-6);
    assert.deepEqual(Array.from(weights.slice(2, 4)), [0, 0]);
    weights[0] = 0;
    assert.ok(Math.abs(model.Primitives[0].mesh.GetWeights()[0] - 2 / 3) < 1e-6);
    assert.equal(model.MemoryUsageBytes, model.Primitives[0].mesh.MemoryUsageBytes + 64);
    assert.equal(model.Primitives[0].transform.elements[12], 2);

    const staticModel = await LoadModel(new GltfAnimationFixture([
        { mesh: 0, translation: [2, 0, 0] },
    ]).Build());
    assert.equal(model.MemoryUsageBytes - staticModel.MemoryUsageBytes, 24 + 48 + 64);
});

test("uses identity inverse bind matrices when a skin omits its accessor", async () => {
    const fixture = new GltfAnimationFixture([
        { mesh: 0, skin: 0, children: [1] },
        { name: "Joint" },
    ]);
    fixture.AddSkinAttributes(new Uint16Array(12), new Float32Array(12).fill(0.25));
    fixture.AddSkin([1]);

    const model = await LoadModel(fixture.Build());
    assert.deepEqual(Array.from(model.Skins[0].inverseBindMatrices), [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    ]);
});

test("computes rest joint matrices for scaled imports", async () => {
    const fixture = new GltfAnimationFixture([
        { mesh: 0, skin: 0, children: [1] },
        { name: "Joint", translation: [3, 0, 0] },
    ]);
    fixture.AddSkinAttributes(new Uint8Array(12), new Float32Array(12).fill(0.25));
    const inverseBindMatrices = new Float32Array([
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        -3, 0, 0, 1,
    ]);
    fixture.AddSkin([1], inverseBindMatrices);

    const glb = fixture.Build();
    const model = await LoadModel(glb);
    const scaledModel = await LoadModel(glb, 2);
    const pose = model.RestPose;
    const jointMatrices = pose.GetJointMatrices(0);

    assert.ok(jointMatrices instanceof Float32Array);
    assert.deepEqual(Array.from(jointMatrices), [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    ]);
    assert.notStrictEqual(jointMatrices, model.Skins[0].inverseBindMatrices);
    pose.UpdateMatrices();
    assert.strictEqual(pose.GetJointMatrices(0), jointMatrices);
    assert.throws(() => pose.GetJointMatrices(-1), RangeError);
    assert.throws(() => pose.GetJointMatrices(0.5), RangeError);
    assert.throws(() => pose.GetJointMatrices(1), RangeError);

    assert.deepEqual(Array.from(scaledModel.RestPose.GetJointMatrices(0)), [
        2, 0, 0, 0,
        0, 2, 0, 0,
        0, 0, 2, 0,
        0, 0, 0, 1,
    ]);
});

test("loads unsigned-short joints and normalized unsigned-byte weights", async () => {
    const fixture = new GltfAnimationFixture([
        { mesh: 0, skin: 0, children: [1] },
        { name: "Joint" },
    ]);
    fixture.AddSkinAttributes(
        new Uint16Array(12),
        new Uint8Array([
            128, 64, 0, 0,
            128, 64, 0, 0,
            128, 64, 0, 0,
        ]),
        { normalizedWeights: true },
    );
    fixture.AddSkin([1]);

    const model = await LoadModel(fixture.Build());
    assert.deepEqual(Array.from(model.Primitives[0].mesh.GetJoints()), Array(12).fill(0));
    const weights = model.Primitives[0].mesh.GetWeights();
    assert.ok(Math.abs(weights[0] - 2 / 3) < 1e-6);
    assert.ok(Math.abs(weights[1] - 1 / 3) < 1e-6);
});

test("loads normalized unsigned-short weights", async () => {
    const fixture = new GltfAnimationFixture([
        { mesh: 0, skin: 0, children: [1] },
        { name: "Joint" },
    ]);
    fixture.AddSkinAttributes(
        new Uint8Array(12),
        new Uint16Array([
            32768, 16384, 0, 0,
            32768, 16384, 0, 0,
            32768, 16384, 0, 0,
        ]),
        { normalizedWeights: true },
    );
    fixture.AddSkin([1]);

    const model = await LoadModel(fixture.Build());
    const weights = model.Primitives[0].mesh.GetWeights();
    assert.ok(Math.abs(weights[0] - 2 / 3) < 1e-6);
    assert.ok(Math.abs(weights[1] - 1 / 3) < 1e-6);
});

test("requires primitive skinIndex to match Mesh.IsSkinned", async () => {
    const unskinned = await LoadModel(new GltfAnimationFixture([{ mesh: 0 }]).Build());
    const identity = new Float32Array([
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    ]);
    assert.throws(() => new ModelAsset([
        { ...unskinned.Primitives[0], skinIndex: 0 },
    ], [], {
        nodes: unskinned.Nodes,
        skins: [{ name: null, jointNodeIndices: [0], inverseBindMatrices: identity }],
    }), /skin index must match its mesh skin attributes/i);

    const skinned = await LoadModel(CreateSkinFixture().Build());
    assert.throws(() => new ModelAsset([
        { ...skinned.Primitives[0], skinIndex: null },
    ], [], { nodes: skinned.Nodes, skins: skinned.Skins }), /skin index must match its mesh skin attributes/i);
});

for (const attributeName of ["JOINTS_1", "WEIGHTS_1"]) {
    test(`rejects ${attributeName} with mesh and primitive context`, async () => {
        const fixture = new GltfAnimationFixture([{ mesh: 0 }]);
        fixture.document.meshes[0].primitives[0].attributes[attributeName] = 0;
        await assert.rejects(LoadModel(fixture.Build()), new RegExp(`Mesh 0 primitive 0.*${attributeName}`));
    });
}

for (const [attributeName, values] of [
    ["JOINTS_0", new Uint8Array(12)],
    ["WEIGHTS_0", new Float32Array(12).fill(0.25)],
]) {
    test(`rejects ${attributeName} without its pair`, async () => {
        const fixture = new GltfAnimationFixture([{ mesh: 0 }]);
        fixture.document.meshes[0].primitives[0].attributes[attributeName] = fixture.AddAccessor(values, "VEC4");
        await assert.rejects(LoadModel(fixture.Build()), /Mesh 0 primitive 0.*both JOINTS_0 and WEIGHTS_0/);
    });
}

test("requires mesh skin attributes and the owning node skin together", async () => {
    const unskinnedNode = CreateSkinFixture({ nodeHasSkin: false });
    await assert.rejects(LoadModel(unskinnedNode.Build()), /Mesh 0 primitive 0 and node 0.*both define skin data/);

    const unskinnedMesh = CreateSkinFixture({ jointValues: null, weightValues: null });
    await assert.rejects(LoadModel(unskinnedMesh.Build()), /Mesh 0 primitive 0 and node 0.*both define skin data/);
});

test("rejects a skin node without a mesh", async () => {
    const fixture = new GltfAnimationFixture([
        { skin: 0, children: [1] },
        { mesh: 0 },
    ]);
    fixture.AddSkin([0]);
    await assert.rejects(LoadModel(fixture.Build()), /Node 0 skin 0 must reference a mesh/);
});

test("rejects joint indices outside the skin joint count", async () => {
    const fixture = CreateSkinFixture({ jointValues: new Uint8Array(12).fill(1) });
    await assert.rejects(LoadModel(fixture.Build()), /Mesh 0 primitive 0 node 0.*joint index outside skin 0/);
});

test("rejects vertices with a zero weight sum", async () => {
    const fixture = CreateSkinFixture({ weightValues: new Float32Array(12) });
    await assert.rejects(LoadModel(fixture.Build()), /Mesh 0 primitive 0 vertex 0 has a zero skin weight sum/);
});

test("rejects negative skin weights with mesh and vertex context", async () => {
    const weights = new Float32Array(12).fill(0.25);
    weights[0] = -0.25;
    const fixture = CreateSkinFixture({ weightValues: weights });
    await assert.rejects(LoadModel(fixture.Build()), /Mesh 0 primitive 0 vertex 0 has a negative skin weight/);
});

test("rejects skin joints outside the selected scene", async () => {
    const fixture = CreateSkinFixture({ jointInSelectedScene: false });
    await assert.rejects(LoadModel(fixture.Build()), /Skin 0 joint node 1 is outside the selected scene/);
});

test("names unnamed and duplicate clips and skips unsupported channels", async () => {
    const fixture = new GltfAnimationFixture([{ mesh: 0 }, { mesh: 0 }], [0]);
    AddAnimation(fixture, null, [MoveChannel()]);
    AddAnimation(fixture, "Move", [MoveChannel()]);
    AddAnimation(fixture, "Move", [MoveChannel()]);
    AddAnimation(fixture, "Skipped", [MoveChannel({ node: 1 }), MoveChannel({ path: "weights" })]);
    const { result: model, warnings } = await CaptureWarnings(() => LoadModel(fixture.Build()));
    assert.deepEqual(model.ClipNames, ["animation-0", "Move", "Move-2"]);
    assert.ok(warnings.some((message) => /duplicate|same name/i.test(message)));
    assert.ok(warnings.some((message) => /outside.*scene/i.test(message)));
    assert.ok(warnings.some((message) => /weights/i.test(message)));
    assert.ok(warnings.some((message) => /no valid channels/i.test(message)));
    assert.ok(warnings.every((message) => !message.includes("Skipping GLB animations")));
});

for (const [ArrayType, maximum] of [
    [Int8Array, 127], [Uint8Array, 255], [Int16Array, 32767], [Uint16Array, 65535],
]) {
    test(`decodes normalized ${ArrayType.name} rotation keys`, async () => {
        const fixture = new GltfAnimationFixture([{ mesh: 0 }]);
        AddAnimation(fixture, "Turn", [{
            path: "rotation", times: [0, 1], normalized: true,
            values: new ArrayType([0, 0, 0, maximum, 0, 0, maximum, 0]),
        }]);
        const model = await LoadModel(fixture.Build());
        const pose = model.CreatePose();
        model.GetClip("Turn").SampleInto(0.5, pose);
        assert.ok(Math.abs(pose.Rotations[2] - Math.SQRT1_2) < 1e-6);
        assert.ok(Math.abs(pose.Rotations[3] - Math.SQRT1_2) < 1e-6);
    });
}

for (const [label, node, channel] of [
    ["matrix", { mesh: 0, matrix: [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    ] }, MoveChannel()],
    ["times", { mesh: 0 }, MoveChannel({ times: [1, 1] })],
    ["non-finite times", { mesh: 0 }, MoveChannel({ times: [0, NaN] })],
    ["output count", { mesh: 0 }, MoveChannel({ values: [0, 0, 0] })],
    ["interpolation", { mesh: 0 }, MoveChannel({ interpolation: "BAD" })],
]) {
    test(`rejects invalid ${label} with animation and channel context`, async () => {
        const fixture = new GltfAnimationFixture([node]);
        AddAnimation(fixture, "Broken", [channel]);
        await assert.rejects(LoadModel(fixture.Build()), /Broken.*channel 0/i);
    });
}

test("loads zero-initialized animation accessors without buffer views", async () => {
    const fixture = new GltfAnimationFixture([{ mesh: 0, translation: [3, 4, 5] }]);
    const input = fixture.document.accessors.push({ componentType: 5126, count: 1, type: "SCALAR" }) - 1;
    const output = fixture.document.accessors.push({ componentType: 5126, count: 1, type: "VEC3" }) - 1;
    fixture.document.animations = [{
        name: "Zero",
        samplers: [{ input, output }],
        channels: [{ sampler: 0, target: { node: 0, path: "translation" } }],
    }];
    const model = await LoadModel(fixture.Build());
    const pose = model.CreatePose();
    model.GetClip("Zero").SampleInto(0, pose);
    assert.deepEqual(Array.from(pose.Translations), [0, 0, 0]);
});

test("loads the registered slice 1 sample model animations", async () => {
    const box = await LoadRegisteredModel("model:box-animated", "BoxAnimated.glb");
    const interpolation = await LoadRegisteredModel("model:interpolation-test", "InterpolationTest.glb");
    try {
        assert.deepEqual(box.lease.Asset.ClipNames, ["animation-0"]);
        const largestInputTime = Math.max(
            ...box.document.animations.flatMap((animation) =>
                animation.samplers.map((sampler) => box.document.accessors[sampler.input].max[0]),
            ),
        );
        assert.equal(box.lease.Asset.GetClip("animation-0").Duration, largestInputTime);
        assert.deepEqual(interpolation.lease.Asset.ClipNames, [
            "Step Scale",
            "Linear Scale",
            "CubicSpline Scale",
            "Step Rotation",
            "CubicSpline Rotation",
            "Linear Rotation",
            "Step Translation",
            "CubicSpline Translation",
            "Linear Translation",
        ]);
    } finally {
        await box.lease.Release();
        await interpolation.lease.Release();
    }
});

test("loads the registered skinned sample model assets", async () => {
    const rigged = await LoadRegisteredModel("model:rigged-simple", "RiggedSimple.glb");
    const fox = await LoadRegisteredModel("model:fox", "Fox.glb");
    try {
        const riggedJointCounts = rigged.document.skins.map(({ joints }) => joints.length);
        const riggedClipNames = rigged.document.animations.map(({ name }, index) => name ?? `animation-${index}`);
        assert.equal(rigged.document.skins.length, 1);
        assert.deepEqual(riggedJointCounts, [2]);
        assert.equal(rigged.lease.Asset.Skins.length, rigged.document.skins.length);
        assert.deepEqual(
            rigged.lease.Asset.Skins.map(({ jointNodeIndices }) => jointNodeIndices.length),
            riggedJointCounts,
        );
        assert.deepEqual(riggedClipNames, ["animation-0"]);
        assert.deepEqual(rigged.lease.Asset.ClipNames, riggedClipNames);

        const foxJointCounts = fox.document.skins.map(({ joints }) => joints.length);
        const foxClipNames = fox.document.animations.map(({ name }, index) => name ?? `animation-${index}`);
        assert.equal(fox.document.skins.length, 1);
        assert.deepEqual(foxJointCounts, [24]);
        assert.equal(fox.lease.Asset.Skins.length, fox.document.skins.length);
        assert.deepEqual(
            fox.lease.Asset.Skins.map(({ jointNodeIndices }) => jointNodeIndices.length),
            foxJointCounts,
        );
        assert.deepEqual(foxClipNames, ["Survey", "Walk", "Run"]);
        assert.deepEqual(fox.lease.Asset.ClipNames, foxClipNames);
    } finally {
        await rigged.lease.Release();
        await fox.lease.Release();
    }
});
