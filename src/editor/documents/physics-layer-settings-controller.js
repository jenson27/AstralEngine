import {
    CreateDefaultPhysicsLayerRegistry3D,
    NormalizePhysicsLayerRegistry3D,
    PhysicsLayerCount3D,
    PhysicsLayerRegistryPath,
    SetPhysicsLayerName3D,
} from "../../physics/3d/physics-layer-registry-3d.js";

export class PhysicsLayerSettingsController {
    constructor(fileStore) {
        if (
            !fileStore ||
            typeof fileStore.Read !== "function" ||
            typeof fileStore.Exists !== "function" ||
            typeof fileStore.Save !== "function" ||
            typeof fileStore.Create !== "function"
        ) {
            throw new TypeError(
                "Physics layer settings require the project JSON file store.",
            );
        }
        this._fileStore = fileStore;
        this._registry = CreateDefaultPhysicsLayerRegistry3D();
        this._hash = null;
        this._isDirty = false;
        this._listeners = new Set();
    }

    get IsDirty() {
        return this._isDirty;
    }

    GetRegistry() {
        return NormalizePhysicsLayerRegistry3D(this._registry);
    }

    GetLayers() {
        return this.GetRegistry().layers;
    }

    Subscribe(listener) {
        if (typeof listener !== "function") {
            throw new TypeError("Physics layer settings listener must be a function.");
        }
        this._listeners.add(listener);
        return () => this._listeners.delete(listener);
    }

    async Load() {
        if (!(await this._fileStore.Exists(PhysicsLayerRegistryPath))) {
            this._registry = CreateDefaultPhysicsLayerRegistry3D();
            this._hash = null;
            this._isDirty = false;
            this._Notify();
            return this.GetRegistry();
        }

        const stored = await this._fileStore.Read(PhysicsLayerRegistryPath);
        let parsed;
        try {
            parsed = JSON.parse(stored.content);
        } catch (error) {
            throw new TypeError("Physics layer settings JSON is invalid.", {
                cause: error,
            });
        }
        this._registry = NormalizePhysicsLayerRegistry3D(parsed);
        this._hash = stored.hash;
        this._isDirty = false;
        this._Notify();
        return this.GetRegistry();
    }

    SetLayerName(slot, name) {
        this._registry = SetPhysicsLayerName3D(this._registry, slot, name);
        this._isDirty = true;
        this._Notify();
    }

    SetLayerNames(names) {
        if (
            !Array.isArray(names) ||
            names.length !== PhysicsLayerCount3D
        ) {
            throw new TypeError(
                `Physics layer settings need ${PhysicsLayerCount3D} layer names.`,
            );
        }
        const layers = this._registry.layers.map((layer, slot) => ({
            slot,
            name: names[slot],
        }));
        this._registry = NormalizePhysicsLayerRegistry3D({
            ...this._registry,
            layers,
        });
        this._isDirty = true;
        this._Notify();
    }

    async Save() {
        if (!this._isDirty) {
            return false;
        }
        const content = JSON.stringify(this.GetRegistry(), null, 4);
        const result =
            this._hash === null
                ? await this._fileStore.Create(PhysicsLayerRegistryPath, content)
                : await this._fileStore.Save(
                      PhysicsLayerRegistryPath,
                      content,
                      this._hash,
                  );
        this._hash = result.hash;
        this._isDirty = false;
        this._Notify();
        return true;
    }

    _Notify() {
        for (const listener of this._listeners) {
            listener({
                registry: this.GetRegistry(),
                isDirty: this._isDirty,
            });
        }
    }
}
