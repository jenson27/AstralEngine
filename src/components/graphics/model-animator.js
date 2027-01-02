import { AstralLogger } from "../../diagnostics/logger.js";

export class ModelAnimator {
    constructor({ initialClip = null, loop = true, speed = 1 } = {}) {
        this.InitialClip = initialClip;
        this.Loop = loop;
        this.Speed = speed;
        this._hasStarted = false;
        this._clip = null;
        this._clipName = null;
        this._duration = 0;
        this._loop = loop;
        this._speed = speed;
        this._time = 0;
        this._previousTime = 0;
        this._isPlaying = false;
        this._model = null;
        this._pose = null;
        this._poseModel = null;
        this._fadeSourcePose = null;
        this._fadeTargetPose = null;
        this._fadeStartPose = null;
        this._fadePoseModel = null;
        this._fadeSourceClip = null;
        this._fadeSourceTime = 0;
        this._previousFadeSourceTime = 0;
        this._fadeSourceDuration = 0;
        this._fadeSourceLoop = true;
        this._fadeSourceSpeed = 1;
        this._fadeSourceIsPlaying = false;
        this._fadeDuration = 0;
        this._fadeProgress = 0;
        this._previousFadeProgress = 0;
        this._fadeUsesFixedStart = false;
        this._isFading = false;
        this._warnedClipNames = new WeakMap();
    }

    get InitialClip() {
        return this._initialClip;
    }

    set InitialClip(value) {
        if (
            value !== null &&
            (typeof value !== "string" || value.trim() === "")
        ) {
            throw new TypeError(
                "ModelAnimator initialClip must be a non-empty string or null.",
            );
        }

        this._initialClip = value;
    }

    get Loop() {
        return this._initialLoop;
    }

    set Loop(value) {
        if (typeof value !== "boolean") {
            throw new TypeError("ModelAnimator loop must be a boolean.");
        }

        this._initialLoop = value;
    }

    get Speed() {
        return this._initialSpeed;
    }

    set Speed(value) {
        if (typeof value !== "number") {
            throw new TypeError("ModelAnimator speed must be a number.");
        }
        if (!Number.isFinite(value) || value < 0) {
            throw new RangeError(
                "ModelAnimator speed must be finite and non-negative.",
            );
        }

        this._initialSpeed = value;
    }

    get Pose() {
        return this._pose;
    }

    get State() {
        const time = this._duration === 0
            ? 0
            : this._loop
                ? this._time % this._duration
                : Math.min(this._duration, this._time);
        return {
            clipName: this._clipName,
            time,
            duration: this._duration,
            loopCount:
                this._loop && this._duration > 0
                    ? Math.floor(this._time / this._duration)
                    : 0,
            isPlaying: this._isPlaying,
        };
    }

    Play(model, clipName, { loop = true, speed = 1, fadeSeconds = 0, restart = false } = {}) {
        this._ValidatePlayOptions(loop, speed);

        this._HandleModelChange(model);
        const sourceLoop = this._loop;
        const sourceSpeed = this._speed;
        this._hasStarted = true;
        if (this._loop && !loop && this._duration > 0) {
            const wrapped = Math.floor(this._time / this._duration) * this._duration;
            this._time -= wrapped;
            this._previousTime = Math.max(0, this._previousTime - wrapped);
        }
        this._loop = loop;
        this._speed = speed;

        const clip = model.GetClip(clipName);
        if (clip === null) {
            this._ClearFade();
            this._clip = null;
            this._clipName = clipName;
            this._duration = 0;
            this._time = 0;
            this._previousTime = 0;
            this._isPlaying = false;
            this._WarnUnknownClip(clipName, model);
            return;
        }

        const isRepeatedPlay = this._clipName === clipName && this._clip === clip;
        if (isRepeatedPlay && !restart && (this._isFading || this._isPlaying)) {
            if (this._duration === 0 && !this._loop) {
                this._isPlaying = false;
            }
            return;
        }

        if (fadeSeconds > 0) {
            this._BeginFade(model, fadeSeconds, sourceLoop, sourceSpeed);
        } else {
            this._ClearFade();
        }
        this._SetTarget(clip, clipName);
    }

    _ValidatePlayOptions(loop, speed) {
        if (typeof loop !== "boolean") {
            throw new TypeError("ModelAnimator loop must be a boolean.");
        }
        if (typeof speed !== "number") {
            throw new TypeError("ModelAnimator speed must be a number.");
        }
        if (!Number.isFinite(speed) || speed < 0) {
            throw new RangeError(
                "ModelAnimator speed must be finite and non-negative.",
            );
        }
    }

