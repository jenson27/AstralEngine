import { ColliderSet3D } from "../../components/collider-set-3d.js";
import {
    PhysicsBody3D,
    PhysicsBodyType,
} from "../../components/physics-body-3d.js";
import { Transform } from "../../components/transform.js";
import { Scene } from "../../core/scene/scene.js";
import { SystemPhase } from "../../core/scene/system-scheduler.js";
import { Vector3 } from "../../math/vector3.js";
import { HitPoints } from "./components/hit-points.js";
import { PlayerControlled } from "./components/player-controlled.js";
import { PhysicsSystem3D } from "../../systems/physics-system-3d.js";

const STACK_HEIGHT = 4;
const STACK_SPACING = 1.25;

function AddPhysicsBody(
    scene,
    {
        name,
        bodyType = PhysicsBodyType.Dynamic,
        position,
        shape,
        controlled = false,
    },
) {
    const entityId = scene.EntityManager.CreateEntity(undefined, name);
    const transform = new Transform();
    transform.position.CopyFrom(Vector3.FromArray(position));

    scene.EntityManager.AddComponent(entityId, Transform, transform);
    scene.EntityManager.AddComponent(
        entityId,
        PhysicsBody3D,
        new PhysicsBody3D({ bodyType }),
    );
    scene.EntityManager.AddComponent(
        entityId,
        ColliderSet3D,
        new ColliderSet3D([shape]),
    );

    if (controlled) {
        scene.EntityManager.AddComponent(
            entityId,
            PlayerControlled,
            new PlayerControlled(),
        );
        scene.EntityManager.AddComponent(
            entityId,
            HitPoints,
            new HitPoints(),
        );
    }

    return entityId;
}

function CreateScene(name) {
    const scene = new Scene(name);
    const groundEntityId = AddPhysicsBody(scene, {
        name: "Ground",
        bodyType: PhysicsBodyType.Static,
        position: [0, -0.5, 0],
        shape: {
            shape: "box",
            halfExtents: [20, 0.5, 20],
        },
    });

    return { scene, groundEntityId };
}

export function CreateNeutrophilPhysicsCorrectnessScene() {
    const { scene, groundEntityId } = CreateScene(
        "neutrophil-physics-correctness",
    );
    const playerEntityId = AddPhysicsBody(scene, {
        name: "Neutrophil",
        position: [0, 3, 0],
        shape: { shape: "sphere", radius: 0.5 },
        controlled: true,
    });

    for (let layer = 0; layer < STACK_HEIGHT; layer += 1) {
        AddPhysicsBody(scene, {
            name: `Box ${layer + 1}`,
            position: [3, 0.5 + layer * STACK_SPACING, 0],
            shape: { shape: "box", halfExtents: [0.5, 0.5, 0.5] },
        });
    }

    const physicsSystem = new PhysicsSystem3D();
    scene.AddSystem(SystemPhase.FixedUpdate, physicsSystem);
    scene.Initialize();
    return { scene, playerEntityId, groundEntityId };
}
