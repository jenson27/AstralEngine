import { PhysicsBody3D } from "../../../../components/physics-body-3d.js";
import { CreateField, CreateSelect, CreateVectorFields } from "../field-controls.js";
import { AreDataValuesEqual } from "../component-value-utils.js";

const FIELD_PREFIX = "physicsBody3D.";

function CopySettings(physicsBody) {
    return {
        bodyType: physicsBody.bodyType,
        mass: physicsBody.mass,
        linearVelocity: [...physicsBody.linearVelocity],
        angularVelocity: [...physicsBody.angularVelocity],
    };
}

function Render(container, { component }) {
    CreateSelect(
        container,
        "Body type",
        `${FIELD_PREFIX}bodyType`,
        component.bodyType,
        [
            ["dynamic", "Dynamic"],
            ["kinematic", "Kinematic"],
            ["static", "Static"],
        ],
    );
    CreateField(container, "Mass (kg)", `${FIELD_PREFIX}mass`, component.mass);
    CreateVectorFields(
        container,
        "Linear velocity",
        component.linearVelocity,
        `${FIELD_PREFIX}linearVelocity`,
    );
    CreateVectorFields(
        container,
        "Angular velocity",
        component.angularVelocity,
        `${FIELD_PREFIX}angularVelocity`,
    );
}

function Apply({ component, input, fieldId, readNumber }) {
    const settings = CopySettings(component);
    const property = fieldId.slice(FIELD_PREFIX.length);
    if (property === "bodyType") {
        settings.bodyType = input.value;
    } else if (property === "mass") {
        settings.mass = readNumber(input);
    } else if (property.startsWith("linearVelocity.")) {
        const axis = Number(property.slice("linearVelocity.".length));
        if (!Number.isInteger(axis) || axis < 0 || axis >= 3) {
            throw new Error("Unknown Physics Body field.");
        }
        settings.linearVelocity[axis] = readNumber(input);
    } else if (property.startsWith("angularVelocity.")) {
        const axis = Number(property.slice("angularVelocity.".length));
        if (!Number.isInteger(axis) || axis < 0 || axis >= 3) {
            throw new Error("Unknown Physics Body field.");
        }
        settings.angularVelocity[axis] = readNumber(input);
    } else {
        throw new Error("Unknown Physics Body field.");
    }

    component.SetSettings(settings);
}

function Sync({ component }) {
    return {
        [`${FIELD_PREFIX}bodyType`]: component.bodyType,
        [`${FIELD_PREFIX}mass`]: component.mass,
        ...Object.fromEntries(
            component.angularVelocity.map((value, axis) => [
                `${FIELD_PREFIX}angularVelocity.${axis}`,
                value,
            ]),
        ),
        ...Object.fromEntries(
            component.linearVelocity.map((value, axis) => [
                `${FIELD_PREFIX}linearVelocity.${axis}`,
                value,
            ]),
        ),
    };
}

export const PhysicsBody3DInspector = {
    title: "Physics Body 3D",
    fieldPrefix: FIELD_PREFIX,
    render: Render,
    apply: Apply,
    capture: ({ component }) => CopySettings(component),
    restore: ({ component, value }) => component.SetSettings(value),
    sync: Sync,
    equals: AreDataValuesEqual,
    getEditLabel: (fieldId) => `Edit ${fieldId}`,
};

PhysicsBody3DInspector.componentType = PhysicsBody3D;
