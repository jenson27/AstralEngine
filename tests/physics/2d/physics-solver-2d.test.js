import assert from "node:assert/strict";
import test from "node:test";

import { DefaultWorldSettings2D } from "../../../src/physics/2d/physics-types-2d.js";
import { CreateSolver2D } from "../../../src/physics/2d/dynamics/physics-solver-2d.js";

function CreateBody(overrides = {}) {
    const body = {
        entityId: "body",
        bodyType: "dynamic",
        transform: { p: { x: 0, y: 0 }, q: { c: 1, s: 0 } },
        center: { x: 0, y: 0 },
        localCenter: { x: 0, y: 0 },
        center0: { x: 0, y: 0 },
        rotation0: { c: 1, s: 0 },
        linearVelocity: { x: 0, y: 0 },
        angularVelocity: 0,
        force: { x: 0, y: 0 },
        torque: 0,
        deltaPosition: { x: 0, y: 0 },
        deltaRotation: { c: 1, s: 0 },
        mass: 1,
        inverseMass: 1,
        inertia: 1,
        inverseInertia: 1,
        gravityScale: 1,
        linearDamping: 0,
        angularDamping: 0,
        fixedRotation: false,
        allowSleep: true,
        sleepThreshold: 0.05,
        sleepTime: 0,
        isAwake: true,
        maxExtent: 0.5,
    };
    return Object.assign(body, overrides);
}

function CreateStaticGround() {
    return {
        bodyType: "static",
        center: { x: 0, y: 0 },
        linearVelocity: { x: 0, y: 0 },
        angularVelocity: 0,
        inverseMass: 0,
        inverseInertia: 0,
        deltaPosition: { x: 0, y: 0 },
        deltaRotation: { c: 1, s: 0 },
    };
}

function CreateGroundContact(ground, body, friction, restitution = 0) {
    const contact = {
        bodyA: ground,
        bodyB: body,
        friction,
        restitution,
        isTrigger: false,
        touching: true,
        manifold: {
            normal: { x: 0, y: 1 },
            pointCount: 0,
            points: [
                CreateManifoldPoint(),
                CreateManifoldPoint(),
            ],
        },
    };
    return contact;
}

function CreateManifoldPoint() {
    return {
        anchorA: { x: 0, y: 0 },
        anchorB: { x: 0, y: 0 },
        separation: 0,
        normalImpulse: 0,
        tangentImpulse: 0,
        totalNormalImpulse: 0,
        normalVelocity: 0,
    };
}

function UpdateBoxGroundManifold(contact, groundY, halfWidth, halfHeight) {
    const body = contact.bodyB;
    const rotation = body.transform.q;
    contact.manifold.pointCount = 2;

    for (let i = 0; i < 2; i += 1) {
        const localX = i === 0 ? -halfWidth : halfWidth;
        const point = contact.manifold.points[i];
        const anchorBX = rotation.c * localX - rotation.s * halfHeight;
        const anchorBY = rotation.s * localX - rotation.c * halfHeight;
        const worldX = body.center.x + anchorBX;
        const worldY = body.center.y + anchorBY;
        point.anchorA.x = worldX;
        point.anchorA.y = groundY;
        point.anchorB.x = anchorBX;
        point.anchorB.y = anchorBY;
        point.separation = worldY - groundY;
    }
}

function UpdateCircleGroundManifold(contact, groundY, radius) {
    const body = contact.bodyB;
    const point = contact.manifold.points[0];
    contact.manifold.pointCount = body.center.y - radius - groundY <= 0.1 ? 1 : 0;
    point.anchorA.x = body.center.x;
    point.anchorA.y = groundY;
    point.anchorB.x = 0;
    point.anchorB.y = -radius;
    point.separation = body.center.y - radius - groundY;
}

test("free fall integrates gravity over substeps", () => {
    const solver = CreateSolver2D();
    const body = CreateBody();
    const deltaTime = 1 / 60;
    const stepCount = 10;
    const settings = {
        ...DefaultWorldSettings2D,
        gravity: { x: 0, y: -9.81 },
        enableSleep: false,
    };

    for (let i = 0; i < stepCount; i += 1) {
        solver.Step([body], [], settings, deltaTime);
    }

    const expectedVelocity = settings.gravity.y * stepCount * deltaTime;
    assert.ok(Math.abs(body.linearVelocity.y - expectedVelocity) < 1e-9);
});

