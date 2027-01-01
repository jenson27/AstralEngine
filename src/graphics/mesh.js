import { Vector3 } from "../math/vector3.js";

const INTERSECT_RAY_VERTEX_A = new Vector3();
const INTERSECT_RAY_VERTEX_B = new Vector3();
const INTERSECT_RAY_VERTEX_C = new Vector3();

function CreateDefaultNormals(positions, indices) {
    const normals = new Float32Array(positions.length);
    const vertexCount = positions.length / 3;
    const elementCount = indices?.length ?? vertexCount;
    const readIndex = (index) => indices?.[index] ?? index;

    for (let index = 0; index < elementCount; index += 3) {
        const first = readIndex(index) * 3;
        const second = readIndex(index + 1) * 3;
        const third = readIndex(index + 2) * 3;
        const edgeA = new Vector3(
            positions[second] - positions[first],
            positions[second + 1] - positions[first + 1],
            positions[second + 2] - positions[first + 2],
        );
        const edgeB = new Vector3(
            positions[third] - positions[first],
            positions[third + 1] - positions[first + 1],
            positions[third + 2] - positions[first + 2],
        );
        const normal = edgeA.Cross(edgeB);
        for (const vertex of [first, second, third]) {
            normals[vertex] += normal.x;
            normals[vertex + 1] += normal.y;
            normals[vertex + 2] += normal.z;
        }
    }

    const normal = new Vector3();
    for (let index = 0; index < normals.length; index += 3) {
        normal.x = normals[index];
        normal.y = normals[index + 1];
        normal.z = normals[index + 2];
        const length = normal.Length();
        if (length > 0) {
            normal.ScaleInto(1 / length, normal);
            normals[index] = normal.x;
            normals[index + 1] = normal.y;
            normals[index + 2] = normal.z;
        } else {
            normals[index + 1] = 1;
        }
    }
    return normals;
}

function ValidateVertexAttribute(values, expectedLength, name) {
    if (!(values instanceof Float32Array) || values.length !== expectedLength) {
        throw new TypeError(`Mesh ${name} must contain ${expectedLength} float values.`);
    }
    if (!values.every(Number.isFinite)) {
        throw new RangeError(`Mesh ${name} must contain finite values.`);
    }
}

function ValidateVertexStructure(positions, uvs) {
    if (!(positions instanceof Float32Array)) {
        throw new TypeError("Mesh positions must be a Float32Array.");
    }

    if (positions.length === 0 || positions.length % 3 !== 0) {
        throw new RangeError("Mesh positions must contain complete xyz values.");
    }

    if (!(uvs instanceof Float32Array)) {
        throw new TypeError("Mesh UVs must be a Float32Array.");
    }

    const vertexCount = positions.length / 3;

    if (uvs.length !== vertexCount * 2) {
        throw new RangeError(
            "Mesh must have one uv pair for each vertex.",
        );
    }

    return vertexCount;
}

function ValidateFiniteVertexData(positions, uvs) {
    if (!positions.every(Number.isFinite)) {
        throw new RangeError(
            "Mesh positions must contain finite values.",
        );
    }

    if (!uvs.every(Number.isFinite)) {
        throw new RangeError("Mesh UVs must contain finite values.");
    }
}

function ValidateMeshIndices(indices, vertexCount) {
    if (
        indices !== null &&
        !(indices instanceof Uint16Array) &&
        !(indices instanceof Uint32Array)
    ) {
        throw new TypeError("Mesh indices must be a Uint16Array or Uint32Array.");
    }

    const elementCount = indices?.length ?? vertexCount;
    if (elementCount === 0 || elementCount % 3 !== 0) {
        throw new RangeError("Mesh draw data must contain complete triangles.");
    }
    if (indices && !indices.every((index) => index < vertexCount)) {
        throw new RangeError("Mesh index references a missing vertex.");
    }

    return elementCount;
}

