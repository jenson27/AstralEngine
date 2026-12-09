import { GetErrorMessage } from "../shared/error-message.js";
import { AstralLogger } from "../../diagnostics/logger.js";
import { GlbModelLoader } from "../../graphics/assets/glb-model-loader.js";
import { CookConvexCollider3D, CookStaticMeshCollider3D } from "../../physics/3d/shapes/physics-shape-cooker-3d.js";
import { ValidatePhysicsColliderAsset3D } from "../../physics/3d/shapes/physics-collider-asset-3d.js";
import { GetAssetFileUrl } from "../shared/asset-file-url.js";

const COLLIDER_ASSET_PATH = "physics/colliders/";
const COLLIDER_ASSET_SUFFIX = ".physics-collider.json";

function ReadSha256(bytes, cryptoProvider) {
    if (typeof cryptoProvider?.subtle?.digest !== "function") {
        throw new Error("SHA-256 is not available in this browser.");
    }
    return cryptoProvider.subtle.digest("SHA-256", bytes).then((digest) =>
        [...new Uint8Array(digest)]
            .map((value) => value.toString(16).padStart(2, "0"))
            .join(""),
    );
}

function GetProjectRelativePath(url) {
    if (typeof url !== "string" || !url.startsWith("/assets/")) {
        throw new TypeError("Physics collider asset URL must use the project assets path.");
    }
    const path = url.slice("/assets/".length)
        .split("/")
        .map((segment) => decodeURIComponent(segment))
        .join("/");
    if (path.split("/").some((segment) => segment === ".." || segment === "")) {
        throw new TypeError("Physics collider asset path is invalid.");
    }
    return path;
}

// Primitive transforms are a Float32Array today; a Matrix4 keeps the same values in elements.
function GetTransformElements(transform) {
    return transform?.elements ?? transform;
}

function TransformPosition(transform, x, y, z) {
    const w =
        transform[3] * x +
        transform[7] * y +
        transform[11] * z +
        transform[15];
    if (!Number.isFinite(w) || Math.abs(w) < 1e-8) {
        throw new RangeError("GLB primitive transform produced an invalid position.");
    }
    return [
        (transform[0] * x + transform[4] * y + transform[8] * z + transform[12]) / w,
        (transform[1] * x + transform[5] * y + transform[9] * z + transform[13]) / w,
        (transform[2] * x + transform[6] * y + transform[10] * z + transform[14]) / w,
    ];
}

function HasMirroredTransform(transform) {
    const determinant =
        transform[0] * (transform[5] * transform[10] - transform[9] * transform[6]) -
        transform[4] * (transform[1] * transform[10] - transform[9] * transform[2]) +
        transform[8] * (transform[1] * transform[6] - transform[5] * transform[2]);
    return determinant < 0;
}

function ReadPrimitiveGeometry(primitive, sourcePrimitiveIndex) {
    const positions = primitive.mesh.GetPositions();
    if (positions.length === 0 || positions.length % 3 !== 0) {
        throw new TypeError(`GLB primitive ${sourcePrimitiveIndex} has invalid positions.`);
    }
    const transform = GetTransformElements(primitive.transform);
    const vertices = [];
    for (let index = 0; index < positions.length; index += 3) {
        vertices.push(
            TransformPosition(
                transform,
                positions[index],
                positions[index + 1],
                positions[index + 2],
            ),
        );
    }
    const sourceIndices = primitive.mesh.GetIndices();
    const indices = sourceIndices
        ? Array.from(sourceIndices)
        : Array.from({ length: vertices.length }, (_, index) => index);
    if (indices.length === 0 || indices.length % 3 !== 0) {
        throw new TypeError(`GLB primitive ${sourcePrimitiveIndex} must contain triangles.`);
    }
    if (HasMirroredTransform(transform)) {
        for (let index = 0; index < indices.length; index += 3) {
            [indices[index + 1], indices[index + 2]] = [
                indices[index + 2],
                indices[index + 1],
            ];
        }
    }
    return { vertices, indices };
}

// The cooked file stores plain arrays; the cookers return Vector3 values.
function ToJsonBounds(bounds) {
    return {
        minimum: bounds.minimum.ToArray(),
        maximum: bounds.maximum.ToArray(),
    };
}

function ToJsonBvhNode(node) {
    if (Array.isArray(node.triangleIndices)) {
        return { ...node, bounds: ToJsonBounds(node.bounds) };
    }
    return {
        ...node,
        bounds: ToJsonBounds(node.bounds),
        left: ToJsonBvhNode(node.left),
        right: ToJsonBvhNode(node.right),
    };
}

function ToJsonConvexHull(hull) {
    return {
        ...hull,
        vertices: hull.vertices.map((vertex) => vertex.ToArray()),
        bounds: ToJsonBounds(hull.bounds),
        centerOfMass: hull.centerOfMass.ToArray(),
    };
}

