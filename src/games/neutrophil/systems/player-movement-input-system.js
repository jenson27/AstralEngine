import { CharacterController3D } from "../../../components/character-controller-3d.js";
import { Transform } from "../../../components/transform.js";

const PLAYER_MOVE_SPEED = 4;
const PLAYER_JUMP_SPEED = 6;

export class PlayerMovementInputSystem {
    constructor({ input }) {
        if (
            !input ||
            typeof input.IsActionDown !== "function" ||
            typeof input.WasActionPressed !== "function"
        ) {
            throw new TypeError(
                "Player movement system requires an InputManager.",
            );
        }

        this._input = input;
    }

    FixedUpdate(scene) {
        const cameraTransform = scene.EntityManager.GetComponent(
            scene.ActiveCameraEntityId,
            Transform,
        );
        const yaw = cameraTransform.rotation.y;
        const forwardX = -Math.sin(yaw);
        const forwardZ = -Math.cos(yaw);
        const rightX = Math.cos(yaw);
        const rightZ = -Math.sin(yaw);

        let forwardInput =
            Number(this._input.IsActionDown("moveForward")) -
            Number(this._input.IsActionDown("moveBackward"));
        let rightInput =
            Number(this._input.IsActionDown("moveRight")) -
            Number(this._input.IsActionDown("moveLeft"));

        const inputLength = Math.hypot(forwardInput, rightInput);
        if (inputLength > 1) {
            forwardInput /= inputLength;
            rightInput /= inputLength;
        }

        const velocityX =
            (forwardX * forwardInput + rightX * rightInput) *
            PLAYER_MOVE_SPEED;
        const velocityZ =
            (forwardZ * forwardInput + rightZ * rightInput) *
            PLAYER_MOVE_SPEED;
        const jumpRequested = this._input.WasActionPressed("jump");

        for (const entityId of scene.QueryActive(CharacterController3D)) {
            const controller = scene.EntityManager.GetComponent(
                entityId,
                CharacterController3D,
            );

            controller.SetDesiredPlanarVelocity([velocityX, 0, velocityZ]);

            if (jumpRequested) {
                controller.RequestJump(PLAYER_JUMP_SPEED);
            }
        }
    }
}