    Stop(model, { fadeSeconds = 0 } = {}) {
        this._HandleModelChange(model);
        this._hasStarted = true;
        if (
            (this._clipName === null &&
                this._duration === 0 &&
                this._time === 0 &&
                !this._isPlaying) ||
            (this._isFading && this._clipName === null)
        ) {
            return;
        }

        if (fadeSeconds > 0) {
            this._BeginFade(model, fadeSeconds);
        } else {
            this._ClearFade();
        }
        this._SetTarget(null, null);
    }

    Step(model, deltaTime) {
        if (
            typeof deltaTime !== "number" ||
            !Number.isFinite(deltaTime) ||
            deltaTime < 0
        ) {
            throw new RangeError(
                "Model animation delta time must be finite and non-negative.",
            );
        }

        this._HandleModelChange(model);
        if (!this._hasStarted) {
            this._StartInitialPlayback(model);
        }

        this._AdvancePlayback(deltaTime);
        this._AdvanceFade(deltaTime);
    }

    _StartInitialPlayback(model) {
        this._hasStarted = true;
        this._clipName = this.InitialClip;
        this._loop = this.Loop;
        this._speed = this.Speed;
        if (this.InitialClip !== null) {
            this._clip = model.GetClip(this.InitialClip);
            if (this._clip === null) {
                this._WarnUnknownClip(this.InitialClip, model);
            } else {
                this._duration = this._clip.Duration;
                this._isPlaying = true;
                if (!this._loop && this._duration === 0) {
                    this._isPlaying = false;
                }
            }
        }
    }

    _AdvancePlayback(deltaTime) {
        if (this._isPlaying && this._duration > 0) {
            this._time += deltaTime * this._speed;
            if (!this._loop && this._time >= this._duration) {
                this._time = this._duration;
                this._isPlaying = false;
            }
        }
    }

    _AdvanceFade(deltaTime) {
        if (this._isFading) {
            if (
                this._fadeSourceClip !== null &&
                this._fadeSourceIsPlaying &&
                this._fadeSourceDuration > 0
            ) {
                this._fadeSourceTime += deltaTime * this._fadeSourceSpeed;
                if (!this._fadeSourceLoop && this._fadeSourceTime >= this._fadeSourceDuration) {
                    this._fadeSourceTime = this._fadeSourceDuration;
                    this._fadeSourceIsPlaying = false;
                }
            }
            this._fadeProgress = Math.min(
                1,
                this._fadeProgress + deltaTime / this._fadeDuration,
            );
        }
    }

    CapturePrevious() {
        this._previousTime = this._time;
        this._previousFadeProgress = this._fadeProgress;
        this._previousFadeSourceTime = this._fadeSourceTime;
        if (this._isFading && this._fadeProgress >= 1) {
            this._ClearFade();
        }
    }

    EvaluatePose(model, alpha) {
        this._HandleModelChange(model);
        this._EnsurePose(model);

        const interpolatedTime =
            this._previousTime + (this._time - this._previousTime) * alpha;

        if (this._isFading) {
            const interpolatedFadeProgress = this._previousFadeProgress +
                (this._fadeProgress - this._previousFadeProgress) * alpha;
            if (!this._fadeUsesFixedStart) {
                const interpolatedSourceTime =
                    this._previousFadeSourceTime +
                    (this._fadeSourceTime - this._previousFadeSourceTime) * alpha;
                let sourceClipTime = 0;
                if (this._fadeSourceDuration > 0) {
                    sourceClipTime = this._fadeSourceLoop
                        ? interpolatedSourceTime % this._fadeSourceDuration
                        : Math.min(this._fadeSourceDuration, interpolatedSourceTime);
                }
                this._fadeSourcePose.ResetToRest();
                this._fadeSourceClip?.SampleInto(sourceClipTime, this._fadeSourcePose);
            }

            let clipTime = 0;
            if (this._duration > 0) {
                clipTime = this._loop
                    ? interpolatedTime % this._duration
                    : Math.min(this._duration, interpolatedTime);
            }
            this._fadeTargetPose.ResetToRest();
            this._clip?.SampleInto(clipTime, this._fadeTargetPose);
            this._pose.Blend(
                this._fadeSourcePose,
                this._fadeTargetPose,
                interpolatedFadeProgress,
            );
            this._pose.UpdateMatrices();
            return this._pose;
        }

        let clipTime = 0;
        if (this._duration > 0) {
            clipTime = this._loop
                ? interpolatedTime % this._duration
                : Math.min(this._duration, interpolatedTime);
        }

        this._pose.ResetToRest();
        this._clip?.SampleInto(clipTime, this._pose);
        this._pose.UpdateMatrices();
        return this._pose;
    }