function ValidateVertexData(positions, uvs, indices, attributes) {
    const vertexCount = ValidateVertexStructure(positions, uvs);
    ValidateFiniteVertexData(positions, uvs);
    const elementCount = ValidateMeshIndices(indices, vertexCount);

    const normals = attributes.normals ?? CreateDefaultNormals(positions, indices);
    const texCoord1 = attributes.texCoord1 ?? new Float32Array(vertexCount * 2);
    const colors = attributes.colors ?? new Float32Array(vertexCount * 4).fill(1);
    const joints = attributes.joints ?? null;
    const weights = attributes.weights ?? null;
    ValidateVertexAttribute(normals, vertexCount * 3, "normals");
    ValidateVertexAttribute(texCoord1, vertexCount * 2, "TEXCOORD_1");
    ValidateVertexAttribute(colors, vertexCount * 4, "colors");
    if ((joints === null) !== (weights === null)) {
        throw new TypeError("Mesh joints and weights must be provided together.");
    }
    if (joints !== null) {
        if (!(joints instanceof Uint16Array) || joints.length !== vertexCount * 4) {
            throw new TypeError("Mesh joints must contain four Uint16 values for each vertex.");
        }
        ValidateVertexAttribute(weights, vertexCount * 4, "weights");
        if (weights.some((weight) => weight < 0)) {
            throw new RangeError("Mesh weights must be non-negative.");
        }
    }

    return { vertexCount, elementCount, normals, texCoord1, colors, joints, weights };
}

function ValidateSubmeshMaterialSlot(materialSlot, seenSlots) {
    if (
        typeof materialSlot !== "string" ||
        materialSlot.trim() === ""
    ) {
        throw new TypeError(
            "Submesh material slot must be a non-empty string.",
        );
    }

    if (seenSlots.has(materialSlot)) {
        throw new Error(
            "Mesh material slots must be unique: " + materialSlot,
        );
    }
}

function ValidateSubmeshRange(firstElement, submeshElementCount, elementCount) {
    if (
        !Number.isSafeInteger(firstElement) ||
        firstElement < 0 ||
        !Number.isSafeInteger(submeshElementCount) ||
        submeshElementCount <= 0 ||
        submeshElementCount % 3 !== 0 ||
        firstElement + submeshElementCount > elementCount
    ) {
        throw new RangeError("Submesh vertex range is invalid.");
    }
}

function NormalizeSubmesh(submesh, seenSlots, elementCount, indexed) {
    if (!submesh || typeof submesh !== "object") {
        throw new TypeError("Each submesh must be an object.");
    }

    const { materialSlot } = submesh;
    const firstElement = indexed ? submesh.firstIndex : submesh.firstVertex;
    const submeshElementCount = indexed
        ? submesh.indexCount
        : submesh.vertexCount;

    ValidateSubmeshMaterialSlot(materialSlot, seenSlots);
    ValidateSubmeshRange(firstElement, submeshElementCount, elementCount);
    seenSlots.add(materialSlot);

    return Object.freeze(indexed
        ? { materialSlot, firstIndex: firstElement, indexCount: submeshElementCount }
        : { materialSlot, firstVertex: firstElement, vertexCount: submeshElementCount });
}

export class Mesh {
    constructor(positions, uvs, submeshes = null, indices = null, attributes = {}) {
        if (!attributes || typeof attributes !== "object" || Array.isArray(attributes)) {
            throw new TypeError("Mesh vertex attributes must be an object.");
        }
        const { vertexCount, elementCount, normals, texCoord1, colors, joints, weights } = ValidateVertexData(
            positions,
            uvs,
            indices,
            attributes,
        );
        const indexed = indices !== null;

        const sourceSubmeshes = submeshes ?? [
            {
                materialSlot: "default",
                ...(indexed
                    ? { firstIndex: 0, indexCount: elementCount }
                    : { firstVertex: 0, vertexCount: elementCount }),
            },
        ];

        const normalizedSubmeshes = this._CreateNormalizedSubmeshes(
            sourceSubmeshes,
            elementCount,
            indexed,
        );
        this._ValidateSubmeshCoverage(normalizedSubmeshes, elementCount, indexed);

        this._positions = positions.slice();
        this._uvs = uvs.slice();
        this._normals = normals.slice();
        this._texCoord1 = texCoord1.slice();
        this._colors = colors.slice();
        this._joints = joints?.slice() ?? null;
        this._weights = weights?.slice() ?? null;
        this._indices = indices?.slice() ?? null;
        this._submeshes = Object.freeze(normalizedSubmeshes);

        const minimum = new Vector3(Infinity, Infinity, Infinity);
        const maximum = new Vector3(-Infinity, -Infinity, -Infinity);
        for (let index = 0; index < this._positions.length; index += 3) {
            const x = this._positions[index];
            const y = this._positions[index + 1];
            const z = this._positions[index + 2];
            minimum.Set(
                Math.min(minimum.x, x),
                Math.min(minimum.y, y),
                Math.min(minimum.z, z),
            );
            maximum.Set(
                Math.max(maximum.x, x),
                Math.max(maximum.y, y),
                Math.max(maximum.z, z),
            );
        }
        Object.freeze(minimum);
        Object.freeze(maximum);
        this._localBounds = Object.freeze({ minimum, maximum });
    }

