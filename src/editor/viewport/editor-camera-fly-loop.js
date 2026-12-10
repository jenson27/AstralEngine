const TRACKED_KEY_CODES = new Set([
    "KeyW",
    "KeyA",
    "KeyS",
    "KeyD",
    "Space",
    "ShiftLeft",
    "ShiftRight",
    "KeyR",
]);
const MAX_FRAME_SECONDS = 0.1;

export class EditorCameraFlyLoop {
    constructor({
        requestAnimationFrame,
        cancelAnimationFrame,
        onFly,
    } = {}) {
        if (typeof requestAnimationFrame !== "function") {
            throw new TypeError(
                "EditorCameraFlyLoop requires requestAnimationFrame.",
            );
        }
        if (typeof cancelAnimationFrame !== "function") {
            throw new TypeError(
                "EditorCameraFlyLoop requires cancelAnimationFrame.",
            );
        }
        if (typeof onFly !== "function") {
            throw new TypeError("EditorCameraFlyLoop requires onFly.");
        }

        this._requestAnimationFrame = requestAnimationFrame;
        this._cancelAnimationFrame = cancelAnimationFrame;
        this._onFly = onFly;
        this._isRunning = false;
        this._keysDown = new Set();
        this._requestId = null;
        this._lastTimestamp = null;
        this._input = { forward: 0, right: 0, up: 0 };
        this._onFrame = (timestamp) => this._HandleFrame(timestamp);
    }

    Start() {
        this._keysDown.clear();
        this._lastTimestamp = null;
        this._isRunning = true;
        this._requestId = this._requestAnimationFrame(this._onFrame);
    }

    Stop() {
        if (this._requestId !== null) {
            this._cancelAnimationFrame(this._requestId);
            this._requestId = null;
        }

        this._keysDown.clear();
        this._lastTimestamp = null;
        this._isRunning = false;
    }

    HandleKey(code, isDown) {
        if (!this._isRunning || !TRACKED_KEY_CODES.has(code)) {
            return false;
        }

        if (isDown) {
            this._keysDown.add(code);
        } else {
            this._keysDown.delete(code);
        }

        return true;
    }

    _HandleFrame(timestamp) {
        this._requestId = null;
        if (!this._isRunning) {
            return;
        }

        if (this._lastTimestamp === null) {
            this._lastTimestamp = timestamp;
        } else {
            const deltaSeconds = Math.min(
                (timestamp - this._lastTimestamp) / 1000,
                MAX_FRAME_SECONDS,
            );
            this._lastTimestamp = timestamp;
            this._input.forward =
                Number(this._keysDown.has("KeyW")) -
                Number(this._keysDown.has("KeyS"));
            this._input.right =
                Number(this._keysDown.has("KeyD")) -
                Number(this._keysDown.has("KeyA"));
            this._input.up =
                Number(this._keysDown.has("Space")) -
                Number(
                    this._keysDown.has("ShiftLeft") ||
                        this._keysDown.has("ShiftRight"),
                );

            if (
                this._input.forward !== 0 ||
                this._input.right !== 0 ||
                this._input.up !== 0
            ) {
                this._onFly(
                    this._input,
                    deltaSeconds,
                    this._keysDown.has("KeyR"),
                );
            }
        }

        this._requestId = this._requestAnimationFrame(this._onFrame);
    }
}
