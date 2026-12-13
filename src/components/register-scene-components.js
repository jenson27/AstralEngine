import { ComponentRegistry } from "../core/ecs/component-registry.js";
import { RegisterCoreComponents } from "./registrations/core-component-registrations.js";
import { RegisterPhysics2DComponents } from "./registrations/physics-2d-component-registrations.js";
import { RegisterPhysicsComponents } from "./registrations/physics-component-registrations.js";
import { RegisterGraphicsComponents } from "./registrations/graphics-component-registrations.js";
import { RegisterAudioComponents } from "./registrations/audio-component-registrations.js";

export function CreateSceneComponentRegistry() {
    const registry = new ComponentRegistry();

    RegisterCoreComponents(registry);
    RegisterPhysicsComponents(registry);
    RegisterPhysics2DComponents(registry);
    RegisterGraphicsComponents(registry);
    RegisterAudioComponents(registry);

    return registry;
}
