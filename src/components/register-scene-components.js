import { ComponentRegistry } from "../core/ecs/component-registry.js";
import { RegisterCoreComponents } from "./registrations/core-component-registrations.js";
import { RegisterPhysicsComponents } from "./registrations/physics-component-registrations.js";
import { RegisterGraphicsComponents } from "./registrations/graphics-component-registrations.js";

export function CreateSceneComponentRegistry() {
    const registry = new ComponentRegistry();

    RegisterCoreComponents(registry);
    RegisterPhysicsComponents(registry);
    RegisterGraphicsComponents(registry);

    return registry;
}
