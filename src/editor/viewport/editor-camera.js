import { Camera } from "../../components/graphics/camera.js";
import { Matrix4 } from "../../math/matrix4.js";

const LOOK_SENSITIVITY = 0.003;
const DEFAULT_FOCUS_DISTANCE = 10;
const MIN_DISTANCE = 0.1;
const MAX_DISTANCE = 1000;
const DOLLY_FACTOR = 1.1;
const DEFAULT_FLY_SPEED = 5;
const MIN_FLY_SPEED = 0.1;
const MAX_FLY_SPEED = 100;
const FAST_FLY_MULTIPLIER = 3;
const FRAME_DISTANCE = 5;
const MAX_PITCH = Math.PI / 2 - 0.01;

function Clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
}

export class EditorCamera {
    constructor({
        position,
        yaw,
        pitch,
        focusDistance = DEFAULT_FOCUS_DISTANCE,
    } = {}) {
        if (
            !Number.isFinite(position?.[0]) ||
            !Number.isFinite(position?.[1]) ||
            !Number.isFinite(position?.[2]) ||
            !Number.isFinite(yaw) ||
            !Number.isFinite(pitch) ||
            !Number.isFinite(focusDistance)
        ) {
            throw new RangeError("Editor camera inputs must be finite.");
        }

        this._yaw = yaw;
        this._pitch = Clamp(pitch, -MAX_PITCH, MAX_PITCH);
        this._focusDistance = Clamp(
            focusDistance,
            MIN_DISTANCE,
            MAX_DISTANCE,
        );
        this._flySpeed = DEFAULT_FLY_SPEED;

        this._pivot = [0, 0, 0];
        this._position = [position[0], position[1], position[2]];
        this._forward = [0, 0, -1];
        this._right = [1, 0, 0];
        this._up = [0, 1, 0];
        this._worldMatrix = new Matrix4();

        this._camera = new Camera();
        this._camera.SetSettings({
            projectionType: "perspective",
            fieldOfView: Math.PI / 3,
            orthographicSize: 5,
            nearPlane: 0.1,
            farPlane: 1000,
        });

        this._UpdateBasis();
        this._pivot[0] =
            this._position[0] + this._forward[0] * this._focusDistance;
        this._pivot[1] =
            this._position[1] + this._forward[1] * this._focusDistance;
        this._pivot[2] =
            this._position[2] + this._forward[2] * this._focusDistance;
        this._UpdatePose();

        this._view = Object.freeze({
            camera: this._camera,
            worldMatrix: this._worldMatrix,
        });
    }

    static FromWorldMatrix(
        worldMatrix,
        focusDistance = DEFAULT_FOCUS_DISTANCE,
    ) {
        let forwardX = -worldMatrix.elements[8];
        let forwardY = -worldMatrix.elements[9];
        let forwardZ = -worldMatrix.elements[10];
        const forwardLength = Math.hypot(forwardX, forwardY, forwardZ);

        forwardX /= forwardLength;
        forwardY /= forwardLength;
        forwardZ /= forwardLength;

        const pitch = Math.asin(Clamp(forwardY, -1, 1));
        const yaw = Math.atan2(-forwardX, -forwardZ);

        return new EditorCamera({
            position: [
                worldMatrix.elements[12],
                worldMatrix.elements[13],
                worldMatrix.elements[14],
            ],
            yaw,
            pitch,
            focusDistance,
        });
    }

    get Position() {
        return [this._position[0], this._position[1], this._position[2]];
    }

    get Pivot() {
        return [this._pivot[0], this._pivot[1], this._pivot[2]];
    }

    get Forward() {
        return [this._forward[0], this._forward[1], this._forward[2]];
    }

    get Yaw() {
        return this._yaw;
    }

    get Pitch() {
        return this._pitch;
    }

    get FocusDistance() {
        return this._focusDistance;
    }

    get FlySpeed() {
        return this._flySpeed;
    }

    Look(deltaX, deltaY) {
        this._ApplyLookDelta(deltaX, deltaY);
        this._pivot[0] =
            this._position[0] + this._forward[0] * this._focusDistance;
        this._pivot[1] =
            this._position[1] + this._forward[1] * this._focusDistance;
        this._pivot[2] =
            this._position[2] + this._forward[2] * this._focusDistance;
        this._WriteWorldMatrix();
    }

    Orbit(deltaX, deltaY) {
        this._ApplyLookDelta(deltaX, deltaY);
        this._UpdatePose();
    }

    Pan(deltaX, deltaY, viewportHeight) {
        if (!(viewportHeight > 0)) {
            throw new RangeError("Viewport height must be greater than zero.");
        }

        const unitsPerPixel =
            (2 *
                this._focusDistance *
                Math.tan(this._camera.fieldOfView / 2)) /
            viewportHeight;
        const horizontal = -deltaX * unitsPerPixel;
        const vertical = deltaY * unitsPerPixel;

        this._pivot[0] +=
            this._right[0] * horizontal + this._up[0] * vertical;
        this._pivot[1] +=
            this._right[1] * horizontal + this._up[1] * vertical;
        this._pivot[2] +=
            this._right[2] * horizontal + this._up[2] * vertical;
        this._UpdatePose();
    }

