import { AssetCatalog } from "../core/assets/asset-catalog.js";
import { AssetLoaderRegistry } from "../core/assets/asset-loader-registry.js";
import { AssetManager } from "../core/assets/asset-manager.js";
import { BuiltinMeshLoader } from "../graphics/assets/builtin-mesh-loader.js";
import { ImageTextureLoader } from "../graphics/assets/image-texture-loader.js";
import { MaterialLoader } from "../graphics/assets/material-loader.js";
import { GlbModelLoader } from "../graphics/assets/glb-model-loader.js";
import { SpriteAnimationLoader } from "../graphics/assets/sprite-animation-loader.js";
import { PhysicsColliderLoader } from "../graphics/assets/physics-collider-loader.js";
import { AudioClipLoader } from "../audio/audio-clip-loader.js";

async function FetchRequiredResponse(url, resourceName, signal) {
    const response = await fetch(url, { signal });

    if (!response.ok) {
        throw new Error(
            `Could not load ${resourceName}. HTTP ${response.status}.`,
        );
    }

    return response;
}

export async function CreateBrowserAssetRuntime({
    game,
    decodeAudio,
    memoryTracker = null,
    profiler = null,
    signal = null,
}) {
    if (typeof decodeAudio !== "function") {
        throw new TypeError(
            "Browser asset runtime requires an audio decoder.",
        );
    }

    const manifestResponse = await FetchRequiredResponse(
        game.AssetManifestUrl,
        "asset manifest",
        signal,
    );
    const assetCatalog = new AssetCatalog();
    assetCatalog.RegisterManifest(await manifestResponse.json());

    const assetLoaderRegistry = new AssetLoaderRegistry();
    const fetcher = (url, options = {}) =>
        fetch(url, { ...options, signal: signal ?? options.signal });
    assetLoaderRegistry.Register(
        "builtin:mesh",
        new BuiltinMeshLoader(),
    );
    assetLoaderRegistry.Register(
        "image:texture",
        new ImageTextureLoader(fetcher),
    );
    assetLoaderRegistry.Register(
        "basic:material",
        new MaterialLoader(),
    );
    assetLoaderRegistry.Register(
        "gltf:glb",
        new GlbModelLoader(fetcher, undefined, undefined, profiler),
    );
    assetLoaderRegistry.Register(
        "sprite:animation",
        new SpriteAnimationLoader(fetcher),
    );
    assetLoaderRegistry.Register(
        "physics:collider",
        new PhysicsColliderLoader(fetcher),
    );
    assetLoaderRegistry.Register(
        "audio:clip",
        new AudioClipLoader(fetcher, decodeAudio),
    );

    return {
        catalog: assetCatalog,
        loaderRegistry: assetLoaderRegistry,
        memoryTracker,
        manager: new AssetManager(
            assetCatalog,
            assetLoaderRegistry,
            memoryTracker,
        ),
    };
}
