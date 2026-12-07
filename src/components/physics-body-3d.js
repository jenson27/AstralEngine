import {
    PhysicsBodyType,
    ValidatePhysicsBody3DSettings,
} from "../physics/3d/physics-domain-3d.js";
import { ReadVector3 } from "../math/vector-input.js";

export { PhysicsBodyType, ValidatePhysicsBody3DSettings };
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
            angularVelocity: ReadVector3(
                settings?.angularVelocity ?? [0, 0, 0],
                "Physics body angular velocity",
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
