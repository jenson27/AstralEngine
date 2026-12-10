import assert from "node:assert/strict";
import test from "node:test";
import { PlayModeState } from "../../src/editor/scene/editor-play-mode-controller.js";
import { EditorSceneCameras } from "../../src/editor/viewport/editor-scene-cameras.js";
import { Matrix4 } from "../../src/math/matrix4.js";
import { Vector3 } from "../../src/math/vector3.js";

const CAMERA_ID = "camera";

function CreateWorldMatrix() {
    return Matrix4.FromTRS(
        new Vector3(1, 2, 3),
        new Vector3(0.2, 0.5, 0),
        new Vector3(1, 1, 1),
    );
}

function CreateScene(worldMatrix = CreateWorldMatrix()) {
    return {
        ActiveCameraEntityId: CAMERA_ID,
        EntityManager: {
            GetComponent(entityId) {
                assert.equal(entityId, CAMERA_ID);
                return { WorldMatrix: worldMatrix };
            },
        },
    };
}

test("GetView returns null outside Edit mode", () => {
    for (const state of [
        PlayModeState.Starting,
        PlayModeState.Playing,
        PlayModeState.Paused,
    ]) {
        const cameras = new EditorSceneCameras({ playMode: { State: state } });

        assert.equal(cameras.GetView(CreateScene()), null);
    }
});

test("GetView creates an editor camera from the active scene camera pose", () => {
    const sourceWorldMatrix = CreateWorldMatrix();
    const scene = CreateScene(sourceWorldMatrix);
    const cameras = new EditorSceneCameras({
        playMode: { State: PlayModeState.Edit },
    });

    const view = cameras.GetView(scene);
    const sourceElements = sourceWorldMatrix.elements;
    const viewElements = view.worldMatrix.elements;
    const forwardLength = Math.hypot(
        sourceElements[8],
        sourceElements[9],
        sourceElements[10],
    );

    assert.deepEqual(
        [viewElements[12], viewElements[13], viewElements[14]],
        [1, 2, 3],
    );

    for (const index of [8, 9, 10]) {
        const expectedForward = -sourceElements[index] / forwardLength;
        assert.ok(
            Math.abs(-viewElements[index] - expectedForward) <= 1e-6,
        );
    }
});

test("GetView reuses one camera per scene and Find does not create one", () => {
    const cameras = new EditorSceneCameras({
        playMode: { State: PlayModeState.Edit },
    });
    const firstScene = CreateScene();
    const secondScene = CreateScene();

    assert.equal(cameras.Find(firstScene), null);

    cameras.GetView(firstScene);
    const firstCamera = cameras.Find(firstScene);

    cameras.GetView(firstScene);
    cameras.GetView(secondScene);

    assert.strictEqual(cameras.Find(firstScene), firstCamera);
    assert.notStrictEqual(cameras.Find(secondScene), firstCamera);
});

test("GetView returns null when the active camera has no Transform", () => {
    const scene = {
        ActiveCameraEntityId: CAMERA_ID,
        EntityManager: {
            GetComponent() {
                return null;
            },
        },
    };
    const cameras = new EditorSceneCameras({
        playMode: { State: PlayModeState.Edit },
    });

    assert.equal(cameras.GetView(scene), null);
    assert.equal(cameras.Find(scene), null);
});

test("constructor requires a play mode object with State", () => {
    assert.throws(
        () => new EditorSceneCameras({ playMode: {} }),
        TypeError,
    );
});
