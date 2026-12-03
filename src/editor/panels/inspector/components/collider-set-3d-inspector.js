import { ColliderSet3D } from "../../../../components/collider-set-3d.js";
import {
    CreateConditionalGroup,
    CreateField,
    CreateSelect,
    CreateTextAreaField,
    CreateVectorFields,
} from "../field-controls.js";
import { AreDataValuesEqual } from "../component-value-utils.js";

const FIELD_PREFIX = "colliderSet3D.";
const MAX_INSPECTOR_SHAPES = 32;

function CopyShapes(colliderSet) {
    return colliderSet.shapes.map((shape) => ({
        ...shape,
        offset: [...shape.offset],
        rotation: [...shape.rotation],
        ...(shape.shape === "box"
            ? { halfExtents: [...shape.halfExtents] }
            : {}),
        ...(shape.vertices
            ? { vertices: shape.vertices.map((vertex) => [...vertex]) }
            : {}),
        ...(shape.indices ? { indices: [...shape.indices] } : {}),
    }));
}

function Render(container, { component }) {
    const countInput = CreateField(
        container,
        "Shape count",
        `${FIELD_PREFIX}count`,
        component.shapes.length,
    );
    countInput.min = "1";
    countInput.max = String(MAX_INSPECTOR_SHAPES);
    countInput.step = "1";

    for (const [index, shape] of component.shapes.entries()) {
        const shapePrefix = `${FIELD_PREFIX}shapes.${index}.`;
        const shapeField = `${shapePrefix}shape`;
        CreateSelect(
            container,
            `Shape ${index + 1} type`,
            shapeField,
            shape.shape,
            [
                ["sphere", "Sphere"],
                ["box", "Box"],
                ["convex", "Convex"],
                ["staticMesh", "Static Mesh"],
            ],
        );
        CreateSelect(
            container,
            `Shape ${index + 1} collision mode`,
            `${shapePrefix}collisionMode`,
            shape.isTrigger ? "trigger" : "solid",
            [
                ["solid", "Solid"],
                ["trigger", "Trigger"],
            ],
        );

        CreateVectorFields(
            container,
            `Shape ${index + 1} offset`,
            shape.offset,
            `${shapePrefix}offset`,
        );
        CreateVectorFields(
            container,
            `Shape ${index + 1} local rotation`,
            shape.rotation,
            `${shapePrefix}rotation`,
        );
        const frictionInput = CreateField(
            container,
            `Shape ${index + 1} friction`,
            `${shapePrefix}friction`,
            shape.friction,
        );
        frictionInput.min = "0";
        frictionInput.step = "0.1";
        const restitutionInput = CreateField(
            container,
            `Shape ${index + 1} restitution`,
            `${shapePrefix}restitution`,
            shape.restitution,
        );
        restitutionInput.min = "0";
        restitutionInput.max = "1";
        restitutionInput.step = "0.01";

        const sphereFields = CreateConditionalGroup(
            container,
            shapeField,
            "sphere",
        );
        CreateField(
            sphereFields,
            "Radius",
            `${shapePrefix}radius`,
            shape.shape === "sphere" ? shape.radius : 0.5,
        );

        const boxFields = CreateConditionalGroup(container, shapeField, "box");
        CreateVectorFields(
            boxFields,
            `Shape ${index + 1} half extents`,
            shape.shape === "box" ? shape.halfExtents : [0.5, 0.5, 0.5],
            `${shapePrefix}halfExtents`,
        );
        const convexFields = CreateConditionalGroup(
            container,
            shapeField,
            "convex",
        );
        CreateTextAreaField(
            convexFields,
            "Vertices (JSON)",
            `${shapePrefix}vertices`,
            JSON.stringify(shape.vertices ?? [
                [0, 0, 0],
                [1, 0, 0],
                [0, 1, 0],
                [0, 0, 1],
            ]),
        );
        const meshFields = CreateConditionalGroup(
            container,
            shapeField,
            "staticMesh",
        );
        CreateTextAreaField(
            meshFields,
            "Vertices (JSON)",
            `${shapePrefix}vertices`,
            JSON.stringify(shape.vertices ?? [
                [0, 0, 0],
                [1, 0, 0],
                [0, 1, 0],
            ]),
        );
        CreateTextAreaField(
            meshFields,
            "Triangle indices (JSON)",
            `${shapePrefix}indices`,
            JSON.stringify(shape.indices ?? [0, 1, 2]),
        );
    }
}

function ResizeShapes(shapes, input, readNumber) {
    const count = readNumber(input);
    if (
        !Number.isInteger(count) ||
        count < 1 ||
        count > MAX_INSPECTOR_SHAPES
    ) {
        throw new RangeError(
            `Collider shape count must be from 1 to ${MAX_INSPECTOR_SHAPES}.`,
        );
    }
    while (shapes.length < count) {
        shapes.push({
            shape: "sphere",
            radius: 0.5,
            offset: [0, 0, 0],
            rotation: [0, 0, 0],
            friction: 0.5,
            restitution: 0,
            isTrigger: false,
        });
    }
    shapes.length = count;
}

function ReadAxis(property, prefix, fieldName) {
    const axis = Number(property.slice(prefix.length + 1));
    if (!Number.isInteger(axis) || axis < 0 || axis >= 3) {
        throw new Error(`Unknown Collider Set ${fieldName} field.`);
    }
    return axis;
}

