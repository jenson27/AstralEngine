import { PhysicsBodyType } from "../3d/physics-body-rules-3d.js";

export { PhysicsBodyType };

function ValidateNonNegativeNumber(value, message) {
    if (!Number.isFinite(value) || value < 0) {
        throw new RangeError(message);
    }
}

function ValidateOptionalBooleanSetting(settings, settingName, message) {
    if (
        settings[settingName] != null &&
        typeof settings[settingName] !== "boolean"
    ) {
        throw new TypeError(message);
    }
}

function ValidateLinearVelocity(velocity) {
    if (Array.isArray(velocity)
        ? velocity.length !== 2 ||
            !Number.isFinite(velocity[0]) || !Number.isFinite(velocity[1])
        : !velocity || typeof velocity !== "object" ||
            !Number.isFinite(velocity.x) || !Number.isFinite(velocity.y)
    ) {
        throw new TypeError("Physics body linear velocity must contain two finite numbers.");
    }
}

export function ValidatePhysicsBody2DSettings(settings) {
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
        throw new TypeError("Physics body settings must be an object.");
    }
    if (!Object.values(PhysicsBodyType).includes(settings.bodyType)) {
        throw new TypeError("Physics body type must be static, dynamic, or kinematic.");
    }
    if (!Number.isFinite(settings.mass) || settings.mass <= 0) {
        throw new RangeError("Physics body mass must be greater than zero.");
    }

    ValidateLinearVelocity(settings.linearVelocity);
    if (!Number.isFinite(settings.angularVelocity ?? 0)) {
        throw new RangeError("Physics body angular velocity must be a finite number.");
    }
    if (!Number.isFinite(settings.gravityScale ?? 1)) {
        throw new RangeError("Physics body gravity scale must be a finite number.");
    }
    ValidateNonNegativeNumber(
        settings.linearDamping ?? 0,
        "Physics body linear damping must be a non-negative finite number.",
    );
    ValidateNonNegativeNumber(
        settings.angularDamping ?? 0,
        "Physics body angular damping must be a non-negative finite number.",
    );

    ValidateOptionalBooleanSetting(
        settings,
        "fixedRotation",
        "Physics body fixed rotation setting must be a boolean.",
    );
    ValidateOptionalBooleanSetting(
        settings,
        "allowSleep",
        "Physics body sleep setting must be a boolean.",
    );
}
