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
        this.API = Object.freeze({
            Play: (entityId) => this._Play(entityId),
            Stop: (voiceId) => this._mixer.Stop(voiceId),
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
    }

    FixedUpdate(scene) {
        const entityManager = scene.EntityManager;

        for (const entityId of scene.QueryActive(AudioSource)) {
            const audioSource = entityManager.GetComponent(
                entityId,
                AudioSource,
            );

            if (
                audioSource.PlayOnStart &&
                !this._startedSources.has(audioSource)
            ) {
                this._startedSources.add(audioSource);
                this._Play(entityId);
            }

            const action = audioSource.PlayOnAction;
            if (action !== null && this._input.WasActionPressed(action)) {
                this._Play(entityId);
            }
        }
    }

    Shutdown() {
        try {
            this._mixer.StopOwner(this);
        } finally {
            this._scene = null;
            this._startedSources = new WeakSet();
        }
    }

    _Play(entityId) {
        const audioSource = this._scene?.EntityManager.GetComponent(
            entityId,
            AudioSource,
        );
        if (!audioSource) {
            throw new Error(
                `Entity "${entityId}" has no AudioSource component.`,
            );
        }

        return this._mixer.Play(audioSource.AudioHandle.Current, {
            loop: audioSource.Loop,
            volume: audioSource.Volume,
            owner: this,
        });
    }
}
