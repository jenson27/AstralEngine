// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import {
    CreateTransform2D,
} from "./physics-types-2d.js";
import { PhysicsBodyType } from "./physics-body-rules-2d.js";
import {
    NormalizeColliderShape2D,
    ValidateColliderShape2D,
} from "./physics-collider-rules-2d.js";
import {
    BuildColliderGeometry2D,
    ComputeMassData2D,
    ComputeShapeExtent2D,
} from "./shapes/physics-geometry-2d.js";
import { ValidatePhysicsBodyColliderSet2D } from "./physics-entity-rules-2d.js";
import {
    GetRotAngle2D,
    MakeRot2D,
    RelativeAngle2D,
    RotateVector2D,
} from "./physics-math-2d.js";
import { Huge2D, SleepThreshold2D } from "./physics-constants-2d.js";

function ValidateEntityId(entityId) {
    if (
        !(
            (typeof entityId === "string" && entityId.trim() !== "") ||
            Number.isSafeInteger(entityId)
        )
    ) {
        throw new TypeError(
            "Physics bodies must have a non-empty string or safe integer entity ID.",
        );
    }
}

function ValidateBodyDescriptorInput(body) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new TypeError("Physics bodies must be objects.");
    }
    ValidateEntityId(body.entityId);
    if (!Object.values(PhysicsBodyType).includes(body.bodyType)) {
        throw new TypeError(
            "Physics body type must be static, dynamic, or kinematic.",
        );
    }
    if (!Array.isArray(body.colliders) || body.colliders.length === 0) {
        throw new TypeError("Physics bodies must have at least one collider.");
    }
}

function NormalizeColliderDefinitions(colliders) {
    return colliders.map((collider, index) => {
        ValidateColliderShape2D(collider, index);
        return NormalizeColliderShape2D(collider);
    });
}

function HasColliderDataChanged(colliderDefinitions, currentBody) {
    return (
        !currentBody ||
        currentBody.colliderDefinitions !== colliderDefinitions
    );
}

const ZeroBodyVector2 = { x: 0, y: 0 };

function ReadBodyVector2(value, name) {
    const isArray = Array.isArray(value);
    const x = isArray ? value[0] : value?.x;
    const y = isArray ? value[1] : value?.y;
    if ((isArray && value.length !== 2) || !Number.isFinite(x) || !Number.isFinite(y)) {
        throw new TypeError(`${name} must contain two finite numbers.`);
    }
    return { x, y };
}

function CreateBodySettings(body, linearVelocity, angularVelocity) {
    const settings = {
        bodyType: body.bodyType,
        mass: body.mass,
        linearVelocity,
        angularVelocity,
        gravityScale: body.gravityScale ?? 1,
        linearDamping: body.linearDamping ?? 0,
        angularDamping: body.angularDamping ?? 0,
        fixedRotation: body.fixedRotation ?? false,
        allowSleep: body.allowSleep ?? true,
    };
    if (!Number.isFinite(settings.mass) || settings.mass <= 0) {
        throw new RangeError("Physics body mass must be greater than zero.");
    }
    if (!Number.isFinite(settings.angularVelocity)) {
        throw new RangeError("Physics body angular velocity must be a finite number.");
    }
    if (!Number.isFinite(settings.gravityScale)) {
        throw new RangeError("Physics body gravity scale must be a finite number.");
    }
    if (!Number.isFinite(settings.linearDamping) || settings.linearDamping < 0) {
        throw new RangeError("Physics body linear damping must be a non-negative finite number.");
    }
    if (!Number.isFinite(settings.angularDamping) || settings.angularDamping < 0) {
        throw new RangeError("Physics body angular damping must be a non-negative finite number.");
    }
    if (typeof settings.fixedRotation !== "boolean") {
        throw new TypeError("Physics body fixed rotation setting must be a boolean.");
    }
    if (typeof settings.allowSleep !== "boolean") {
        throw new TypeError("Physics body sleep setting must be a boolean.");
    }
    return settings;
}

function CreateBodyColliderData(body, currentBody) {
    const colliderDefinitions = body.colliders;
    const colliderDataChanged = HasColliderDataChanged(
        colliderDefinitions,
        currentBody,
    );
    const colliderShapes = colliderDataChanged
        ? NormalizeColliderDefinitions(colliderDefinitions)
        : currentBody.colliderShapes;
    if (
        body.bodyType === PhysicsBodyType.Dynamic &&
        (
            !currentBody ||
            currentBody.bodyType !== PhysicsBodyType.Dynamic ||
            colliderDataChanged
        )
    ) {
        ValidatePhysicsBodyColliderSet2D(body.bodyType, colliderShapes);
    }
    return { colliderDefinitions, colliderShapes, colliderDataChanged };
}

