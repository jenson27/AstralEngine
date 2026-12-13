import { AstralLogger } from "../diagnostics/logger.js";

export class AudioMixer {
    constructor(audioContext, { maxVoices = 32, logger = AstralLogger } = {}) {
        if (!Number.isSafeInteger(maxVoices) || maxVoices <= 0) {
            throw new RangeError("AudioMixer maxVoices must be a positive safe integer.");
        }

        this._audioContext = audioContext;
        this._maxVoices = maxVoices;
        this._logger = logger;
        this._voices = new Map();
        this._nextVoiceId = 1;
        this._disposed = false;
        this._masterGain = audioContext.createGain();
        this._masterGain.connect(audioContext.destination);
    }

    get ActiveVoiceCount() {
        return this._voices.size;
    }

    Play(clip, { loop = false, volume = 1, owner = null } = {}) {
        if (this._disposed) {
            throw new Error("AudioMixer has been disposed.");
        }
        const buffer = clip?.buffer;
        if (buffer === undefined || buffer === null) {
            throw new TypeError("AudioMixer Play requires a clip with a buffer.");
        }
        if (typeof loop !== "boolean") {
            throw new TypeError("AudioMixer loop must be a boolean.");
        }
        if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
            throw new RangeError("AudioMixer volume must be finite and between 0 and 1.");
        }
        if (!loop && this._audioContext.state !== "running") {
            this._logger.Debug("Audio context is not running. The one-shot sound was skipped.");
            return null;
        }
        if (this.ActiveVoiceCount >= this._maxVoices) {
            this._logger.Warn(
                "Audio voice limit reached. The new sound was not played.",
                { maxVoices: this._maxVoices },
            );
            return null;
        }

        const source = this._audioContext.createBufferSource();
        const gain = this._audioContext.createGain();
        const voiceId = this._nextVoiceId++;
        const voice = { voiceId, source, gain, owner, cleaned: false };

        source.buffer = buffer;
        source.loop = loop;
        gain.gain.value = volume;
        source.connect(gain);
        gain.connect(this._masterGain);
        source.addEventListener("ended", () => this._CleanupVoice(voice));
        this._voices.set(voiceId, voice);

        try {
            source.start();
        } catch (error) {
            this._CleanupVoice(voice);
            this._logger.Error("Audio source failed to start.", error);
            throw error;
        }
        return voiceId;
    }

    Stop(voiceId) {
        const voice = this._voices.get(voiceId);
        if (!voice) {
            return false;
        }

        try {
            voice.source.stop();
        } finally {
            this._CleanupVoice(voice);
        }
        return true;
    }

    StopOwner(owner) {
        let stoppedCount = 0;
        for (const voice of Array.from(this._voices.values())) {
            if (voice.owner === owner && this.Stop(voice.voiceId)) {
                stoppedCount += 1;
            }
        }
        return stoppedCount;
    }

    Dispose() {
        if (this._disposed) {
            return;
        }

        this._disposed = true;
        for (const voice of Array.from(this._voices.values())) {
            try {
                voice.source.stop();
            } catch (error) {
                this._logger.Error("Audio source failed to stop during disposal.", error);
            } finally {
                this._CleanupVoice(voice);
            }
        }
        this._masterGain.disconnect();
    }

    _CleanupVoice(voice) {
        if (voice.cleaned) {
            return;
        }

        voice.cleaned = true;
        this._voices.delete(voice.voiceId);
        try {
            voice.source.disconnect();
        } finally {
            voice.gain.disconnect();
        }
    }
}
