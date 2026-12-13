import { SceneLoader } from "../core/scene/scene-loader.js";
import { SceneManager } from "../core/scene/scene-manager.js";
import { SystemPhase } from "../core/scene/system-scheduler.js";
import { CreateSceneComponentRegistry } from "../components/register-scene-components.js";
import { AssetScope } from "../core/assets/asset-scope.js";
import { AngularVelocitySystem } from "../systems/angular-velocity-system.js";
import { PhysicsSystem2D } from "../systems/physics-system-2d.js";
import { PhysicsSystem3D } from "../systems/physics-system-3d.js";
import { CharacterControllerSystem3D } from "../systems/character-controller-system-3d.js";
import { TransformSnapshotSystem } from "../systems/transform-snapshot-system.js";
import { CameraControlSystem } from "../systems/camera-control-system.js";
import { TransformHierarchySystem } from "../systems/transform-hierarchy-system.js";
import { RenderSystem } from "../systems/render-system.js";
import { SpriteActionRegistry } from "../systems/sprite-action-registry.js";
import { SpriteAnimationEventQueue } from "../systems/sprite-animation-event-queue.js";
import { SpriteAnimationSystem } from "../systems/sprite-animation-system.js";

function CreateSimulationGatedSystem(system, isSimulationEnabled) {
    return {
        ProfileName:
            typeof system.ProfileName === "string" &&
            system.ProfileName.trim() !== ""
                ? system.ProfileName
                : system.constructor?.name,
        Initialize(scene) {
            system.Initialize?.(scene);
        },
        Shutdown(scene) {
            system.Shutdown?.(scene);
        },
        FixedUpdate(scene, context) {
            // Keep simulation systems idle while the editor gate is closed.
            if (isSimulationEnabled(scene) === true) {
                system.FixedUpdate(scene, context);
            }
        },
    };
}

function CreateSystemRegistrations({
    renderer,
    inputManager,
    physicsSystem,
    physicsSystem2D,
    characterControllerSystem,
    gameSystems,
    spriteAnimationEvents,
    spriteActionRegistry,
    isSimulationEnabled,
    getViewCamera,
}) {
    function GateSimulation(system) {
        if (isSimulationEnabled === null) {
            return system;
        }
        return CreateSimulationGatedSystem(system, isSimulationEnabled);
    }

    const transformSnapshotSystem = new TransformSnapshotSystem();
    const angularVelocitySystem = new AngularVelocitySystem();
    const cameraControlSystem = new CameraControlSystem({ input: inputManager });
    const querySyncSystem = physicsSystem.CreateQuerySyncSystem();
    const spriteAnimationSystem = new SpriteAnimationSystem({
        eventQueue: spriteAnimationEvents,
        actionRegistry: spriteActionRegistry,
    });
    const registrations = [
        {
            phase: SystemPhase.FixedUpdate,
            system: transformSnapshotSystem,
        },
        {
            phase: SystemPhase.FixedUpdate,
            system: GateSimulation(angularVelocitySystem),
        },
        {
            phase: SystemPhase.FixedUpdate,
            system: GateSimulation(cameraControlSystem),
        },
        ...(isSimulationEnabled === null
            ? gameSystems
            : gameSystems.map((registration) =>
                registration.phase === SystemPhase.FixedUpdate
                    ? {
                          ...registration,
                          system: GateSimulation(registration.system),
                      }
                    : registration,
            )),
        {
            phase: SystemPhase.FixedUpdate,
            system: GateSimulation(querySyncSystem),
        },
        {
            phase: SystemPhase.FixedUpdate,
            system: GateSimulation(characterControllerSystem),
        },
        {
            phase: SystemPhase.FixedUpdate,
            system: GateSimulation(physicsSystem),
        },
        {
            phase: SystemPhase.FixedUpdate,
            system: GateSimulation(physicsSystem2D),
        },
        {
            phase: SystemPhase.FixedUpdate,
            system: GateSimulation(spriteAnimationSystem),
        },
        {
            phase: SystemPhase.PrepareRender,
            system: new TransformHierarchySystem(),
        },
        {
            phase: SystemPhase.PrepareRender,
            system: new RenderSystem(renderer, { getViewCamera }),
        },
    ];

    return registrations;
}

/**
 * Creates the browser SceneManager and wires the per-scene fixed-update schedule.
 *
 * `game.CreateSystems({ physics, physics2D })` receives the frozen interfaces from
 * `PhysicsSystem3D` and `PhysicsSystem2D`. Queries on `physics` (`Raycast`,
 * `Overlap`, `ShapeCast`) reflect the initialized scene before step 1, refresh after
 * `gameSystems` via `PhysicsQuerySyncSystem3D` so `CharacterControllerSystem3D` sees
 * same-step static and kinematic transform changes, and refresh again after
 * `PhysicsSystem3D` solves the step. Queries on `physics2D` read the initialized
 * scene or the state from the last `PhysicsSystem2D` step.
 */
export function CreateBrowserSceneManager({
    renderer,
    inputManager,
    assetRuntime,
    spriteActionRegistry,
    game,
    signal = null,
    isSimulationEnabled = null,
    getViewCamera = null,
}) {
    if (
        isSimulationEnabled !== null &&
        typeof isSimulationEnabled !== "function"
    ) {
        throw new TypeError("Simulation gate must be a function or null.");
    }

    if (getViewCamera !== null && typeof getViewCamera !== "function") {
        throw new TypeError("View camera provider must be a function or null.");
    }

    const componentRegistry = CreateSceneComponentRegistry();
    game.RegisterSceneTypes(componentRegistry);
    const sceneLoader = new SceneLoader(componentRegistry);

    return new SceneManager(
        sceneLoader,
        (_url, assetScope) => {
            const spriteAnimationEvents = new SpriteAnimationEventQueue();
            const physicsSystem = new PhysicsSystem3D();
            const physicsSystem2D = new PhysicsSystem2D();
            const gameSystems = game.CreateSystems({
                input: inputManager,
                physics: physicsSystem.API,
                physics2D: physicsSystem2D.API,
                QueueSpriteAnimationEvent: (entityId, eventName, payload) =>
                    spriteAnimationEvents.Enqueue(
                        entityId,
                        eventName,
                        payload,
                    ),
            });
            if (!Array.isArray(gameSystems)) {
                throw new TypeError("Game CreateSystems() must return an array.");
            }
            const characterControllerSystem =
                new CharacterControllerSystem3D({
                    physics: physicsSystem.API,
                });

            return {
                signal,
                systems: CreateSystemRegistrations({
                    renderer,
                    inputManager,
                    physicsSystem,
                    physicsSystem2D,
                    characterControllerSystem,
                    gameSystems,
                    spriteAnimationEvents,
                    spriteActionRegistry,
                    isSimulationEnabled,
                    getViewCamera,
                }),
                componentServices: {
                    ResolveAssetHandle: (assetId, expectedTypeId) => {
                        const descriptor = assetRuntime.catalog.GetRequired(
                            assetId,
                        );
                        if (descriptor.typeId !== expectedTypeId) {
                            throw new TypeError(
                                `Asset "${assetId}" must have type "${expectedTypeId}".`,
                            );
                        }
                        return assetScope.GetHandleRequired(assetId);
                    },
                },
            };
        },
        () => new AssetScope(assetRuntime.manager),
    );
}