export function CreateBodyDescriptor(body, currentBody = null) {
    ValidateBodyDescriptorInput(body);

    const ownsDynamicPose =
        currentBody?.bodyType === PhysicsBodyType.Dynamic &&
        body.bodyType === PhysicsBodyType.Dynamic;
    const position = ReadBodyVector2(
        ownsDynamicPose ? currentBody.transform.p : body.position ?? ZeroBodyVector2,
        "Physics body position",
    );
    const rotation = ownsDynamicPose ? GetRotAngle2D(currentBody.transform.q) : body.rotation ?? 0;
    const linearVelocity = ReadBodyVector2(
        ownsDynamicPose ? currentBody.linearVelocity : body.linearVelocity ?? ZeroBodyVector2,
        "Physics body linear velocity",
    );
    const angularVelocity = ownsDynamicPose ? currentBody.angularVelocity : body.angularVelocity ?? 0;
    if (!Number.isFinite(rotation)) {
        throw new TypeError("Physics body rotation must be a finite number.");
    }

    const settings = CreateBodySettings(body, linearVelocity, angularVelocity);
    const {
        colliderDefinitions,
        colliderShapes,
        colliderDataChanged,
    } = CreateBodyColliderData(body, currentBody);
    const rotationValue = { c: 0, s: 0 };
    MakeRot2D(rotation, rotationValue);

    return {
        entityId: body.entityId,
        bodyType: body.bodyType,
        mass: body.mass,
        position,
        rotation: rotationValue,
        linearVelocity: settings.linearVelocity,
        angularVelocity: settings.angularVelocity,
        gravityScale: settings.gravityScale,
        linearDamping: settings.linearDamping,
        angularDamping: settings.angularDamping,
        fixedRotation: settings.fixedRotation,
        allowSleep: settings.allowSleep,
        colliderDefinitions,
        colliderShapes,
        colliderDataChanged,
    };
}

function CreateRuntimeCollider(body, definition, index, colliderIdCounter) {
    const collider = {
        id: colliderIdCounter.value,
        body,
        colliderIndex: index,
        definition,
        geometry: BuildColliderGeometry2D(definition),
        friction: definition.friction,
        restitution: definition.restitution,
        isTrigger: definition.isTrigger,
        layer: definition.layer,
        collisionMask: definition.collisionMask,
        aabb: null,
        fatAabb: null,
        aabbMargin: 0,
        proxyKey: -1,
        enlarged: false,
    };
    colliderIdCounter.value += 1;
    return collider;
}

function ComputeColliderExtents(colliders, localCenter, properties) {
    for (const collider of colliders) {
        const extent = { minExtent: 0, maxExtent: 0 };
        ComputeShapeExtent2D(collider.geometry, localCenter, extent);
        properties.minExtent = Math.min(properties.minExtent, extent.minExtent);
        properties.maxExtent = Math.max(properties.maxExtent, extent.maxExtent);
    }
}

function ComputeDynamicMassProperties(bodyType, mass, colliders, properties) {
    let totalArea = 0;
    for (const collider of colliders) {
        if (collider.isTrigger) {
            continue;
        }
        totalArea += ComputeMassData2D(collider.geometry, 1).mass;
    }

    if (bodyType === PhysicsBodyType.Dynamic && totalArea <= 0) {
        throw new RangeError(
            "Dynamic physics bodies need at least one non-trigger collider with positive area.",
        );
    }

    if (totalArea <= 0) {
        ComputeColliderExtents(colliders, properties.localCenter, properties);
        if (properties.minExtent === Huge2D) {
            properties.minExtent = 0;
        }
        return properties;
    }

    const density = mass / totalArea;
    for (const collider of colliders) {
        if (collider.isTrigger) {
            continue;
        }
        const data = ComputeMassData2D(collider.geometry, 1);
        properties.localCenter.x += data.mass * data.center.x / totalArea;
        properties.localCenter.y += data.mass * data.center.y / totalArea;
    }

    for (const collider of colliders) {
        if (collider.isTrigger) {
            continue;
        }
        const data = ComputeMassData2D(collider.geometry, density);
        const dx = data.center.x - properties.localCenter.x;
        const dy = data.center.y - properties.localCenter.y;
        properties.inertia += data.rotationalInertia + data.mass * (dx * dx + dy * dy);
    }

    ComputeColliderExtents(colliders, properties.localCenter, properties);
    return properties;
}

