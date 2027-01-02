import { AudioMixer } from "../audio/audio-mixer.js";
import { AstralLogger } from "../diagnostics/logger.js";

const RESUME_GRACE_MS = 500;

export function CreateBrowserAudioRuntime({
    AudioContextClass = globalThis.AudioContext,
    gestureTarget = globalThis.window,
    maxVoices = 32,
    now = () => globalThis.performance.now(),
} = {}) {
    if (typeof now !== "function") {
        throw new TypeError("Browser audio runtime now must be a function.");
    }
    if (typeof AudioContextClass !== "function") {
        throw new Error(
            "Web Audio is not available. AstralEngine needs AudioContext for audio playback.",
        );
    }

    const context = new AudioContextClass();
    let resumeWindowEndsAt = 0;
    const mixer = new AudioMixer(context, {
        maxVoices,
        isResumePending: () => context.state === "suspended" && now() < resumeWindowEndsAt,
    });
    let disposed = false;
    let disposePromise = null;
    let paused = false;
    let suspendedByPause = false;

    function RemoveUnlockListeners() {
        gestureTarget?.removeEventListener?.("pointerdown", Unlock);
        gestureTarget?.removeEventListener?.("keydown", Unlock);
    }

    function Unlock() {
        if (disposed || paused) {
            return;
        }
        if (context.state === "running") {
            RemoveUnlockListeners();
            return;
        }
        if (context.state !== "suspended") {
            return;
        }

        resumeWindowEndsAt = now() + RESUME_GRACE_MS;
        try {
            Promise.resolve(context.resume()).then(() => {
                if (context.state === "running") {
                    RemoveUnlockListeners();
                }
            }).catch((error) => {
                resumeWindowEndsAt = 0;
                AstralLogger.Warn(
                    "Could not resume the Web Audio context after a user gesture.",
                    error,
                );
            });
        } catch (error) {
            resumeWindowEndsAt = 0;
            AstralLogger.Warn(
                "Could not resume the Web Audio context after a user gesture.",
                error,
            );
        }
    }

    gestureTarget?.addEventListener?.("pointerdown", Unlock);
    gestureTarget?.addEventListener?.("keydown", Unlock);
    if (context.state === "running") {
        RemoveUnlockListeners();
    }

    return {
        Context: context,
        Mixer: mixer,
        DecodeAudio: (arrayBuffer) => context.decodeAudioData(arrayBuffer),
        SetPaused(nextPaused) {
            if (typeof nextPaused !== "boolean") {
                throw new TypeError(
                    "Browser audio runtime paused state must be a boolean.",
                );
            }
            if (disposed || paused === nextPaused) {
                return;
            }

            paused = nextPaused;
            if (paused) {
                resumeWindowEndsAt = 0;
                if (context.state === "running") {
                    suspendedByPause = true;
                    try {
                        Promise.resolve(context.suspend()).catch((error) => {
                            AstralLogger.Warn(
                                "Could not suspend the Web Audio context.",
                                error,
                            );
                        });
                    } catch (error) {
                        AstralLogger.Warn(
                            "Could not suspend the Web Audio context.",
                            error,
                        );
                    }
                }
                return;
            }

            if (suspendedByPause) {
                suspendedByPause = false;
                try {
                    Promise.resolve(context.resume()).catch((error) => {
                        AstralLogger.Warn(
                            "Could not resume the Web Audio context after pause.",
                            error,
                        );
                    });
                } catch (error) {
                    AstralLogger.Warn(
                        "Could not resume the Web Audio context after pause.",
                        error,
                    );
                }
            }
        },
        Dispose() {
            if (!disposePromise) {
                disposed = true;
                RemoveUnlockListeners();
                disposePromise = (async () => {
                    try {
                        mixer.Dispose();
                    } finally {
                        try {
                            await context.close();
                        } catch (error) {
                            AstralLogger.Warn(
                                "Could not close the Web Audio context.",
                                error,
                            );
                        }
                    }
                })();
            }
            return disposePromise;
        },
    };
}
