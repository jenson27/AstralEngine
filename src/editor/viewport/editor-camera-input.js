import { AstralLogger } from "../../diagnostics/logger.js";
import { ComputeEntityRenderBounds } from "./entity-render-bounds.js";
import { Transform } from "../../components/transform.js";
import { Vector3 } from "../../math/vector3.js";
import { EditorCameraFlyLoop } from "./editor-camera-fly-loop.js";
import { PlayModeState } from "../scene/editor-play-mode-controller.js";
import { GetCanvasWindow, SetEventListeners } from "./viewport-input.js";

const WHEEL_OPTIONS = { passive: false };

const LOOK_DRAG = Object.freeze({ mode: "look", buttonMask: 2 });
const PAN_DRAG = Object.freeze({ mode: "pan", buttonMask: 4 });
const ORBIT_DRAG = Object.freeze({ mode: "orbit", buttonMask: 1 });

// Plain left button stays free for the gizmo.
function GetDragMode(event) {
    if (event.button === 2) {
        return LOOK_DRAG;
    }
    if (event.button === 1) {
        return PAN_DRAG;
    }
    if (event.button === 0 && event.altKey) {
        return ORBIT_DRAG;
    }
    return null;
}

function IsCanvasEventTarget(canvas) {
    return (
        !!canvas &&
        typeof canvas.addEventListener === "function" &&
        typeof canvas.removeEventListener === "function"
    );
}

function HasSceneCameras(cameras) {
    return !!cameras && typeof cameras.Find === "function";
}

function IsSceneManager(sceneManager) {
    return (
        !!sceneManager &&
        typeof sceneManager === "object" &&
        "ActiveScene" in sceneManager
    );
}

function IsPlayModeController(playMode) {
    return (
        !!playMode &&
        typeof playMode === "object" &&
        "State" in playMode &&
        typeof playMode.Subscribe === "function"
    );
}

function HasEditorSelection(selection) {
    return (
        !!selection &&
        typeof selection === "object" &&
        "Current" in selection
    );
}

function IsLogger(logger) {
    return (
        !!logger &&
        (typeof logger === "object" || typeof logger === "function") &&
        typeof logger.Warn === "function"
    );
}

function ValidateDependencies({
    canvas,
    cameras,
    sceneManager,
    playMode,
    selection,
    logger,
}) {
    if (!IsCanvasEventTarget(canvas)) {
        throw new TypeError(
            "EditorCameraInput requires a canvas event target.",
        );
    }

    if (!HasSceneCameras(cameras)) {
        throw new TypeError(
            "EditorCameraInput requires scene cameras.",
        );
    }

    if (!IsSceneManager(sceneManager)) {
        throw new TypeError(
            "EditorCameraInput requires a scene manager.",
        );
    }

    if (!IsPlayModeController(playMode)) {
        throw new TypeError(
            "EditorCameraInput requires a play mode controller.",
        );
    }

    if (!HasEditorSelection(selection)) {
        throw new TypeError(
            "EditorCameraInput requires an editor selection.",
        );
    }

    if (!IsLogger(logger)) {
        throw new TypeError("EditorCameraInput requires a logger.");
    }
}

function ResolveAnimationFrame(
    window,
    requestAnimationFrame,
    cancelAnimationFrame,
) {
    const requestFrame =
        requestAnimationFrame ??
        window.requestAnimationFrame?.bind(window);
    const cancelFrame =
        cancelAnimationFrame ??
        window.cancelAnimationFrame?.bind(window);

    if (
        typeof requestFrame !== "function" ||
        typeof cancelFrame !== "function"
    ) {
        throw new TypeError(
            "EditorCameraInput requires animation frame functions.",
        );
    }

    return { requestFrame, cancelFrame };
}

export class EditorCameraInput {
    constructor({
        canvas,
        cameras,
        sceneManager,
        playMode,
        selection,
        logger = AstralLogger,
        requestAnimationFrame,
        cancelAnimationFrame,
    } = {}) {
        ValidateDependencies({
            canvas,
            cameras,
            sceneManager,
            playMode,
            selection,
            logger,
        });

        const window = GetCanvasWindow(canvas, "EditorCameraInput");
        const { requestFrame, cancelFrame } = ResolveAnimationFrame(
            window,
            requestAnimationFrame,
            cancelAnimationFrame,
        );

        this._canvas = canvas;
        this._document = canvas.ownerDocument;
        this._window = window;
        this._cameras = cameras;
        this._sceneManager = sceneManager;
        this._playMode = playMode;
        this._selection = selection;
        this._logger = logger;
        this._drag = null;
        this._hasMounted = false;
        this._isDisposed = false;
        this._unsubscribePlayMode = null;
        this._flyLoop = new EditorCameraFlyLoop({
            requestAnimationFrame: requestFrame,
            cancelAnimationFrame: cancelFrame,
            onFly: (input, deltaSeconds, isFast) =>
                this._FindActiveCamera()?.Fly(input, deltaSeconds, isFast),
        });

        this._onPlayModeChange = () => {
            if (this._playMode.State !== PlayModeState.Edit) {
                this._EndDrag();
            }
        };
        this._eventListeners = [
            [canvas, "pointerdown", (event) => this._HandlePointerDown(event)],
            [canvas, "pointermove", (event) => this._HandlePointerMove(event)],
            [canvas, "pointerup", (event) => this._EndDrag(event.pointerId)],
            [canvas, "pointercancel", (event) => this._EndDrag(event.pointerId)],
            [canvas, "lostpointercapture", (event) => this._EndDrag(event.pointerId)],
            [canvas, "wheel", (event) => this._HandleWheel(event), WHEEL_OPTIONS],
            [canvas, "contextmenu", (event) => event.preventDefault()],
            [window, "blur", () => this._EndDrag()],
            [window, "keydown", (event) => this._HandleKeyDown(event)],
            [window, "keyup", (event) => this._HandleKeyUp(event)],
        ];
    }