function ComputeMassProperties(bodyType, mass, colliders) {
    const properties = {
        localCenter: { x: 0, y: 0 },
        inertia: 0,
        minExtent: Huge2D,
        maxExtent: 0,
    };

    if (bodyType === PhysicsBodyType.Kinematic) {
        ComputeColliderExtents(colliders, properties.localCenter, properties);
        if (colliders.length === 0) {
            properties.minExtent = 0;
        }
        return properties;
    }

    if (bodyType !== PhysicsBodyType.Dynamic || colliders.length === 0) {
        return properties;
    }

    return ComputeDynamicMassProperties(bodyType, mass, colliders, properties);
}

function AssignColliders(body, descriptor, colliderIdCounter) {
    body.colliders = descriptor.colliderShapes.map((definition, index) =>
        CreateRuntimeCollider(body, definition, index, colliderIdCounter),
    );
    body.colliderShapes = descriptor.colliderShapes;
    body.colliderDefinitions = descriptor.colliderDefinitions;
}

export function GetBodyOrigin(body) {
    return { x: body.transform.p.x, y: body.transform.p.y };
}

export function UpdateInverseMassAndInertia(body) {
    if (body.bodyType !== PhysicsBodyType.Dynamic || body.isAwake === false) {
        body.inverseMass = 0;
        body.inverseInertia = 0;
        return;
    }
    body.inverseMass = 1 / body.mass;
    body.inverseInertia = body.fixedRotation || body.inertia <= 0
        ? 0
        : 1 / body.inertia;
}

export function WakeBody(body) {
    if (body.bodyType !== PhysicsBodyType.Dynamic) {
        return;
    }
    body.isAwake = true;
    body.sleepTime = 0;
    body.sleepGroupId = -1;
    UpdateInverseMassAndInertia(body);
}

export function CreateRuntimeBody(descriptor, colliderIdCounter) {
    const body = {
        entityId: descriptor.entityId,
        bodyType: descriptor.bodyType,
        transform: CreateTransform2D(),
        center: { x: 0, y: 0 },
        localCenter: { x: 0, y: 0 },
        center0: { x: 0, y: 0 },
        rotation0: { c: 1, s: 0 },
        linearVelocity: {
            x: descriptor.bodyType === PhysicsBodyType.Static
                ? 0
                : descriptor.linearVelocity.x,
            y: descriptor.bodyType === PhysicsBodyType.Static
                ? 0
                : descriptor.linearVelocity.y,
        },
        angularVelocity: descriptor.bodyType === PhysicsBodyType.Static
            ? 0
            : descriptor.angularVelocity,
        force: { x: 0, y: 0 },
        torque: 0,
        deltaPosition: { x: 0, y: 0 },
        deltaRotation: { c: 1, s: 0 },
        mass: descriptor.mass,
        inverseMass: 0,
        inertia: 0,
        inverseInertia: 0,
        gravityScale: descriptor.gravityScale,
        linearDamping: descriptor.linearDamping,
        angularDamping: descriptor.angularDamping,
        fixedRotation: descriptor.fixedRotation,
        allowSleep: descriptor.allowSleep,
        sleepThreshold: SleepThreshold2D,
        sleepTime: 0,
        isAwake: true,
        sleepGroupId: -1,
        minExtent: 0,
        maxExtent: 0,
        colliders: [],
        colliderShapes: descriptor.colliderShapes,
        colliderDefinitions: descriptor.colliderDefinitions,
        kinematicTarget: CreateTransform2D(),
    };

    body.transform.p.x = descriptor.position.x;
    body.transform.p.y = descriptor.position.y;
    body.transform.q.c = descriptor.rotation.c;
    body.transform.q.s = descriptor.rotation.s;
    body.kinematicTarget.p.x = descriptor.position.x;
    body.kinematicTarget.p.y = descriptor.position.y;
    body.kinematicTarget.q.c = descriptor.rotation.c;
    body.kinematicTarget.q.s = descriptor.rotation.s;
    AssignColliders(body, descriptor, colliderIdCounter);

    const properties = ComputeMassProperties(
        body.bodyType,
        body.mass,
        body.colliders,
    );
    body.localCenter.x = properties.localCenter.x;
    body.localCenter.y = properties.localCenter.y;
    body.inertia = properties.inertia;
    body.minExtent = properties.minExtent;
    body.maxExtent = properties.maxExtent;
    RotateVector2D(body.transform.q, body.localCenter, body.center);
    body.center.x += body.transform.p.x;
    body.center.y += body.transform.p.y;
    UpdateInverseMassAndInertia(body);
    return body;
}

