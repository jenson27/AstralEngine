import { AudioSource } from "../audio/audio-source.js";
import { SceneComponentMetadata } from "../scene-component-metadata.js";

const ALLOWED_AUDIO_SOURCE_FIELDS = new Set([
    "audioAssetId",
    "volume",
    "loop",
    "playOnStart",
    "playOnAction",
]);

function ValidateAudioSourceData(data) {
    for (const field of Object.keys(data ?? {})) {
        if (!ALLOWED_AUDIO_SOURCE_FIELDS.has(field)) {
            throw new TypeError(
                `AudioSource data has unknown field "${field}". Allowed fields: audioAssetId, volume, loop, playOnStart, playOnAction.`,
            );
        }
    }

    if (
        typeof data?.audioAssetId !== "string" ||
        data.audioAssetId.trim() === ""
    ) {
        throw new TypeError(
            "AudioSource audioAssetId must be a non-empty asset ID.",
        );
    }
}

export function RegisterAudioComponents(registry) {
    registry.Register(
        SceneComponentMetadata.AudioSource,
        (data, context) => {
            ValidateAudioSourceData(data);
            const audioHandle = context.RequireService(
                "ResolveAssetHandle",
            )(data.audioAssetId, "audio");

            return new AudioSource(audioHandle, {
                volume: data.volume === undefined ? 1 : data.volume,
                loop: data.loop === undefined ? false : data.loop,
                playOnStart:
                    data.playOnStart === undefined
                        ? false
                        : data.playOnStart,
                playOnAction:
                    data.playOnAction === undefined
                        ? null
                        : data.playOnAction,
            });
        },
        {
            Version: 1,
            Serialize: (audioSource) => {
                const data = {
                    audioAssetId: audioSource.AudioHandle.AssetId,
                    volume: audioSource.Volume,
                    loop: audioSource.Loop,
                    playOnStart: audioSource.PlayOnStart,
                };

                if (audioSource.PlayOnAction !== null) {
                    data.playOnAction = audioSource.PlayOnAction;
                }

                return data;
            },
        },
    );
}
