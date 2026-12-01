export function CreateComponentTypeMetadata(
    typeId,
    componentType,
    requiredComponentTypes = [],
) {
    if (typeof typeId !== "string" || typeId.trim() === "") {
        throw new TypeError("Component type ID must be a non-empty string.");
    }
    if (typeof componentType !== "function" || !componentType.prototype) {
        throw new TypeError("Component type must be a class.");
    }
    if (
        !Array.isArray(requiredComponentTypes) ||
        !requiredComponentTypes.every(
            (type) => typeof type === "function" && type.prototype,
        )
    ) {
        throw new TypeError("Required component types must be classes.");
    }
    if (
        new Set(requiredComponentTypes).size !==
            requiredComponentTypes.length ||
        requiredComponentTypes.includes(componentType)
    ) {
        throw new TypeError(
            "Component requirements must be unique and non-circular.",
        );
    }

    return Object.freeze({
        typeId: typeId.trim(),
        componentType,
        requiredComponentTypes: Object.freeze([...requiredComponentTypes]),
    });
}

export function ValidateComponentTypeRequirements(
    definitions,
    componentTypes,
) {
    if (!definitions || typeof definitions[Symbol.iterator] !== "function") {
        throw new TypeError("Component metadata must be iterable.");
    }
    if (!Array.isArray(componentTypes)) {
        throw new TypeError("Entity component types must be an array.");
    }

    const presentTypes = new Set(componentTypes);
    for (const definition of definitions) {
        if (!presentTypes.has(definition.componentType)) {
            continue;
        }

        for (const requiredType of definition.requiredComponentTypes) {
            if (!presentTypes.has(requiredType)) {
                throw new Error(
                    `Component "${definition.typeId}" requires "${requiredType.name}".`,
                );
            }
        }
    }
}
