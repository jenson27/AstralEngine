function GetMeshRendererDataReferences(data) {
    const references = [["meshAssetId", data?.meshAssetId]];

    if (data?.defaultMaterialAssetId !== undefined) {
        references.push([
            "defaultMaterialAssetId",
            data.defaultMaterialAssetId,
        ]);
        return references;
    }

    const materialsBySlot = data?.materialsBySlot;

    if (
        !materialsBySlot ||
        typeof materialsBySlot !== "object" ||
        Array.isArray(materialsBySlot)
    ) {
        throw new TypeError(
            "MeshRenderer materialsBySlot must be an object.",
        );
    }

    const materialEntries = Object.entries(materialsBySlot);

    if (materialEntries.length === 0) {
        throw new TypeError(
            "MeshRenderer must define at least one material slot.",
        );
    }

    for (const [materialSlot, assetId] of materialEntries) {
        if (materialSlot.trim() === "") {
            throw new TypeError(
                "MeshRenderer material slot names must not be empty.",
            );
        }

        references.push([
            `materialsBySlot.${materialSlot}`,
            assetId,
        ]);
    }

    return references;
}

export function GetSceneAssetReferences(typeId, source = {}) {
    const { data, component, state } = source;
    const hasRuntimeSource =
        component !== undefined || state !== undefined;

    switch (typeId) {
        case "modelRenderer":
            return GetModelRendererReferences(
                data,
                component,
                state,
                hasRuntimeSource,
            );
        case "meshRenderer":
            return GetMeshRendererReferences(
                data,
                component,
                state,
                hasRuntimeSource,
            );
        case "spriteAnimator":
            return GetSpriteAnimatorReferences(
                data,
                component,
                state,
                hasRuntimeSource,
            );
        case "audioSource":
            return GetAudioSourceReferences(
                data,
                component,
                state,
                hasRuntimeSource,
            );
        case "colliderSet3D":
            return GetColliderSetReferences(
                data,
                component,
                state,
                hasRuntimeSource,
            );
        default:
            return [];
    }
}

function GetModelRendererReferences(
    data,
    component,
    state,
    hasRuntimeSource,
) {
    if (!hasRuntimeSource) {
        return [["modelAssetId", data?.modelAssetId]];
    }

    const modelHandle = state?.modelHandle ?? component?.ModelHandle;

    return modelHandle
        ? [["modelAssetId", modelHandle.AssetId]]
        : [];
}

function GetMeshRendererReferences(
    data,
    component,
    state,
    hasRuntimeSource,
) {
    if (!hasRuntimeSource) {
        return GetMeshRendererDataReferences(data);
    }

    const meshHandle = state?.meshHandle ?? component?.MeshHandle;

    if (!meshHandle) {
        return [];
    }

    const materialHandlesBySlot =
        state?.materialHandlesBySlot ??
        component.MaterialHandlesBySlot;

    return [
        ["meshAssetId", meshHandle.AssetId],
        ...Object.entries(materialHandlesBySlot).map(
            ([materialSlot, handle]) => [
                `materialsBySlot.${materialSlot}`,
                handle.AssetId,
            ],
        ),
    ];
}

function GetSpriteAnimatorReferences(
    data,
    component,
    state,
    hasRuntimeSource,
) {
    if (!hasRuntimeSource) {
        return [["animationAssetId", data?.animationAssetId]];
    }

    const animationHandle =
        state?.animationHandle ?? component?.AnimationHandle;

    return animationHandle
        ? [["animationAssetId", animationHandle.AssetId]]
        : [];
}

function GetAudioSourceReferences(
    data,
    component,
    state,
    hasRuntimeSource,
) {
    if (!hasRuntimeSource) {
        return [["audioAssetId", data?.audioAssetId]];
    }

    const audioHandle = state?.audioHandle ?? component?.AudioHandle;

    return audioHandle
        ? [["audioAssetId", audioHandle.AssetId]]
        : [];
}

function GetColliderSetReferences(
    data,
    component,
    state,
    hasRuntimeSource,
) {
    const shapes = hasRuntimeSource
        ? (Array.isArray(state) ? state : state?.shapes) ??
          component?.shapes
        : data?.shapes;

    if (!Array.isArray(shapes)) {
        return [];
    }

    return shapes.flatMap((shape, index) =>
        typeof shape?.physicsAssetId === "string"
            ? [[`shapes.${index}.physicsAssetId`, shape.physicsAssetId]]
            : [],
    );
}