    get IsLooking() {
        return this._drag?.mode === "look";
    }

    get IsDragActive() {
        return this._drag !== null;
    }

    Mount() {
        if (this._hasMounted || this._isDisposed) {
            throw new Error("EditorCameraInput can only be mounted once.");
        }

        this._hasMounted = true;
        SetEventListeners(this._eventListeners, true);
        this._unsubscribePlayMode = this._playMode.Subscribe(
            this._onPlayModeChange,
        );
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }

        this._isDisposed = true;
        this._EndDrag();
        this._flyLoop.Stop();

        if (!this._hasMounted) {
            return;
        }

        SetEventListeners(this._eventListeners, false);
        this._unsubscribePlayMode?.();
        this._unsubscribePlayMode = null;
    }

    _HandlePointerDown(event) {
        if (
            this._playMode.State !== PlayModeState.Edit ||
            this._drag !== null ||
            !this._FindActiveCamera()
        ) {
            return;
        }

        const dragMode = GetDragMode(event);
        if (dragMode === null) {
            return;
        }

        event.preventDefault();
        this._drag = {
            mode: dragMode.mode,
            buttonMask: dragMode.buttonMask,
            pointerId: event.pointerId,
        };

        try {
            this._canvas.setPointerCapture(event.pointerId);
        } catch (error) {
            this._logger.Warn(
                "Editor camera pointer capture failed.",
                error,
            );
        }

        if (dragMode === LOOK_DRAG) {
            this._flyLoop.Start();
        }
    }

    _HandlePointerMove(event) {
        const drag = this._drag;
        if (!drag || drag.pointerId !== event.pointerId) {
            return;
        }

        if (
            this._playMode.State !== PlayModeState.Edit ||
            (event.buttons & drag.buttonMask) === 0
        ) {
            this._EndDrag();
            return;
        }

        const camera = this._FindActiveCamera();
        if (!camera) {
            this._EndDrag();
            return;
        }

        if (drag.mode === "look") {
            camera.Look(event.movementX, event.movementY);
        } else if (drag.mode === "orbit") {
            camera.Orbit(event.movementX, event.movementY);
        } else {
            camera.Pan(
                event.movementX,
                event.movementY,
                this._canvas.clientHeight,
            );
        }
    }

    _HandleKeyDown(event) {
        if (event.code === "KeyF") {
            this._FrameSelection(event);
            return;
        }

        if (this._flyLoop.HandleKey(event.code, true)) {
            event.preventDefault();
        }
    }

    _HandleKeyUp(event) {
        this._flyLoop.HandleKey(event.code, false);
    }

    _FrameSelection(event) {
        if (
            event.repeat ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            this._document.activeElement !== this._canvas ||
            this._playMode.State !== PlayModeState.Edit
        ) {
            return;
        }

        const selection = this._selection.Current;
        const scene = this._sceneManager.ActiveScene;
        if (!selection || !scene || selection.scene !== scene) {
            return;
        }

        const camera = this._cameras.Find(scene);
        if (!camera) {
            return;
        }

        const transform = scene.EntityManager.GetComponent(
            selection.entityId,
            Transform,
        );
        if (!transform) {
            return;
        }

        const bounds = ComputeEntityRenderBounds(
            scene,
            selection.entityId,
            camera.GetView().worldMatrix,
        );
        if (bounds) {
            const center = bounds.minimum.Add(bounds.maximum).Scale(0.5);
            const radius = bounds.maximum.Subtract(bounds.minimum).Length() / 2;
            camera.Frame(center, radius);
            return;
        }

        camera.Frame(Vector3.FromArray(transform.WorldMatrix.elements, 12));
    }

    _HandleWheel(event) {
        if (this._playMode.State !== PlayModeState.Edit) {
            return;
        }

        const camera = this._FindActiveCamera();
        if (!camera) {
            return;
        }

        event.preventDefault();
        const delta = event.deltaY !== 0 ? event.deltaY : event.deltaX;
        const steps =
            event.deltaMode === 1 ? delta / 3 : delta / 100;
        if (this._drag?.mode === "look") {
            camera.ChangeFlySpeed(steps);
        } else {
            camera.Dolly(steps);
        }
    }

    _FindActiveCamera() {
        const scene = this._sceneManager.ActiveScene;
        return scene ? this._cameras.Find(scene) : null;
    }

    _EndDrag(pointerId) {
        const drag = this._drag;
        if (
            !drag ||
            (pointerId !== undefined && drag.pointerId !== pointerId)
        ) {
            return;
        }

        this._drag = null;
        this._flyLoop.Stop();

        try {
            if (this._canvas.hasPointerCapture(drag.pointerId)) {
                this._canvas.releasePointerCapture(drag.pointerId);
            }
        } catch (error) {
            this._logger.Warn(
                "Editor camera pointer release failed.",
                error,
            );
        }
    }
}
