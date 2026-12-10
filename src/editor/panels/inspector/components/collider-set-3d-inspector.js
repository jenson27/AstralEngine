import { ColliderSet3D } from "../../../../components/collider-set-3d.js";
import {
    CreateConditionalGroup,
    CreateCheckbox,
    CreateField,
    CreateSelect,
    CreateTextAreaField,
    CreateVectorFields,
} from "../field-controls.js";
import { AreDataValuesEqual } from "../component-value-utils.js";
import { GetPhysicsColliderGeometry3D } from "../../../../physics/3d/physics-domain-3d.js";

const FIELD_PREFIX = "colliderSet3D.";
const MAX_INSPECTOR_SHAPES = 32;

function CopyShapes(colliderSet) {
    return colliderSet.shapes.map((shape) => ({
        ...shape,
        offset: shape.offset.ToArray(),
        rotation: shape.rotation.ToArray(),
        ...(shape.shape === "box"
            ? { halfExtents: shape.halfExtents.ToArray() }
            : {}),
        ...(shape.vertices
            && !shape.physicsAssetId
            ? { vertices: shape.vertices.map((vertex) => vertex.ToArray()) }
            : {}),
        ...(shape.indices && !shape.physicsAssetId
            ? { indices: [...shape.indices] }
            : {}),
    }));
}

function RenderGeometryFields(container, shape, shapePrefix, shapeType, assetAccess) {
    const geometryPrefix = `${shapePrefix}${shapeType}.`;
    const assetField = `${geometryPrefix}physicsAssetId`;
    const assetOptions = assetAccess.GetOptions("physics-collider");
    if (
        shape.physicsAssetId &&
        !assetOptions.some(([assetId]) => assetId === shape.physicsAssetId)
    ) {
        assetOptions.push([shape.physicsAssetId, `${shape.physicsAssetId} (missing)`]);
    }
    CreateSelect(
        container,
        "Geometry source",
        assetField,
        shape.physicsAssetId ?? "",
        [["", "Inline geometry"], ...assetOptions],
    );
    const inlineFields = CreateConditionalGroup(container, assetField, "");
    const geometryIndex = CreateField(
        container,
        "Cooked shape index",
        `${geometryPrefix}geometryIndex`,
        shape.geometryIndex ?? 0,
    );
    geometryIndex.min = "0";
    geometryIndex.step = "1";
    geometryIndex.disabled = !shape.physicsAssetId;
    return inlineFields;
}

