import { AudioMixer } from "../audio/audio-mixer.js";
import { AstralLogger } from "../diagnostics/logger.js";

export function CreateBrowserAudioRuntime({
    AudioContextClass = globalThis.AudioContext,
    gestureTarget = globalThis.window,
    maxVoices = 32,
} = {}) {
    if (typeof AudioContextClass !== "function") {
        throw new Error(
            "Web Audio is not available. AstralEngine needs AudioContext for audio playback.",
        );
    }

    const Context = new AudioContextClass();
    const Mixer = new AudioMixer(Context, { maxVoices });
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
        if (Context.state === "running") {
            RemoveUnlockListeners();
            return;
        }
        if (Context.state !== "suspended") {
            return;
        }

        try {
            Promise.resolve(Context.resume()).then(() => {
                if (Context.state === "running") {
                    RemoveUnlockListeners();
                }
            }).catch((error) => {
                AstralLogger.Warn(
                    "Could not resume the Web Audio context after a user gesture.",
                    error,
                );
            });
        } catch (error) {
            AstralLogger.Warn(
                "Could not resume the Web Audio context after a user gesture.",
                error,
            );
        }
    }

    gestureTarget?.addEventListener?.("pointerdown", Unlock);
    gestureTarget?.addEventListener?.("keydown", Unlock);
    if (Context.state === "running") {
        RemoveUnlockListeners();
    }

    return {
        Context,
        Mixer,
        DecodeAudio: (arrayBuffer) => Context.decodeAudioData(arrayBuffer),
        Dispose() {
            if (!disposePromise) {
                disposed = true;
                RemoveUnlockListeners();
                disposePromise = (async () => {
                    try {
                        Mixer.Dispose();
                    } finally {
                        try {
                            await Context.close();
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