test("dynamic damping is applied once per substep", () => {
    const solver = CreateSolver2D();
    const deltaTime = 1 / 60;
    const subStepCount = 5;
    const initialVelocity = { x: 4, y: -3 };
    const initialAngularVelocity = 1.25;
    const linearDamping = 2.5;
    const angularDamping = 1.5;
    const body = CreateBody({
        linearVelocity: { ...initialVelocity },
        angularVelocity: initialAngularVelocity,
        linearDamping,
        angularDamping,
    });
    const settings = {
        ...DefaultWorldSettings2D,
        gravity: { x: 0, y: 0 },
        subStepCount,
        enableSleep: false,
    };

    solver.Step([body], [], settings, deltaTime);

    let dampingFactor = 1;
    const h = deltaTime / subStepCount;
    for (let i = 0; i < subStepCount; i += 1) {
        dampingFactor *= 1 / (1 + h * linearDamping);
    }
    assert.ok(Math.abs(body.linearVelocity.x - initialVelocity.x * dampingFactor) < 1e-9);
    assert.ok(Math.abs(body.linearVelocity.y - initialVelocity.y * dampingFactor) < 1e-9);

    let angularDampingFactor = 1;
    for (let i = 0; i < subStepCount; i += 1) {
        angularDampingFactor *= 1 / (1 + h * angularDamping);
    }
    assert.ok(
        Math.abs(body.angularVelocity - initialAngularVelocity * angularDampingFactor) < 1e-9,
    );
});

test("a one by one box rests on static ground without jitter or drift", () => {
    const solver = CreateSolver2D();
    const ground = CreateStaticGround();
    const body = CreateBody({
        center: { x: 0, y: 0.5 },
        transform: { p: { x: 0, y: 0.5 }, q: { c: 1, s: 0 } },
        inertia: 1 / 6,
        inverseInertia: 6,
        maxExtent: Math.sqrt(0.5),
    });
    const contact = CreateGroundContact(ground, body, 0.6);
    const settings = {
        ...DefaultWorldSettings2D,
        enableSleep: false,
    };
    const deltaTime = 1 / 60;

    for (let i = 0; i < 600; i += 1) {
        UpdateBoxGroundManifold(contact, 0, 0.5, 0.5);
        solver.Step([body], [contact], settings, deltaTime);
    }

    const speed = Math.hypot(body.linearVelocity.x, body.linearVelocity.y);
    assert.ok(speed < 1e-3, `final speed was ${speed}`);
    assert.ok(Math.abs(body.center.y - 0.5) <= 2 * 0.005);
    assert.ok(Math.abs(Math.atan2(body.transform.q.s, body.transform.q.c)) < 1e-3);
});

test("resting box contact impulses support its weight over one step", () => {
    const solver = CreateSolver2D();
    const ground = CreateStaticGround();
    const mass = 1;
    const gravity = 9.81;
    const deltaTime = 1 / 60;
    const body = CreateBody({
        center: { x: 0, y: 0.5 },
        transform: { p: { x: 0, y: 0.5 }, q: { c: 1, s: 0 } },
        mass,
        inverseMass: 1 / mass,
        inertia: mass / 6,
        inverseInertia: 6 / mass,
        maxExtent: Math.sqrt(0.5),
    });
    const contact = CreateGroundContact(ground, body, 0.6);
    UpdateBoxGroundManifold(contact, 0, 0.5, 0.5);
    solver.Step([body], [contact], {
        ...DefaultWorldSettings2D,
        gravity: { x: 0, y: -gravity },
        enableSleep: false,
    }, deltaTime);

    const impulse = contact.manifold.points[0].totalNormalImpulse +
        contact.manifold.points[1].totalNormalImpulse;
    const expectedImpulse = mass * gravity * deltaTime;
    assert.ok(Math.abs(impulse - expectedImpulse) <= 0.05 * expectedImpulse);
});