    _CreateNormalizedSubmeshes(sourceSubmeshes, elementCount, indexed) {
        if (!Array.isArray(sourceSubmeshes) || sourceSubmeshes.length === 0) {
            throw new TypeError("Mesh must have at least one submesh.");
        }

        const seenSlots = new Set();
        return sourceSubmeshes.map((submesh) =>
            NormalizeSubmesh(submesh, seenSlots, elementCount, indexed)
        );
    }

    _ValidateSubmeshCoverage(submeshes, elementCount, indexed) {
        const startKey = indexed ? "firstIndex" : "firstVertex";
        const countKey = indexed ? "indexCount" : "vertexCount";
        const orderedSubmeshes = [...submeshes].sort(
            (a, b) => a[startKey] - b[startKey],
        );
        let expectedFirstElement = 0;

        for (const submesh of orderedSubmeshes) {
            if (submesh[startKey] !== expectedFirstElement) {
                throw new RangeError(
                    "Submesh ranges must cover the draw data without gaps or overlap.",
                );
            }

            expectedFirstElement += submesh[countKey];
        }

        if (expectedFirstElement !== elementCount) {
            throw new RangeError(
                "Submesh ranges must cover all mesh draw data.",
            );
        }
    }

    get VertexCount() {
        return this._positions.length / 3;
    }

    get LocalBounds() {
        return this._localBounds;
    }

    // Tests the box first, then each triangle from both sides. Allocates nothing.
    IntersectRay(ray) {
        if (ray.IntersectBounds(this._localBounds) === null) {
            return null;
        }

        const elementCount = this._indices?.length ?? this._positions.length / 3;
        let nearestParameter = null;
        for (let index = 0; index < elementCount; index += 3) {
            const first = (this._indices?.[index] ?? index) * 3;
            const second = (this._indices?.[index + 1] ?? index + 1) * 3;
            const third = (this._indices?.[index + 2] ?? index + 2) * 3;

            INTERSECT_RAY_VERTEX_A.Set(
                this._positions[first],
                this._positions[first + 1],
                this._positions[first + 2],
            );
            INTERSECT_RAY_VERTEX_B.Set(
                this._positions[second],
                this._positions[second + 1],
                this._positions[second + 2],
            );
            INTERSECT_RAY_VERTEX_C.Set(
                this._positions[third],
                this._positions[third + 1],
                this._positions[third + 2],
            );

            const parameter = ray.IntersectTriangle(
                INTERSECT_RAY_VERTEX_A,
                INTERSECT_RAY_VERTEX_B,
                INTERSECT_RAY_VERTEX_C,
            );
            if (
                parameter !== null &&
                (nearestParameter === null || parameter < nearestParameter)
            ) {
                nearestParameter = parameter;
            }
        }

        return nearestParameter;
    }

    get MemoryUsageBytes() {
        return this._positions.byteLength + this._uvs.byteLength +
            this._normals.byteLength + this._texCoord1.byteLength +
            this._colors.byteLength +
            (this._joints?.byteLength ?? 0) + (this._weights?.byteLength ?? 0) +
            (this._indices?.byteLength ?? 0);
    }

    get IndexCount() {
        return this._indices?.length ?? 0;
    }

    get Submeshes() {
        return this._submeshes;
    }

    GetPositions() {
        return this._positions.slice();
    }

    GetUVs() {
        return this._uvs.slice();
    }

    GetNormals() {
        return this._normals.slice();
    }

    GetTexCoord1() {
        return this._texCoord1.slice();
    }

    GetColors() {
        return this._colors.slice();
    }

    get IsSkinned() {
        return this._joints !== null;
    }

    GetJoints() {
        return this._joints?.slice() ?? null;
    }

    GetWeights() {
        return this._weights?.slice() ?? null;
    }

    GetIndices() {
        return this._indices?.slice() ?? null;
    }
}