    Dolly(steps) {
        this._focusDistance = Clamp(
            this._focusDistance * Math.pow(DOLLY_FACTOR, steps),
            MIN_DISTANCE,
            MAX_DISTANCE,
        );
        this._UpdatePose();
    }

    Fly({ forward, right, up }, deltaSeconds, isFast) {
        let forwardInput = forward;
        let rightInput = right;
        let upInput = up;
        const inputLength = Math.hypot(
            forwardInput,
            rightInput,
            upInput,
        );

        if (inputLength > 1) {
            forwardInput /= inputLength;
            rightInput /= inputLength;
            upInput /= inputLength;
        }

        const movementScale =
            this._flySpeed *
            (isFast ? FAST_FLY_MULTIPLIER : 1) *
            deltaSeconds;
        const deltaX =
            (this._forward[0] * forwardInput +
                this._right[0] * rightInput) *
            movementScale;
        const deltaY =
            (this._forward[1] * forwardInput +
                this._right[1] * rightInput +
                upInput) *
            movementScale;
        const deltaZ =
            (this._forward[2] * forwardInput +
                this._right[2] * rightInput) *
            movementScale;

        this._position[0] += deltaX;
        this._position[1] += deltaY;
        this._position[2] += deltaZ;
        this._pivot[0] += deltaX;
        this._pivot[1] += deltaY;
        this._pivot[2] += deltaZ;
        this._WriteWorldMatrix();
    }

    ChangeFlySpeed(steps) {
        this._flySpeed = Clamp(
            this._flySpeed * Math.pow(DOLLY_FACTOR, -steps),
            MIN_FLY_SPEED,
            MAX_FLY_SPEED,
        );
    }

    Frame(point) {
        this._pivot[0] = point[0];
        this._pivot[1] = point[1];
        this._pivot[2] = point[2];
        this._focusDistance = FRAME_DISTANCE;
        this._UpdatePose();
    }

    GetView() {
        return this._view;
    }

    _ApplyLookDelta(deltaX, deltaY) {
        this._yaw -= deltaX * LOOK_SENSITIVITY;
        this._pitch = Clamp(
            this._pitch - deltaY * LOOK_SENSITIVITY,
            -MAX_PITCH,
            MAX_PITCH,
        );
        this._UpdateBasis();
    }

    _UpdateBasis() {
        const sineYaw = Math.sin(this._yaw);
        const cosineYaw = Math.cos(this._yaw);
        const sinePitch = Math.sin(this._pitch);
        const cosinePitch = Math.cos(this._pitch);

        this._forward[0] = -sineYaw * cosinePitch;
        this._forward[1] = sinePitch;
        this._forward[2] = -cosineYaw * cosinePitch;

        this._right[0] = cosineYaw;
        this._right[1] = 0;
        this._right[2] = -sineYaw;

        this._up[0] =
            this._right[1] * this._forward[2] -
            this._right[2] * this._forward[1];
        this._up[1] =
            this._right[2] * this._forward[0] -
            this._right[0] * this._forward[2];
        this._up[2] =
            this._right[0] * this._forward[1] -
            this._right[1] * this._forward[0];
    }

    _UpdatePose() {
        this._UpdateBasis();
        this._position[0] =
            this._pivot[0] - this._forward[0] * this._focusDistance;
        this._position[1] =
            this._pivot[1] - this._forward[1] * this._focusDistance;
        this._position[2] =
            this._pivot[2] - this._forward[2] * this._focusDistance;
        this._WriteWorldMatrix();
    }

    _WriteWorldMatrix() {
        const sineYaw = Math.sin(this._yaw);
        const cosineYaw = Math.cos(this._yaw);
        const sinePitch = Math.sin(this._pitch);
        const cosinePitch = Math.cos(this._pitch);
        const worldMatrix = this._worldMatrix;

        worldMatrix.elements[0] = cosineYaw;
        worldMatrix.elements[1] = 0;
        worldMatrix.elements[2] = -sineYaw;
        worldMatrix.elements[3] = 0;
        worldMatrix.elements[4] = sineYaw * sinePitch;
        worldMatrix.elements[5] = cosinePitch;
        worldMatrix.elements[6] = cosineYaw * sinePitch;
        worldMatrix.elements[7] = 0;
        worldMatrix.elements[8] = sineYaw * cosinePitch;
        worldMatrix.elements[9] = -sinePitch;
        worldMatrix.elements[10] = cosineYaw * cosinePitch;
        worldMatrix.elements[11] = 0;
        worldMatrix.elements[12] = this._position[0];
        worldMatrix.elements[13] = this._position[1];
        worldMatrix.elements[14] = this._position[2];
        worldMatrix.elements[15] = 1;
    }
}
