import { Transform } from "../components/transform.js";
import { Parent } from "../components/parent.js";
import { CameraController } from "../components/graphics/camera-controller.js";
import { Matrix4 } from "../math/matrix4.js";
import { Vector3 } from "../math/vector3.js";

const requiredActionNames = [
    "moveForward",
    "moveBackward",
    "moveLeft",
    "moveRight",
    "moveUp",
    "moveDown",
    "run",
];

const directionEpsilon = 1e-8;

export class CameraControlSystem {
    constructor({ input }) {
        if (
            !input ||
            typeof input.IsActionDown !== "function" ||
            typeof input.GetPointerDelta !== "function" ||
            typeof input.IsPointerLocked !== "function"
        ) {
            throw new TypeError(
                "CameraControlSystem requires an input manager.",
            );
        }

        this._input = input;
        this._entityChain = [];
        this._cameraWorldMatrix = new Matrix4();
        this._parentWorldMatrix = new Matrix4();
        this._inverseParentWorldMatrix = new Matrix4();
        this._matrixScratch = new Matrix4();
        this._worldDelta = new Vector3();
        this._localDelta = new Vector3();
        this._forwardDirection = { x: 0, z: 0 };
    }

    Initialize() {
        for (const actionName of requiredActionNames) {
            this._input.IsActionDown(actionName);
        }
    }

    Shutdown() {
        this._input = null;
    }

    FixedUpdate(scene, { deltaTime }) {
        if (this._input === null) {
            throw new Error("CameraControlSystem is not initialized.");
        }

        const cameraEntityId = scene.ActiveCameraEntityId;

        if (cameraEntityId === null) {
            return;
        }

        const entityManager = scene.EntityManager;
        const cameraController = entityManager.GetComponent(
            cameraEntityId,
            CameraController,
        );

        if (!cameraController) {
            return;
        }

        if (!entityManager.IsComponentEnabled(cameraEntityId, CameraController)) {
            return;
        }

        const transform = entityManager.GetComponent(
            cameraEntityId,
            Transform,
        );

        if (!transform) {
            throw new Error(
                "The active camera controller needs a Transform component.",
            );
        }

        if (this._input.IsPointerLocked()) {
            this._ApplyPointerLook(
                transform,
                cameraController,
                this._input.GetPointerDelta(),
            );
        }

        this._ApplyMovementInput(
            scene,
            cameraEntityId,
            transform,
            cameraController,
            deltaTime,
        );
    }

    _ApplyMovementInput(
        scene,
        cameraEntityId,
        transform,
        cameraController,
        deltaTime,
    ) {
        let forwardInput =
            (this._input.IsActionDown("moveForward") ? 1 : 0) -
            (this._input.IsActionDown("moveBackward") ? 1 : 0);
        let rightInput =
            (this._input.IsActionDown("moveRight") ? 1 : 0) -
            (this._input.IsActionDown("moveLeft") ? 1 : 0);
        let verticalInput =
            (this._input.IsActionDown("moveUp") ? 1 : 0) -
            (this._input.IsActionDown("moveDown") ? 1 : 0);

        const inputLength = Math.hypot(
            forwardInput,
            rightInput,
            verticalInput,
        );

        if (inputLength > 1) {
            forwardInput /= inputLength;
            rightInput /= inputLength;
            verticalInput /= inputLength;
        }

        if (inputLength === 0) {
            return;
        }

        const runMultiplier = this._input.IsActionDown("run")
            ? cameraController.runMultiplier
            : 1;
        const distance =
            cameraController.movementSpeed *
            runMultiplier *
            deltaTime;

        this._MoveInWorld(
            scene,
            cameraEntityId,
            transform,
            forwardInput,
            rightInput,
            verticalInput,
            distance,
        );
    }

