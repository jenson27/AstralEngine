import { ReadVector3 } from "../../math/vector-input.js";

export const PhysicsBodyType = Object.freeze({
    Static: "static",
    Dynamic: "dynamic",
    Kinematic: "kinematic",
});

function ReadAngularVelocity(value) {
    return ReadVector3(value, "Physics body angular velocity");
}

export function ValidatePhysicsBody3DSettings(settings) {
    if (!Object.values(PhysicsBodyType).includes(settings.bodyType)) {
        throw new TypeError("Physics body type must be static, dynamic, or kinematic.");
    }
    if (!Number.isFinite(settings.mass) || settings.mass <= 0) {
        throw new RangeError("Physics body mass must be greater than zero.");
    }

    ReadVector3(settings.linearVelocity, "Physics body linear velocity");
    ReadAngularVelocity(settings.angularVelocity ?? [0, 0, 0]);
    if (
        settings.ccdEnabled != null &&
        typeof settings.ccdEnabled !== "boolean"
    ) {
        throw new TypeError("Physics body CCD setting must be a boolean.");
    }
    if (settings.allowSleep != null && typeof settings.allowSleep !== "boolean") {
        throw new TypeError("Physics body sleep setting must be a boolean.");
    }
}
