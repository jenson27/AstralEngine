import { CharacterController3D } from "../../../../components/character-controller-3d.js";
import { CreateField } from "../field-controls.js";
import { AreDataValuesEqual } from "../component-value-utils.js";

const FIELD_PREFIX = "characterController3D.";

function CopySettings(component) {
    return component.Settings;
}

function Render(container, { component }) {
    const settings = component.Settings;
    const radius = CreateField(
        container,
        "Radius",
        `${FIELD_PREFIX}radius`,
        settings.radius,
    );
    radius.min = "0.01";
    const height = CreateField(
        container,
        "Height (tip to tip)",
        `${FIELD_PREFIX}height`,
        settings.height,
    );
    height.min = String(settings.radius * 2);
    const skin = CreateField(
        container,
        "Skin",
        `${FIELD_PREFIX}skin`,
        settings.skin,
    );
    skin.min = "0";
    const stepHeight = CreateField(
        container,
        "Step height",
        `${FIELD_PREFIX}stepHeight`,
        settings.stepHeight,
    );
    stepHeight.min = "0";
    const maxSlope = CreateField(
        container,
        "Maximum slope (degrees)",
        `${FIELD_PREFIX}maxSlopeDegrees`,
        settings.maxSlopeDegrees,
    );
    maxSlope.min = "0";
    maxSlope.max = "89";
    maxSlope.step = "1";
    const maxPush = CreateField(
        container,
        "Maximum push impulse",
        `${FIELD_PREFIX}maxPushImpulse`,
        settings.maxPushImpulse,
    );
    maxPush.min = "0";
}

function Apply({ component, input, fieldId, readNumber }) {
    const settings = CopySettings(component);
    const property = fieldId.slice(FIELD_PREFIX.length);
    if (!(property in settings)) {
        throw new Error("Unknown Character Controller 3D field.");
    }
    settings[property] = readNumber(input);
    component.SetSettings(settings);
}

function Sync({ component }) {
    return Object.fromEntries(
        Object.entries(CopySettings(component)).map(([property, value]) => [
            `${FIELD_PREFIX}${property}`,
            value,
        ]),
    );
}

export const CharacterController3DInspector = {
    title: "Character Controller 3D",
    fieldPrefix: FIELD_PREFIX,
    render: Render,
    apply: Apply,
    capture: ({ component }) => CopySettings(component),
    restore: ({ component, value }) => component.SetSettings(value),
    sync: Sync,
    equals: AreDataValuesEqual,
    getEditLabel: (fieldId) => `Edit ${fieldId}`,
};

CharacterController3DInspector.componentType = CharacterController3D;
