import { Material } from "./material.js";
import { Bounds3 } from "../math/bounds3.js";
import { Matrix4 } from "../math/matrix4.js";
import { Mesh } from "./mesh.js";
import { ModelPose } from "./animation/model-pose.js";
import { AnimationClip } from "./animation/animation-clip.js";

function ValidateTransform(transform) {
    if (!(transform instanceof Matrix4)) {
        throw new TypeError("Model primitive transform must be a Matrix4.");
    }

    if (!transform.elements.every(Number.isFinite)) {
        throw new RangeError("Model primitive transform must be finite.");
    }

    return transform.Clone();
}

function HasValidMatrixNode(matrix, translation, rotation, scale) {
    return matrix instanceof Matrix4 &&
        matrix.elements.every(Number.isFinite) &&
        translation === null &&
        rotation === null &&
        scale === null;
}

function FreezeNode(node, index) {
    if (!node || !Number.isSafeInteger(node.parentIndex) || node.parentIndex < -1 || node.parentIndex >= index) {
        throw new RangeError("Model node parent index must be -1 or precede the node.");
    }
    const { name = null, parentIndex, translation, rotation, scale, matrix } = node;
    if (matrix !== null) {
        if (!HasValidMatrixNode(matrix, translation, rotation, scale)) {
            throw new TypeError("Matrix nodes must have a finite matrix and no TRS values.");
        }
        return Object.freeze({ name, parentIndex, translation, rotation, scale, matrix: Object.freeze(matrix.Clone()) });
    }
    for (const [values, length] of [[translation, 3], [rotation, 4], [scale, 3]]) {
        if (!Array.isArray(values) || values.length !== length || !values.every(Number.isFinite)) {
            throw new TypeError("Model node TRS values must be finite arrays of the correct length.");
        }
    }
    if (Math.hypot(...rotation) === 0) {
        throw new RangeError("Model node rotation cannot be zero.");
    }
    return Object.freeze({
        name, parentIndex,
        translation: Object.freeze([...translation]),
        rotation: Object.freeze([...rotation]),
        scale: Object.freeze([...scale]),
        matrix: null,
    });
}

function HasValidJointNodeIndices(jointNodeIndices, nodeCount) {
    for (const nodeIndex of jointNodeIndices) {
        if (!Number.isSafeInteger(nodeIndex) || nodeIndex < 0 || nodeIndex >= nodeCount) {
            return false;
        }
    }
    return true;
}

function FreezeSkin(skin, skinIndex, nodeCount) {
    if (!skin || typeof skin !== "object" || Array.isArray(skin)) {
        throw new TypeError(`Model skin ${skinIndex} must be an object.`);
    }
    const { name = null, jointNodeIndices, inverseBindMatrices } = skin;
    if (name !== null && typeof name !== "string") {
        throw new TypeError(`Model skin ${skinIndex} name must be a string or null.`);
    }
    if (!Array.isArray(jointNodeIndices) || jointNodeIndices.length === 0) {
        throw new TypeError(`Model skin ${skinIndex} must contain joint node indices.`);
    }
    if (!HasValidJointNodeIndices(jointNodeIndices, nodeCount)) {
        throw new RangeError(`Model skin ${skinIndex} joint node index must be in range.`);
    }
    if (
        !(inverseBindMatrices instanceof Float32Array) ||
        inverseBindMatrices.length !== jointNodeIndices.length * 16 ||
        !inverseBindMatrices.every(Number.isFinite)
    ) {
        throw new TypeError(`Model skin ${skinIndex} inverse bind matrices must contain one finite MAT4 for each joint.`);
    }
    return Object.freeze({
        name,
        jointNodeIndices: Object.freeze([...jointNodeIndices]),
        inverseBindMatrices: inverseBindMatrices.slice(),
    });
}

function ValidatePrimitiveMeshAndMaterial(primitive) {
    if (
        !primitive ||
        !(primitive.mesh instanceof Mesh) ||
        !(primitive.material instanceof Material)
    ) {
        throw new TypeError(
            "Model primitives require a Mesh and a Material.",
        );
    }
}

function NormalizePrimitive(primitive, index, nodes, skins) {
    ValidatePrimitiveMeshAndMaterial(primitive);

    const nodeIndex = nodes === null ? index : primitive.nodeIndex;
    if (!Number.isSafeInteger(nodeIndex) || nodeIndex < 0 || (nodes !== null && nodeIndex >= nodes.length)) {
        throw new RangeError("Model primitive node index must be in range.");
    }
    const skinIndex = primitive.skinIndex ?? null;
    if (skinIndex !== null && (!Number.isSafeInteger(skinIndex) || skinIndex < 0 || skinIndex >= skins.length)) {
        throw new RangeError(`Model primitive ${index} skin index must be in range.`);
    }
    if (primitive.mesh.IsSkinned !== (skinIndex !== null)) {
        throw new TypeError(`Model primitive ${index} skin index must match its mesh skin attributes.`);
    }

    return Object.freeze({
        mesh: primitive.mesh,
        material: primitive.material,
        transform: ValidateTransform(primitive.transform),
        nodeIndex,
        skinIndex,
    });
}

