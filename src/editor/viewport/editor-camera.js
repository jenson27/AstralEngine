import { Camera } from "../../components/graphics/camera.js";
import { Matrix4 } from "../../math/matrix4.js";
import { Vector3 } from "../../math/vector3.js";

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

function RequireViewportSize(width, height) {
    if (!(width > 0) || !(height > 0)) {
        throw new RangeError("Viewport size must be greater than zero.");
    }
}

export class EditorCamera {
    constructor({
        position,
        yaw,
        pitch,
        focusDistance = DEFAULT_FOCUS_DISTANCE,
    } = {}) {
        if (!(position instanceof Vector3)) {
            throw new TypeError("Editor camera position must be a Vector3.");
        }

        if (
            !Number.isFinite(position.x) ||
            !Number.isFinite(position.y) ||
            !Number.isFinite(position.z) ||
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

        this._pivot = new Vector3();
        this._position = position.Clone();
        this._forward = new Vector3(0, 0, -1);
        this._right = new Vector3(1, 0, 0);
        this._up = new Vector3(0, 1, 0);
        this._scratch = new Vector3();
        this._projectionScratch = new Vector3();
        this._worldMatrix = new Matrix4();

        this._camera = new Camera();
        this._camera.SetSettings({
            projectionType: "perspective",
            fieldOfView: Math.PI / 3,
            orthographicSize: 5,
            nearPlane: 0.1,
            farPlane: 1000,
        });
        this._tanHalfFieldOfView = Math.tan(this._camera.fieldOfView / 2);

        this._UpdateBasis();
        this._UpdatePivotFromPosition();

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
            position: Vector3.FromArray(worldMatrix.elements, 12),
            yaw,
            pitch,
            focusDistance,
        });
    }

    get Position() {
        return this._position.Clone();
    }

    CopyPositionInto(out) {
        return out.CopyFrom(this._position);
    }

    get Pivot() {
        return this._pivot.Clone();
    }

    get Forward() {
        return this._forward.Clone();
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
        this._UpdatePivotFromPosition();
    }

    Orbit(deltaX, deltaY) {
        this._ApplyLookDelta(deltaX, deltaY);
        this._UpdatePositionFromPivot();
    }

    Pan(deltaX, deltaY, viewportHeight) {
        const unitsPerPixel = this.GetWorldUnitsPerPixel(this._focusDistance, viewportHeight);
        const horizontal = -deltaX * unitsPerPixel;
        const vertical = deltaY * unitsPerPixel;

        this._scratch.Set(
            this._right.x * horizontal + this._up.x * vertical,
            this._right.y * horizontal + this._up.y * vertical,
            this._right.z * horizontal + this._up.z * vertical,
        );
        this._pivot.AddInto(this._scratch, this._pivot);
        this._UpdatePositionFromPivot();
    }

    Dolly(steps) {
        this._focusDistance = Clamp(
            this._focusDistance * Math.pow(DOLLY_FACTOR, steps),
            MIN_DISTANCE,
            MAX_DISTANCE,
        );
        this._UpdatePositionFromPivot();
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
        this._scratch.Set(
            (this._forward.x * forwardInput + this._right.x * rightInput) *
                movementScale,
            (this._forward.y * forwardInput +
                this._right.y * rightInput +
                upInput) *
                movementScale,
            (this._forward.z * forwardInput + this._right.z * rightInput) *
                movementScale,
        );

        this._position.AddInto(this._scratch, this._position);
        this._pivot.AddInto(this._scratch, this._pivot);
        this._WriteWorldMatrix();
    }

    ChangeFlySpeed(steps) {
        this._flySpeed = Clamp(
            this._flySpeed * Math.pow(DOLLY_FACTOR, -steps),
            MIN_FLY_SPEED,
            MAX_FLY_SPEED,
        );
    }

    Frame(point, radius = null) {
        if (!(point instanceof Vector3)) {
            throw new TypeError("Editor camera frame point must be a Vector3.");
        }
        if (radius !== null && !Number.isFinite(radius)) {
            throw new TypeError(
                "Editor camera frame radius must be a finite number or null.",
            );
        }

        this._pivot.CopyFrom(point);
        this._focusDistance =
            radius === null || radius <= 0
                ? FRAME_DISTANCE
                : Clamp(
                    radius / Math.sin(this._camera.fieldOfView / 2),
                    MIN_DISTANCE,
                    MAX_DISTANCE,
                );
        this._UpdatePositionFromPivot();
    }

    ScreenPointToRayInto(
        screenX,
        screenY,
        viewportWidth,
        viewportHeight,
        outRay,
    ) {
        RequireViewportSize(viewportWidth, viewportHeight);

        const ndcX = (2 * screenX) / viewportWidth - 1;
        const ndcY = 1 - (2 * screenY) / viewportHeight;
        const aspect = viewportWidth / viewportHeight;
        const horizontal =
            ndcX * this._tanHalfFieldOfView * aspect;
        const vertical = ndcY * this._tanHalfFieldOfView;

        this._projectionScratch.Set(
            this._forward.x +
                this._right.x * horizontal +
                this._up.x * vertical,
            this._forward.y +
                this._right.y * horizontal +
                this._up.y * vertical,
            this._forward.z +
                this._right.z * horizontal +
                this._up.z * vertical,
        );
        this._projectionScratch.NormalizeInto(
            outRay.direction,
            this._forward,
        );
        outRay.origin.CopyFrom(this._position);
        return outRay;
    }

    GetViewDepth(point) {
        const offsetX = point.x - this._position.x;
        const offsetY = point.y - this._position.y;
        const offsetZ = point.z - this._position.z;

        return (
            offsetX * this._forward.x +
            offsetY * this._forward.y +
            offsetZ * this._forward.z
        );
    }

    GetWorldUnitsPerPixel(viewDepth, viewportHeight) {
        if (!(viewportHeight > 0)) {
            throw new RangeError(
                "Viewport size must be greater than zero.",
            );
        }

        return (
            (2 * viewDepth * this._tanHalfFieldOfView) /
            viewportHeight
        );
    }

    WorldToScreenInto(
        point,
        viewportWidth,
        viewportHeight,
        outScreen,
    ) {
        RequireViewportSize(viewportWidth, viewportHeight);

        const offsetX = point.x - this._position.x;
        const offsetY = point.y - this._position.y;
        const offsetZ = point.z - this._position.z;
        const depth =
            offsetX * this._forward.x +
            offsetY * this._forward.y +
            offsetZ * this._forward.z;

        if (!(depth > this._camera.nearPlane)) {
            return false;
        }

        const aspect = viewportWidth / viewportHeight;
        const x =
            (offsetX * this._right.x +
                offsetY * this._right.y +
                offsetZ * this._right.z) /
            (depth * this._tanHalfFieldOfView * aspect);
        const y =
            (offsetX * this._up.x +
                offsetY * this._up.y +
                offsetZ * this._up.z) /
            (depth * this._tanHalfFieldOfView);

        outScreen.Set(
            ((x + 1) / 2) * viewportWidth,
            ((1 - y) / 2) * viewportHeight,
        );
        return true;
    }

    GetView() {
        return this._view;
    }

    _ApplyLookDelta(deltaX, deltaY) {
        const yaw = this._yaw - deltaX * LOOK_SENSITIVITY;
        const pitch = Clamp(
            this._pitch - deltaY * LOOK_SENSITIVITY,
            -MAX_PITCH,
            MAX_PITCH,
        );

        if (Object.is(yaw, this._yaw) && Object.is(pitch, this._pitch)) {
            return;
        }

        this._yaw = yaw;
        this._pitch = pitch;
        this._UpdateBasis();
    }

    _UpdateBasis() {
        const sineYaw = Math.sin(this._yaw);
        const cosineYaw = Math.cos(this._yaw);
        const sinePitch = Math.sin(this._pitch);
        const cosinePitch = Math.cos(this._pitch);

        this._forward.Set(
            -sineYaw * cosinePitch,
            sinePitch,
            -cosineYaw * cosinePitch,
        );
        this._right.Set(cosineYaw, 0, -sineYaw);
        this._right.CrossInto(this._forward, this._up);
    }

    _UpdatePositionFromPivot() {
        this._forward.ScaleInto(this._focusDistance, this._scratch);
        this._pivot.SubtractInto(this._scratch, this._position);
        this._WriteWorldMatrix();
    }

    _UpdatePivotFromPosition() {
        this._forward.ScaleInto(this._focusDistance, this._scratch);
        this._position.AddInto(this._scratch, this._pivot);
        this._WriteWorldMatrix();
    }

    _WriteWorldMatrix() {
        const elements = this._worldMatrix.elements;

        this._right.WriteTo(elements, 0);
        this._up.WriteTo(elements, 4);
        elements[8] = -this._forward.x;
        elements[9] = -this._forward.y;
        elements[10] = -this._forward.z;
        this._position.WriteTo(elements, 12);
    }
}