function SynchronizeBodyMotionState(
    body,
    descriptor,
    deltaTime,
    oldCenter,
    oldRotation,
    rebuildMass,
) {
    if (body.bodyType === PhysicsBodyType.Static) {
        body.transform.p.x = descriptor.position.x;
        body.transform.p.y = descriptor.position.y;
        body.transform.q.c = descriptor.rotation.c;
        body.transform.q.s = descriptor.rotation.s;
        body.center.x = body.transform.p.x;
        body.center.y = body.transform.p.y;
        RotateVector2D(body.transform.q, body.localCenter, body.center);
        body.center.x += body.transform.p.x;
        body.center.y += body.transform.p.y;

        body.linearVelocity.x = 0;
        body.linearVelocity.y = 0;
        body.angularVelocity = 0;
    } else if (body.bodyType === PhysicsBodyType.Kinematic) {
        const targetCenter = { x: 0, y: 0 };
        RotateVector2D(descriptor.rotation, body.localCenter, targetCenter);
        targetCenter.x += descriptor.position.x;
        targetCenter.y += descriptor.position.y;

        if (Number.isFinite(deltaTime) && deltaTime > 0) {
            body.linearVelocity.x = (targetCenter.x - oldCenter.x) / deltaTime;
            body.linearVelocity.y = (targetCenter.y - oldCenter.y) / deltaTime;
            body.angularVelocity = RelativeAngle2D(
                oldRotation,
                descriptor.rotation,
            ) / deltaTime;
        } else {
            body.transform.p.x = descriptor.position.x;
            body.transform.p.y = descriptor.position.y;
            body.transform.q.c = descriptor.rotation.c;
            body.transform.q.s = descriptor.rotation.s;
            body.center.x = targetCenter.x;
            body.center.y = targetCenter.y;
            body.linearVelocity.x = 0;
            body.linearVelocity.y = 0;
            body.angularVelocity = 0;
        }
        body.kinematicTarget.p.x = descriptor.position.x;
        body.kinematicTarget.p.y = descriptor.position.y;
        body.kinematicTarget.q.c = descriptor.rotation.c;
        body.kinematicTarget.q.s = descriptor.rotation.s;
    } else {
        body.center.x = body.transform.p.x;
        body.center.y = body.transform.p.y;
        RotateVector2D(body.transform.q, body.localCenter, body.center);
        body.center.x += body.transform.p.x;
        body.center.y += body.transform.p.y;
        if (rebuildMass) {
            body.linearVelocity.x -= body.angularVelocity * (body.center.y - oldCenter.y);
            body.linearVelocity.y += body.angularVelocity * (body.center.x - oldCenter.x);
        }
    }
}

export function SynchronizeRuntimeBody(
    body,
    descriptor,
    deltaTime,
    colliderIdCounter,
) {
    const oldCenter = { x: body.center.x, y: body.center.y };
    const oldOrigin = GetBodyOrigin(body);
    const oldRotation = { c: body.transform.q.c, s: body.transform.q.s };
    const massChanged = body.mass !== descriptor.mass;
    const fixedRotationChanged = body.fixedRotation !== descriptor.fixedRotation;
    const rebuildMass = massChanged || fixedRotationChanged || descriptor.colliderDataChanged;

    body.mass = descriptor.mass;
    body.gravityScale = descriptor.gravityScale;
    body.linearDamping = descriptor.linearDamping;
    body.angularDamping = descriptor.angularDamping;
    body.fixedRotation = descriptor.fixedRotation;
    body.allowSleep = descriptor.allowSleep;
    if (descriptor.colliderDataChanged) {
        AssignColliders(body, descriptor, colliderIdCounter);
    }

    if (rebuildMass) {
        const properties = ComputeMassProperties(
            body.bodyType,
            body.mass,
            body.colliders,
        );
        body.localCenter.x = properties.localCenter.x;
        body.localCenter.y = properties.localCenter.y;
        body.inertia = properties.inertia;
        body.minExtent = properties.minExtent;
        body.maxExtent = properties.maxExtent;
    }
    body.colliderDefinitions = descriptor.colliderDefinitions;
    body.colliderShapes = descriptor.colliderShapes;

    SynchronizeBodyMotionState(
        body,
        descriptor,
        deltaTime,
        oldCenter,
        oldRotation,
        rebuildMass,
    );

    if (massChanged || fixedRotationChanged || descriptor.colliderDataChanged || !body.allowSleep) {
        WakeBody(body);
    }
    UpdateInverseMassAndInertia(body);
    return {
        poseChanged:
            oldOrigin.x !== descriptor.position.x ||
            oldOrigin.y !== descriptor.position.y ||
            Math.abs(oldRotation.c - descriptor.rotation.c) > 1e-8 ||
            Math.abs(oldRotation.s - descriptor.rotation.s) > 1e-8,
        colliderDataChanged: descriptor.colliderDataChanged,
    };
}
