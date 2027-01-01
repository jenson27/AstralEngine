import { AstralLogger } from "../diagnostics/logger.js";

const SUPPORTED_AUDIO_EXTENSIONS = [
    ".ogg",
    ".mp3",
    ".wav",
    ".m4a",
    ".aac",
    ".flac",
];

function ValidateAudioDescriptor(descriptor, assetId, url) {
    if (descriptor?.typeId !== "audio") {
        throw new TypeError(
            `Audio asset "${assetId}" must have typeId "audio".`,
        );
    }

    if (descriptor?.source?.kind !== "audio") {
        throw new TypeError(
            `Audio asset "${assetId}" must use source.kind "audio".`,
        );
    }

    if (typeof url !== "string" || url.trim() === "") {
        throw new TypeError(
            `Audio asset "${assetId}" must define a non-empty source.url.`,
        );
    }

    const filePath = url.split(/[?#]/, 1)[0];
    const extension =
        filePath.match(/\.[^./\\]+$/)?.[0]?.toLowerCase() ?? "";

    if (!SUPPORTED_AUDIO_EXTENSIONS.includes(extension)) {
        throw new TypeError(
            `Audio asset "${assetId}" uses unsupported file type "${extension}". Use .ogg, .mp3, .wav, .m4a, .aac, or .flac.`,
        );
    }
}

async function DecodeAudioBuffer(decodeAudio, arrayBuffer, assetId, url) {
    try {
        return await decodeAudio(arrayBuffer);
    } catch (cause) {
        const causeMessage =
            cause instanceof Error ? cause.message : String(cause);
        throw new Error(
            `Could not decode audio asset "${assetId}" from "${url}": ${causeMessage}`,
            { cause },
        );
    }
}

function ValidateDecodedAudioBuffer(buffer, assetId) {
    if (
        !Number.isFinite(buffer?.duration) ||
        buffer.duration <= 0 ||
        !Number.isFinite(buffer?.numberOfChannels) ||
        buffer.numberOfChannels < 1
    ) {
        throw new Error(
            `Audio asset "${assetId}" decoded to an empty or invalid buffer.`,
        );
    }
}

export class AudioClipLoader {
    constructor(fetcher, decodeAudio) {
        if (typeof fetcher !== "function") {
            throw new TypeError(
                "AudioClipLoader requires a fetch function.",
            );
        }

        if (typeof decodeAudio !== "function") {
            throw new TypeError(
                "AudioClipLoader requires an audio decoder.",
            );
        }

        this._fetcher = fetcher;
        this._decodeAudio = decodeAudio;
    }

    async Load(descriptor) {
        const assetId = descriptor?.id ?? "unknown";
        const url = descriptor?.source?.url;

        try {
            ValidateAudioDescriptor(descriptor, assetId, url);

            const response = await this._fetcher(url);

            if (!response?.ok) {
                throw new Error(
                    `Could not load audio asset "${assetId}" from "${url}". HTTP ${response?.status ?? "unknown"}.`,
                );
            }

            const arrayBuffer = await response.arrayBuffer();
            const buffer = await DecodeAudioBuffer(
                this._decodeAudio,
                arrayBuffer,
                assetId,
                url,
            );

            ValidateDecodedAudioBuffer(buffer, assetId);

            return Object.freeze({
                buffer,
                duration: buffer.duration,
            });
        } catch (error) {
            AstralLogger.Error("Audio asset load failed.", {
                assetId,
                url,
                error: error instanceof Error ? error.message : String(error),
            });
            throw error;
        }
    }
}
