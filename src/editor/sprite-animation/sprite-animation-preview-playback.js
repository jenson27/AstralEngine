export class SpriteAnimationPreviewPlayback {
    constructor(onChange) {
        if (typeof onChange !== "function") {
            throw new TypeError("Preview playback requires a change handler.");
        }
        this._onChange = onChange;
        this._frames = [];
        this._loopEnabled = false;
        this._hasValidationError = false;
        this._playback = this._CreateState(null, null);
    }

    SetAnimation({
        documentId,
        clipName,
        frames,
        loopEnabled,
        hasValidationError,
    }) {
        if (
            this._playback.documentId !== documentId ||
            this._playback.clipName !== clipName
        ) {
            this._CancelFrame();
            this._playback = this._CreateState(documentId, clipName);
        }

        this._frames = frames ?? [];
        this._loopEnabled = loopEnabled === true;
        this._hasValidationError = Boolean(hasValidationError);

        if (this._hasValidationError && this._playback.isPlaying) {
            this._CancelFrame();
            this._playback.isPlaying = false;
            this._playback.lastTimestamp = null;
        }

        if (this._frames.length === 0) {
            this._CancelFrame();
            this._playback.isPlaying = false;
            this._playback.stepIndex = 0;
            this._playback.elapsedMs = 0;
            this._playback.lastTimestamp = null;
            this._playback.showPosition = false;
            this._playback.completed = false;
        } else if (this._playback.showPosition) {
            this._playback.stepIndex = Math.min(
                this._playback.stepIndex,
                this._frames.length - 1,
            );
        }
    }

    SetFrames(frames) {
        this._frames = frames ?? [];
        if (this._playback.showPosition) {
            this._playback.stepIndex = Math.min(
                this._playback.stepIndex,
                Math.max(0, this._frames.length - 1),
            );
        }
    }

    UpdateSelection() {
        if (!this._playback.isPlaying) {
            this._playback.showPosition = false;
            this._playback.completed = false;
        }
    }

    GetState() {
        const { isPlaying, stepIndex, showPosition, completed } = this._playback;
        return { isPlaying, stepIndex, showPosition, completed };
    }

    GetDisplayStep(selectedStep) {
        return this._playback.showPosition
            ? this._playback.stepIndex
            : selectedStep;
    }

    Toggle() {
        if (this._playback.isPlaying) {
            this.Pause();
            return;
        }
        if (this._frames.length === 0 || this._hasValidationError) {
            return;
        }
        if (!this._playback.showPosition || this._playback.completed) {
            this._playback.stepIndex = 0;
            this._playback.elapsedMs = 0;
            this._playback.completed = false;
        }
        this._playback.showPosition = true;
        this._playback.isPlaying = true;
        this._playback.lastTimestamp = null;
        this._onChange(true);
        this._RequestFrame();
    }

    Pause() {
        if (!this._playback.isPlaying) {
            return;
        }
        this._CancelFrame();
        this._playback.isPlaying = false;
        this._playback.lastTimestamp = null;
        this._onChange(false);
    }

    Stop() {
        this._CancelFrame();
        this._playback.isPlaying = false;
        this._playback.stepIndex = 0;
        this._playback.elapsedMs = 0;
        this._playback.lastTimestamp = null;
        this._playback.showPosition = true;
        this._playback.completed = true;
        this._onChange(true);
    }

    Dispose() {
        this._CancelFrame();
    }

    _CreateState(documentId, clipName) {
        return {
            isPlaying: false,
            stepIndex: 0,
            elapsedMs: 0,
            lastTimestamp: null,
            frameRequestId: null,
            frameRequestType: null,
            showPosition: false,
            completed: false,
            documentId,
            clipName,
        };
    }

    _RequestFrame() {
        if (typeof globalThis.requestAnimationFrame === "function") {
            this._playback.frameRequestType = "animation";
            this._playback.frameRequestId = globalThis.requestAnimationFrame(
                (timestamp) => this._Advance(timestamp),
            );
            return;
        }
        this._playback.frameRequestType = "timeout";
        this._playback.frameRequestId = globalThis.setTimeout(
            () => this._Advance(globalThis.performance?.now?.() ?? Date.now()),
            16,
        );
    }

    _CancelFrame() {
        if (this._playback.frameRequestId === null) {
            return;
        }
        if (this._playback.frameRequestType === "animation") {
            globalThis.cancelAnimationFrame?.(this._playback.frameRequestId);
        } else {
            globalThis.clearTimeout(this._playback.frameRequestId);
        }
        this._playback.frameRequestId = null;
        this._playback.frameRequestType = null;
    }

    _Advance(timestamp) {
        this._playback.frameRequestId = null;
        if (!this._playback.isPlaying) {
            return;
        }
        const previousStep = this._playback.stepIndex;
        if (this._frames.length === 0) {
            this.Stop();
            return;
        }
        if (this._playback.lastTimestamp !== null) {
            this._playback.elapsedMs += Math.max(
                0,
                timestamp - this._playback.lastTimestamp,
            );
        }
        this._playback.lastTimestamp = timestamp;

        while (this._playback.isPlaying) {
            const durationMs = this._GetFrameDurationMs(
                this._frames[this._playback.stepIndex],
            );
            if (this._playback.elapsedMs < durationMs) {
                break;
            }
            this._playback.elapsedMs -= durationMs;
            if (this._playback.stepIndex + 1 < this._frames.length) {
                this._playback.stepIndex += 1;
            } else if (this._loopEnabled) {
                this._playback.stepIndex = 0;
                const cycleDuration = this._frames.reduce(
                    (total, frame) => total + this._GetFrameDurationMs(frame),
                    0,
                );
                if (this._playback.elapsedMs >= cycleDuration) {
                    this._playback.elapsedMs %= cycleDuration;
                }
            } else {
                this._playback.isPlaying = false;
                this._playback.elapsedMs = 0;
                this._playback.lastTimestamp = null;
                this._playback.completed = true;
            }
        }

        if (
            previousStep !== this._playback.stepIndex ||
            !this._playback.isPlaying
        ) {
            this._onChange(true);
        }
        if (this._playback.isPlaying) {
            this._RequestFrame();
        }
    }

    _GetFrameDurationMs(frame) {
        const durationMs = Number(frame?.durationMs);
        return Number.isFinite(durationMs) && durationMs > 0
            ? durationMs
            : 100;
    }
}
