import assert from "node:assert/strict";
import test from "node:test";
import { PhysicsBody3D } from "../../../src/components/physics-body-3d.js";
import { Transform } from "../../../src/components/transform.js";
import { CreateNeutrophilPhysicsCorrectnessScene } from "../../../src/games/neutrophil/physics-correctness-baseline.js";

function RunCorrectnessScene() {
    const { scene, playerEntityId, groundEntityId } =
        CreateNeutrophilPhysicsCorrectnessScene();

    try {
        const playerTransform = scene.EntityManager.GetComponent(
            playerEntityId,
            Transform,
        );
        const playerBody = scene.EntityManager.GetComponent(
            playerEntityId,
            PhysicsBody3D,
        );
        const groundTransform = scene.EntityManager.GetComponent(
            groundEntityId,
            Transform,
        );

        for (let step = 0; step < 30; step += 1) {
            scene.FixedUpdate(1 / 60, (step + 1) / 60);
        }

        return {
            playerPosition: playerTransform.position.ToArray(),
            playerVelocity: playerBody.linearVelocity.ToArray(),
            groundPosition: groundTransform.position.ToArray(),
        };
    } finally {
        scene.Dispose();
    }
}

test("Neutrophil physics scene repeats the same fixed-step result", () => {
    const firstRun = RunCorrectnessScene();

    assert.deepEqual(RunCorrectnessScene(), firstRun);
    assert.ok(firstRun.playerPosition[1] < 3);
    assert.ok(firstRun.playerPosition.every(Number.isFinite));
    assert.deepEqual(firstRun.groundPosition, [0, -0.5, 0]);
});
