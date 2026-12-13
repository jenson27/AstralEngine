// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import { AabbOverlaps2D, InvMulTransforms2D, RotateVector2D, TransformPoint2D } from "../physics-math-2d.js";
import {
    CollideShapes2D,
    GetContactOrder2D,
} from "./physics-manifold-2d.js";
import {
    CreateLocalManifold2D,
    CreateManifold2D,
    CreateTransform2D,
} from "../physics-types-2d.js";

function CompareContacts(contactA, contactB) {
    const contactALow = Math.min(contactA.colliderA.id, contactA.colliderB.id);
    const contactBLow = Math.min(contactB.colliderA.id, contactB.colliderB.id);
    if (contactALow !== contactBLow) {
        return contactALow - contactBLow;
    }

    const contactAHigh = Math.max(contactA.colliderA.id, contactA.colliderB.id);
    const contactBHigh = Math.max(contactB.colliderA.id, contactB.colliderB.id);
    return contactAHigh - contactBHigh;
}

export function CreateContactPipeline2D() {
    const contactsByKey = new Map();
    const contacts = [];
    const endedContactBuffers = [[], []];
    const state = { contactsByKey, contacts };
    const relativeTransform = CreateTransform2D();
    const localManifold = CreateLocalManifold2D();
    const worldPoint = { x: 0, y: 0 };
    const oldPointIds = [0, 0];
    const oldNormalImpulses = [0, 0];
    const oldTangentImpulses = [0, 0];
    let endedContactBufferIndex = 0;

    function ResetManifoldPoint(point) {
        point.anchorA.x = 0;
        point.anchorA.y = 0;
        point.anchorB.x = 0;
        point.anchorB.y = 0;
        point.separation = 0;
        point.normalImpulse = 0;
        point.tangentImpulse = 0;
        point.totalNormalImpulse = 0;
        point.normalVelocity = 0;
        point.baseSeparation = 0;
        point.id = 0;
        point.persisted = false;
    }

    function UpdateContactManifold(contact) {
        const manifold = contact.manifold;
        const oldPointCount = manifold.pointCount;
        for (let index = 0; index < oldPointCount; index += 1) {
            const point = manifold.points[index];
            oldPointIds[index] = point.id;
            oldNormalImpulses[index] = point.normalImpulse;
            oldTangentImpulses[index] = point.tangentImpulse;
        }

        InvMulTransforms2D(
            contact.bodyA.transform,
            contact.bodyB.transform,
            relativeTransform,
        );
        CollideShapes2D(
            contact.colliderA.geometry,
            contact.colliderB.geometry,
            relativeTransform,
            localManifold,
        );

        RotateVector2D(contact.bodyA.transform.q, localManifold.normal, manifold.normal);
        manifold.pointCount = localManifold.pointCount;
        for (let index = 0; index < manifold.points.length; index += 1) {
            ResetManifoldPoint(manifold.points[index]);
        }

        for (let index = 0; index < localManifold.pointCount; index += 1) {
            const localPoint = localManifold.points[index];
            const point = manifold.points[index];
            TransformPoint2D(contact.bodyA.transform, localPoint.point, worldPoint);
            point.anchorA.x = worldPoint.x - contact.bodyA.center.x;
            point.anchorA.y = worldPoint.y - contact.bodyA.center.y;
            point.anchorB.x = worldPoint.x - contact.bodyB.center.x;
            point.anchorB.y = worldPoint.y - contact.bodyB.center.y;
            point.separation = localPoint.separation;
            point.baseSeparation = localPoint.separation;
            point.id = localPoint.id;

            for (let oldIndex = 0; oldIndex < oldPointCount; oldIndex += 1) {
                if (oldPointIds[oldIndex] === point.id) {
                    point.persisted = true;
                    if (!contact.isTrigger) {
                        point.normalImpulse = oldNormalImpulses[oldIndex];
                        point.tangentImpulse = oldTangentImpulses[oldIndex];
                    }
                    break;
                }
            }
        }
    }

    function IsAwakeNonStatic(body) {
        if (body.bodyType === "static") {
            return false;
        }
        if (body.bodyType === "kinematic") {
            return true;
        }
        return body.bodyType === "dynamic" && body.isAwake !== false;
    }

    function DestroyContactAt(index) {
        const contact = contacts[index];
        contactsByKey.delete(contact.key);
        contacts.splice(index, 1);

        const wasTouching = contact.touching;
        contact.touching = false;
        contact.startedTouching = false;
        contact.stoppedTouching = wasTouching;
        if (wasTouching) {
            endedContactBuffers[endedContactBufferIndex].push(contact);
        }
    }

    function AddContact(colliderA, colliderB) {
        const order = GetContactOrder2D(
            colliderA.geometry.type,
            colliderB.geometry.type,
        );
        if (order === 0) {
            return;
        }
        if (order < 0) {
            const swap = colliderA;
            colliderA = colliderB;
            colliderB = swap;
        }

        const lowerId = Math.min(colliderA.id, colliderB.id);
        const higherId = Math.max(colliderA.id, colliderB.id);
        const key = String(lowerId) + ":" + String(higherId);
        if (contactsByKey.has(key)) {
            return;
        }

        const contact = {
            key,
            colliderA,
            colliderB,
            bodyA: colliderA.body,
            bodyB: colliderB.body,
            manifold: CreateManifold2D(),
            friction: Math.sqrt(colliderA.friction * colliderB.friction),
            restitution: Math.max(colliderA.restitution, colliderB.restitution),
            isTrigger: colliderA.isTrigger || colliderB.isTrigger,
            touching: false,
            startedTouching: false,
            stoppedTouching: false,
        };
        contactsByKey.set(key, contact);

        let insertIndex = contacts.length;
        while (
            insertIndex > 0 &&
            CompareContacts(contact, contacts[insertIndex - 1]) < 0
        ) {
            insertIndex -= 1;
        }
        contacts.splice(insertIndex, 0, contact);
    }

    function UpdatePairs(broadphase) {
        if (broadphase === null || typeof broadphase?.FindNewPairs !== "function") {
            throw new TypeError("Broadphase must provide FindNewPairs.");
        }
        broadphase.FindNewPairs(AddContact, state);
    }

    function Collide() {
        for (let index = 0; index < contacts.length; index += 1) {
            contacts[index].startedTouching = false;
            contacts[index].stoppedTouching = false;
        }

        let index = 0;
        while (index < contacts.length) {
            const contact = contacts[index];
            if (!AabbOverlaps2D(contact.colliderA.fatAabb, contact.colliderB.fatAabb)) {
                DestroyContactAt(index);
                continue;
            }
            if (
                !IsAwakeNonStatic(contact.bodyA) &&
                !IsAwakeNonStatic(contact.bodyB)
            ) {
                index += 1;
                continue;
            }

            const wasTouching = contact.touching;
            UpdateContactManifold(contact);
            let touching = contact.manifold.pointCount > 0;
            if (contact.isTrigger) {
                touching = false;
                for (let pointIndex = 0; pointIndex < contact.manifold.pointCount; pointIndex += 1) {
                    if (contact.manifold.points[pointIndex].separation < 0) {
                        touching = true;
                        break;
                    }
                }
            }
            contact.touching = touching;
            contact.startedTouching = !wasTouching && touching;
            contact.stoppedTouching = wasTouching && !touching;
            index += 1;
        }
    }

    function RemoveCollider(collider) {
        if (collider === null || typeof collider !== "object") {
            throw new TypeError("Collider must be an object.");
        }
        let index = 0;
        while (index < contacts.length) {
            const contact = contacts[index];
            if (contact.colliderA === collider || contact.colliderB === collider) {
                DestroyContactAt(index);
            } else {
                index += 1;
            }
        }
    }

    function GetContacts() {
        return contacts;
    }

    /** Returned arrays are reused; consume each array before the next drain. */
    function DrainEndedContacts() {
        const drained = endedContactBuffers[endedContactBufferIndex];
        endedContactBufferIndex = 1 - endedContactBufferIndex;
        endedContactBuffers[endedContactBufferIndex].length = 0;
        return drained;
    }

    function Clear() {
        contactsByKey.clear();
        contacts.length = 0;
        endedContactBuffers[0].length = 0;
        endedContactBuffers[1].length = 0;
        endedContactBufferIndex = 0;
    }

    return {
        UpdatePairs,
        Collide,
        RemoveCollider,
        GetContacts,
        DrainEndedContacts,
        Clear,
    };
}