function ToJsonStaticMesh(mesh) {
    return {
        ...mesh,
        vertices: mesh.vertices.map((vertex) => vertex.ToArray()),
        bounds: ToJsonBounds(mesh.bounds),
        bvh: ToJsonBvhNode(mesh.bvh),
    };
}

function GetSourceShapeChoices(asset) {
    const choices = new Map();
    for (const hull of asset.convexHulls) {
        choices.set(hull.sourcePrimitiveIndex, "convex");
    }
    for (const mesh of asset.staticMeshes) {
        choices.set(mesh.sourcePrimitiveIndex, "staticMesh");
    }
    return choices;
}

function ValidateAssetName(name) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name ?? "")) {
        throw new TypeError("Use letters, numbers, underscores, or hyphens for the asset name.");
    }
}

export class PhysicsColliderCookerController {
    constructor({
        getAssetMetadata,
        fileStore,
        fetcher = globalThis.fetch?.bind(globalThis),
        cryptoProvider = globalThis.crypto,
    }) {
        if (typeof getAssetMetadata !== "function") {
            throw new TypeError("Physics collider cooker requires asset metadata.");
        }
        if (!fileStore || typeof fileStore.Read !== "function" || typeof fileStore.SaveAssetTransaction !== "function") {
            throw new TypeError("Physics collider cooker requires project asset transactions.");
        }
        if (typeof fetcher !== "function") {
            throw new TypeError("Physics collider cooker requires a fetch function.");
        }
        this._getAssetMetadata = getAssetMetadata;
        this._fileStore = fileStore;
        this._fetcher = fetcher;
        this._crypto = cryptoProvider;
    }

    _GetSourceAssets() {
        return this._getAssetMetadata().GetAll().filter(
            (descriptor) =>
                descriptor.typeId === "model" &&
                descriptor.source?.kind === "glb",
        );
    }

    _GetColliderAssets() {
        return this._getAssetMetadata().GetAll().filter(
            (descriptor) => descriptor.typeId === "physics-collider",
        );
    }

    async GetAssetChoices() {
        const [sources, cookedAssets] = await Promise.all([
            Promise.resolve(this._GetSourceAssets()),
            this._InspectColliderAssets(),
        ]);
        return { sources, cookedAssets };
    }

    async _InspectColliderAssets() {
        const sourceHashPromises = new Map();
        return Promise.all(this._GetColliderAssets().map(async (descriptor) => {
            try {
                const file = await this._fileStore.Read(
                    GetProjectRelativePath(descriptor.source.url),
                );
                const definition = ValidatePhysicsColliderAsset3D(
                    JSON.parse(file.content),
                );
                const sourceId = definition.source.glbAssetId;
                if (!sourceHashPromises.has(sourceId)) {
                    const sourceDescriptor = this._getAssetMetadata().GetRequired(sourceId);
                    sourceHashPromises.set(
                        sourceId,
                        this._ReadSourceHash(sourceDescriptor),
                    );
                }
                const currentHash = await sourceHashPromises.get(sourceId);
                return {
                    descriptor,
                    definition,
                    fileHash: file.hash,
                    stale: currentHash !== definition.source.sha256,
                    sourceError: null,
                };
            } catch (error) {
                return {
                    descriptor,
                    definition: null,
                    fileHash: null,
                    stale: true,
                    sourceError: GetErrorMessage(error),
                };
            }
        }));
    }

    async _ReadColliderAsset(assetId) {
        const descriptor = this._getAssetMetadata().GetRequired(assetId);
        if (descriptor.typeId !== "physics-collider") {
            throw new TypeError(`Asset "${assetId}" is not a physics collider asset.`);
        }
        const file = await this._fileStore.Read(
            GetProjectRelativePath(descriptor.source.url),
        );
        return {
            descriptor,
            definition: ValidatePhysicsColliderAsset3D(JSON.parse(file.content)),
            fileHash: file.hash,
        };
    }

    async LoadExisting(assetId) {
        const existing = await this._ReadColliderAsset(assetId);
        return {
            definition: existing.definition,
            snapshot: await this.LoadSource(
                existing.definition.source.glbAssetId,
                existing.definition,
            ),
        };
    }

    async LoadSource(sourceAssetId, previousDefinition = null) {
        const descriptor = this._getAssetMetadata().GetRequired(sourceAssetId);
        if (descriptor.typeId !== "model" || descriptor.source?.kind !== "glb") {
            throw new TypeError(`Asset "${sourceAssetId}" is not a GLB model source.`);
        }
        const response = await this._fetcher(descriptor.source.url, { cache: "no-store" });
        if (!response?.ok) {
            throw new Error(`Could not load GLB source. HTTP ${response?.status ?? "unknown"}.`);
        }
        const sourceBytes = await response.arrayBuffer();
        const sourceHash = await ReadSha256(sourceBytes, this._crypto);
        const loader = new GlbModelLoader(async () => ({
            ok: true,
            status: 200,
            arrayBuffer: async () => sourceBytes.slice(0),
        }));
        let modelAsset = null;
        try {
            modelAsset = await loader.Load(descriptor);
            const priorChoices = previousDefinition
                ? GetSourceShapeChoices(previousDefinition)
                : new Map();
            const primitives = modelAsset.Primitives.map((primitive, index) => ({
                sourcePrimitiveIndex: index,
                ...ReadPrimitiveGeometry(primitive, index),
                shape: priorChoices.get(index) ?? "ignore",
            }));
            return { sourceAssetId, sourceHash, primitives };
        } catch (error) {
            AstralLogger.Error("Physics collider source import failed.", {
                sourceAssetId,
                error: GetErrorMessage(error),
            });
            throw error;
        } finally {
            if (modelAsset) {
                loader.Release(modelAsset);
            }
        }
    }

