import { Transform } from "../../components/transform.js";
import { PlayModeState } from "../scene/editor-play-mode-controller.js";
import { EditorCamera } from "./editor-camera.js";

export class EditorSceneCameras {
    constructor({ playMode } = {}) {
        if (
            !playMode ||
            typeof playMode !== "object" ||
            !("State" in playMode)
        ) {
            throw new TypeError(
                "EditorSceneCameras requires a play mode with State.",
            );
        }

        this._playMode = playMode;
        this._cameras = new WeakMap();
    }

    GetView(scene) {
        if (this._playMode.State !== PlayModeState.Edit) {
            return null;
        }

        let camera = this._cameras.get(scene);
        if (!camera) {
            const cameraEntityId = scene.ActiveCameraEntityId;
            const transform = cameraEntityId === null
                ? null
                : scene.EntityManager.GetComponent(cameraEntityId, Transform);

            if (!transform) {
                return null;
            }

            camera = EditorCamera.FromWorldMatrix(transform.WorldMatrix);
            this._cameras.set(scene, camera);
        }

        return camera.GetView();
    }

    Find(scene) {
        return this._cameras.get(scene) ?? null;
    }
}
