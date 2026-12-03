import { PhysicsBodyType } from "../components/physics-body-3d.js";
import { ValidateColliderShape3D } from "../components/collider-set-3d.js";

const POSITION_SLOP = 0.001;
const POSITION_CORRECTION = 1;

function Add(left, right) {
    return [left[0] + right[0], left[1] + right[1], left[2] + right[2]];
}

function Subtract(left, right) {
    return [left[0] - right[0], left[1] - right[1], left[2] - right[2]];
}

function Dot(left, right) {
    return left[0] * right[0] + left[1] * right[1] + left[2] * right[2];
}

function Scale(vector, amount) {
    return [vector[0] * amount, vector[1] * amount, vector[2] * amount];
}

function Length(vector) {
    return Math.sqrt(Dot(vector, vector));
}

function Normalize(vector, fallback = [1, 0, 0]) {
    const length = Length(vector);
    return length > 0 ? Scale(vector, 1 / length) : [...fallback];
}

function GetInverseMass(body) {
    return body.bodyType === PhysicsBodyType.Dynamic ? 1 / body.mass : 0;
}

function CreateShapeProxy(body, collider, colliderIndex) {
    ValidateColliderShape3D(collider, colliderIndex);
    const center = Add(body.position, collider.offset ?? [0, 0, 0]);
    if (collider.shape === "sphere") {
        const radius = collider.radius;
        return {
            body,
            shape: collider,
            center,
            minimum: center.map((value) => value - radius),
            maximum: center.map((value) => value + radius),
        };
    }

    const halfExtents = collider.halfExtents;
    return {
        body,
        shape: collider,
        center,
        minimum: center.map((value, axis) => value - halfExtents[axis]),
        maximum: center.map((value, axis) => value + halfExtents[axis]),
    };
}

function OverlapsOnAllAxes(left, right) {
    for (let axis = 0; axis < 3; axis += 1) {
        if (
            left.maximum[axis] < right.minimum[axis] ||
            right.maximum[axis] < left.minimum[axis]
        ) {
            return false;
        }
    }
    return true;
}

function FindSphereSphereContact(left, right) {
    const delta = Subtract(right.center, left.center);
    const distance = Length(delta);
    const radiusSum = left.shape.radius + right.shape.radius;
    if (distance >= radiusSum) {
        return null;
    }

    return {
        normal: Normalize(delta),
        penetration: radiusSum - distance,
    };
}

function FindBoxBoxContact(left, right) {
    const centerDelta = Subtract(right.center, left.center);
    const overlaps = left.shape.halfExtents.map(
        (halfExtent, axis) =>
            halfExtent + right.shape.halfExtents[axis] -
            Math.abs(centerDelta[axis]),
    );

    if (overlaps.some((overlap) => overlap <= 0)) {
        return null;
    }

    let axis = 0;
    if (overlaps[1] < overlaps[axis]) {
        axis = 1;
    }
    if (overlaps[2] < overlaps[axis]) {
        axis = 2;
    }

    const normal = [0, 0, 0];
    normal[axis] = centerDelta[axis] < 0 ? -1 : 1;
    return { normal, penetration: overlaps[axis] };
}

function FindSphereBoxContact(sphere, box) {
    const relativeCenter = Subtract(sphere.center, box.center);
    const closestPoint = relativeCenter.map((value, axis) =>
        Math.max(
            -box.shape.halfExtents[axis],
            Math.min(value, box.shape.halfExtents[axis]),
        ),
    );
    const sphereToBox = Subtract(closestPoint, relativeCenter);
    const distance = Length(sphereToBox);

    if (distance > 0) {
        if (distance >= sphere.shape.radius) {
            return null;
        }
        return {
            normal: Normalize(sphereToBox),
            penetration: sphere.shape.radius - distance,
        };
    }

    let nearestAxis = 0;
    let nearestDistance = Infinity;
    let outwardSign = 1;
    for (let axis = 0; axis < 3; axis += 1) {
        const positiveDistance =
            box.shape.halfExtents[axis] - relativeCenter[axis];
        const negativeDistance =
            box.shape.halfExtents[axis] + relativeCenter[axis];
        const axisDistance = Math.min(positiveDistance, negativeDistance);
        if (axisDistance < nearestDistance) {
            nearestDistance = axisDistance;
            nearestAxis = axis;
            outwardSign = positiveDistance < negativeDistance ? 1 : -1;
        }
    }

    const normal = [0, 0, 0];
    normal[nearestAxis] = -outwardSign;
    return {
        normal,
        penetration: sphere.shape.radius + nearestDistance,
    };
}