test("sliding box decelerates at the Coulomb friction rate", () => {
    const solver = CreateSolver2D();
    const ground = CreateStaticGround();
    const friction = 0.5;
    const gravity = 9.81;
    const deltaTime = 1 / 60;
    const stepCount = 30;
    const body = CreateBody({
        center: { x: 0, y: 0.5 },
        transform: { p: { x: 0, y: 0.5 }, q: { c: 1, s: 0 } },
        linearVelocity: { x: 3, y: 0 },
        inertia: 1 / 6,
        inverseInertia: 6,
        maxExtent: Math.sqrt(0.5),
    });
    const contact = CreateGroundContact(ground, body, friction);
    const settings = {
        ...DefaultWorldSettings2D,
        gravity: { x: 0, y: -gravity },
        enableSleep: false,
    };

    for (let i = 0; i < stepCount; i += 1) {
        UpdateBoxGroundManifold(contact, 0, 0.5, 0.5);
        solver.Step([body], [contact], settings, deltaTime);
    }

    const deceleration = (3 - body.linearVelocity.x) / (stepCount * deltaTime);
    assert.ok(Math.abs(deceleration - friction * gravity) <= 0.05 * friction * gravity);
});

test("circle restitution controls rebound without adding energy", () => {
    for (const restitution of [0, 1]) {
        const solver = CreateSolver2D();
        const ground = CreateStaticGround();
        const radius = 0.5;
        const gravity = 9.81;
        const deltaTime = 1 / 120;
        const body = CreateBody({
            center: { x: 0, y: 2 },
            transform: { p: { x: 0, y: 2 }, q: { c: 1, s: 0 } },
            maxExtent: radius,
        });
        const contact = CreateGroundContact(ground, body, 0, restitution);
        let impactSpeed = 0;
        let reboundSpeed = 0;

        for (let i = 0; i < 240; i += 1) {
            UpdateCircleGroundManifold(contact, 0, radius);
            if (contact.manifold.pointCount > 0 && body.linearVelocity.y < 0) {
                impactSpeed = Math.max(impactSpeed, -body.linearVelocity.y);
            }
            solver.Step([body], [contact], {
                ...DefaultWorldSettings2D,
                gravity: { x: 0, y: -gravity },
                restitutionThreshold: 0,
                enableSleep: false,
            }, deltaTime);
            if (body.linearVelocity.y > 0) {
                reboundSpeed = Math.max(reboundSpeed, body.linearVelocity.y);
            }
        }

        if (restitution === 0) {
            assert.ok(reboundSpeed < 1e-3, `zero restitution rebound speed was ${reboundSpeed}`);
        } else {
            assert.ok(reboundSpeed <= impactSpeed + 1e-9);
            assert.ok(reboundSpeed >= 0.95 * impactSpeed);
        }
    }
});

test("dynamic forces and torque integrate, then clear at the step end", () => {
    const solver = CreateSolver2D();
    const body = CreateBody({
        mass: 2,
        inverseMass: 0.5,
        inertia: 2,
        inverseInertia: 0.5,
        force: { x: 2, y: -3 },
        torque: 4,
        linearDamping: 0,
        angularDamping: 0,
    });
    const deltaTime = 0.02;

    solver.Step([body], [], {
        ...DefaultWorldSettings2D,
        gravity: { x: 0, y: 0 },
        subStepCount: 2,
        enableSleep: false,
    }, deltaTime);

    assert.ok(Math.abs(body.linearVelocity.x - 0.02) < 1e-12);
    assert.ok(Math.abs(body.linearVelocity.y + 0.03) < 1e-12);
    assert.ok(Math.abs(body.angularVelocity - 0.04) < 1e-12);
    assert.deepEqual(body.force, { x: 0, y: 0 });
    assert.equal(body.torque, 0);
    assert.deepEqual(body.center0, { x: 0, y: 0 });
    assert.deepEqual(body.rotation0, { c: 1, s: 0 });
    assert.ok(Math.abs(body.transform.p.x - 0.0003) < 1e-12);
    assert.ok(Math.abs(body.transform.p.y + 0.00045) < 1e-12);
});

test("kinematic body advances without changing its velocity", () => {
    const solver = CreateSolver2D();
    const body = CreateBody({
        bodyType: "kinematic",
        inverseMass: 0,
        inverseInertia: 0,
        linearVelocity: { x: 2, y: -1 },
        angularVelocity: 0.5,
        force: { x: 4, y: 3 },
        torque: 7,
        gravityScale: 1,
    });
    const deltaTime = 0.1;

    solver.Step([body], [], {
        ...DefaultWorldSettings2D,
        gravity: { x: 0, y: -9.81 },
        enableSleep: false,
    }, deltaTime);

    assert.deepEqual(body.linearVelocity, { x: 2, y: -1 });
    assert.equal(body.angularVelocity, 0.5);
    assert.ok(Math.abs(body.center.x - 0.2) < 1e-12);
    assert.ok(Math.abs(body.center.y + 0.1) < 1e-12);
    assert.deepEqual(body.force, { x: 0, y: 0 });
    assert.equal(body.torque, 0);
});

