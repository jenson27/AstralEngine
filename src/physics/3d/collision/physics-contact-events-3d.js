// Portions ported from Box3D v0.1.0 (https://github.com/erincatto/box3d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.


export function CreateContactCache(solvedContacts, skippedContacts, previousCache) {
    const cache = new Map();
    for (const contact of solvedContacts) {
        let points = cache.get(contact.key);
        if (!points) {
            points = [];
            cache.set(contact.key, points);
        }
        points.push({
            leftAnchor: contact.leftAnchor,
            rightAnchor: contact.rightAnchor,
            normal: contact.normal,
            normalImpulse: contact.normalImpulse,
            tangentImpulse: contact.tangentImpulse,
        });
    }
    for (const contact of skippedContacts) {
        if (cache.has(contact.key)) {
            continue;
        }
        const previousContacts = previousCache.get(contact.key);
        if (previousContacts) {
            cache.set(contact.key, previousContacts);
        }
    }
    return cache;
}

export function CreateOverlapSnapshot(contacts) {
    const groups = new Map();
    for (const contact of contacts) {
        let group = groups.get(contact.key);
        if (!group) {
            group = {
                key: contact.key,
                kind: contact.isTrigger ? "trigger" : "contact",
                entityA: contact.left.entityId,
                entityB: contact.right.entityId,
                colliderA: contact.colliderA,
                colliderB: contact.colliderB,
                normal: contact.normal.Clone(),
                points: [],
            };
            groups.set(contact.key, group);
        }
        group.points.push({
            position: contact.point.Clone(),
            penetration: contact.penetration,
        });
    }
    return groups;
}

export function CreateCollisionEvents(previousOverlaps, currentOverlaps) {
    const events = [];
    const currentEntries = [...currentOverlaps.entries()].sort(([left], [right]) =>
        left < right ? -1 : left > right ? 1 : 0,
    );
    for (const [key, overlap] of currentEntries) {
        const { key: overlapKey, ...event } = overlap;
        events.push({
            ...event,
            type: `${overlap.kind}-${previousOverlaps.has(key) ? "stay" : "begin"}`,
        });
    }
    const endedEntries = [...previousOverlaps.entries()].sort(([left], [right]) =>
        left < right ? -1 : left > right ? 1 : 0,
    );
    for (const [key, overlap] of endedEntries) {
        if (currentOverlaps.has(key)) {
            continue;
        }
        const { key: overlapKey, ...event } = overlap;
        events.push({
            ...event,
            type: `${overlap.kind}-end`,
        });
    }
    return events;
}
