import assert from "node:assert/strict";
import test from "node:test";
import { SpriteAnimationDocument } from "../../src/editor/sprite-animation/sprite-animation-document.js";

test("editing a range-based clip serializes ordered frames with independent durations", () => {
    const definition = {
        version: 1,
        textureAssetId: "texture:sprite-sheet",
        grid: { frameWidth: 1, frameHeight: 1, columns: 6 },
        pixelsPerUnit: 1,
        pivot: [0.5, 0.5],
        defaultClip: "idle",
        eventToClip: {},
        clips: {
            idle: {
                priority: 0,
                loop: true,
                frameRate: 4,
                startFrame: 0,
                endFrameExclusive: 3,
            },
        },
    };
    const document = new SpriteAnimationDocument({
        assetId: "sprite-animation:test",
        relativePath: "animations/test.sprite-animation.json",
        content: JSON.stringify(definition),
        hash: "a".repeat(64),
        texture: { bitmap: {}, width: 6, height: 2 },
    });

    document.AddFrames("idle", [7]);
    document.SetFrameDuration("idle", 3, 125);

    const saved = JSON.parse(document.Serialize());
    assert.deepEqual(saved.clips.idle.frames, [
        { frame: 0, durationMs: 250, triggers: [] },
        { frame: 1, durationMs: 250, triggers: [] },
        { frame: 2, durationMs: 250, triggers: [] },
        { frame: 7, durationMs: 125 },
    ]);
    assert.equal(saved.clips.idle.loop, true);
    assert.equal(Object.hasOwn(saved.clips.idle, "startFrame"), false);
    assert.equal(saved.version, 1);

    document.Dispose();
});

test("marking a saved snapshot keeps later edits dirty", () => {
    const definition = {
        version: 1,
        textureAssetId: "texture:sprite-sheet",
        grid: { frameWidth: 1, frameHeight: 1, columns: 1 },
        pixelsPerUnit: 1,
        pivot: [0.5, 0.5],
        defaultClip: "idle",
        eventToClip: {},
        clips: {
            idle: {
                priority: 0,
                loop: true,
                frames: [{ frame: 0, durationMs: 100 }],
            },
        },
    };
    const document = new SpriteAnimationDocument({
        assetId: "sprite-animation:test",
        relativePath: "animations/test.sprite-animation.json",
        content: JSON.stringify(definition),
        hash: "a".repeat(64),
        texture: { bitmap: {}, width: 1, height: 1 },
    });
    const savedDefinition = JSON.parse(document.Serialize());

    document.SetLoop("idle", false);
    document.MarkSaved("b".repeat(64), savedDefinition);

    assert.equal(document.IsDirty, true);
    document.Dispose();
});

test("reordering a triggered frame keeps its action and supports undo and redo", () => {
    const trigger = {
        action: "AttackImpact",
        payload: { targetEntityId: "enemy-1", damage: 12 },
    };
    const definition = {
        version: 1,
        textureAssetId: "texture:sprite-sheet",
        grid: { frameWidth: 1, frameHeight: 1, columns: 2 },
        pixelsPerUnit: 1,
        pivot: [0.5, 0.5],
        defaultClip: "attack",
        eventToClip: { attack: "attack" },
        clips: {
            attack: {
                priority: 1,
                loop: false,
                frames: [
                    { frame: 0, durationMs: 100 },
                    { frame: 1, durationMs: 100, triggers: [trigger] },
                ],
            },
        },
    };
    const document = new SpriteAnimationDocument({
        assetId: "sprite-animation:test",
        relativePath: "animations/test.sprite-animation.json",
        content: JSON.stringify(definition),
        hash: "a".repeat(64),
        texture: { bitmap: {}, width: 2, height: 1 },
    });

    document.MoveFrame("attack", 1, 0);
    assert.deepEqual(
        document.GetFrameSequence("attack").map(({ frame }) => frame),
        [1, 0],
    );
    assert.equal(document.Undo(), true);
    assert.deepEqual(
        document.GetFrameSequence("attack").map(({ frame }) => frame),
        [0, 1],
    );
    assert.equal(document.Redo(), true);

    const saved = JSON.parse(document.Serialize());
    assert.deepEqual(saved.clips.attack.frames[0].triggers, [trigger]);
    assert.equal(saved.eventToClip.attack, "attack");
    document.Dispose();
});

test("invalid animation JSON stays inspectable and cannot be serialized", () => {
    const document = new SpriteAnimationDocument({
        assetId: "sprite-animation:broken",
        relativePath: "animations/broken.sprite-animation.json",
        content: "{",
        hash: null,
        texture: { bitmap: {}, width: 1, height: 1 },
    });

    const snapshot = document.GetSnapshot();
    assert.equal(snapshot.definition, null);
    assert.match(snapshot.parseError, /JSON/);
    assert.match(snapshot.validationError, /JSON/);
    assert.throws(() => document.Serialize(), /Correct sprite animation errors/);
    document.Dispose();
});
