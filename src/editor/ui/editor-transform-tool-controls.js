import { PlayModeState } from "../scene/editor-play-mode-controller.js";
import { TransformTool } from "../state/editor-transform-tool-state.js";
import { GetCanvasWindow } from "../viewport/viewport-input.js";

// One row per tool: its toolbar button and its keyboard shortcut.
const TOOL_CONTROLS = Object.freeze([
    Object.freeze({
        tool: TransformTool.Move,
        buttonRole: "scene-tool-move",
        keyCode: "KeyW",
    }),
    Object.freeze({
        tool: TransformTool.Rotate,
        buttonRole: "scene-tool-rotate",
        keyCode: "KeyE",
    }),
    Object.freeze({
        tool: TransformTool.Scale,
        buttonRole: "scene-tool-scale",
        keyCode: "KeyR",
    }),
]);

function IsValidCanvasEventTarget(canvas) {
    return Boolean(
        canvas &&
            typeof canvas.addEventListener === "function" &&
            typeof canvas.removeEventListener === "function",
    );
}

function ValidateDependencies({
    rootElement,
    toolState,
    playMode,
    canvas,
    isInputBusy,
}) {
    if (!rootElement || typeof rootElement.querySelector !== "function") {
        throw new TypeError(
            "Editor transform tool controls require a root element.",
        );
    }
    if (
        !toolState ||
        typeof toolState !== "object" ||
        !("ActiveTool" in toolState) ||
        typeof toolState.SetActiveTool !== "function" ||
        typeof toolState.Subscribe !== "function"
    ) {
        throw new TypeError(
            "Editor transform tool controls require valid tool state.",
        );
    }
    if (
        !playMode ||
        typeof playMode !== "object" ||
        !("State" in playMode) ||
        typeof playMode.Subscribe !== "function"
    ) {
        throw new TypeError(
            "Editor transform tool controls require valid play mode.",
        );
    }

    if (!IsValidCanvasEventTarget(canvas)) {
        throw new TypeError(
            "Editor transform tool controls require a canvas event target.",
        );
    }
    if (typeof isInputBusy !== "function") {
        throw new TypeError(
            "Editor transform tool controls require an input busy check.",
        );
    }

    return GetCanvasWindow(canvas, "EditorTransformToolControls");
}

export class EditorTransformToolControls {
    constructor({ rootElement, toolState, playMode, canvas, isInputBusy }) {
        this._window = ValidateDependencies({
            rootElement,
            toolState,
            playMode,
            canvas,
            isInputBusy,
        });

        this._toolState = toolState;
        this._buttons = TOOL_CONTROLS.map(({ tool, buttonRole }) => ({
            tool,
            element: rootElement.querySelector(`[data-role="${buttonRole}"]`),
            onClick: () => this._toolState.SetActiveTool(tool),
        }));
        if (this._buttons.some(({ element }) => !element)) {
            throw new TypeError(
                "Editor transform tool controls require a button for every tool.",
            );
        }

        this._playMode = playMode;
        this._canvas = canvas;
        this._document = canvas.ownerDocument;
        this._isInputBusy = isInputBusy;
        this._unsubscribers = [];
        this._isMounted = false;
        this._isDisposed = false;
        this._onKeyDown = (event) => this._HandleKeyDown(event);
    }

    Mount() {
        if (this._isMounted || this._isDisposed) {
            throw new Error(
                "Editor transform tool controls can only be mounted once.",
            );
        }

        this._isMounted = true;
        for (const { element, onClick } of this._buttons) {
            element.addEventListener("click", onClick);
        }
        this._window.addEventListener("keydown", this._onKeyDown);
        this._unsubscribers = [
            this._toolState.Subscribe(() => this._Render()),
            this._playMode.Subscribe(() => this._Render()),
        ];
        this._Render();
    }

    Dispose() {
        if (this._isDisposed) {
            return;
        }

        this._isDisposed = true;
        for (const unsubscribe of this._unsubscribers) {
            unsubscribe();
        }
        this._unsubscribers.length = 0;
        for (const { element, onClick } of this._buttons) {
            element.removeEventListener("click", onClick);
        }
        this._window.removeEventListener("keydown", this._onKeyDown);
    }

    _HandleKeyDown(event) {
        const control = TOOL_CONTROLS.find((entry) => entry.keyCode === event.code);
        if (
            control === undefined ||
            event.repeat ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            this._document.activeElement !== this._canvas ||
            this._playMode.State !== PlayModeState.Edit ||
            this._isInputBusy()
        ) {
            return;
        }

        event.preventDefault();
        this._toolState.SetActiveTool(control.tool);
    }

    _Render() {
        if (this._isDisposed) {
            return;
        }

        const isEdit = this._playMode.State === PlayModeState.Edit;
        for (const { tool, element } of this._buttons) {
            element.setAttribute(
                "aria-pressed",
                String(this._toolState.ActiveTool === tool),
            );
            element.disabled = !isEdit;
        }
    }
}