function Render(container, { component, getPhysicsLayers, assetAccess }) {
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
        CreateSelect(
            container,
            `Shape ${index + 1} layer`,
            `${shapePrefix}layer`,
            String(shape.layer),
            physicsLayers.map((layer) => [
                String(layer.slot),
                layer.name,
            ]),
        );
        const maskDetails = document.createElement("details");
        maskDetails.className = "inspector-layer-mask";
        const maskSummary = document.createElement("summary");
        maskSummary.textContent = `Shape ${index + 1} collision mask`;
        const maskOptions = document.createElement("div");
        maskOptions.className = "inspector-layer-mask-options";
        const collisionMask = shape.collisionMask ?? 0xffffffff;
        for (const layer of physicsLayers) {
            CreateCheckbox(
                maskOptions,
                layer.name,
                `${shapePrefix}collisionMask.${layer.slot}`,
                (collisionMask & (1 << layer.slot)) !== 0,
            );
        }
        maskDetails.append(maskSummary, maskOptions);
        container.append(maskDetails);

        CreateVectorFields(
            container,
            `Shape ${index + 1} offset`,
            shape.offset.ToArray(),
            `${shapePrefix}offset`,
        );
        CreateVectorFields(
            container,
            `Shape ${index + 1} local rotation`,
            shape.rotation.ToArray(),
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
            shape.shape === "box" ? shape.halfExtents.ToArray() : [0.5, 0.5, 0.5],
            `${shapePrefix}halfExtents`,
        );
        const convexFields = CreateConditionalGroup(
            container,
            shapeField,
            "convex",
        );
        const inlineConvexFields = RenderGeometryFields(
            convexFields,
            shape,
            shapePrefix,
            "convex",
            assetAccess,
        );
        CreateTextAreaField(
            inlineConvexFields,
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
        const inlineMeshFields = RenderGeometryFields(
            meshFields,
            shape,
            shapePrefix,
            "staticMesh",
            assetAccess,
        );
        CreateTextAreaField(
            inlineMeshFields,
            "Vertices (JSON)",
            `${shapePrefix}vertices`,
            JSON.stringify(shape.vertices ?? [
                [0, 0, 0],
                [1, 0, 0],
                [0, 1, 0],
            ]),
        );
        CreateTextAreaField(
            inlineMeshFields,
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
            layer: 0,
            collisionMask: 0xffffffff,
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
    if (shape.shape !== input.value) {
        delete shape.physicsAssetId;
        delete shape.geometryIndex;
        delete shape.physicsAssetHandle;
    }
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
        if (!shape.physicsAssetId && (!Array.isArray(shape.vertices) || shape.vertices.length < 4)) {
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

function ApplyShapeVectorEdit(shape, property, input, readNumber) {
    if (property.startsWith("offset.")) {
        const axis = ReadAxis(property, "offset", "offset");
        shape.offset[axis] = readNumber(input);
        return true;
    }
    if (property.startsWith("rotation.")) {
        const axis = ReadAxis(property, "rotation", "rotation");
        shape.rotation[axis] = readNumber(input);
        return true;
    }
    if (property.startsWith("halfExtents.")) {
        const axis = ReadAxis(property, "halfExtents", "size");
        shape.halfExtents[axis] = readNumber(input);
        return true;
    }
    return false;
}

function ApplyShapeSurfaceEdit(shape, property, input, readNumber) {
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

function ApplyShapeCollisionEdit(shape, property, input) {
    if (property === "layer") {
        const layer = Number(input.value);
        if (!Number.isInteger(layer) || layer < 0 || layer > 31) {
            throw new RangeError("Collider layer must be from 0 to 31.");
        }
        shape.layer = layer;
        return true;
    }
    if (property.startsWith("collisionMask.")) {
        const layer = Number(property.slice("collisionMask.".length));
        if (!Number.isInteger(layer) || layer < 0 || layer > 31) {
            throw new RangeError(
                "Collider collision mask layer must be from 0 to 31.",
            );
        }
        const mask = shape.collisionMask ?? 0xffffffff;
        shape.collisionMask = input.checked
            ? (mask | (1 << layer)) >>> 0
            : (mask & ~(1 << layer)) >>> 0;
        return true;
    }
    if (property === "collisionMode") {
        shape.isTrigger = input.value === "trigger";
        return true;
    }
    return false;
}

function ApplyShapeGeometryEdit(shape, property, input) {
    if (property === "vertices") {
        shape.vertices = ReadJsonArray(input.value, "Collider vertices");
        return true;
    }
    if (property === "indices") {
        shape.indices = ReadJsonArray(input.value, "Collider indices");
        return true;
    }
    return false;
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
        return;
    }
    if (shapeProperty === "radius") {
        shape.radius = readNumber(input);
        return;
    }
    if (ApplyShapeVectorEdit(shape, shapeProperty, input, readNumber)) {
        return;
    }
    if (ApplyShapeSurfaceEdit(shape, shapeProperty, input, readNumber)) {
        return;
    }
    if (ApplyShapeCollisionEdit(shape, shapeProperty, input)) {
        return;
    }
    if (ApplyShapeGeometryEdit(shape, shapeProperty, input)) {
        return;
    }
    throw new Error("Unknown Collider Set field.");
}

function GetCookedAssetReference(shapes, fieldId) {
    const match = fieldId
        .slice(FIELD_PREFIX.length)
        .match(/^shapes\.(\d+)\.(convex|staticMesh)\.(physicsAssetId|geometryIndex)$/);
    if (!match) {
        return null;
    }
    const shape = shapes[Number(match[1])];
    if (!shape || shape.shape !== match[2]) {
        return null;
    }
    return {
        shape,
        field: match[3],
    };
}

async function PrepareApply({ component, input, fieldId, readNumber, assetAccess }) {
    const shapes = CopyShapes(component);
    const property = fieldId.slice(FIELD_PREFIX.length);
    const cookedReference = GetCookedAssetReference(shapes, fieldId);
    if (cookedReference) {
        const shape = cookedReference.shape;
        if (cookedReference.field === "physicsAssetId" && input.value === "") {
            if (shape.physicsAssetId && shape.physicsAssetHandle) {
                const geometry = GetPhysicsColliderGeometry3D(
                    shape.physicsAssetHandle.Current,
                    shape.shape,
                    shape.geometryIndex,
                );
                shape.vertices = geometry.vertices.map((vertex) => vertex.ToArray());
                if (shape.shape === "staticMesh") {
                    shape.indices = [...geometry.indices];
                }
            }
            delete shape.physicsAssetId;
            delete shape.geometryIndex;
            delete shape.physicsAssetHandle;
        } else {
            const assetId = cookedReference.field === "physicsAssetId"
                ? input.value
                : shape.physicsAssetId;
            const geometryIndex = cookedReference.field === "geometryIndex"
                ? readNumber(input)
                : assetId !== shape.physicsAssetId
                    ? 0
                    : shape.geometryIndex ?? 0;
            if (!Number.isSafeInteger(geometryIndex) || geometryIndex < 0) {
                throw new RangeError("Cooked shape index must be a non-negative integer.");
            }
            assetAccess.RequireType(assetId, "physics-collider");
            const handle = await assetAccess.AcquireHandle(assetId);
            const geometry = GetPhysicsColliderGeometry3D(
                handle.Current,
                shape.shape,
                geometryIndex,
            );
            shape.physicsAssetId = assetId;
            shape.geometryIndex = geometryIndex;
            shape.physicsAssetHandle = handle;
            delete shape.vertices;
            delete shape.indices;
        }
    } else if (property === "count") {
        ResizeShapes(shapes, input, readNumber);
    } else {
        ApplyShapeEdit(shapes, property, input, readNumber);
    }

    return { Commit: () => component.SetShapes(shapes) };
}

function Sync({ component }) {
    const values = { [`${FIELD_PREFIX}count`]: component.shapes.length };
    for (const [index, shape] of component.shapes.entries()) {
        const shapePrefix = `${FIELD_PREFIX}shapes.${index}.`;
        values[`${shapePrefix}shape`] = shape.shape;
        shape.offset.ToArray().forEach((value, axis) => {
            values[`${shapePrefix}offset.${axis}`] = value;
        });
        shape.rotation.ToArray().forEach((value, axis) => {
            values[`${shapePrefix}rotation.${axis}`] = value;
        });
        values[`${shapePrefix}friction`] = shape.friction;
        values[`${shapePrefix}restitution`] = shape.restitution;
        values[`${shapePrefix}collisionMode`] = shape.isTrigger
            ? "trigger"
            : "solid";
        values[`${shapePrefix}layer`] = shape.layer;
        for (let layer = 0; layer < 32; layer += 1) {
            values[`${shapePrefix}collisionMask.${layer}`] =
                (shape.collisionMask & (1 << layer)) !== 0;
        }
        if (shape.shape === "sphere") {
            values[`${shapePrefix}radius`] = shape.radius;
        } else if (shape.shape === "box") {
            shape.halfExtents.ToArray().forEach((value, axis) => {
                values[`${shapePrefix}halfExtents.${axis}`] = value;
            });
        } else {
            const geometryPrefix = `${shapePrefix}${shape.shape}.`;
            values[`${geometryPrefix}physicsAssetId`] = shape.physicsAssetId ?? "";
            if (shape.physicsAssetId) {
                values[`${geometryPrefix}geometryIndex`] = shape.geometryIndex;
            } else {
                values[`${shapePrefix}vertices`] = JSON.stringify(shape.vertices);
                if (shape.shape === "staticMesh") {
                    values[`${shapePrefix}indices`] = JSON.stringify(shape.indices);
                }
            }
        }
    }
    return values;
}

export const ColliderSet3DInspector = {
    title: "Collider Set 3D",
    fieldPrefix: FIELD_PREFIX,
    refreshOnChange: [
        `${FIELD_PREFIX}count`,
        ...Array.from({ length: MAX_INSPECTOR_SHAPES }, (_, index) => [
            `${FIELD_PREFIX}shapes.${index}.shape`,
            `${FIELD_PREFIX}shapes.${index}.convex.physicsAssetId`,
            `${FIELD_PREFIX}shapes.${index}.staticMesh.physicsAssetId`,
        ]).flat(),
    ],
    render: Render,
    prepareApply: PrepareApply,
    capture: ({ component }) => CopyShapes(component),
    restore: ({ component, value }) => component.SetShapes(value),
    sync: Sync,
    equals: AreDataValuesEqual,
    getEditLabel: (fieldId) => `Edit ${fieldId}`,
};

ColliderSet3DInspector.componentType = ColliderSet3D;
