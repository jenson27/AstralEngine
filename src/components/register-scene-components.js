import { ComponentRegistry } from "../core/ecs/component-registry.js";
import { SceneComponentMetadata } from "./scene-component-metadata.js";
import { ValidateCameraSettings } from "./graphics/camera.js";
import { ValidateCameraControllerSettings } from "./graphics/camera-controller.js";
import { RegisterCoreComponents } from "./registrations/core-component-registrations.js";
import { RegisterPhysics2DComponents } from "./registrations/physics-2d-component-registrations.js";
import { RegisterPhysicsComponents } from "./registrations/physics-component-registrations.js";
import { RegisterGraphicsComponents } from "./registrations/graphics-component-registrations.js";
import { RegisterAudioComponents } from "./registrations/audio-component-registrations.js";

export function CreateSceneComponentRegistry() {
    const registry = new ComponentRegistry();

    RegisterCoreComponents(registry, SceneComponentMetadata);
    RegisterPhysicsComponents(registry, SceneComponentMetadata);
    RegisterPhysics2DComponents(registry, SceneComponentMetadata);
    RegisterGraphicsComponents(registry, SceneComponentMetadata, {
        ValidateCameraSettings,
        ValidateCameraControllerSettings,
    });
    RegisterAudioComponents(registry, SceneComponentMetadata);

    return registry;
}