    Cook(snapshot, name) {
        ValidateAssetName(name);
        if (!snapshot || !Array.isArray(snapshot.primitives)) {
            throw new TypeError("Physics collider source snapshot is invalid.");
        }
        const convexHulls = [];
        const staticMeshes = [];
        for (const primitive of snapshot.primitives) {
            if (primitive.shape === "convex") {
                convexHulls.push({
                    sourcePrimitiveIndex: primitive.sourcePrimitiveIndex,
                    ...ToJsonConvexHull(CookConvexCollider3D(primitive.vertices)),
                });
            } else if (primitive.shape === "staticMesh") {
                staticMeshes.push({
                    sourcePrimitiveIndex: primitive.sourcePrimitiveIndex,
                    ...ToJsonStaticMesh(CookStaticMeshCollider3D(
                        primitive.vertices,
                        primitive.indices,
                    )),
                });
            } else if (primitive.shape !== "ignore") {
                throw new TypeError(`Unknown collision shape choice: ${primitive.shape}.`);
            }
        }
        const asset = ValidatePhysicsColliderAsset3D({
            type: "astral-physics-collider",
            version: 1,
            source: {
                glbAssetId: snapshot.sourceAssetId,
                sha256: snapshot.sourceHash,
            },
            convexHulls,
            staticMeshes,
        });
        const content = `${JSON.stringify(asset, null, 4)}\n`;
        const relativePath = `${COLLIDER_ASSET_PATH}${name}${COLLIDER_ASSET_SUFFIX}`;
        const descriptor = {
            id: `physics-collider:${name}`,
            typeId: "physics-collider",
            loaderId: "physics:collider",
            source: {
                kind: "physics-collider",
                url: GetAssetFileUrl(relativePath),
            },
            version: 1,
            dependencies: [],
        };
        return {
            asset,
            content,
            byteSize: new TextEncoder().encode(content).byteLength,
            descriptor,
            relativePath,
        };
    }

    async Save(cooked, existingAssetId = null) {
        const currentHash = await this._ReadSourceHash(
            this._getAssetMetadata().GetRequired(cooked.asset.source.glbAssetId),
        );
        if (currentHash !== cooked.asset.source.sha256) {
            throw new Error("The source GLB changed after cooking. Reload it and cook again.");
        }
        const catalog = this._getAssetMetadata();
        let expectedHash = null;
        let expectedDescriptor = null;
        if (existingAssetId) {
            if (existingAssetId !== cooked.descriptor.id) {
                throw new Error("A cooked collider asset cannot be renamed during recooking.");
            }
            expectedDescriptor = catalog.GetRequired(existingAssetId);
            if (expectedDescriptor.typeId !== "physics-collider") {
                throw new TypeError(`Asset "${existingAssetId}" is not a physics collider asset.`);
            }
            expectedHash = (await this._fileStore.Read(cooked.relativePath)).hash;
        } else {
            if (catalog.GetAll().some((descriptor) => descriptor.id === cooked.descriptor.id)) {
                throw new Error(`Asset ID already exists: ${cooked.descriptor.id}. Choose another name.`);
            }
            if (typeof this._fileStore.Exists === "function" && await this._fileStore.Exists(cooked.relativePath)) {
                throw new Error(`Physics collider file already exists: ${cooked.relativePath}.`);
            }
        }

        return this._fileStore.SaveAssetTransaction({
            files: [{
                path: cooked.relativePath,
                content: cooked.content,
                expectedHash,
            }],
            manifestUpserts: [{
                id: cooked.descriptor.id,
                expectedDescriptor,
                descriptor: cooked.descriptor,
            }],
        });
    }

    async _ReadSourceHash(descriptor) {
        if (descriptor?.typeId !== "model" || descriptor.source?.kind !== "glb") {
            throw new TypeError("Cooked collider source GLB is missing from the project asset catalog.");
        }
        const response = await this._fetcher(descriptor.source.url, { cache: "no-store" });
        if (!response?.ok) {
            throw new Error(`Could not read source GLB. HTTP ${response?.status ?? "unknown"}.`);
        }
        return ReadSha256(await response.arrayBuffer(), this._crypto);
    }
}
