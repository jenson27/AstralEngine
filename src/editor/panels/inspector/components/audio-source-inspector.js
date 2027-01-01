import { AudioSource } from "../../../../components/audio/audio-source.js";
import { CreateAssetSelectField } from "../../../ui/asset-select-field.js";
import {
    CreateCheckbox,
    CreateField,
    CreateFieldError,
    CreateReadOnlyField,
    CreateSelect,
} from "../field-controls.js";

const ASSET_FIELD_ID = "audioSource.audioAssetId";
const VOLUME_FIELD_ID = "audioSource.volume";
const LOOP_FIELD_ID = "audioSource.loop";
const PLAY_ON_START_FIELD_ID = "audioSource.playOnStart";
const PLAY_ON_ACTION_FIELD_ID = "audioSource.playOnAction";

function Render(container, { component, assetAccess, getInputActionNames }) {
    const assetOptions = assetAccess.GetOptions("audio");
    if (assetOptions.length > 0) {
        const select = CreateAssetSelectField(
            container,
            "Audio asset",
            assetOptions,
            { selectedValue: component.AudioHandle.AssetId },
        );
        select.dataset.inspectorField = ASSET_FIELD_ID;
        select.parentElement.append(CreateFieldError(ASSET_FIELD_ID));
    } else {
        CreateReadOnlyField(
            container,
            "Audio asset",
            component.AudioHandle.AssetId,
        );
    }

    CreateField(container, "Volume", VOLUME_FIELD_ID, component.Volume);
    CreateCheckbox(container, "Loop", LOOP_FIELD_ID, component.Loop);
    CreateCheckbox(
        container,
        "Play on start",
        PLAY_ON_START_FIELD_ID,
        component.PlayOnStart,
    );
    const actionNames = getInputActionNames();
    const options = [["", "None"], ...actionNames.map((name) => [name, name])];
    const currentAction = component.PlayOnAction ?? "";
    if (currentAction !== "" && !actionNames.includes(currentAction)) {
        options.push([currentAction, `${currentAction} (not in input map)`]);
    }
    CreateSelect(
        container,
        "Play on action",
        PLAY_ON_ACTION_FIELD_ID,
        currentAction,
        options,
    );
}

async function PrepareApply({
    component,
    input,
    fieldId,
    assetAccess,
    readNumber,
}) {
    if (fieldId === ASSET_FIELD_ID) {
        assetAccess.RequireType(input.value, "audio");
        const audioHandle = await assetAccess.AcquireHandle(input.value);
        return {
            Commit() {
                component.SetAudioHandle(audioHandle);
            },
        };
    }

    const settings = {
        volume: component.Volume,
        loop: component.Loop,
        playOnStart: component.PlayOnStart,
        playOnAction: component.PlayOnAction,
    };

    if (fieldId === VOLUME_FIELD_ID) {
        settings.volume = readNumber(input);
    } else if (fieldId === LOOP_FIELD_ID) {
        settings.loop = input.checked;
    } else if (fieldId === PLAY_ON_START_FIELD_ID) {
        settings.playOnStart = input.checked;
    } else if (fieldId === PLAY_ON_ACTION_FIELD_ID) {
        settings.playOnAction = input.value === "" ? null : input.value;
    } else {
        throw new Error("Unknown Audio Source field.");
    }

    return {
        Commit() {
            component.SetSettings(settings);
        },
    };
}

function Capture(component) {
    return {
        audioHandle: component.AudioHandle,
        volume: component.Volume,
        loop: component.Loop,
        playOnStart: component.PlayOnStart,
        playOnAction: component.PlayOnAction,
    };
}

function Restore({ component, value }) {
    component.SetAudioHandle(value.audioHandle);
    component.SetSettings({
        volume: value.volume,
        loop: value.loop,
        playOnStart: value.playOnStart,
        playOnAction: value.playOnAction,
    });
}

function RestoreInput({ component, input, fieldId }) {
    if (!input.isConnected) {
        return;
    }

    if (fieldId === ASSET_FIELD_ID) {
        input.value = component.AudioHandle.AssetId;
    } else if (fieldId === VOLUME_FIELD_ID) {
        input.value = String(component.Volume);
    } else if (fieldId === LOOP_FIELD_ID) {
        input.checked = component.Loop;
    } else if (fieldId === PLAY_ON_START_FIELD_ID) {
        input.checked = component.PlayOnStart;
    } else if (fieldId === PLAY_ON_ACTION_FIELD_ID) {
        input.value = component.PlayOnAction ?? "";
    }
}

function Sync({ component }) {
    return {
        [ASSET_FIELD_ID]: component.AudioHandle.AssetId,
        [VOLUME_FIELD_ID]: component.Volume,
        [LOOP_FIELD_ID]: component.Loop,
        [PLAY_ON_START_FIELD_ID]: component.PlayOnStart,
        [PLAY_ON_ACTION_FIELD_ID]: component.PlayOnAction ?? "",
    };
}

function AreStatesEqual(left, right) {
    return (
        left.audioHandle === right.audioHandle &&
        left.volume === right.volume &&
        left.loop === right.loop &&
        left.playOnStart === right.playOnStart &&
        left.playOnAction === right.playOnAction
    );
}

function GetEditLabel(fieldId) {
    if (fieldId === ASSET_FIELD_ID) return "Change audio asset";
    if (fieldId === VOLUME_FIELD_ID) return "Change audio volume";
    if (fieldId === LOOP_FIELD_ID) return "Change audio loop";
    if (fieldId === PLAY_ON_START_FIELD_ID) {
        return "Change audio play on start";
    }
    if (fieldId === PLAY_ON_ACTION_FIELD_ID) {
        return "Change audio play on action";
    }
    return `Edit ${fieldId}`;
}

export const AudioSourceInspector = {
    title: "Audio Source",
    fieldPrefix: "audioSource.",
    render: Render,
    prepareApply: PrepareApply,
    capture: ({ component }) => Capture(component),
    restore: Restore,
    restoreInput: RestoreInput,
    sync: Sync,
    equals: AreStatesEqual,
    getEditLabel: GetEditLabel,
};

AudioSourceInspector.componentType = AudioSource;
