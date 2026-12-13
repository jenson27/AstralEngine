import { PhysicsBody2D } from "../../../../components/physics-body-2d.js";
import { ColliderSet2D } from "../../../../components/collider-set-2d.js";
import { AreDataValuesEqual } from "../component-value-utils.js";
import { CreateField, CreateSelect } from "../field-controls.js";
import { ValidatePhysicsBodyColliderSet2D } from "../../../../physics/2d/physics-entity-rules-2d.js";

const FIELD_PREFIX = "physicsBody2D.";
const BOOLEAN_OPTIONS = [
    ["enabled", "Enabled"],
    ["disabled", "Disabled"],
];

function CopySettings(component) {
    return {
        bodyType: component.bodyType,
        mass: component.mass,
        linearVelocity: component.linearVelocity.ToArray(),
        angularVelocity: component.angularVelocity,
        gravityScale: component.gravityScale,
        linearDamping: component.linearDamping,
        angularDamping: component.angularDamping,
        fixedRotation: component.fixedRotation,
        allowSleep: component.allowSleep,
    };
}

function CreateVector2Fields(container, title, values, fieldId) {
    const group = document.createElement("fieldset");
    group.className = "inspector-vector";
    const legend = document.createElement("legend");
    legend.textContent = title;
    group.append(legend);

    for (let axis = 0; axis < 2; axis += 1) {
        CreateField(
            group,
            ["X", "Y"][axis],
            `${fieldId}.${axis}`,
            values[axis],
        );
    }

    container.append(group);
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
    CreateVector2Fields(
        container,
        "Linear velocity",
        component.linearVelocity.ToArray(),
        `${FIELD_PREFIX}linearVelocity`,
    );
    CreateField(
        container,
        "Angular velocity (rad/s)",
        `${FIELD_PREFIX}angularVelocity`,
        component.angularVelocity,
    );
    CreateField(
        container,
        "Gravity scale",
        `${FIELD_PREFIX}gravityScale`,
        component.gravityScale,
    );
    CreateField(
        container,
        "Linear damping",
        `${FIELD_PREFIX}linearDamping`,
        component.linearDamping,
    );
    CreateField(
        container,
        "Angular damping",
        `${FIELD_PREFIX}angularDamping`,
        component.angularDamping,
    );
    CreateSelect(
        container,
        "Fixed rotation",
        `${FIELD_PREFIX}fixedRotation`,
        component.fixedRotation ? "enabled" : "disabled",
        BOOLEAN_OPTIONS,
    );
    CreateSelect(
        container,
        "Allow sleep",
        `${FIELD_PREFIX}allowSleep`,
        component.allowSleep ? "enabled" : "disabled",
        BOOLEAN_OPTIONS,
    );
}

function ReadVectorAxis(property, fieldName) {
    const axis = Number(property.slice(fieldName.length + 1));
    if (!Number.isInteger(axis) || axis < 0 || axis > 1) {
        throw new Error("Unknown Physics Body 2D field.");
    }
    return axis;
}

function ReadBoolean(input, fieldName) {
    if (input.value === "enabled") {
        return true;
    }
    if (input.value === "disabled") {
        return false;
    }
    throw new Error(`Unknown Physics Body 2D ${fieldName} value.`);
}

function ValidateColliderSet(entityManager, entityId, settings) {
    const colliderSet = entityManager?.GetComponent?.(entityId, ColliderSet2D);
    if (colliderSet) {
        ValidatePhysicsBodyColliderSet2D(settings.bodyType, colliderSet.shapes);
    }
}

function Apply({ component, entityManager, entityId, input, fieldId, readNumber }) {
    const settings = CopySettings(component);
    const property = fieldId.slice(FIELD_PREFIX.length);

    if (property === "bodyType") {
        settings.bodyType = input.value;
    } else if (property === "mass") {
        settings.mass = readNumber(input);
    } else if (property.startsWith("linearVelocity.")) {
        const axis = ReadVectorAxis(property, "linearVelocity");
        settings.linearVelocity[axis] = readNumber(input);
    } else if (property === "angularVelocity") {
        settings.angularVelocity = readNumber(input);
    } else if (property === "gravityScale") {
        settings.gravityScale = readNumber(input);
    } else if (property === "linearDamping") {
        settings.linearDamping = readNumber(input);
    } else if (property === "angularDamping") {
        settings.angularDamping = readNumber(input);
    } else if (property === "fixedRotation") {
        settings.fixedRotation = ReadBoolean(input, "fixed rotation");
    } else if (property === "allowSleep") {
        settings.allowSleep = ReadBoolean(input, "sleep");
    } else {
        throw new Error("Unknown Physics Body 2D field.");
    }

    ValidateColliderSet(entityManager, entityId, settings);
    component.SetSettings(settings);
}

function Sync({ component }) {
    return {
        [`${FIELD_PREFIX}bodyType`]: component.bodyType,
        [`${FIELD_PREFIX}mass`]: component.mass,
        [`${FIELD_PREFIX}linearVelocity.0`]: component.linearVelocity.x,
        [`${FIELD_PREFIX}linearVelocity.1`]: component.linearVelocity.y,
        [`${FIELD_PREFIX}angularVelocity`]: component.angularVelocity,
        [`${FIELD_PREFIX}gravityScale`]: component.gravityScale,
        [`${FIELD_PREFIX}linearDamping`]: component.linearDamping,
        [`${FIELD_PREFIX}angularDamping`]: component.angularDamping,
        [`${FIELD_PREFIX}fixedRotation`]: component.fixedRotation
            ? "enabled"
            : "disabled",
        [`${FIELD_PREFIX}allowSleep`]: component.allowSleep
            ? "enabled"
            : "disabled",
    };
}

export const PhysicsBody2DInspector = {
    title: "Physics Body 2D",
    fieldPrefix: FIELD_PREFIX,
    render: Render,
    apply: Apply,
    capture: ({ component }) => CopySettings(component),
    restore: ({ component, entityManager, entityId, value }) => {
        ValidateColliderSet(entityManager, entityId, value);
        component.SetSettings(value);
    },
    sync: Sync,
    equals: AreDataValuesEqual,
    getEditLabel: (fieldId) => `Edit ${fieldId}`,
};

PhysicsBody2DInspector.componentType = PhysicsBody2D;
