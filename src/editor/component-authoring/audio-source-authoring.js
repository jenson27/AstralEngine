import { AudioSource } from "../../components/audio/audio-source.js";
import { CreateElement } from "../ui/dom-utils.js";
import { CreateAssetSelectField } from "../ui/asset-select-field.js";

function GetAudioAssetOptions(assetCatalog) {
    if (!assetCatalog || typeof assetCatalog.GetAll !== "function") {
        return [];
    }

    return assetCatalog
        .GetAll()
        .filter((descriptor) => descriptor.typeId === "audio")
        .map((descriptor) => [descriptor.id, descriptor.id]);
}

export function RenderAudioSourceAddFields(
    container,
    { getAssetMetadata } = {},
) {
    const options = GetAudioAssetOptions(getAssetMetadata?.());
    const select = CreateAssetSelectField(
        container,
        "Audio asset",
        options,
        { placeholderText: "Choose audio asset" },
    );
    select.dataset.componentCreateField = "audioAssetId";
    select.required = true;
    select.disabled = options.length === 0;

    const hint = CreateElement("span", "inspector-authoring-hint");
    hint.textContent = options.length > 0
        ? "Choose a registered audio asset."
        : "Add an audio asset to the manifest before creating this component.";
    container.append(hint);
}

export async function CreateAudioSource({
    acquireAssetHandle,
    getAssetMetadata,
    values,
} = {}) {
    const audioAssetId = values?.audioAssetId;
    if (
        typeof audioAssetId !== "string" ||
        audioAssetId.trim() === ""
    ) {
        throw new TypeError("Choose an audio asset.");
    }

    const assetCatalog = getAssetMetadata?.();
    if (!assetCatalog || typeof assetCatalog.GetRequired !== "function") {
        throw new Error("Asset catalog is not available.");
    }
    if (assetCatalog.GetRequired(audioAssetId).typeId !== "audio") {
        throw new TypeError(
            `Asset "${audioAssetId}" is not an audio asset.`,
        );
    }
    if (typeof acquireAssetHandle !== "function") {
        throw new TypeError("Asset handle acquisition is not available.");
    }

    return new AudioSource(await acquireAssetHandle(audioAssetId));
}
