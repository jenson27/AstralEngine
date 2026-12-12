import assert from "node:assert/strict";
import test from "node:test";
import { EditorCamera } from "../../src/editor/viewport/editor-camera.js";
import { PlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";
import { Transform } from "../../src/components/transform.js";
import { Quaternion } from "../../src/math/quaternion.js";
import { Vector3 } from "../../src/math/vector3.js";
import { EditorGizmoTarget } from "../../src/editor/viewport/editor-gizmo-target.js";

function CreateFixture({
    position = new Vector3(0, 0, 0),
    rotation = new Vector3(0, 0, 0),
    camera = new EditorCamera({
        position: new Vector3(0, 0, 10),
        yaw: 0,
        pitch: 0,
    }),
} = {}) {
    let transform = new Transform();
    transform.position.CopyFrom(position);
    transform.rotation.CopyFrom(rotation);
    const scene = {
        EntityManager: {
            GetComponent(_entityId, componentType) {
                return componentType === Transform ? transform : null;
            },
        },
    };
    const canvas = { clientWidth: 800, clientHeight: 600 };
    const cameras = {
        Find(candidateScene) {
            return candidateScene === scene ? camera : null;
        },
    };
    const sceneManager = { ActiveScene: scene };
    const playMode = { State: PlayModeState.Edit };
    const selection = { Current: { scene, entityId: "entity-1" } };
    const target = new EditorGizmoTarget({
        canvas,
        cameras,
        sceneManager,
        playMode,
        selection,
    });

    return {
        camera,
        cameras,
        canvas,
        playMode,
        scene,
        sceneManager,
        selection,
        target,
        setTransform(value) {
            transform = value;
        },
    };
}

test("Resolve returns the selected scene target and its world origin", () => {
    const position = new Vector3(2, 3, 1);
    const fixture = CreateFixture({ position });
    const result = fixture.target.Resolve();

    assert.ok(result);
    assert.strictEqual(result.camera, fixture.camera);
    assert.strictEqual(result.scene, fixture.scene);
    assert.equal(result.entityId, "entity-1");
    assert.deepEqual(result.origin.ToArray(), [2, 3, 1]);
    assert.equal(result.width, 800);
    assert.equal(result.height, 600);
    const depth = fixture.camera.GetViewDepth(result.origin);
    assert.equal(
        result.worldUnitsPerPixel,
        fixture.camera.GetWorldUnitsPerPixel(depth, result.height),
    );
});

test("Resolve fills the selected entity's world rotation", () => {
    const rotation = new Vector3(0.3, -0.2, 0.5);
    const fixture = CreateFixture({ rotation });

    const result = fixture.target.Resolve();

    assert.ok(result);
    assert.deepEqual(
        result.worldRotation.ToArray(),
        Quaternion.FromEuler(rotation).ToArray(),
    );
});

test("Resolve reuses its result object", () => {
    const fixture = CreateFixture();
    const firstResult = fixture.target.Resolve();
    fixture.selection.Current = {
        scene: fixture.scene,
        entityId: "entity-2",
    };

    const secondResult = fixture.target.Resolve();

    assert.strictEqual(secondResult, firstResult);
    assert.equal(firstResult.entityId, "entity-2");
});

const missingTargetCases = [
    ["outside Edit", (fixture) => {
        fixture.playMode.State = PlayModeState.Playing;
    }],
    ["without a selection", (fixture) => {
        fixture.selection.Current = null;
    }],
    ["for a selection in another scene", (fixture) => {
        fixture.selection.Current = {
            scene: {},
            entityId: "entity-1",
        };
    }],
    ["without a Transform", (fixture) => {
        fixture.setTransform(null);
    }],
    ["without a camera", (fixture) => {
        fixture.cameras.Find = () => null;
    }],
    ["with a zero canvas width", (fixture) => {
        fixture.canvas.clientWidth = 0;
    }],
    ["with a zero canvas height", (fixture) => {
        fixture.canvas.clientHeight = 0;
    }],
];

for (const [caseName, prepare] of missingTargetCases) {
    test(`Resolve returns null ${caseName}`, () => {
        const fixture = CreateFixture();
        prepare(fixture);

        assert.equal(fixture.target.Resolve(), null);
    });
}

test("Resolve returns null for an entity behind the camera", () => {
    const fixture = CreateFixture({ position: new Vector3(0, 0, 11) });

    assert.equal(fixture.target.Resolve(), null);
});

test(
    "Resolve returns null for an entity closer than the minimum view depth",
    () => {
        const fixture = CreateFixture({ position: new Vector3(0, 0, 9.95) });

        assert.equal(fixture.target.Resolve(), null);
    },
);

test("constructor checks its dependencies by shape", () => {
    const fixture = CreateFixture();
    const dependencies = {
        canvas: fixture.canvas,
        cameras: fixture.cameras,
        sceneManager: fixture.sceneManager,
        playMode: fixture.playMode,
        selection: fixture.selection,
    };
    const invalidDependencies = [
        { ...dependencies, canvas: {} },
        { ...dependencies, cameras: {} },
        { ...dependencies, sceneManager: {} },
        { ...dependencies, playMode: {} },
        { ...dependencies, selection: {} },
    ];

    for (const invalid of invalidDependencies) {
        assert.throws(() => new EditorGizmoTarget(invalid), TypeError);
    }
});
