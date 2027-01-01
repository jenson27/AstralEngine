import { PhysicsWorld2D } from "../../../src/physics/2d/physics-world-2d.js";

const deltaTime = 1 / 60;

function CreateBoxCollider(halfExtents) {
    return {
        shape: "box",
        halfExtents,
        radius: 0,
        friction: 0.6,
        restitution: 0,
    };
}

function CreateGoldenBodies() {
    return [
        {
            entityId: "ground",
            bodyType: "static",
            mass: 1,
            position: [0, 0],
            colliders: [
                {
                    shape: "segment",
                    point1: [-12, 0],
                    point2: [12, 0],
                    friction: 0.6,
                    restitution: 0,
                },
            ],
        },
        {
            entityId: "circle",
            bodyType: "dynamic",
            mass: 1,
            position: [-6, 2.5],
            allowSleep: false,
            colliders: [
                {
                    shape: "circle",
                    radius: 0.5,
                    friction: 0.6,
                    restitution: 0,
                },
            ],
        },
        {
            entityId: "capsule",
            bodyType: "dynamic",
            mass: 1,
            position: [-3, 2.25],
            allowSleep: false,
            colliders: [
                {
                    shape: "capsule",
                    center1: [-0.5, 0],
                    center2: [0.5, 0],
                    radius: 0.25,
                    friction: 0.6,
                    restitution: 0,
                },
            ],
        },
        {
            entityId: "box",
            bodyType: "dynamic",
            mass: 1,
            position: [0, 2.5],
            allowSleep: false,
            colliders: [CreateBoxCollider([0.5, 0.5])],
        },
        {
            entityId: "polygon",
            bodyType: "dynamic",
            mass: 1,
            position: [3, 2.5],
            allowSleep: false,
            colliders: [
                {
                    shape: "polygon",
                    vertices: [
                        [-0.5, -0.5],
                        [0.5, -0.5],
                        [0, 0.5],
                    ],
                    radius: 0,
                    friction: 0.6,
                    restitution: 0,
                },
            ],
        },
        {
            entityId: "trigger",
            bodyType: "static",
            mass: 1,
            position: [8, 1],
            colliders: [
                {
                    shape: "circle",
                    radius: 1,
                    isTrigger: true,
                    friction: 0.6,
                    restitution: 0,
                },
            ],
        },
        {
            entityId: "kinematic",
            bodyType: "kinematic",
            mass: 1,
            position: [6, 1],
            colliders: [CreateBoxCollider([0.25, 0.25])],
        },
    ];
}

function CaptureResult(result) {
    return {
        entityId: result.entityId,
        position: result.position.ToArray(),
        rotation: result.rotation,
        linearVelocity: result.linearVelocity.ToArray(),
        angularVelocity: result.angularVelocity,
    };
}

function CaptureKinematicPose(body) {
    return {
        entityId: body.entityId,
        position: [...body.position],
        rotation: body.rotation ?? 0,
    };
}

function CaptureEvent(step, event) {
    return {
        step,
        type: event.type,
        entityA: event.entityA,
        entityB: event.entityB,
        colliderA: event.colliderA,
        colliderB: event.colliderB,
        normal: event.normal.ToArray(),
        points: event.points.map((point) => ({
            position: point.position.ToArray(),
            penetration: point.penetration,
        })),
    };
}

export function RunGoldenScenario() {
    const bodies = CreateGoldenBodies();
    const kinematicBody = bodies.find(
        (body) => body.entityId === "kinematic",
    );
    const world = new PhysicsWorld2D();
    world.SynchronizeBodies(bodies);

    const results = {};
    const events = [];
    for (let step = 1; step <= 120; step += 1) {
        kinematicBody.position = [
            6 + 2 * step * deltaTime,
            1,
        ];
        world.SynchronizeBodies(bodies, deltaTime);

        const stepResults = world.Step(deltaTime).map(CaptureResult);
        if (step % 10 === 0) {
            results[step] = [
                ...stepResults,
                CaptureKinematicPose(kinematicBody),
            ];
        }
        for (const event of world.DrainEvents()) {
            events.push(CaptureEvent(step, event));
        }
    }

    return { results, events };
}
