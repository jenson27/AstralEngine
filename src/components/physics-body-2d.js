import {
    PhysicsBodyType,
    ValidatePhysicsBody2DSettings,
} from "../physics/2d/physics-body-rules-2d.js";
import { ReadVector2 } from "../math/vector-input.js";

export { PhysicsBodyType, ValidatePhysicsBody2DSettings };

function ResolvePhysicsBodySetting(settings, currentSettings, settingName, defaultValue) {
    return settings[settingName] ??
        currentSettings[settingName] ??
        defaultValue;
}

export class PhysicsBody2D {
    static CanBeDisabled = false;

    constructor(settings = {}) {
        this.SetSettings(settings);
    }

    SetSettings(settings) {
        if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
            ValidatePhysicsBody2DSettings(settings);
        }

        const nextSettings = {
            bodyType: ResolvePhysicsBodySetting(
                settings,
                this,
                "bodyType",
                PhysicsBodyType.Dynamic,
            ),
            mass: ResolvePhysicsBodySetting(settings, this, "mass", 1),
            linearVelocity: ReadVector2(
                ResolvePhysicsBodySetting(settings, this, "linearVelocity", [0, 0]),
                "Physics body linear velocity",
            ),
            angularVelocity: ResolvePhysicsBodySetting(
                settings,
                this,
                "angularVelocity",
                0,
            ),
            gravityScale: ResolvePhysicsBodySetting(settings, this, "gravityScale", 1),
            linearDamping: ResolvePhysicsBodySetting(settings, this, "linearDamping", 0),
            angularDamping: ResolvePhysicsBodySetting(settings, this, "angularDamping", 0),
            fixedRotation: ResolvePhysicsBodySetting(
                settings,
                this,
                "fixedRotation",
                false,
            ),
            allowSleep: ResolvePhysicsBodySetting(settings, this, "allowSleep", true),
        };
        ValidatePhysicsBody2DSettings(nextSettings);

        this.bodyType = nextSettings.bodyType;
        this.mass = nextSettings.mass;
        this.linearVelocity = nextSettings.linearVelocity;
        this.angularVelocity = nextSettings.angularVelocity;
        this.gravityScale = nextSettings.gravityScale;
        this.linearDamping = nextSettings.linearDamping;
        this.angularDamping = nextSettings.angularDamping;
        this.fixedRotation = nextSettings.fixedRotation;
        this.allowSleep = nextSettings.allowSleep;
    }
}
