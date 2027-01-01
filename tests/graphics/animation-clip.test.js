import assert from "node:assert/strict";
import test from "node:test";
import { AnimationClip } from "../../src/graphics/animation/animation-clip.js";
import { ModelPose } from "../../src/graphics/animation/model-pose.js";
import { Matrix4 } from "../../src/math/matrix4.js";

function CreatePose() {
    return new ModelPose([{
        name: "Animated", parentIndex: -1, matrix: null,
        translation: [7, 8, 9], rotation: [0, 0, 0, 1], scale: [2, 2, 2],
    }, {
        name: "Untouched", parentIndex: -1, matrix: null,
        translation: [3, 4, 5], rotation: [0, 0, 0, 1], scale: [1, 1, 1],
    }], Matrix4.Identity());
}

function CreateCompatiblePoses() {
    const nodes = [{
        name: "Animated", parentIndex: -1, matrix: null,
        translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1],
    }, {
        name: "Untouched", parentIndex: -1, matrix: null,
        translation: [3, 4, 5], rotation: [0, 0, 0, 1], scale: [1, 1, 1],
    }];
    const rootTransform = Matrix4.Identity();
    return [
        new ModelPose(nodes, rootTransform),
        new ModelPose(nodes, rootTransform),
        new ModelPose(nodes, rootTransform),
    ];
}

function Channel(path, interpolation, values, times = [1, 3]) {
    return {
        nodeIndex: 0, path, interpolation,
        times: new Float32Array(times), values: new Float32Array(values),
    };
}

function AssertValues(actual, expected) {
    assert.equal(actual.length, expected.length);
    for (let index = 0; index < expected.length; index += 1) {
        assert.ok(Math.abs(actual[index] - expected[index]) < 1e-6,
            `Value ${index}: ${actual[index]} != ${expected[index]}`);
    }
}

const cases = [
    ["translation", "STEP", [0, 0, 0, 4, 8, 12], [0, 0, 0]],
    ["translation", "LINEAR", [0, 0, 0, 4, 8, 12], [2, 4, 6]],
    ["translation", "CUBICSPLINE", [
        0, 0, 0, 0, 0, 0, 4, 0, 0,
        0, 4, 0, 4, 8, 12, 0, 0, 0,
    ], [3, 3, 6]],
    ["scale", "STEP", [1, 1, 1, 3, 5, 7], [1, 1, 1]],
    ["scale", "LINEAR", [1, 1, 1, 3, 5, 7], [2, 3, 4]],
    ["scale", "CUBICSPLINE", [
        0, 0, 0, 1, 1, 1, 4, 0, 0,
        0, 4, 0, 3, 5, 7, 0, 0, 0,
    ], [3, 2, 4]],
    ["rotation", "STEP", [0, 0, 0, 1, 0, 0, 1, 0], [0, 0, 0, 1]],
    ["rotation", "LINEAR", [0, 0, 0, 1, 0, 0, 1, 0], [0, 0, Math.SQRT1_2, Math.SQRT1_2]],
    ["rotation", "CUBICSPLINE", [
        0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0,
        0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0,
    ], [0, 0, 3 / Math.sqrt(13), 2 / Math.sqrt(13)]],
];

for (const [path, interpolation, values, expected] of cases) {
    test(`${interpolation} samples ${path} at the segment midpoint`, () => {
        const pose = CreatePose();
        const clip = new AnimationClip("Move", [Channel(path, interpolation, values)]);
        clip.SampleInto(2, pose);
        const buffer = path === "translation" ? pose.Translations :
            path === "rotation" ? pose.Rotations : pose.Scales;
        AssertValues(buffer.subarray(0, expected.length), expected);
        AssertValues(pose.Translations.subarray(3, 6), [3, 4, 5]);
        AssertValues(pose.Scales.subarray(3, 6), [1, 1, 1]);
        AssertValues(pose.Rotations.subarray(4, 8), [0, 0, 0, 1]);
        assert.equal(clip.Duration, 3);
        assert.equal(clip.Name, "Move");
        assert.equal(clip.MemoryUsageBytes, 8 + values.length * 4);
    });
}

test("slerps along the shortest path for a negative quaternion dot product", () => {
    const pose = CreatePose();
    const clip = new AnimationClip("Turn", [Channel("rotation", "LINEAR", [
        0, 0, 0, 1, 0, 0, -Math.SQRT1_2, -Math.SQRT1_2,
    ])]);
    clip.SampleInto(2, pose);
    AssertValues(pose.Rotations.subarray(0, 4), [0, 0, Math.sin(Math.PI / 8), Math.cos(Math.PI / 8)]);
});