test("sleep time advances only when body motion is below its threshold", () => {
    const solver = CreateSolver2D();
    const body = CreateBody({ sleepTime: 0.2 });
    const deltaTime = 0.1;
    const settings = {
        ...DefaultWorldSettings2D,
        gravity: { x: 0, y: 0 },
        enableSleep: true,
    };

    solver.Step([body], [], settings, deltaTime);
    assert.ok(Math.abs(body.sleepTime - 0.3) < 1e-12);

    body.linearVelocity.x = 1;
    solver.Step([body], [], settings, deltaTime);
    assert.equal(body.sleepTime, 0);
});

test("a falling circle records its normal velocity before solving", () => {
    const solver = CreateSolver2D();
    const ground = CreateStaticGround();
    const deltaTime = 1 / 60;
    const body = CreateBody({
        center: { x: 0, y: 0.5 + 2 * deltaTime },
        transform: { p: { x: 0, y: 0.5 + 2 * deltaTime }, q: { c: 1, s: 0 } },
        linearVelocity: { x: 0, y: -2 },
    });
    const settings = {
        ...DefaultWorldSettings2D,
        gravity: { x: 0, y: 0 },
        enableSleep: false,
    };
    solver.Step([body], [], settings, deltaTime);
    const contact = CreateGroundContact(ground, body, 0);
    UpdateCircleGroundManifold(contact, 0, 0.5);
    assert.ok(Math.abs(body.center.y - 0.5) < 1e-12);
    const expected = (body.linearVelocity.x - ground.linearVelocity.x) * contact.manifold.normal.x +
        (body.linearVelocity.y - ground.linearVelocity.y) * contact.manifold.normal.y;

    solver.Step([body], [contact], settings, deltaTime);

    assert.equal(contact.manifold.points[0].normalVelocity, expected);
});

test("a freely spinning body keeps a unit rotation", () => {
    const solver = CreateSolver2D();
    const body = CreateBody({ angularVelocity: 10 });
    const settings = {
        ...DefaultWorldSettings2D,
        gravity: { x: 0, y: 0 },
        enableSleep: false,
    };

    for (let step = 0; step < 20000; step += 1) {
        solver.Step([body], [], settings, 1 / 60);
    }

    const { c, s } = body.transform.q;
    assert.ok(Math.abs(c * c + s * s - 1) <= 1e-14);
});

test("a dynamic partner outside the step acts as static ground", () => {
    const solver = CreateSolver2D();
    const partner = CreateBody({
        center: { x: 0, y: -0.5 },
        linearVelocity: { x: 3, y: 2 },
        angularVelocity: 1,
    });
    const body = CreateBody({
        center: { x: 0, y: 0.45 },
        transform: { p: { x: 0, y: 0.45 }, q: { c: 1, s: 0 } },
    });
    const contact = CreateGroundContact(partner, body, 0);
    UpdateCircleGroundManifold(contact, 0, 0.5);

    solver.Step([body], [contact], {
        ...DefaultWorldSettings2D,
        gravity: { x: 0, y: 0 },
        enableSleep: false,
    }, 1 / 60);

    assert.deepEqual(partner.linearVelocity, { x: 3, y: 2 });
    assert.equal(partner.angularVelocity, 1);
    assert.ok(body.center.y > 0.45);
});

test("a body removed from the next step acts as a static partner", () => {
    const solver = CreateSolver2D();
    const partner = CreateBody({ center: { x: 0, y: -0.5 } });
    const body = CreateBody({
        center: { x: 0, y: 0.45 },
        transform: { p: { x: 0, y: 0.45 }, q: { c: 1, s: 0 } },
    });
    const settings = {
        ...DefaultWorldSettings2D,
        gravity: { x: 0, y: 0 },
        enableSleep: false,
    };
    solver.Step([partner, body], [], settings, 1 / 60);
    partner.linearVelocity.x = 3;
    partner.linearVelocity.y = 2;
    partner.angularVelocity = 1;
    const contact = CreateGroundContact(partner, body, 0);
    UpdateCircleGroundManifold(contact, 0, 0.5);

    solver.Step([body], [contact], settings, 1 / 60);

    assert.deepEqual(partner.linearVelocity, { x: 3, y: 2 });
    assert.equal(partner.angularVelocity, 1);
    assert.ok(body.center.y > 0.45);
});
