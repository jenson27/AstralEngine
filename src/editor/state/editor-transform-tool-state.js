export const TransformTool = Object.freeze({
    Move: "move",
    Rotate: "rotate",
    Scale: "scale",
});

export function IsTransformTool(value) {
    return Object.values(TransformTool).includes(value);
}

export class EditorTransformToolState {
    constructor() {
        this._activeTool = TransformTool.Move;
        this._listeners = new Set();
    }

    get ActiveTool() {
        return this._activeTool;
    }

    SetActiveTool(tool) {
        if (!IsTransformTool(tool)) {
            throw new RangeError("Unknown transform tool.");
        }
        if (tool === this._activeTool) {
            return false;
        }

        this._activeTool = tool;
        this._Notify();
        return true;
    }

    Subscribe(listener) {
        if (typeof listener !== "function") {
            throw new TypeError(
                "Transform tool state listener must be a function.",
            );
        }

        this._listeners.add(listener);
        return () => this._listeners.delete(listener);
    }

    _Notify() {
        for (const listener of [...this._listeners]) {
            listener(this);
        }
    }
}
