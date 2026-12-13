function ValidateAudioHandle(audioHandle) {
    if (
        !audioHandle ||
        typeof audioHandle.AssetId !== "string"
    ) {
        throw new TypeError(
            "AudioSource requires an audio asset handle.",
        );
    }
}

function ValidateAudioSourceSettings({
    volume,
    loop,
    playOnStart,
    playOnAction,
}) {
    if (
        typeof volume !== "number" ||
        !Number.isFinite(volume) ||
        volume < 0 ||
        volume > 1
    ) {
        throw new RangeError(
            "AudioSource volume must be a number from 0 to 1.",
        );
    }

    if (typeof loop !== "boolean") {
        throw new TypeError("AudioSource loop must be a boolean.");
    }

    if (typeof playOnStart !== "boolean") {
        throw new TypeError(
            "AudioSource playOnStart must be a boolean.",
        );
    }

    if (
        playOnAction !== null &&
        (typeof playOnAction !== "string" || playOnAction.trim() === "")
    ) {
        throw new TypeError(
            "AudioSource playOnAction must be a non-empty string or null.",
        );
    }
}

export class AudioSource {
    constructor(
        audioHandle,
        {
            volume = 1,
            loop = false,
            playOnStart = false,
            playOnAction = null,
        } = {},
    ) {
        this._volume = 1;
        this._loop = false;
        this._playOnStart = false;
        this._playOnAction = null;

        this.SetAudioHandle(audioHandle);
        this.SetSettings({ volume, loop, playOnStart, playOnAction });
    }

    get AudioHandle() {
        return this._audioHandle;
    }

    get Volume() {
        return this._volume;
    }

    get Loop() {
        return this._loop;
    }

    get PlayOnStart() {
        return this._playOnStart;
    }

    get PlayOnAction() {
        return this._playOnAction;
    }

    SetAudioHandle(audioHandle) {
        ValidateAudioHandle(audioHandle);
        this._audioHandle = audioHandle;
    }

    SetSettings({
        volume = this._volume,
        loop = this._loop,
        playOnStart = this._playOnStart,
        playOnAction = this._playOnAction,
    } = {}) {
        const nextSettings = { volume, loop, playOnStart, playOnAction };
        ValidateAudioSourceSettings(nextSettings);

        this._volume = volume;
        this._loop = loop;
        this._playOnStart = playOnStart;
        this._playOnAction = playOnAction;
    }
}
