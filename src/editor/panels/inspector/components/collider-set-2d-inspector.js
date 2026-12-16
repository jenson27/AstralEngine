import { ColliderSet2D } from "../../../../components/collider-set-2d.js";
import { PhysicsBody2D } from "../../../../components/physics-body-2d.js";
import {
    DefaultFriction2D,
    MaxPolygonVertices2D,
    PhysicsLayerCount2D,
    PolygonRadius2D,
} from "../../../../physics/2d/physics-constants-2d.js";
import { ValidatePhysicsBodyColliderSet2D } from "../../../../physics/2d/physics-entity-rules-2d.js";
import { AreDataValuesEqual } from "../component-value-utils.js";
import {
    CreateCheckbox,
    CreateConditionalGroup,
    CreateField,
    CreateFieldError,
    CreateSelect,
} from "../field-controls.js";

const FIELD_PREFIX = "colliderSet2D.";
const MAX_INSPECTOR_SHAPES = 32;
const MIN_POLYGON_VERTICES = 3;
const VECTOR_FIELDS = [
    "center1",
    "center2",
    "halfExtents",
    "point1",
    "point2",
];

function CopyShapes(colliderSet) {
    return colliderSet.shapes.map((shape) => {
        const copy = { ...shape, offset: [...shape.offset] };
        for (const fieldName of VECTOR_FIELDS) {
            if (shape[fieldName]) {
                copy[fieldName] = [...shape[fieldName]];
            }
        }
        if (shape.vertices) {
            copy.vertices = shape.vertices.map((vertex) => [...vertex]);
        }
        return copy;
    });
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

function CreateVertexAction(container, label, action, shapePrefix, disabled) {
    const fieldId = `${shapePrefix}vertices.${action}`;
    const button = document.createElement("button");
    button.type = "button";
    button.value = action;
    button.textContent = label;
    button.disabled = disabled;
    button.dataset.inspectorField = fieldId;
    button.addEventListener("click", () => {
        button.dispatchEvent(new Event("change", { bubbles: true }));
    });
    container.append(button, CreateFieldError(fieldId));
}

function Render(container, { component, getPhysicsLayers }) {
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
        const physicsLayers = getPhysicsLayers();
        CreateSelect(
            container,
            `Shape ${index + 1} type`,
            shapeField,
            shape.shape,
            [
                ["circle", "Circle"],
                ["capsule", "Capsule"],
                ["box", "Box"],
                ["polygon", "Polygon"],
                ["segment", "Segment"],
            ],
        );
        CreateSelect(
            container,
            `Shape ${index + 1} layer`,
            `${shapePrefix}layer`,
            String(shape.layer),
            physicsLayers.map((layer) => [String(layer.slot), layer.name]),
        );

        const maskDetails = document.createElement("details");
        maskDetails.className = "inspector-layer-mask";
        const maskSummary = document.createElement("summary");
        maskSummary.textContent = `Shape ${index + 1} collision mask`;
        const maskOptions = document.createElement("div");
        maskOptions.className = "inspector-layer-mask-options";
        for (const layer of physicsLayers) {
            CreateCheckbox(
                maskOptions,
                layer.name,
                `${shapePrefix}collisionMask.${layer.slot}`,
                (shape.collisionMask & (1 << layer.slot)) !== 0,
            );
        }
        maskDetails.append(maskSummary, maskOptions);
        container.append(maskDetails);

        CreateVector2Fields(
            container,
            `Shape ${index + 1} offset`,
            shape.offset,
            `${shapePrefix}offset`,
        );
        CreateField(
            container,
            `Shape ${index + 1} local rotation (radians)`,
            `${shapePrefix}rotation`,
            shape.rotation,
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
        CreateSelect(
            container,
            `Shape ${index + 1} trigger`,
            `${shapePrefix}isTrigger`,
            shape.isTrigger ? "enabled" : "disabled",
            [
                ["disabled", "Disabled"],
                ["enabled", "Enabled"],
            ],
        );

        const circleFields = CreateConditionalGroup(container, shapeField, "circle");
        CreateField(
            circleFields,
            "Radius",
            `${shapePrefix}radius`,
            shape.shape === "circle" ? shape.radius : 0.5,
        );

        const capsuleFields = CreateConditionalGroup(
            container,
            shapeField,
            "capsule",
        );
        CreateVector2Fields(
            capsuleFields,
            "Center 1",
            shape.shape === "capsule" ? shape.center1 : [-0.5, 0],
            `${shapePrefix}center1`,
        );
        CreateVector2Fields(
            capsuleFields,
            "Center 2",
            shape.shape === "capsule" ? shape.center2 : [0.5, 0],
            `${shapePrefix}center2`,
        );
        CreateField(
            capsuleFields,
            "Radius",
            `${shapePrefix}radius`,
            shape.shape === "capsule" ? shape.radius : 0.25,
        );

        const boxFields = CreateConditionalGroup(container, shapeField, "box");
        CreateVector2Fields(
            boxFields,
            "Half extents",
            shape.shape === "box" ? shape.halfExtents : [0.5, 0.5],
            `${shapePrefix}halfExtents`,
        );
        CreateField(
            boxFields,
            "Radius",
            `${shapePrefix}radius`,
            shape.shape === "box" ? shape.radius : PolygonRadius2D,
        );

        const polygonFields = CreateConditionalGroup(
            container,
            shapeField,
            "polygon",
        );
        const vertices = shape.shape === "polygon"
            ? shape.vertices
            : [[0, 0], [1, 0], [0, 1]];
        vertices.forEach((vertex, vertexIndex) => {
            CreateVector2Fields(
                polygonFields,
                `Vertex ${vertexIndex + 1}`,
                vertex,
                `${shapePrefix}vertices.${vertexIndex}`,
            );
        });
        CreateField(
            polygonFields,
            "Radius",
            `${shapePrefix}radius`,
            shape.shape === "polygon" ? shape.radius : PolygonRadius2D,
        );
        CreateVertexAction(
            polygonFields,
            "Add Vertex",
            "add",
            shapePrefix,
            vertices.length >= MaxPolygonVertices2D,
        );
        CreateVertexAction(
            polygonFields,
            "Remove Vertex",
            "remove",
            shapePrefix,
            vertices.length <= MIN_POLYGON_VERTICES,
        );

        const segmentFields = CreateConditionalGroup(
            container,
            shapeField,
            "segment",
        );
        CreateVector2Fields(
            segmentFields,
            "Point 1",
            shape.shape === "segment" ? shape.point1 : [-0.5, 0],
            `${shapePrefix}point1`,
        );
        CreateVector2Fields(
            segmentFields,
            "Point 2",
            shape.shape === "segment" ? shape.point2 : [0.5, 0],
            `${shapePrefix}point2`,
        );
    }
}

function ResizeShapes(shapes, input, readNumber) {
    const count = readNumber(input);
    if (!Number.isInteger(count) || count < 1 || count > MAX_INSPECTOR_SHAPES) {
        throw new RangeError(
            `Collider shape count must be from 1 to ${MAX_INSPECTOR_SHAPES}.`,
        );
    }
    while (shapes.length < count) {
        shapes.push({
            shape: "circle",
            radius: 0.5,
            friction: DefaultFriction2D,
        });
    }
    shapes.length = count;
}

function ReadAxis(property, fieldName) {
    const axis = Number(property.slice(fieldName.length + 1));
    if (!Number.isInteger(axis) || axis < 0 || axis > 1) {
        throw new Error(`Unknown Collider Set 2D ${fieldName} field.`);
    }
    return axis;
}

function CreateShapeDefaults(shapeType) {
    if (shapeType === "circle") {
        return { radius: 0.5 };
    }
    if (shapeType === "capsule") {
        return {
            center1: [-0.5, 0],
            center2: [0.5, 0],
            radius: 0.25,
        };
    }
    if (shapeType === "box") {
        return {
            halfExtents: [0.5, 0.5],
            radius: PolygonRadius2D,
        };
    }
    if (shapeType === "polygon") {
        return {
            vertices: [[0, 0], [1, 0], [0, 1]],
            radius: PolygonRadius2D,
        };
    }
    if (shapeType === "segment") {
        return {
            point1: [-0.5, 0],
            point2: [0.5, 0],
        };
    }
    throw new Error("Unknown Collider Set 2D shape.");
}

function SetShapeType(shape, shapeType) {
    if (shape.shape === shapeType) {
        return;
    }
    const defaults = CreateShapeDefaults(shapeType);
    for (const fieldName of ["radius", ...VECTOR_FIELDS, "vertices"]) {
        delete shape[fieldName];
    }
    shape.shape = shapeType;
    Object.assign(shape, defaults);
}

function EditPolygonVertices(shape, action) {
    if (shape.shape !== "polygon") {
        throw new Error("Collider shape is not a polygon.");
    }
    if (action === "add") {
        if (shape.vertices.length >= MaxPolygonVertices2D) {
            throw new RangeError(
                `Polygon vertices cannot exceed ${MaxPolygonVertices2D}.`,
            );
        }
        const first = shape.vertices[0];
        const last = shape.vertices[shape.vertices.length - 1];
        shape.vertices.push([
            (last[0] + first[0]) / 2,
            (last[1] + first[1]) / 2,
        ]);
        return;
    }
    if (shape.vertices.length <= MIN_POLYGON_VERTICES) {
        throw new RangeError(
            `Polygon vertices cannot be fewer than ${MIN_POLYGON_VERTICES}.`,
        );
    }
    shape.vertices.pop();
}

function ApplyShapeVectorEdit(shape, property, input, readNumber) {
    for (const fieldName of ["offset", ...VECTOR_FIELDS]) {
        if (!property.startsWith(`${fieldName}.`)) {
            continue;
        }
        const axis = ReadAxis(property, fieldName);
        shape[fieldName][axis] = readNumber(input);
        return true;
    }

    const vertexMatch = property.match(/^vertices\.(\d+)\.(\d+)$/);
    if (!vertexMatch) {
        return false;
    }
    const vertex = shape.vertices[Number(vertexMatch[1])];
    const axis = Number(vertexMatch[2]);
    if (!vertex || !Number.isInteger(axis) || axis < 0 || axis > 1) {
        throw new Error("Unknown Collider Set 2D vertex field.");
    }
    vertex[axis] = readNumber(input);
    return true;
}

function ApplyShapeNumericEdit(shape, property, input, readNumber) {
    if (property === "radius") {
        shape.radius = readNumber(input);
        return true;
    }
    if (ApplyShapeVectorEdit(shape, property, input, readNumber)) {
        return true;
    }
    if (property === "rotation") {
        shape.rotation = readNumber(input);
        return true;
    }
    if (property === "friction") {
        shape.friction = readNumber(input);
        return true;
    }
    if (property === "restitution") {
        shape.restitution = readNumber(input);
        return true;
    }
    return false;
}

function ApplyShapeTriggerEdit(shape, property, input) {
    if (property !== "isTrigger") {
        return false;
    }
    if (input.value !== "enabled" && input.value !== "disabled") {
        throw new Error("Unknown Collider Set 2D trigger value.");
    }
    shape.isTrigger = input.value === "enabled";
    return true;
}

function ApplyShapeLayerEdit(shape, property, input) {
    if (property !== "layer") {
        return false;
    }
    const layer = Number(input.value);
    if (
        !Number.isInteger(layer) ||
        layer < 0 ||
        layer >= PhysicsLayerCount2D
    ) {
        throw new RangeError("Collider layer must be from 0 to 31.");
    }
    shape.layer = layer;
    return true;
}

function ApplyShapeCollisionMaskEdit(shape, property, input) {
    if (!property.startsWith("collisionMask.")) {
        return false;
    }
    const layer = Number(property.slice("collisionMask.".length));
    if (
        !Number.isInteger(layer) ||
        layer < 0 ||
        layer >= PhysicsLayerCount2D
    ) {
        throw new RangeError(
            "Collider collision mask layer must be from 0 to 31.",
        );
    }
    shape.collisionMask = input.checked
        ? (shape.collisionMask | (1 << layer)) >>> 0
        : (shape.collisionMask & ~(1 << layer)) >>> 0;
    return true;
}

function ApplyShapeEdit(shapes, property, input, readNumber) {
    const match = property.match(/^shapes\.(\d+)\.(.+)$/);
    if (!match) {
        throw new Error("Unknown Collider Set 2D field.");
    }
    const shape = shapes[Number(match[1])];
    if (!shape) {
        throw new Error("Collider shape no longer exists.");
    }

    const shapeProperty = match[2];
    if (shapeProperty === "shape") {
        SetShapeType(shape, input.value);
        return;
    }
    if (shapeProperty === "vertices.add" || shapeProperty === "vertices.remove") {
        EditPolygonVertices(shape, shapeProperty.slice("vertices.".length));
        return;
    }
    if (ApplyShapeNumericEdit(shape, shapeProperty, input, readNumber)) {
        return;
    }
    if (ApplyShapeTriggerEdit(shape, shapeProperty, input)) {
        return;
    }
    if (ApplyShapeLayerEdit(shape, shapeProperty, input)) {
        return;
    }
    if (ApplyShapeCollisionMaskEdit(shape, shapeProperty, input)) {
        return;
    }
    throw new Error("Unknown Collider Set 2D field.");
}

function ValidatePhysicsBody(entityManager, entityId, shapes) {
    const physicsBody = entityManager?.GetComponent?.(entityId, PhysicsBody2D);
    if (physicsBody) {
        ValidatePhysicsBodyColliderSet2D(physicsBody.bodyType, shapes);
    }
}

async function PrepareApply({
    component,
    entityManager,
    entityId,
    input,
    fieldId,
    readNumber,
}) {
    const shapes = CopyShapes(component);
    const property = fieldId.slice(FIELD_PREFIX.length);
    if (property === "count") {
        ResizeShapes(shapes, input, readNumber);
    } else {
        ApplyShapeEdit(shapes, property, input, readNumber);
    }
    ValidatePhysicsBody(entityManager, entityId, shapes);
    return { Commit: () => component.SetShapes(shapes) };
}

function Restore({ component, entityManager, entityId, value }) {
    ValidatePhysicsBody(entityManager, entityId, value);
    component.SetShapes(value);
}

function Sync({ component }) {
    const values = { [`${FIELD_PREFIX}count`]: component.shapes.length };
    for (const [index, shape] of component.shapes.entries()) {
        const shapePrefix = `${FIELD_PREFIX}shapes.${index}.`;
        values[`${shapePrefix}shape`] = shape.shape;
        values[`${shapePrefix}offset.0`] = shape.offset[0];
        values[`${shapePrefix}offset.1`] = shape.offset[1];
        values[`${shapePrefix}rotation`] = shape.rotation;
        values[`${shapePrefix}friction`] = shape.friction;
        values[`${shapePrefix}restitution`] = shape.restitution;
        values[`${shapePrefix}isTrigger`] = shape.isTrigger
            ? "enabled"
            : "disabled";
        values[`${shapePrefix}layer`] = String(shape.layer);
        for (let layer = 0; layer < PhysicsLayerCount2D; layer += 1) {
            values[`${shapePrefix}collisionMask.${layer}`] =
                (shape.collisionMask & (1 << layer)) !== 0;
        }

        if (shape.shape === "circle") {
            values[`${shapePrefix}radius`] = shape.radius;
        } else if (shape.shape === "capsule") {
            for (const fieldName of ["center1", "center2"]) {
                values[`${shapePrefix}${fieldName}.0`] = shape[fieldName][0];
                values[`${shapePrefix}${fieldName}.1`] = shape[fieldName][1];
            }
            values[`${shapePrefix}radius`] = shape.radius;
        } else if (shape.shape === "box") {
            values[`${shapePrefix}halfExtents.0`] = shape.halfExtents[0];
            values[`${shapePrefix}halfExtents.1`] = shape.halfExtents[1];
            values[`${shapePrefix}radius`] = shape.radius;
        } else if (shape.shape === "polygon") {
            shape.vertices.forEach((vertex, vertexIndex) => {
                values[`${shapePrefix}vertices.${vertexIndex}.0`] = vertex[0];
                values[`${shapePrefix}vertices.${vertexIndex}.1`] = vertex[1];
            });
            values[`${shapePrefix}radius`] = shape.radius;
        } else {
            values[`${shapePrefix}point1.0`] = shape.point1[0];
            values[`${shapePrefix}point1.1`] = shape.point1[1];
            values[`${shapePrefix}point2.0`] = shape.point2[0];
            values[`${shapePrefix}point2.1`] = shape.point2[1];
        }
    }
    return values;
}

export const ColliderSet2DInspector = {
    title: "Collider Set 2D",
    fieldPrefix: FIELD_PREFIX,
    refreshOnChange: [
        `${FIELD_PREFIX}count`,
        ...Array.from({ length: MAX_INSPECTOR_SHAPES }, (_, index) => [
            `${FIELD_PREFIX}shapes.${index}.shape`,
            `${FIELD_PREFIX}shapes.${index}.vertices.add`,
            `${FIELD_PREFIX}shapes.${index}.vertices.remove`,
        ]).flat(),
    ],
    render: Render,
    prepareApply: PrepareApply,
    capture: ({ component }) => CopyShapes(component),
    restore: Restore,
    sync: Sync,
    equals: AreDataValuesEqual,
    getEditLabel: (fieldId) => `Edit ${fieldId}`,
};

ColliderSet2DInspector.componentType = ColliderSet2D;
