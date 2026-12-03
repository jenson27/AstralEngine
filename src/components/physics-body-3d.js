export const PhysicsBodyType = Object.freeze({
    Static: "static",
    Dynamic: "dynamic",
    Kinematic: "kinematic",
});

function ReadVector3(value, name) {
    if (
        !Array.isArray(value) ||
        value.length !== 3 ||
        !value.every(Number.isFinite)
    ) {
        throw new TypeError(name + " must contain three finite numbers.");
    }

    return [...value];
}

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

export class PhysicsBody3D {
    static CanBeDisabled = false;

    constructor({
        bodyType = PhysicsBodyType.Dynamic,
        mass = 1,
        linearVelocity = [0, 0, 0],
        angularVelocity = [0, 0, 0],
        ccdEnabled = false,
        allowSleep = true,
    } = {}) {
        this.SetSettings({
            bodyType,
            mass,
            linearVelocity,
            angularVelocity,
            ccdEnabled,
            allowSleep,
        });
    }

    SetSettings(settings) {
        const nextSettings = {
            bodyType: settings?.bodyType,
            mass: settings?.mass,
            linearVelocity: ReadVector3(
                settings?.linearVelocity,
                "Physics body linear velocity",
            ),
            angularVelocity: ReadAngularVelocity(
                settings?.angularVelocity ?? [0, 0, 0],
            ),
            ccdEnabled: settings?.ccdEnabled ?? false,
            allowSleep: settings?.allowSleep ?? true,
        };
        ValidatePhysicsBody3DSettings(nextSettings);

        this.bodyType = nextSettings.bodyType;
        this.mass = nextSettings.mass;
        this.linearVelocity = nextSettings.linearVelocity;
        this.angularVelocity = nextSettings.angularVelocity;
        this.ccdEnabled = nextSettings.ccdEnabled;
        this.allowSleep = nextSettings.allowSleep;
    }
}