function FindContact(left, right) {
    if (left.shape.shape === "sphere" && right.shape.shape === "sphere") {
        return FindSphereSphereContact(left, right);
    }
    if (left.shape.shape === "box" && right.shape.shape === "box") {
        return FindBoxBoxContact(left, right);
    }
    if (left.shape.shape === "sphere") {
        return FindSphereBoxContact(left, right);
    }

    const contact = FindSphereBoxContact(right, left);
    return contact
        ? { ...contact, normal: Scale(contact.normal, -1) }
        : null;
}

function FindContacts(bodies) {
    const proxies = bodies.flatMap((body) =>
        body.colliders.map((collider, colliderIndex) =>
            CreateShapeProxy(body, collider, colliderIndex),
        ),
    );
    proxies.sort((left, right) => left.minimum[0] - right.minimum[0]);

    const contacts = [];
    for (let leftIndex = 0; leftIndex < proxies.length; leftIndex += 1) {
        const left = proxies[leftIndex];
        for (
            let rightIndex = leftIndex + 1;
            rightIndex < proxies.length;
            rightIndex += 1
        ) {
            const right = proxies[rightIndex];
            if (right.minimum[0] > left.maximum[0]) {
                break;
            }
            if (
                left.body.entityId === right.body.entityId ||
                (left.body.bodyType === PhysicsBodyType.Static &&
                    right.body.bodyType === PhysicsBodyType.Static) ||
                !OverlapsOnAllAxes(left, right)
            ) {
                continue;
            }

            const contact = FindContact(left, right);
            if (contact) {
                contacts.push({
                    left: left.body,
                    right: right.body,
                    ...contact,
                });
            }
        }
    }
    return contacts;
}

function ResolveContact(contact) {
    const inverseMassLeft = GetInverseMass(contact.left);
    const inverseMassRight = GetInverseMass(contact.right);
    const inverseMassSum = inverseMassLeft + inverseMassRight;
    if (inverseMassSum === 0) {
        return;
    }

    const correction =
        (Math.max(contact.penetration - POSITION_SLOP, 0) *
            POSITION_CORRECTION) /
        inverseMassSum;
    for (let axis = 0; axis < 3; axis += 1) {
        contact.left.position[axis] -=
            contact.normal[axis] * correction * inverseMassLeft;
        contact.right.position[axis] +=
            contact.normal[axis] * correction * inverseMassRight;
    }

    const relativeVelocity = Subtract(
        contact.right.linearVelocity,
        contact.left.linearVelocity,
    );
    const velocityAlongNormal = Dot(relativeVelocity, contact.normal);
    if (velocityAlongNormal >= 0) {
        return;
    }

    const impulseMagnitude = -velocityAlongNormal / inverseMassSum;
    for (let axis = 0; axis < 3; axis += 1) {
        const impulse = contact.normal[axis] * impulseMagnitude;
        contact.left.linearVelocity[axis] -= impulse * inverseMassLeft;
        contact.right.linearVelocity[axis] += impulse * inverseMassRight;
    }
}

export function ResolveCollisions(bodies) {
    const contacts = FindContacts(bodies);
    for (const contact of contacts) {
        ResolveContact(contact);
    }
}
