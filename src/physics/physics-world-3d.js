import { PhysicsBodyType } from "../components/physics-body-3d.js";
import { ResolveCollisions } from "./physics-collision-3d.js";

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

function CreateBodyState(body) {
    if (!body || typeof body !== "object") {
        throw new TypeError("Physics bodies must be objects.");
    }
    if (!Object.values(PhysicsBodyType).includes(body.bodyType)) {
        throw new TypeError("Physics body type must be static or dynamic.");
    }
    if (!Number.isFinite(body.mass) || body.mass <= 0) {
        throw new RangeError("Physics body mass must be greater than zero.");
    }
    if (!Array.isArray(body.colliders) || body.colliders.length === 0) {
        throw new TypeError("Physics bodies must have at least one collider.");
    }

    return {
        entityId: body.entityId,
        bodyType: body.bodyType,
        mass: body.mass,
        position: ReadVector3(body.position, "Physics body position"),
        linearVelocity: ReadVector3(
            body.linearVelocity,
            "Physics body linear velocity",
        ),
        colliders: body.colliders,
    };
}

function IntegrateDynamicBodies(states, gravity, deltaTime) {
    for (const body of states) {
        if (body.bodyType !== PhysicsBodyType.Dynamic) {
            continue;
        }
        for (let axis = 0; axis < 3; axis += 1) {
            body.linearVelocity[axis] += gravity[axis] * deltaTime;
            body.position[axis] += body.linearVelocity[axis] * deltaTime;
        }
    }
}

function CreateStepResults(states) {
    return states.map(({ entityId, position, linearVelocity }) => ({
        entityId,
        position,
        linearVelocity,
    }));
}

export class PhysicsWorld3D {
    constructor({ gravity = [0, -9.81, 0] } = {}) {
        this._gravity = ReadVector3(gravity, "Physics world gravity");
    }

    Step(bodies, deltaTime) {
        if (!Array.isArray(bodies)) {
            throw new TypeError("Physics world bodies must be an array.");
        }
        if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
            throw new RangeError("Physics step delta time must be positive.");
        }

        const states = bodies.map(CreateBodyState);
        IntegrateDynamicBodies(states, this._gravity, deltaTime);
        ResolveCollisions(states);
        return CreateStepResults(states);
    }
}
