import { Vector3 } from "../math/vector3.js";
import { ReadVector3 } from "../math/vector-input.js";

const DEFAULT_SETTINGS = Object.freeze({
    radius: 0.5,
    height: 2,
    skin: 0.02,
    stepHeight: 0.3,
    maxSlopeDegrees: 45,
    maxPushImpulse: 5,
});

function GetShapeSettingsError(normalized) {
    if (!Number.isFinite(normalized.radius) || normalized.radius <= 0) {
        return "Character controller radius must be positive.";
    }
    if (
        !Number.isFinite(normalized.height) ||
        normalized.height < normalized.radius * 2
    ) {
        return "Character controller height must be at least twice its radius.";
    }
    if (
        !Number.isFinite(normalized.skin) ||
        normalized.skin < 0 ||
        normalized.skin >= normalized.radius
    ) {
        return "Character controller skin must be non-negative and smaller than its radius.";
    }
    return null;
}

function GetMovementSettingsError(normalized) {
    if (!Number.isFinite(normalized.stepHeight) || normalized.stepHeight < 0) {
        return "Character controller step height must be non-negative.";
    }
    if (
        !Number.isFinite(normalized.maxSlopeDegrees) ||
        normalized.maxSlopeDegrees < 0 ||
        normalized.maxSlopeDegrees >= 90
    ) {
        return "Character controller maximum slope must be from zero to less than 90 degrees.";
    }
    if (
        !Number.isFinite(normalized.maxPushImpulse) ||
        normalized.maxPushImpulse < 0
    ) {
        return "Character controller maximum push impulse must be non-negative.";
    }
    return null;
}

function NormalizeSettings(settings) {
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
        throw new TypeError("Character controller settings must be an object.");
    }
    const normalized = {
        radius: settings.radius ?? DEFAULT_SETTINGS.radius,
        height: settings.height ?? DEFAULT_SETTINGS.height,
        skin: settings.skin ?? DEFAULT_SETTINGS.skin,
        stepHeight: settings.stepHeight ?? DEFAULT_SETTINGS.stepHeight,
        maxSlopeDegrees:
            settings.maxSlopeDegrees ?? DEFAULT_SETTINGS.maxSlopeDegrees,
        maxPushImpulse:
            settings.maxPushImpulse ?? DEFAULT_SETTINGS.maxPushImpulse,
    };
    const validationError =
        GetShapeSettingsError(normalized) ??
        GetMovementSettingsError(normalized);
    if (validationError !== null) {
        throw new RangeError(validationError);
    }
    return normalized;
}

export class CharacterController3D {
    constructor(settings = {}) {
        this.SetSettings(settings);
        this._desiredPlanarVelocity = new Vector3(0, 0, 0);
        this._jumpRequested = false;
        this._jumpSpeed = 0;
        this._verticalVelocity = 0;
        this._isGrounded = false;
        this._groundNormal = new Vector3(0, 1, 0);
    }

    get IsGrounded() {
        return this._isGrounded;
    }

    get GroundNormal() {
        return this._groundNormal.Clone();
    }

    get Settings() {
        return {
            radius: this.radius,
            height: this.height,
            skin: this.skin,
            stepHeight: this.stepHeight,
            maxSlopeDegrees: this.maxSlopeDegrees,
            maxPushImpulse: this.maxPushImpulse,
        };
    }

    SetSettings(settings) {
        const normalized = NormalizeSettings({
            ...DEFAULT_SETTINGS,
            ...this.Settings,
            ...settings,
        });
        Object.assign(this, normalized);
    }

    SetDesiredPlanarVelocity(velocity) {
        const value = ReadVector3(
            velocity,
            "Character controller desired velocity",
        );
        this._desiredPlanarVelocity = new Vector3(value.x, 0, value.z);
    }

    RequestJump(speed) {
        if (!Number.isFinite(speed) || speed <= 0) {
            throw new RangeError("Character controller jump speed must be positive.");
        }
        this._jumpRequested = true;
        this._jumpSpeed = speed;
    }

    _ConsumeStepIntent() {
        const intent = {
            desiredPlanarVelocity: this._desiredPlanarVelocity.Clone(),
            jumpRequested: this._jumpRequested,
            jumpSpeed: this._jumpSpeed,
        };
        this._jumpRequested = false;
        return intent;
    }

    _SetStepState(verticalVelocity, isGrounded, groundNormal) {
        this._verticalVelocity = verticalVelocity;
        this._isGrounded = isGrounded;
        this._groundNormal = ReadVector3(
            groundNormal,
            "Character controller ground normal",
        );
    }
}