function NormalizePrimitives(primitives, nodes, skins) {
    if (!Array.isArray(primitives) || primitives.length === 0) {
        throw new TypeError("Model asset requires at least one primitive.");
    }
    if (nodes !== null && !Array.isArray(nodes)) {
        throw new TypeError("Model nodes must be an array.");
    }
    if (!Array.isArray(skins)) {
        throw new TypeError("Model skins must be an array.");
    }

    return primitives.map((primitive, index) =>
        NormalizePrimitive(primitive, index, nodes, skins),
    );
}

function ValidateImages(images) {
    if (!Array.isArray(images)) {
        throw new TypeError("Model images must be an array.");
    }

    for (const image of images) {
        if (
            !image?.bitmap ||
            !Number.isSafeInteger(image.width) ||
            image.width <= 0 ||
            !Number.isSafeInteger(image.height) ||
            image.height <= 0
        ) {
            throw new TypeError("Model asset contains an invalid image.");
        }
    }
}

function CalculateLocalBounds(primitives) {
    let localBounds = Bounds3.Transform(
        primitives[0].mesh.LocalBounds,
        primitives[0].transform,
    );
    for (let index = 1; index < primitives.length; index += 1) {
        const primitive = primitives[index];
        localBounds = Bounds3.Union(
            localBounds,
            Bounds3.Transform(primitive.mesh.LocalBounds, primitive.transform),
        );
    }
    Object.freeze(localBounds.minimum);
    Object.freeze(localBounds.maximum);

    return Object.freeze(localBounds);
}

function CreateNodes(nodes, primitives) {
    const sourceNodes = nodes ?? primitives.map((primitive) => ({
        name: null, parentIndex: -1, translation: null, rotation: null, scale: null,
        matrix: primitive.transform,
    }));

    return Object.freeze(sourceNodes.map(FreezeNode));
}

function AddClips(clips, clipsByName) {
    if (!Array.isArray(clips)) {
        throw new TypeError("Model clips must be an array.");
    }
    for (const clip of clips) {
        if (!(clip instanceof AnimationClip) || clipsByName.has(clip.Name)) {
            throw new TypeError("Model clips must be AnimationClip objects with unique names.");
        }
        clipsByName.set(clip.Name, clip);
    }
}

export class ModelAsset {
    constructor(primitives, images = [], { nodes = null, rootTransform = null, clips = [], skins = [] } = {}) {
        const normalizedPrimitives = NormalizePrimitives(primitives, nodes, skins);
        ValidateImages(images);
        const localBounds = CalculateLocalBounds(normalizedPrimitives);

        this._nodes = CreateNodes(nodes, normalizedPrimitives);
        this._rootTransform = nodes === null || rootTransform === null
            ? Matrix4.Identity()
            : ValidateTransform(rootTransform);
        this._skins = Object.freeze(skins.map((skin, index) => FreezeSkin(skin, index, this._nodes.length)));
        this._primitives = Object.freeze(normalizedPrimitives);
        this._images = Object.freeze([...new Set(images)]);
        this._localBounds = localBounds;
        this._restPose = this.CreatePose();
        this._clipsByName = new Map();
        AddClips(clips, this._clipsByName);
        this._clipNames = Object.freeze([...this._clipsByName.keys()]);
    }

    get Nodes() {
        return this._nodes;
    }

    get RootTransform() {
        return this._rootTransform;
    }

    get RestPose() {
        return this._restPose;
    }

    CreatePose() {
        return new ModelPose(this._nodes, this._rootTransform, this._skins);
    }

    get ClipNames() {
        return this._clipNames;
    }

    GetClip(name) {
        return this._clipsByName.get(name) ?? null;
    }

    get LocalBounds() {
        return this._localBounds;
    }

    get Primitives() {
        return this._primitives;
    }

    get Images() {
        return this._images;
    }

    get Skins() {
        return this._skins;
    }

    get MemoryUsageBytes() {
        const meshes = new Set(this._primitives.map(({ mesh }) => mesh));
        let bytes = 0;

        for (const mesh of meshes) {
            bytes += mesh.MemoryUsageBytes;
        }

        for (const image of this._images) {
            bytes += image.width * image.height * 4;
        }
        for (const clip of this._clipsByName.values()) {
            bytes += clip.MemoryUsageBytes;
        }
        for (const skin of this._skins) {
            bytes += skin.inverseBindMatrices.byteLength;
        }

        return bytes;
    }

    get MemoryUsageEstimated() {
        return this._images.length > 0;
    }
}