test("copies and blends compatible model poses with lerp and shortest-path slerp", () => {
    const [fromPose, toPose, result] = CreateCompatiblePoses();
    const half = Math.SQRT1_2;
    fromPose.Translations.set([0, 2, 4, 3, 4, 5]);
    fromPose.Rotations.set([0, 0, 0, 1, 0, 0, 0, 1]);
    fromPose.Scales.set([1, 2, 3, 1, 1, 1]);
    toPose.Translations.set([4, 6, 8, 3, 4, 5]);
    toPose.Rotations.set([0, 0, -half, -half, 0, 0, 0, 1]);
    toPose.Scales.set([3, 4, 5, 1, 1, 1]);

    result.CopyFrom(fromPose);
    AssertValues(result.Translations.subarray(0, 3), [0, 2, 4]);
    AssertValues(result.Rotations.subarray(0, 4), [0, 0, 0, 1]);
    AssertValues(result.Scales.subarray(0, 3), [1, 2, 3]);

    result.Blend(fromPose, toPose, 0);
    AssertValues(result.Translations.subarray(0, 3), [0, 2, 4]);
    AssertValues(result.Rotations.subarray(0, 4), [0, 0, 0, 1]);
    AssertValues(result.Scales.subarray(0, 3), [1, 2, 3]);

    result.Blend(fromPose, toPose, 0.5);
    AssertValues(result.Translations.subarray(0, 3), [2, 4, 6]);
    AssertValues(result.Rotations.subarray(0, 4), [0, 0, Math.sin(Math.PI / 8), Math.cos(Math.PI / 8)]);
    AssertValues(result.Scales.subarray(0, 3), [2, 3, 4]);

    result.Blend(fromPose, toPose, 1);
    AssertValues(result.Translations.subarray(0, 3), [4, 6, 8]);
    AssertValues(result.Rotations.subarray(0, 4), [0, 0, half, half]);
    AssertValues(result.Scales.subarray(0, 3), [3, 4, 5]);
});

test("model pose copy and blend reject poses from another model", () => {
    const [fromPose, toPose, result] = CreateCompatiblePoses();
    const otherPose = CreatePose();

    assert.throws(() => result.CopyFrom(otherPose), TypeError);
    assert.throws(() => result.Blend(fromPose, otherPose, 0.5), TypeError);
    assert.throws(() => result.Blend(fromPose, toPose, "half"), TypeError);
    assert.throws(() => result.Blend(fromPose, toPose, -0.1), RangeError);
    assert.throws(() => result.Blend(fromPose, toPose, 1.1), RangeError);
});

test("holds channel endpoints and clamps clip time", () => {
    const pose = CreatePose();
    const clip = new AnimationClip("Move", [Channel("translation", "LINEAR", [1, 2, 3, 4, 5, 6])]);
    for (const time of [-10, 0, 1]) {
        clip.SampleInto(time, pose);
        AssertValues(pose.Translations.subarray(0, 3), [1, 2, 3]);
    }
    for (const time of [3, 10]) {
        clip.SampleInto(time, pose);
        AssertValues(pose.Translations.subarray(0, 3), [4, 5, 6]);
    }
    assert.equal(pose.GetNodeMatrix(0).elements[12], 7);
});

test("updates joint matrices from a sampled joint rotation", () => {
    const pose = new ModelPose([{
        name: "Joint",
        parentIndex: -1,
        matrix: null,
        translation: [2, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
    }], Matrix4.Identity(), [{
        name: null,
        jointNodeIndices: [0],
        inverseBindMatrices: new Float32Array([
            1, 0, 0, 0,
            0, 1, 0, 0,
            0, 0, 1, 0,
            -2, 0, 0, 1,
        ]),
    }, {
        name: "IdentityBind",
        jointNodeIndices: [0],
        inverseBindMatrices: new Float32Array([
            1, 0, 0, 0,
            0, 1, 0, 0,
            0, 0, 1, 0,
            0, 0, 0, 1,
        ]),
    }]);
    const clip = new AnimationClip("Turn", [
        Channel("rotation", "LINEAR", [
            0, 0, 0, 1,
            0, 0, Math.SQRT1_2, Math.SQRT1_2,
        ], [0, 1]),
    ]);

    clip.SampleInto(1, pose);
    pose.UpdateMatrices();
    AssertValues(pose.GetJointMatrices(0), [
        0, 1, 0, 0,
        -1, 0, 0, 0,
        0, 0, 1, 0,
        2, -2, 0, 1,
    ]);
    AssertValues(pose.GetJointMatrices(1), [
        0, 1, 0, 0,
        -1, 0, 0, 0,
        0, 0, 1, 0,
        2, 0, 0, 1,
    ]);
});

test("rejects invalid clip channels", () => {
    const valid = Channel("translation", "LINEAR", [0, 0, 0, 1, 1, 1]);
    assert.throws(() => new AnimationClip("", [valid]), TypeError);
    assert.throws(() => new AnimationClip("Bad", [{ ...valid, path: "weights" }]), TypeError);
    assert.throws(() => new AnimationClip("Bad", [{ ...valid, interpolation: "BAD" }]), TypeError);
    assert.throws(() => new AnimationClip("Bad", [{ ...valid, times: new Float32Array([1, 1]) }]), RangeError);
    assert.throws(() => new AnimationClip("Bad", [{ ...valid, times: new Float32Array([0, NaN]) }]), RangeError);
    assert.throws(() => new AnimationClip("Bad", [{ ...valid, values: new Float32Array(3) }]), RangeError);
});
