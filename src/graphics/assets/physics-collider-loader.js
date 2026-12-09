import { AstralLogger } from "../../diagnostics/logger.js";
import {
    CreateRuntimePhysicsColliderAsset3D,
    ValidatePhysicsColliderAsset3D,
} from "../../physics/3d/shapes/physics-collider-asset-3d.js";

export class PhysicsColliderLoader {
    constructor(fetcher = globalThis.fetch?.bind(globalThis)) {
        if (typeof fetcher !== "function") {
            throw new TypeError("PhysicsColliderLoader requires a fetch function.");
        }
        this._fetcher = fetcher;
    }

    async Load(descriptor) {
        const assetId = descriptor?.id ?? "unknown";
        try {
            if (
                descriptor?.source?.kind !== "physics-collider" ||
                typeof descriptor.source.url !== "string" ||
                descriptor.source.url.trim() === ""
            ) {
                throw new TypeError("Physics collider descriptor must define a source URL.");
            }
            const response = await this._fetcher(descriptor.source.url);
            if (!response?.ok) {
                throw new Error(`Could not load physics collider asset. HTTP ${response?.status ?? "unknown"}.`);
            }
            return CreateRuntimePhysicsColliderAsset3D(
                ValidatePhysicsColliderAsset3D(await response.json()),
            );
        } catch (error) {
            AstralLogger.Error("Physics collider asset load failed.", {
                assetId,
                error: error instanceof Error ? error.message : String(error),
            });
            throw error;
        }
    }
}
