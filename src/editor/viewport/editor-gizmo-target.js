import { Transform } from "../../components/transform.js";
import { Quaternion } from "../../math/quaternion.js";
import { Vector3 } from "../../math/vector3.js";
import { PlayModeState } from "../scene/editor-play-mode-controller.js";
import { ReadEntityWorldPoseInto } from "../scene/entity-world-position.js";

const MIN_VIEW_DEPTH = 0.1;

function HasCanvasShape(canvas) {
    return Boolean(
        canvas &&
            typeof canvas === "object" &&
            "clientWidth" in canvas &&
            "clientHeight" in canvas,
    );
}

function HasCameraFinder(cameras) {
    return Boolean(cameras && typeof cameras.Find === "function");
}

function HasActiveScene(sceneManager) {
    return Boolean(
        sceneManager &&
            typeof sceneManager === "object" &&
            "ActiveScene" in sceneManager,
    );
}

function HasPlayModeState(playMode) {
    return Boolean(
        playMode && typeof playMode === "object" && "State" in playMode,
    );
}

function HasCurrentSelection(selection) {
    return Boolean(
        selection && typeof selection === "object" && "Current" in selection,
    );
}

function ValidateDependencies({
    canvas,
    cameras,
    sceneManager,
    playMode,
    selection,
}) {
    if (!HasCanvasShape(canvas)) {
        throw new TypeError(
            "EditorGizmoTarget requires a canvas with clientWidth and clientHeight.",
        );
    }
    if (!HasCameraFinder(cameras)) {
        throw new TypeError("EditorGizmoTarget requires cameras with Find().");
    }
    if (!HasActiveScene(sceneManager)) {
        throw new TypeError(
            "EditorGizmoTarget requires a scene manager with ActiveScene.",
        );
    }
    if (!HasPlayModeState(playMode)) {
        throw new TypeError("EditorGizmoTarget requires play mode with State.");
    }
    if (!HasCurrentSelection(selection)) {
        throw new TypeError(
            "EditorGizmoTarget requires selection with Current.",
        );
    }
}

export class EditorGizmoTarget {
    constructor({ canvas, cameras, sceneManager, playMode, selection }) {
        ValidateDependencies({
            canvas,
            cameras,
            sceneManager,
            playMode,
            selection,
        });

        this._canvas = canvas;
        this._cameras = cameras;
        this._sceneManager = sceneManager;
        this._playMode = playMode;
        this._selection = selection;
        this._result = {
            camera: null,
            scene: null,
            entityId: null,
            origin: new Vector3(),
            worldRotation: new Quaternion(),
            width: 0,
            height: 0,
            worldUnitsPerPixel: 0,
        };
    }

    // Returns one reused object; read it before the next call.
    Resolve() {
        if (this._playMode.State !== PlayModeState.Edit) {
            return null;
        }

        const selection = this._selection.Current;
        const scene = selection?.scene;
        if (!scene || scene !== this._sceneManager.ActiveScene) {
            return null;
        }

        const transform = scene.EntityManager.GetComponent(
            selection.entityId,
            Transform,
        );
        if (!transform) {
            return null;
        }

        const camera = this._cameras.Find(scene);
        if (!camera) {
            return null;
        }

        const width = this._canvas.clientWidth;
        const height = this._canvas.clientHeight;
        if (!(width > 0) || !(height > 0)) {
            return null;
        }

        const result = this._result;
        ReadEntityWorldPoseInto(
            scene.EntityManager,
            selection.entityId,
            transform,
            result.origin,
            result.worldRotation,
        );
        const depth = camera.GetViewDepth(result.origin);
        if (depth < MIN_VIEW_DEPTH) {
            return null;
        }

        result.camera = camera;
        result.scene = scene;
        result.entityId = selection.entityId;
        result.width = width;
        result.height = height;
        result.worldUnitsPerPixel =
            camera.GetWorldUnitsPerPixel(depth, height);
        return result;
    }
}
