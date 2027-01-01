import { ModelAnimator } from "../../../../components/graphics/model-animator.js";
import { ModelRenderer } from "../../../../components/graphics/model-renderer.js";
import {
    CreateCheckbox,
    CreateField,
    CreateReadOnlyField,
    CreateSelect,
} from "../field-controls.js";

const CLIP_FIELD_ID = "modelAnimator.initialClip";
const LOOP_FIELD_ID = "modelAnimator.loop";
const SPEED_FIELD_ID = "modelAnimator.speed";
const MODEL_FIELD_ID = "modelRenderer.modelAssetId";

function Render(container, { component, entityManager, entityId }) {
    const modelRenderer = entityManager.GetComponent(entityId, ModelRenderer);
    const model = modelRenderer.Model;
    const clipOptions = [
        ["", "None (rest pose)"],
        ...model.ClipNames.map((name) => [
            name,
            `${name} (${model.GetClip(name).Duration.toFixed(2)} s)`,
        ]),
    ];
    const missingClip =
        component.InitialClip !== null && !model.GetClip(component.InitialClip);

    if (missingClip) {
        clipOptions.push([component.InitialClip, component.InitialClip]);
    }

    const clipInput = CreateSelect(
        container,
        "Initial clip",
        CLIP_FIELD_ID,
        component.InitialClip ?? "",
        clipOptions,
    );
    if (missingClip) {
        clipInput.parentElement.querySelector(
            `[data-error-for="${CLIP_FIELD_ID}"]`,
        ).textContent =
            `Clip "${component.InitialClip}" is not in model "${modelRenderer.ModelHandle.AssetId}".`;
    }

    if (model.ClipNames.length === 0) {
        CreateReadOnlyField(
            container,
            "Animation clips",
            "This model has no animation clips.",
        );
    }

    CreateCheckbox(container, "Loop", LOOP_FIELD_ID, component.Loop);
    CreateField(container, "Speed", SPEED_FIELD_ID, component.Speed);
}

function PrepareApply({ component, input, fieldId, readNumber }) {
    if (fieldId === CLIP_FIELD_ID) {
        const initialClip = input.value || null;
        return {
            Commit() {
                component.InitialClip = initialClip;
            },
        };
    }

    if (fieldId === LOOP_FIELD_ID) {
        const loop = input.checked;
        return {
            Commit() {
                component.Loop = loop;
            },
        };
    }

    if (fieldId === SPEED_FIELD_ID) {
        const speed = readNumber(input);
        return {
            Commit() {
                component.Speed = speed;
            },
        };
    }

    throw new Error("Unknown Model Animator field.");
}

function Capture({ component }) {
    return {
        initialClip: component.InitialClip,
        loop: component.Loop,
        speed: component.Speed,
    };
}

function RestoreInput({ component, input, fieldId }) {
    if (!input.isConnected) {
        return;
    }

    if (fieldId === CLIP_FIELD_ID) {
        input.value = component.InitialClip ?? "";
    } else if (fieldId === LOOP_FIELD_ID) {
        input.checked = component.Loop;
    } else if (fieldId === SPEED_FIELD_ID) {
        input.value = String(component.Speed);
    }
}

function Sync({ component }) {
    return {
        [CLIP_FIELD_ID]: component.InitialClip ?? "",
        [LOOP_FIELD_ID]: component.Loop,
        [SPEED_FIELD_ID]: component.Speed,
    };
}

function AreStatesEqual(left, right) {
    return (
        left.initialClip === right.initialClip &&
        left.loop === right.loop &&
        left.speed === right.speed
    );
}

function GetEditLabel(fieldId) {
    if (fieldId === CLIP_FIELD_ID) {
        return "Change model initial clip";
    }
    if (fieldId === LOOP_FIELD_ID) {
        return "Change model animation loop";
    }
    if (fieldId === SPEED_FIELD_ID) {
        return "Change model animation speed";
    }
    return `Edit ${fieldId}`;
}

export const ModelAnimatorInspector = {
    title: "Model Animator",
    fieldPrefix: "modelAnimator",
    render: Render,
    prepareApply: PrepareApply,
    capture: Capture,
    restore: ({ component, value }) => {
        component.InitialClip = value.initialClip;
        component.Loop = value.loop;
        component.Speed = value.speed;
    },
    restoreInput: RestoreInput,
    sync: Sync,
    equals: AreStatesEqual,
    getEditLabel: GetEditLabel,
};

ModelAnimatorInspector.componentType = ModelAnimator;
