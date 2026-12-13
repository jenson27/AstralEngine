import {
    PhysicsBodyType,
    ValidatePhysicsBody2DSettings,
} from "../physics/2d/physics-body-rules-2d.js";
import { ReadVector2 } from "../math/vector-input.js";

export { PhysicsBodyType, ValidatePhysicsBody2DSettings };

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
            bodyType: settings.bodyType ?? PhysicsBodyType.Dynamic,
            mass: settings.mass ?? 1,
            linearVelocity: ReadVector2(
                settings.linearVelocity ?? [0, 0],
                "Physics body linear velocity",
            ),
            angularVelocity: settings.angularVelocity ?? 0,
            gravityScale: settings.gravityScale ?? 1,
            linearDamping: settings.linearDamping ?? 0,
            angularDamping: settings.angularDamping ?? 0,
            fixedRotation: settings.fixedRotation ?? false,
            allowSleep: settings.allowSleep ?? true,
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