    _MoveInWorld(
        scene,
        cameraEntityId,
        transform,
        forwardInput,
        rightInput,
        verticalInput,
        distance,
    ) {
        const cameraWorldMatrix = this._BuildWorldMatrix(
            scene,
            cameraEntityId,
            this._cameraWorldMatrix,
        );

        let worldDeltaX = 0;
        let worldDeltaZ = 0;

        if (forwardInput !== 0 || rightInput !== 0) {
            if (this._GetHorizontalForwardDirection(cameraWorldMatrix)) {
                const forwardX = this._forwardDirection.x;
                const forwardZ = this._forwardDirection.z;
                const rightX = -forwardZ;
                const rightZ = forwardX;
                worldDeltaX =
                    (forwardX * forwardInput + rightX * rightInput) * distance;
                worldDeltaZ =
                    (forwardZ * forwardInput + rightZ * rightInput) * distance;
            }
        }

        const worldDeltaY = verticalInput * distance;

        this._ApplyWorldMovement(
            scene,
            cameraEntityId,
            transform,
            worldDeltaX,
            worldDeltaY,
            worldDeltaZ,
        );
    }

    _GetHorizontalForwardDirection(cameraWorldMatrix) {
        const direction = this._forwardDirection;
        direction.x = -cameraWorldMatrix.elements[8];
        direction.z = -cameraWorldMatrix.elements[10];

        let length = Math.hypot(direction.x, direction.z);

        if (length < directionEpsilon) {
            direction.x = cameraWorldMatrix.elements[2];
            direction.z = -cameraWorldMatrix.elements[0];
            length = Math.hypot(direction.x, direction.z);
        }

        if (length < directionEpsilon) {
            return false;
        }

        direction.x /= length;
        direction.z /= length;
        return true;
    }

    _ApplyWorldMovement(
        scene,
        cameraEntityId,
        transform,
        worldDeltaX,
        worldDeltaY,
        worldDeltaZ,
    ) {
        const parent = scene.EntityManager.GetComponent(
            cameraEntityId,
            Parent,
        );

        if (!parent) {
            transform.position.x += worldDeltaX;
            transform.position.y += worldDeltaY;
            transform.position.z += worldDeltaZ;
            return;
        }

        const parentWorldMatrix = this._BuildWorldMatrix(
            scene,
            parent.ParentEntityId,
            this._parentWorldMatrix,
        );

        Matrix4.ViewFromWorldInto(
            parentWorldMatrix,
            this._inverseParentWorldMatrix,
        );

        this._worldDelta.Set(worldDeltaX, worldDeltaY, worldDeltaZ);
        this._inverseParentWorldMatrix.TransformDirectionInto(
            this._worldDelta,
            this._localDelta,
        );
        transform.position.AddInto(this._localDelta, transform.position);
    }

    _BuildWorldMatrix(scene, entityId, outputMatrix) {
        const entityManager = scene.EntityManager;
        const chain = this._entityChain;
        chain.length = 0;

        let currentEntityId = entityId;

        while (currentEntityId !== null) {
            chain.push(currentEntityId);

            const parent = entityManager.GetComponent(
                currentEntityId,
                Parent,
            );
            currentEntityId = parent?.ParentEntityId ?? null;
        }

        let hasWorldTransform = false;

        for (let index = chain.length - 1; index >= 0; index -= 1) {
            const transform = entityManager.GetComponent(
                chain[index],
                Transform,
            );

            if (!transform) {
                throw new Error(
                    "Camera hierarchy entities must have Transform components.",
                );
            }

            const localMatrix = transform.GetModelMatrix();

            if (!hasWorldTransform) {
                outputMatrix.CopyFrom(localMatrix);
                hasWorldTransform = true;
                continue;
            }

            outputMatrix.MultiplyInto(
                localMatrix,
                this._matrixScratch,
            );
            outputMatrix.CopyFrom(this._matrixScratch);
        }

        return outputMatrix;
    }

    _ApplyPointerLook(transform, cameraController, pointerDelta) {
        transform.rotation.x = Math.max(
            -cameraController.maxPitchRadians,
            Math.min(
                cameraController.maxPitchRadians,
                transform.rotation.x -
                    pointerDelta.y * cameraController.lookSensitivity,
            ),
        );

        const yaw =
            transform.rotation.y -
            pointerDelta.x * cameraController.lookSensitivity;

        transform.rotation.y = Math.atan2(
            Math.sin(yaw),
            Math.cos(yaw),
        );
    }
}
