import assert from "node:assert/strict";
import test from "node:test";
import { ColliderSet3D } from "../../../src/components/collider-set-3d.js";
import { PhysicsBody3D } from "../../../src/components/physics-body-3d.js";
import { Transform } from "../../../src/components/transform.js";
import { Scene } from "../../../src/core/scene/scene.js";
import { SystemPhase } from "../../../src/core/scene/system-scheduler.js";
import { HitPoints } from "../../../src/games/neutrophil/components/hit-points.js";
import { PlayerControlled } from "../../../src/games/neutrophil/components/player-controlled.js";
import { PhysicsSystem3D } from "../../../src/systems/physics-system-3d.js";

test("Neutrophil gameplay entities can use the engine physics system", () => {
    const scene = new Scene("neutrophil-physics-integration");
    const entityId = scene.EntityManager.CreateEntity();
    const transform = new Transform();
    scene.EntityManager.AddComponent(entityId, Transform, transform);
    scene.EntityManager.AddComponent(entityId, PlayerControlled, new PlayerControlled());
    scene.EntityManager.AddComponent(entityId, HitPoints, new HitPoints());
    scene.EntityManager.AddComponent(entityId, PhysicsBody3D, new PhysicsBody3D());
    scene.EntityManager.AddComponent(entityId, ColliderSet3D, new ColliderSet3D());
    scene.AddSystem(SystemPhase.FixedUpdate, new PhysicsSystem3D());
    scene.Initialize();

    try {
        scene.FixedUpdate(1 / 60, 1 / 60);
        assert.ok(transform.position[1] < 0);
    } finally {
        scene.Dispose();
    }
});
