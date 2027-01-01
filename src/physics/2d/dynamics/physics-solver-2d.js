// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import {
    ApplyContactRestitution2D,
    CreateContactConstraintPool2D,
    MakeSoftness2D,
    PrepareContactConstraints2D,
    PushContactConstraints2D,
    SolveContactConstraints2D,
    StoreContactImpulses2D,
    WarmStartContactConstraints2D,
} from "./physics-contact-solver-2d.js";
import { MaxRotation2D } from "../physics-constants-2d.js";
import { DefaultWorldSettings2D } from "../physics-types-2d.js";
import { IntegrateRotation2D } from "../physics-math-2d.js";

export function CreateSolver2D() {
    const constraints = CreateContactConstraintPool2D();
    const contactSoftness = { biasRate: 0, massScale: 0, impulseScale: 0 };
    const staticSoftness = { biasRate: 0, massScale: 0, impulseScale: 0 };
    const stamps = new WeakMap();
    let stepNumber = 0;
    const stepParameters = {
        subStepCount: 0,
        h: 0,
        inverseH: 0,
        inverseDeltaTime: 0,
        gravity: null,
        contactHertz: 0,
        dampingRatio: 0,
        contactSpeed: 0,
        maximumLinearSpeed: 0,
        restitutionThreshold: 0,
        restitutionIterations: 0,
    };
    const contactPreparation = { anyRestitution: false };

    return {
        Step(bodies, contacts, settings = DefaultWorldSettings2D, deltaTime) {
            ValidateStepInputs(bodies, contacts, settings, deltaTime);
            if (deltaTime === 0) {
                return;
            }

            const {
                subStepCount,
                h,
                inverseH,
                inverseDeltaTime,
                gravity,
                contactHertz,
                dampingRatio,
                contactSpeed,
                restitutionThreshold,
                restitutionIterations,
            } = ResolveStepParameters(settings, deltaTime, stepParameters);

            MakeSoftness2D(contactHertz, dampingRatio, h, contactSoftness);
            MakeSoftness2D(2 * contactHertz, dampingRatio, h, staticSoftness);

            stepNumber += 1;
            for (let bodyIndex = 0; bodyIndex < bodies.length; bodyIndex += 1) {
                const body = bodies[bodyIndex];
                stamps.set(body, stepNumber);
                if (!IsActiveBody(body)) {
                    continue;
                }
                body.center0.x = body.center.x;
                body.center0.y = body.center.y;
                body.rotation0.c = body.transform.q.c;
                body.rotation0.s = body.transform.q.s;
                body.deltaPosition.x = 0;
                body.deltaPosition.y = 0;
                body.deltaRotation.c = 1;
                body.deltaRotation.s = 0;
            }

            const constraintCount = PrepareContactConstraints2D(
                contacts,
                stamps,
                stepNumber,
                constraints,
                contactSoftness,
                staticSoftness,
                settings.enableWarmStarting ?? DefaultWorldSettings2D.enableWarmStarting,
                contactPreparation,
            );

            for (let subStepIndex = 0; subStepIndex < subStepCount; subStepIndex += 1) {
                IntegrateVelocities(bodies, gravity, h);
                WarmStartContactConstraints2D(constraints, constraintCount);
                PushContactConstraints2D(
                    constraints,
                    constraintCount,
                    inverseH,
                    contactSpeed,
                );
                IntegratePositions(bodies, stepParameters);
                SolveContactConstraints2D(constraints, constraintCount, inverseH);
            }

            if (contactPreparation.anyRestitution) {
                for (let iteration = 0; iteration < restitutionIterations; iteration += 1) {
                    ApplyContactRestitution2D(
                        constraints,
                        constraintCount,
                        inverseH,
                        restitutionThreshold,
                        settings.enableRestitutionPropagation ??
                            DefaultWorldSettings2D.enableRestitutionPropagation,
                    );
                }
            }

            StoreContactImpulses2D(constraints, constraintCount);
            FinalizeBodies(
                bodies,
                settings.enableSleep ?? DefaultWorldSettings2D.enableSleep,
                deltaTime,
                inverseDeltaTime,
            );
        },
    };
}

function ResolveStepParameters(settings, deltaTime, out) {
    const subStepCount = settings.subStepCount ?? DefaultWorldSettings2D.subStepCount;
    const h = deltaTime / subStepCount;
    const inverseH = subStepCount / deltaTime;
    const inverseDeltaTime = 1 / deltaTime;
    const gravity = settings.gravity ?? DefaultWorldSettings2D.gravity;
    const contactHertz = Math.min(
        settings.contactHertz ?? DefaultWorldSettings2D.contactHertz,
        0.125 * inverseH,
    );
    const dampingRatio = settings.contactDampingRatio ??
        DefaultWorldSettings2D.contactDampingRatio;
    const contactSpeed = settings.contactSpeed ?? DefaultWorldSettings2D.contactSpeed;
    const maximumLinearSpeed = settings.maximumLinearSpeed ??
        DefaultWorldSettings2D.maximumLinearSpeed;
    const restitutionThreshold = settings.restitutionThreshold ??
        DefaultWorldSettings2D.restitutionThreshold;
    const restitutionIterations = settings.restitutionIterations ??
        DefaultWorldSettings2D.restitutionIterations;

    out.subStepCount = subStepCount;
    out.h = h;
    out.inverseH = inverseH;
    out.inverseDeltaTime = inverseDeltaTime;
    out.gravity = gravity;
    out.contactHertz = contactHertz;
    out.dampingRatio = dampingRatio;
    out.contactSpeed = contactSpeed;
    out.maximumLinearSpeed = maximumLinearSpeed;
    out.restitutionThreshold = restitutionThreshold;
    out.restitutionIterations = restitutionIterations;
    return out;
}

