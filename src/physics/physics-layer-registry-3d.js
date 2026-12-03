export const PhysicsLayerCount3D = 32;
export const PhysicsLayerRegistryVersion = 1;
export const PhysicsLayerRegistryPath = "settings/physics-layers.json";

function CreateLayerName(slot) {
    return slot === 0 ? "Default" : `Layer ${slot}`;
}

export function CreateDefaultPhysicsLayerRegistry3D() {
    return {
        type: "astral-physics-layers",
        version: PhysicsLayerRegistryVersion,
        layers: Array.from({ length: PhysicsLayerCount3D }, (_, slot) => ({
            slot,
            name: CreateLayerName(slot),
        })),
    };
}

export function NormalizePhysicsLayerRegistry3D(value) {
    if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        value.type !== "astral-physics-layers" ||
        value.version !== PhysicsLayerRegistryVersion ||
        !Array.isArray(value.layers) ||
        value.layers.length !== PhysicsLayerCount3D
    ) {
        throw new TypeError("Physics layer registry must be a version 1 document with 32 fixed slots.");
    }

    const names = new Set();
    const layers = value.layers.map((layer, slot) => {
        const name = typeof layer?.name === "string" ? layer.name.trim() : "";
        const normalizedName = name.toLocaleLowerCase();
        if (
            layer?.slot !== slot ||
            name.length === 0 ||
            name.length > 32 ||
            names.has(normalizedName)
        ) {
            throw new TypeError(
                `Physics layer slot ${slot} needs a unique name of 1 to 32 characters and a fixed slot index.`,
            );
        }
        names.add(normalizedName);
        return { slot, name };
    });

    if (layers[0].name !== "Default") {
        throw new TypeError("Physics layer slot 0 must remain named Default.");
    }

    return {
        type: "astral-physics-layers",
        version: PhysicsLayerRegistryVersion,
        layers,
    };
}

export function SetPhysicsLayerName3D(registry, slot, name) {
    const normalized = NormalizePhysicsLayerRegistry3D(registry);
    if (!Number.isSafeInteger(slot) || slot < 0 || slot >= PhysicsLayerCount3D) {
        throw new RangeError("Physics layer slot must be an integer from 0 to 31.");
    }
    if (slot === 0) {
        throw new RangeError("Physics layer slot 0 is reserved for Default.");
    }
    const layers = normalized.layers.map((layer) => ({ ...layer }));
    layers[slot].name = name;
    return NormalizePhysicsLayerRegistry3D({ ...normalized, layers });
}
