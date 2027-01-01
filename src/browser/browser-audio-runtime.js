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

    function RemoveUnlockListeners() {
        gestureTarget?.removeEventListener?.("pointerdown", Unlock);
        gestureTarget?.removeEventListener?.("keydown", Unlock);
    }

    function Unlock() {
        if (disposed) {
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