    _SetTarget(clip, clipName) {
        this._clip = clip;
        this._clipName = clipName;
        this._duration = clip?.Duration ?? 0;
        this._time = 0;
        this._previousTime = 0;
        this._isPlaying = clip === null
            ? false
            : this._duration === 0
                ? this._loop
                : true;
    }

    _BeginFade(model, fadeSeconds, sourceLoop = this._loop, sourceSpeed = this._speed) {
        this._EnsureFadePoses(model);
        if (this._isFading) {
            this.EvaluatePose(model, 1);
            this._fadeStartPose.CopyFrom(this._pose);
            this._fadeSourcePose.CopyFrom(this._fadeStartPose);
            this._fadeUsesFixedStart = true;
            this._fadeSourceClip = null;
            this._fadeSourceIsPlaying = false;
        } else {
            this._fadeSourceClip = this._clip;
            this._fadeSourceTime = this._time;
            this._previousFadeSourceTime = this._time;
            this._fadeSourceDuration = this._duration;
            this._fadeSourceLoop = sourceLoop;
            this._fadeSourceSpeed = sourceSpeed;
            this._fadeSourceIsPlaying = this._isPlaying;
            this._fadeUsesFixedStart = false;
        }
        this._fadeDuration = fadeSeconds;
        this._fadeProgress = 0;
        this._previousFadeProgress = 0;
        this._isFading = true;
    }

    _EnsurePose(model) {
        if (this._poseModel === model) return;
        this._poseModel = model;
        this._pose = model.CreatePose();
        if (this._isFading) {
            this._ClearFade();
        }
    }

    _EnsureFadePoses(model) {
        this._EnsurePose(model);
        if (this._fadePoseModel === model) return;
        this._fadeSourcePose = model.CreatePose();
        this._fadeTargetPose = model.CreatePose();
        this._fadeStartPose = model.CreatePose();
        this._fadePoseModel = model;
        this._ClearFade();
    }

    _HandleModelChange(model) {
        if (this._model === model) return;
        const previousDuration = this._duration;
        this._model = model;
        this._ClearFade();
        this._poseModel = model;
        this._pose = model.CreatePose();

        if (this._clipName === null) return;
        const clip = model.GetClip(this._clipName);
        if (clip === null) {
            this._clip = null;
            this._duration = 0;
            this._time = 0;
            this._previousTime = 0;
            this._isPlaying = false;
            this._WarnUnknownClip(this._clipName, model);
            return;
        }

        const wasMissing = this._clip === null;
        this._clip = clip;
        this._duration = clip.Duration;
        if (wasMissing) {
            this._time = 0;
            this._previousTime = 0;
            this._isPlaying = this._duration === 0 ? this._loop : true;
            return;
        }

        if (this._loop && previousDuration > 0 && this._duration > 0) {
            const loops = Math.floor(this._time / previousDuration);
            const clipTime = Math.min(
                this._time - loops * previousDuration,
                this._duration,
            );
            this._time = loops * this._duration + clipTime;
        } else {
            this._time = Math.min(this._time, this._duration);
        }
        this._previousTime = this._time;
        if (!this._loop) {
            this._isPlaying = this._time < this._duration;
        }
    }

    _ClearFade() {
        this._fadeSourceClip = null;
        this._fadeSourceTime = 0;
        this._previousFadeSourceTime = 0;
        this._fadeSourceDuration = 0;
        this._fadeSourceIsPlaying = false;
        this._fadeDuration = 0;
        this._fadeProgress = 0;
        this._previousFadeProgress = 0;
        this._fadeUsesFixedStart = false;
        this._isFading = false;
    }

    _WarnUnknownClip(clipName, model) {
        let warnedNames = this._warnedClipNames.get(model);
        if (warnedNames === undefined) {
            warnedNames = new Set();
            this._warnedClipNames.set(model, warnedNames);
        }
        if (warnedNames.has(clipName)) {
            return;
        }
        warnedNames.add(clipName);
        AstralLogger.Warn("Model animation clip was not found.", {
            clipName,
        });
    }
}