function SetShapeType(shape, input) {
    if (input.value === "sphere") {
        shape.shape = "sphere";
        shape.radius ??= 0.5;
        delete shape.halfExtents;
        delete shape.vertices;
        delete shape.indices;
    } else if (input.value === "box") {
        shape.shape = "box";
        shape.halfExtents ??= [0.5, 0.5, 0.5];
        delete shape.radius;
        delete shape.vertices;
        delete shape.indices;
    } else if (input.value === "convex") {
        shape.shape = "convex";
        if (!Array.isArray(shape.vertices) || shape.vertices.length < 4) {
            shape.vertices = [
                [0, 0, 0],
                [1, 0, 0],
                [0, 1, 0],
                [0, 0, 1],
            ];
        }
        delete shape.radius;
        delete shape.halfExtents;
        delete shape.indices;
    } else if (input.value === "staticMesh") {
        shape.shape = "staticMesh";
        if (!Array.isArray(shape.vertices) || shape.vertices.length < 3) {
            shape.vertices = [
                [0, 0, 0],
                [1, 0, 0],
                [0, 1, 0],
            ];
        }
        shape.indices ??= [0, 1, 2];
        delete shape.radius;
        delete shape.halfExtents;
    } else {
        throw new Error("Unknown Collider Set shape.");
    }
}

function ReadJsonArray(value, fieldName) {
    let parsed;
    try {
        parsed = JSON.parse(value);
    } catch (error) {
        throw new TypeError(`${fieldName} must be valid JSON.`, { cause: error });
    }
    if (!Array.isArray(parsed)) {
        throw new TypeError(`${fieldName} must be a JSON array.`);
    }
    return parsed;
}

function ApplyShapeEdit(shapes, property, input, readNumber) {
    const match = property.match(/^shapes\.(\d+)\.(.+)$/);
    if (!match) {
        throw new Error("Unknown Collider Set field.");
    }

    const shape = shapes[Number(match[1])];
    if (!shape) {
        throw new Error("Collider shape no longer exists.");
    }

    const shapeProperty = match[2];
    if (shapeProperty === "shape") {
        SetShapeType(shape, input);
    } else if (shapeProperty === "radius") {
        shape.radius = readNumber(input);
    } else if (shapeProperty.startsWith("offset.")) {
        const axis = ReadAxis(shapeProperty, "offset", "offset");
        shape.offset[axis] = readNumber(input);
    } else if (shapeProperty.startsWith("rotation.")) {
        const axis = ReadAxis(shapeProperty, "rotation", "rotation");
        shape.rotation[axis] = readNumber(input);
    } else if (shapeProperty.startsWith("halfExtents.")) {
        const axis = ReadAxis(shapeProperty, "halfExtents", "size");
        shape.halfExtents[axis] = readNumber(input);
    } else if (shapeProperty === "friction") {
        shape.friction = readNumber(input);
    } else if (shapeProperty === "restitution") {
        shape.restitution = readNumber(input);
    } else if (shapeProperty === "collisionMode") {
        shape.isTrigger = input.value === "trigger";
    } else if (shapeProperty === "vertices") {
        shape.vertices = ReadJsonArray(input.value, "Collider vertices");
    } else if (shapeProperty === "indices") {
        shape.indices = ReadJsonArray(input.value, "Collider indices");
    } else {
        throw new Error("Unknown Collider Set field.");
    }
}

function Apply({ component, input, fieldId, readNumber }) {
    const shapes = CopyShapes(component);
    const property = fieldId.slice(FIELD_PREFIX.length);
    if (property === "count") {
        ResizeShapes(shapes, input, readNumber);
    } else {
        ApplyShapeEdit(shapes, property, input, readNumber);
    }
    component.SetShapes(shapes);
}

function Sync({ component }) {
    const values = { [`${FIELD_PREFIX}count`]: component.shapes.length };
    for (const [index, shape] of component.shapes.entries()) {
        const shapePrefix = `${FIELD_PREFIX}shapes.${index}.`;
        values[`${shapePrefix}shape`] = shape.shape;
        shape.offset.forEach((value, axis) => {
            values[`${shapePrefix}offset.${axis}`] = value;
        });
        shape.rotation.forEach((value, axis) => {
            values[`${shapePrefix}rotation.${axis}`] = value;
        });
        values[`${shapePrefix}friction`] = shape.friction;
        values[`${shapePrefix}restitution`] = shape.restitution;
        values[`${shapePrefix}collisionMode`] = shape.isTrigger
            ? "trigger"
            : "solid";
        if (shape.shape === "sphere") {
            values[`${shapePrefix}radius`] = shape.radius;
        } else if (shape.shape === "box") {
            shape.halfExtents.forEach((value, axis) => {
                values[`${shapePrefix}halfExtents.${axis}`] = value;
            });
        } else {
            values[`${shapePrefix}vertices`] = JSON.stringify(shape.vertices);
            if (shape.shape === "staticMesh") {
                values[`${shapePrefix}indices`] = JSON.stringify(shape.indices);
            }
        }
    }
    return values;
}

export const ColliderSet3DInspector = {
    title: "Collider Set 3D",
    fieldPrefix: FIELD_PREFIX,
    refreshOnChange: [`${FIELD_PREFIX}count`],
    render: Render,
    apply: Apply,
    capture: ({ component }) => CopyShapes(component),
    restore: ({ component, value }) => component.SetShapes(value),
    sync: Sync,
    equals: AreDataValuesEqual,
    getEditLabel: (fieldId) => `Edit ${fieldId}`,
};

ColliderSet3DInspector.componentType = ColliderSet3D;
