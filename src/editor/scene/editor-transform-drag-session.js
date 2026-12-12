import { Transform } from "../../components/transform.js";
import { ToEulerNearInto } from "../../math/euler.js";
import { Quaternion } from "../../math/quaternion.js";
import { RemoveFloatNoise } from "../../math/snap.js";
import { Vector3 } from "../../math/vector3.js";

const ZERO_EPSILON = 1e-9;

// Values within 1e-9 of zero become 0; others keep 12 significant digits.
// This removes noise such as cos(90°) = 6e-17 from Inspector values.
function CleanEditorValue(value) {
    return Math.abs(value) < ZERO_EPSILON ? 0 : RemoveFloatNoise(value);
}

// Untouched axes keep their exact start value; changed axes are cleaned.
function CleanChangedValue(value, startValue) {
    return value === startValue ? startValue : CleanEditorValue(value);
}

// Cleans in degrees, using the Inspector's conversion, so snapped angles show whole degrees.
function CleanRadians(radians) {
    return (CleanEditorValue((radians * 180) / Math.PI) * Math.PI) / 180;
}

function AreTransformStatesEqual(left, right) {
    return (
        left.position.x === right.position.x &&
        left.position.y === right.position.y &&
        left.position.z === right.position.z &&
        left.rotation.x === right.rotation.x &&
        left.rotation.y === right.rotation.y &&
        left.rotation.z === right.rotation.z &&
        left.scale.x === right.scale.x &&
        left.scale.y === right.scale.y &&
        left.scale.z === right.scale.z
    );
}

// One session applies one kind of change: position, rotation, or scale.
export class EditorTransformDragSession {
    constructor({
        scene,
        entityId,
        transform,
        parentWorld,
        onEnd,
        onCommit,
    }) {
        this._scene = scene;
        this._entityId = entityId;
        const startState = {
            position: transform.position.Clone(),
            rotation: transform.rotation.Clone(),
            scale: transform.scale.Clone(),
        };
        this._startState = startState;
        this._startRotationQuaternion = Quaternion.FromEuler(
            startState.rotation,
        );
        this._lastRotation = startState.rotation.Clone();
        this._parentWorld = parentWorld;
        this._onEnd = onEnd;
        this._onCommit = onCommit;
        this._worldPosition = new Vector3();
        this._position = new Vector3();
        this._scale = new Vector3();
        this._axisRotation = new Quaternion();
        this._rotationScratch = new Quaternion();
        this._rotation = new Vector3();
        this._rotationState = {
            position: startState.position,
            rotation: this._rotation,
            scale: startState.scale,
        };
        this._finished = false;
    }

    UpdatePosition(worldPosition) {
        if (this._finished) {
            throw new Error("Transform drag has ended.");
        }

        if (this._parentWorld === null) {
            // Without a parent, the world and local positions are the same value.
            this._position.CopyFrom(worldPosition);
        } else {
            // 64-bit parent math plus cleanup keeps snapped child values round.
            worldPosition.SubtractInto(
                this._parentWorld.translation,
                this._worldPosition,
            );
            this._parentWorld.inverseLinear.TransformVectorInto(
                this._worldPosition,
                this._position,
            );
            this._position.Set(
                CleanEditorValue(this._position.x),
                CleanEditorValue(this._position.y),
                CleanEditorValue(this._position.z),
            );
        }
        this._scene.SetTransform(this._entityId, {
            position: this._position,
            rotation: this._startState.rotation,
            scale: this._startState.scale,
        });
    }

    UpdateScale(scale) {
        if (this._finished) {
            throw new Error("Transform drag has ended.");
        }

        this._scale.Set(
            CleanChangedValue(scale.x, this._startState.scale.x),
            CleanChangedValue(scale.y, this._startState.scale.y),
            CleanChangedValue(scale.z, this._startState.scale.z),
        );
        this._scene.SetTransform(this._entityId, {
            position: this._startState.position,
            rotation: this._startState.rotation,
            scale: this._scale,
        });
    }

    UpdateRotation(worldAxis, angle) {
        if (this._finished) {
            throw new Error("Transform drag has ended.");
        }

        if (angle === 0) {
            // A zero angle keeps the start values exactly, so a drag that ends where it began records no undo step.
            this._rotation.CopyFrom(this._startState.rotation);
            this._scene.SetTransform(this._entityId, this._rotationState);
            this._lastRotation.CopyFrom(this._rotation);
            return;
        }

        Quaternion.FromAxisAngleInto(worldAxis, angle, this._axisRotation);
        if (this._parentWorld !== null) {
            this._parentWorld.rotation.ConjugateInto(this._rotationScratch);
            this._rotationScratch.MultiplyInto(
                this._axisRotation,
                this._axisRotation,
            );
            this._axisRotation.MultiplyInto(
                this._parentWorld.rotation,
                this._axisRotation,
            );
        }
        this._axisRotation.MultiplyInto(
            this._startRotationQuaternion,
            this._rotationScratch,
        );
        ToEulerNearInto(
            this._rotationScratch,
            this._lastRotation,
            this._rotation,
        );
        this._rotation.Set(
            CleanRadians(this._rotation.x),
            CleanRadians(this._rotation.y),
            CleanRadians(this._rotation.z),
        );
        this._scene.SetTransform(this._entityId, this._rotationState);
        this._lastRotation.CopyFrom(this._rotation);
    }

    Commit() {
        if (this._finished) {
            return;
        }

        this._finished = true;
        const transform = this._scene.EntityManager.GetComponent(
            this._entityId,
            Transform,
        );
        const endState = {
            position: transform.position.Clone(),
            rotation: transform.rotation.Clone(),
            scale: transform.scale.Clone(),
        };
        // Release the busy count before recording, so history listeners see an idle editor.
        this._onEnd();
        if (!AreTransformStatesEqual(this._startState, endState)) {
            this._onCommit(this._startState, endState);
        }
    }

    Cancel() {
        if (this._finished) {
            return;
        }

        this._finished = true;
        try {
            this._scene.SetTransform(this._entityId, this._startState);
        } finally {
            this._onEnd();
        }
    }
}
