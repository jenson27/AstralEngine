import { AudioSource } from "../components/audio/audio-source.js";

export class AudioSystem {
    constructor({ mixer, input }) {
        if (
            !mixer ||
            typeof mixer.Play !== "function" ||
            typeof mixer.Stop !== "function" ||
            typeof mixer.StopOwner !== "function"
        ) {
            throw new TypeError("AudioSystem requires an audio mixer.");
        }
        if (!input || typeof input.WasActionPressed !== "function") {
            throw new TypeError("AudioSystem requires an input manager.");
        }

        this._mixer = mixer;
        this._input = input;
        this._scene = null;
        this._startedSources = new WeakSet();
        this._loops = new Map();
        this._unregisterRemoval = null;
        this.API = Object.freeze({
            Play: (entityId) => this._Play(entityId),
            Stop: (voiceId) => this._Stop(voiceId),
        });
    }

    get ProfileName() {
        return "AudioSystem";
    }

    Initialize(scene) {
        this._scene = scene;
        const entityManager = scene.EntityManager;

        for (const entityId of entityManager.Query(AudioSource)) {
            const audioSource = entityManager.GetComponent(
                entityId,
                AudioSource,
            );
            if (audioSource.PlayOnAction === null) {
                continue;
            }

            try {
                this._input.WasActionPressed(audioSource.PlayOnAction);
            } catch (error) {
                if (!(error instanceof RangeError)) {
                    throw error;
                }
                throw new Error(
                    `AudioSource on entity "${entityId}" uses unknown input action "${audioSource.PlayOnAction}".`,
                    { cause: error },
                );
            }
        }

        this._unregisterRemoval = entityManager.RegisterComponentRemovalHandler(
            AudioSource,
            ({ component }) => this._StopLoops(component),
        );
    }

    FixedUpdate(scene) {
        const entityManager = scene.EntityManager;
        const activeSources = [...scene.QueryActive(AudioSource)].map((entityId) => ({
            entityId,
            audioSource: entityManager.GetComponent(entityId, AudioSource),
        }));
        const activeSourceSet = new Set(activeSources.map(({ audioSource }) => audioSource));

        for (const audioSource of this._loops.keys()) {
            if (!activeSourceSet.has(audioSource)) {
                this._StopLoops(audioSource);
                this._startedSources.delete(audioSource);
            }
        }

        for (const { entityId, audioSource } of activeSources) {
            if (
                audioSource.PlayOnStart &&
                !this._startedSources.has(audioSource)
            ) {
                this._startedSources.add(audioSource);
                this._Play(entityId, true);
            }

            const action = audioSource.PlayOnAction;
            if (action !== null && this._input.WasActionPressed(action)) {
                this._Play(entityId);
            }
        }
    }

    Shutdown() {
        try {
            this._unregisterRemoval?.();
        } finally {
            try {
                this._mixer.StopOwner(this);
            } finally {
                this._scene = null;
                this._startedSources = new WeakSet();
                this._loops.clear();
                this._unregisterRemoval = null;
            }
        }
    }

    _Play(entityId, startWhenSuspended = false) {
        const audioSource = this._scene?.EntityManager.GetComponent(
            entityId,
            AudioSource,
        );
        if (!audioSource) {
            throw new Error(
                `Entity "${entityId}" has no AudioSource component.`,
            );
        }

        const voiceId = this._mixer.Play(audioSource.AudioHandle.Current, {
            loop: audioSource.Loop,
            volume: audioSource.Volume,
            owner: this,
            startWhenSuspended,
        });
        if (audioSource.Loop && voiceId !== null) {
            if (!this._loops.has(audioSource)) {
                this._loops.set(audioSource, { entityId, voiceIds: new Set() });
            }
            this._loops.get(audioSource).voiceIds.add(voiceId);
        }
        return voiceId;
    }

    _Stop(voiceId) {
        const stopped = this._mixer.Stop(voiceId);
        for (const [audioSource, loop] of this._loops) {
            loop.voiceIds.delete(voiceId);
            if (loop.voiceIds.size === 0) {
                this._loops.delete(audioSource);
            }
        }
        return stopped;
    }

    _StopLoops(audioSource) {
        const loop = this._loops.get(audioSource);
        if (!loop) {
            return;
        }
        for (const voiceId of loop.voiceIds) {
            this._mixer.Stop(voiceId);
        }
        this._loops.delete(audioSource);
    }
}
