// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import { Vector2 } from "../../math/vector2.js";

function CompareContactKeys(left, right) {
    return left.key < right.key ? -1 : left.key > right.key ? 1 : 0;
}

function CreateEventType(contact, phase) {
    return `${contact.isTrigger ? "trigger" : "contact"}-${phase}`;
}

export function CaptureContactEventSnapshot(contact, snapshot = null) {
    if (snapshot === null || snapshot === undefined) {
        snapshot = {
            key: contact.key,
            entityA: contact.bodyA.entityId,
            entityB: contact.bodyB.entityId,
            colliderA: contact.colliderA.colliderIndex,
            colliderB: contact.colliderB.colliderIndex,
            normal: new Vector2(),
            points: [
                { position: new Vector2(), penetration: 0 },
                { position: new Vector2(), penetration: 0 },
            ],
            pointCount: 0,
        };
    }

    const manifold = contact.manifold;
    snapshot.normal.Set(manifold.normal.x, manifold.normal.y);
    snapshot.pointCount = manifold.pointCount;
    for (let index = 0; index < manifold.pointCount; index += 1) {
        const manifoldPoint = manifold.points[index];
        const point = snapshot.points[index];
        point.position.Set(
            contact.bodyA.center.x + manifoldPoint.anchorA.x,
            contact.bodyA.center.y + manifoldPoint.anchorA.y,
        );
        point.penetration = Math.max(0, -manifoldPoint.separation);
    }
    return snapshot;
}

function CreateContactEvent(contact, phase, snapshots) {
    const snapshot = snapshots.get(contact) ?? CaptureContactEventSnapshot(contact);
    const points = [];
    for (let index = 0; index < snapshot.pointCount; index += 1) {
        const point = snapshot.points[index];
        points.push({
            position: point.position.Clone(),
            penetration: point.penetration,
        });
    }
    return {
        key: snapshot.key,
        entityA: snapshot.entityA,
        entityB: snapshot.entityB,
        colliderA: snapshot.colliderA,
        colliderB: snapshot.colliderB,
        normal: snapshot.normal.Clone(),
        points,
        type: CreateEventType(contact, phase),
    };
}

function SortEvents(events) {
    events.sort(CompareContactKeys);
    return events;
}

export function CreateCollisionEvents(
    contacts,
    endedContacts,
    snapshots = new Map(),
) {
    const currentEvents = [];
    const endedEvents = [];

    for (const contact of contacts) {
        if (contact.startedTouching) {
            currentEvents.push(CreateContactEvent(contact, "begin", snapshots));
        } else if (contact.touching) {
            currentEvents.push(CreateContactEvent(contact, "stay", snapshots));
        } else if (contact.stoppedTouching) {
            currentEvents.push(CreateContactEvent(contact, "end", snapshots));
        }
    }
    for (const contact of endedContacts) {
        if (contact.stoppedTouching) {
            endedEvents.push(CreateContactEvent(contact, "end", snapshots));
        }
    }

    SortEvents(currentEvents);
    SortEvents(endedEvents);
    const events = [...currentEvents, ...endedEvents];
    for (const event of events) {
        delete event.key;
    }
    return events;
}
