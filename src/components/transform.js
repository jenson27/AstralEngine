import { Matrix4 } from "../math/matrix4.js";
import { Quaternion } from "../math/quaternion.js";
import { Vector3 } from "../math/vector3.js";

export class Transform {
    static CanBeDisabled = false;

    constructor() {
        this.position = new Vector3(0, 0, 0);
        this.rotation = new Vector3(0, 0, 0);
        this.scale = new Vector3(1, 1, 1);
        this._modelMatrix = new Matrix4();
        this._worldMatrix = new Matrix4();
        this._previousPosition = new Vector3(0, 0, 0);
        this._previousRotationQuaternion = new Quaternion(0, 0, 0, 1);
        this._currentRotationQuaternion = new Quaternion(0, 0, 0, 1);
        this._previousScale = new Vector3(1, 1, 1);
        this._interpolatedState = {
            position: new Vector3(0, 0, 0),
            rotationQuaternion: new Quaternion(0, 0, 0, 1),
            scale: new Vector3(1, 1, 1),
        };
        this._hasPreviousState = false;
    }

    CapturePreviousState() {
        this._previousPosition.CopyFrom(this.position);
        this._previousScale.CopyFrom(this.scale);

        Quaternion.FromEulerInto(this.rotation, this._previousRotationQuaternion);
        this._hasPreviousState = true;
    }

    SnapInterpolationToCurrentState() {
        this.CapturePreviousState();
    }

    GetInterpolatedState(alpha) {
        if (!Number.isFinite(alpha) || alpha < 0 || alpha > 1) {
            throw new RangeError(
                "Transform interpolation alpha must be between 0 and 1.",
            );
        }

        if (!this._hasPreviousState) {
            this.CapturePreviousState();
        }

        this._previousPosition.LerpInto(
            this.position,
            alpha,
            this._interpolatedState.position,
        );
        this._previousScale.LerpInto(
            this.scale,
            alpha,
            this._interpolatedState.scale,
        );

        Quaternion.FromEulerInto(this.rotation, this._currentRotationQuaternion);
        this._previousRotationQuaternion.SlerpInto(
            this._currentRotationQuaternion,
            alpha,
            this._interpolatedState.rotationQuaternion,
        );

        return this._interpolatedState;
    }

    GetInterpolatedModelMatrix(alpha) {
        const state = this.GetInterpolatedState(alpha);

        return Matrix4.FromQuaternionTRSInto(
            state.position,
            state.rotationQuaternion,
            state.scale,
            this._modelMatrix,
        );
    }

    get WorldMatrix() {
        return this._worldMatrix;
    }

    UpdateWorldMatrix(parentWorldMatrix, alpha) {
        const localMatrix = this.GetInterpolatedModelMatrix(alpha);

        if (parentWorldMatrix === null) {
            this._worldMatrix.CopyFrom(localMatrix);
            return this._worldMatrix;
        }

        return parentWorldMatrix.MultiplyInto(
            localMatrix,
            this._worldMatrix,
        );
    }

    GetModelMatrix() {
        return Matrix4.FromTRSInto(
            this.position,
            this.rotation,
            this.scale,
            this._modelMatrix,
        );
    }
}