function IntegrateVelocities(bodies, gravity, h) {
    for (let bodyIndex = 0; bodyIndex < bodies.length; bodyIndex += 1) {
        const body = bodies[bodyIndex];
        if (!IsActiveBody(body) || body.bodyType !== "dynamic") {
            continue;
        }

        const linearDamping = 1 / (1 + h * body.linearDamping);
        const angularDamping = 1 / (1 + h * body.angularDamping);
        body.linearVelocity.x = h * body.inverseMass * body.force.x +
            h * gravity.x * body.gravityScale +
            linearDamping * body.linearVelocity.x;
        body.linearVelocity.y = h * body.inverseMass * body.force.y +
            h * gravity.y * body.gravityScale +
            linearDamping * body.linearVelocity.y;
        body.angularVelocity = h * body.inverseInertia * body.torque +
            angularDamping * body.angularVelocity;
    }
}

function IntegratePositions(bodies, parameters) {
    const { h, maximumLinearSpeed, inverseDeltaTime } = parameters;
    const maximumAngularSpeed = MaxRotation2D * inverseDeltaTime;
    const maximumLinearSpeedSquared = maximumLinearSpeed * maximumLinearSpeed;

    for (let bodyIndex = 0; bodyIndex < bodies.length; bodyIndex += 1) {
        const body = bodies[bodyIndex];
        if (!IsActiveBody(body)) {
            continue;
        }
        if (body.bodyType === "dynamic") {
            const speedSquared = body.linearVelocity.x * body.linearVelocity.x +
                body.linearVelocity.y * body.linearVelocity.y;
            if (speedSquared > maximumLinearSpeedSquared) {
                const scale = maximumLinearSpeed / Math.sqrt(speedSquared);
                body.linearVelocity.x *= scale;
                body.linearVelocity.y *= scale;
            }
            if (body.fixedRotation) {
                body.angularVelocity = 0;
            } else if (Math.abs(body.angularVelocity) > maximumAngularSpeed) {
                body.angularVelocity = Math.sign(body.angularVelocity) * maximumAngularSpeed;
            }
        }

        body.deltaPosition.x += h * body.linearVelocity.x;
        body.deltaPosition.y += h * body.linearVelocity.y;
        IntegrateRotation2D(
            body.deltaRotation,
            h * body.angularVelocity,
            body.deltaRotation,
        );
    }
}

function FinalizeBodies(bodies, enableSleep, deltaTime, inverseDeltaTime) {
    for (let bodyIndex = 0; bodyIndex < bodies.length; bodyIndex += 1) {
        const body = bodies[bodyIndex];
        if (!IsActiveBody(body)) {
            continue;
        }
        body.center.x = body.center0.x + body.deltaPosition.x;
        body.center.y = body.center0.y + body.deltaPosition.y;

        let rotationC = body.deltaRotation.c * body.rotation0.c -
            body.deltaRotation.s * body.rotation0.s;
        let rotationS = body.deltaRotation.s * body.rotation0.c +
            body.deltaRotation.c * body.rotation0.s;
        const magnitude = Math.sqrt(rotationC * rotationC + rotationS * rotationS);
        const inverseMagnitude = magnitude > 0 ? 1 / magnitude : 0;
        rotationC *= inverseMagnitude;
        rotationS *= inverseMagnitude;
        body.transform.q.c = rotationC;
        body.transform.q.s = rotationS;
        body.transform.p.x = body.center.x -
            (rotationC * body.localCenter.x - rotationS * body.localCenter.y);
        body.transform.p.y = body.center.y -
            (rotationS * body.localCenter.x + rotationC * body.localCenter.y);

        const maxVelocity = Math.sqrt(
            body.linearVelocity.x * body.linearVelocity.x +
            body.linearVelocity.y * body.linearVelocity.y,
        ) + Math.abs(body.angularVelocity) * body.maxExtent;
        const maxDeltaPosition = Math.sqrt(
            body.deltaPosition.x * body.deltaPosition.x +
            body.deltaPosition.y * body.deltaPosition.y,
        ) + Math.abs(body.deltaRotation.s) * body.maxExtent;
        const sleepVelocity = Math.max(maxVelocity, 0.5 * inverseDeltaTime * maxDeltaPosition);

        if (!enableSleep || !body.allowSleep || sleepVelocity > body.sleepThreshold) {
            body.sleepTime = 0;
        } else {
            body.sleepTime += deltaTime;
        }

        body.force.x = 0;
        body.force.y = 0;
        body.torque = 0;
        body.deltaPosition.x = 0;
        body.deltaPosition.y = 0;
        body.deltaRotation.c = 1;
        body.deltaRotation.s = 0;
    }
}

function IsActiveBody(body) {
    return body.bodyType !== "static" && body.isAwake !== false;
}

function ValidateStepInputs(bodies, contacts, settings, deltaTime) {
    if (!Array.isArray(bodies)) {
        throw new TypeError("Bodies must be an array.");
    }
    if (!Array.isArray(contacts)) {
        throw new TypeError("Contacts must be an array.");
    }
    if (settings === null || typeof settings !== "object") {
        throw new TypeError("World settings must be an object.");
    }
    if (!Number.isFinite(deltaTime) || deltaTime < 0) {
        throw new RangeError("Delta time must be a non-negative finite number.");
    }

    const subStepCount = settings.subStepCount ?? DefaultWorldSettings2D.subStepCount;
    if (!Number.isInteger(subStepCount) || subStepCount < 1) {
        throw new RangeError("World sub-step count must be a positive integer.");
    }
}
