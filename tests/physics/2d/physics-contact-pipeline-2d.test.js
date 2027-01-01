import assert from "node:assert/strict";
import test from "node:test";

import { CreateBroadphase2D } from "../../../src/physics/2d/collision/physics-broadphase-2d.js";
import { MakeBox2D } from "../../../src/physics/2d/shapes/physics-geometry-2d.js";
import { CreateContactPipeline2D } from "../../../src/physics/2d/collision/physics-contact-pipeline-2d.js";

function MakeAabb() {
    return {
        lowerBound: { x: 0, y: 0 },
        upperBound: { x: 0, y: 0 },
    };
}

function MakeCollider(id, bodyType, x, options = {}) {
    const body = {
        entityId: "entity-" + id,
        bodyType,
        transform: { p: { x, y: 0 }, q: { c: 1, s: 0 } },
        center: { x, y: 0 },
        localCenter: { x: 0, y: 0 },
        isAwake: true,
    };
    return {
        id,
        body,
        geometry: options.geometry ?? {
            type: "circle",
            center: { x: 0, y: 0 },
            radius: 0.5,
        },
        friction: 0.6,
        restitution: 0,
        isTrigger: false,
        layer: options.layer ?? 0,
        collisionMask: options.collisionMask ?? 0xffffffff,
        aabb: MakeAabb(),
        fatAabb: MakeAabb(),
        aabbMargin: 0.05,
        proxyKey: -1,
        enlarged: false,
    };
}

test("creates a persistent contact when fat AABBs overlap", () => {
    const broadphase = CreateBroadphase2D();
    const pipeline = CreateContactPipeline2D();
    const dynamicCollider = MakeCollider(1, "dynamic", 0);
    const staticCollider = MakeCollider(2, "static", 1.1);

    broadphase.AddCollider(dynamicCollider);
    broadphase.AddCollider(staticCollider);
    pipeline.UpdatePairs(broadphase);

    const contacts = pipeline.GetContacts();
    assert.equal(contacts.length, 1);
    assert.equal(contacts[0].colliderA, dynamicCollider);
    assert.equal(contacts[0].colliderB, staticCollider);
    assert.equal(contacts[0].touching, false);
    assert.equal(contacts[0].manifold.pointCount, 0);

    pipeline.UpdatePairs(broadphase);
    assert.equal(pipeline.GetContacts().length, 1);
});

test("tracks speculative touching transitions while the fat boxes overlap", () => {
    const broadphase = CreateBroadphase2D();
    const pipeline = CreateContactPipeline2D();
    const dynamicCollider = MakeCollider(1, "dynamic", 0);
    const staticCollider = MakeCollider(2, "static", 1.01);

    broadphase.AddCollider(dynamicCollider);
    broadphase.AddCollider(staticCollider);
    pipeline.UpdatePairs(broadphase);
    pipeline.Collide();

    const [contact] = pipeline.GetContacts();
    assert.equal(contact.touching, true);
    assert.equal(contact.startedTouching, true);
    assert.equal(contact.stoppedTouching, false);
    assert.ok(contact.manifold.points[0].separation > 0);
    assert.ok(contact.manifold.points[0].separation < 0.02);

    staticCollider.body.transform.p.x = 1.1;
    staticCollider.body.center.x = 1.1;
    broadphase.MoveCollider(staticCollider);
    pipeline.UpdatePairs(broadphase);
    pipeline.Collide();

    assert.equal(pipeline.GetContacts().length, 1);
    assert.equal(contact.manifold.pointCount, 0);
    assert.equal(contact.touching, false);
    assert.equal(contact.startedTouching, false);
    assert.equal(contact.stoppedTouching, true);
});

test("destroys a disjoint contact and drains its touching end record", () => {
    const broadphase = CreateBroadphase2D();
    const pipeline = CreateContactPipeline2D();
    const dynamicCollider = MakeCollider(1, "dynamic", 0);
    const staticCollider = MakeCollider(2, "static", 0.9);

    broadphase.AddCollider(dynamicCollider);
    broadphase.AddCollider(staticCollider);
    pipeline.UpdatePairs(broadphase);
    pipeline.Collide();

    const [contact] = pipeline.GetContacts();
    assert.equal(contact.touching, true);
    const oldPointCount = contact.manifold.pointCount;

    staticCollider.body.transform.p.x = 2;
    staticCollider.body.center.x = 2;
    broadphase.MoveCollider(staticCollider);
    pipeline.Collide();

    assert.equal(pipeline.GetContacts().length, 0);
    const [endedContact] = pipeline.DrainEndedContacts();
    assert.equal(endedContact, contact);
    assert.equal(endedContact.manifold.pointCount, oldPointCount);
    assert.equal(endedContact.touching, false);
    assert.equal(endedContact.startedTouching, false);
    assert.equal(endedContact.stoppedTouching, true);
    assert.deepEqual(pipeline.DrainEndedContacts(), []);
});

test("destroys a disjoint contact even when its dynamic body sleeps", () => {
    const broadphase = CreateBroadphase2D();
    const pipeline = CreateContactPipeline2D();
    const dynamicCollider = MakeCollider(1, "dynamic", 0);
    const staticCollider = MakeCollider(2, "static", 0.9);

    broadphase.AddCollider(dynamicCollider);
    broadphase.AddCollider(staticCollider);
    pipeline.UpdatePairs(broadphase);
    pipeline.Collide();

    const [contact] = pipeline.GetContacts();
    assert.equal(contact.touching, true);

    dynamicCollider.body.isAwake = false;
    staticCollider.body.transform.p.x = 2;
    staticCollider.body.center.x = 2;
    broadphase.MoveCollider(staticCollider);
    pipeline.Collide();

    assert.deepEqual(pipeline.GetContacts(), []);
    const [endedContact] = pipeline.DrainEndedContacts();
    assert.equal(endedContact, contact);
    assert.equal(endedContact.touching, false);
    assert.equal(endedContact.stoppedTouching, true);
});

test("carries matching point impulses and resets total normal impulse", () => {
    const broadphase = CreateBroadphase2D();
    const pipeline = CreateContactPipeline2D();
    const dynamicCollider = MakeCollider(1, "dynamic", 0);
    const staticCollider = MakeCollider(2, "static", 0.9);

    broadphase.AddCollider(dynamicCollider);
    broadphase.AddCollider(staticCollider);
    pipeline.UpdatePairs(broadphase);
    pipeline.Collide();

    const [contact] = pipeline.GetContacts();
    const point = contact.manifold.points[0];
    point.normalImpulse = 3.5;
    point.tangentImpulse = 0.75;
    point.totalNormalImpulse = 8;

    pipeline.Collide();

    assert.equal(point.id, 0);
    assert.equal(point.normalImpulse, 3.5);
    assert.equal(point.tangentImpulse, 0.75);
    assert.equal(point.totalNormalImpulse, 0);
    assert.equal(point.persisted, true);
});

test("starts trigger touching only on overlap and keeps its impulses zero", () => {
    const broadphase = CreateBroadphase2D();
    const pipeline = CreateContactPipeline2D();
    const triggerCollider = MakeCollider(1, "dynamic", 0);
    const staticCollider = MakeCollider(2, "static", 1.01);
    triggerCollider.isTrigger = true;

    broadphase.AddCollider(triggerCollider);
    broadphase.AddCollider(staticCollider);
    pipeline.UpdatePairs(broadphase);
    pipeline.Collide();

    const [contact] = pipeline.GetContacts();
    const point = contact.manifold.points[0];
    assert.equal(contact.isTrigger, true);
    assert.equal(contact.touching, false);
    assert.equal(contact.startedTouching, false);
    assert.ok(point.separation > 0);

    point.normalImpulse = 2;
    point.tangentImpulse = 3;
    point.totalNormalImpulse = 5;
    staticCollider.body.transform.p.x = 0.9;
    staticCollider.body.center.x = 0.9;
    broadphase.MoveCollider(staticCollider);
    pipeline.UpdatePairs(broadphase);
    pipeline.Collide();

    assert.equal(contact.touching, true);
    assert.equal(contact.startedTouching, true);
    assert.ok(point.separation < 0);
    assert.equal(point.normalImpulse, 0);
    assert.equal(point.tangentImpulse, 0);
    assert.equal(point.totalNormalImpulse, 0);
});

test("does not create filtered or static-static contacts", () => {
    const broadphase = CreateBroadphase2D();
    const pipeline = CreateContactPipeline2D();
    const staticA = MakeCollider(1, "static", 0);
    const staticB = MakeCollider(2, "static", 1.1);
    const dynamicCollider = MakeCollider(3, "dynamic", 10, {
        collisionMask: 0,
    });
    const kinematicCollider = MakeCollider(4, "kinematic", 11.1, {
        layer: 1,
    });

    broadphase.AddCollider(staticA);
    broadphase.AddCollider(staticB);
    broadphase.AddCollider(dynamicCollider);
    broadphase.AddCollider(kinematicCollider);
    pipeline.UpdatePairs(broadphase);

    assert.deepEqual(pipeline.GetContacts(), []);
});

test("removing a collider ends its touching contacts", () => {
    const broadphase = CreateBroadphase2D();
    const pipeline = CreateContactPipeline2D();
    const dynamicCollider = MakeCollider(1, "dynamic", 0);
    const staticCollider = MakeCollider(2, "static", 0.9);

    broadphase.AddCollider(dynamicCollider);
    broadphase.AddCollider(staticCollider);
    pipeline.UpdatePairs(broadphase);
    pipeline.Collide();

    const [contact] = pipeline.GetContacts();
    assert.equal(contact.touching, true);

    pipeline.RemoveCollider(dynamicCollider);

    assert.deepEqual(pipeline.GetContacts(), []);
    const [endedContact] = pipeline.DrainEndedContacts();
    assert.equal(endedContact, contact);
    assert.equal(endedContact.touching, false);
    assert.equal(endedContact.stoppedTouching, true);
});

test("stores manifold anchors relative to each body center of mass", () => {
    const broadphase = CreateBroadphase2D();
    const pipeline = CreateContactPipeline2D();
    const dynamicCollider = MakeCollider(1, "dynamic", 0);
    const staticCollider = MakeCollider(2, "static", 0.9);
    dynamicCollider.body.localCenter.x = 0.25;
    dynamicCollider.body.center.x = 0.25;

    broadphase.AddCollider(dynamicCollider);
    broadphase.AddCollider(staticCollider);
    pipeline.UpdatePairs(broadphase);
    pipeline.Collide();

    const point = pipeline.GetContacts()[0].manifold.points[0];
    assert.ok(Math.abs(point.anchorA.x - 0.2) < 1e-12);
    assert.equal(point.anchorA.y, 0);
    assert.ok(Math.abs(point.anchorB.x + 0.45) < 1e-12);
    assert.equal(point.anchorB.y, 0);
});

test("keeps kinematic pairs and orders contacts by collider IDs", () => {
    const broadphase = CreateBroadphase2D();
    const pipeline = CreateContactPipeline2D();
    const highA = MakeCollider(8, "kinematic", 0);
    const highB = MakeCollider(9, "kinematic", 0.9);
    const lowA = MakeCollider(2, "kinematic", 10);
    const lowB = MakeCollider(1, "kinematic", 10.9);

    highA.body.isAwake = false;
    highB.body.isAwake = false;
    lowA.body.isAwake = false;
    lowB.body.isAwake = false;

    broadphase.AddCollider(highA);
    broadphase.AddCollider(highB);
    broadphase.AddCollider(lowA);
    broadphase.AddCollider(lowB);
    pipeline.UpdatePairs(broadphase);

    assert.deepEqual(
        pipeline.GetContacts().map((contact) => contact.key),
        ["1:2", "8:9"],
    );

    pipeline.Collide();
    assert.equal(pipeline.GetContacts()[0].touching, true);
    assert.equal(pipeline.GetContacts()[1].touching, true);
});

test("swaps contact order to the primary shape-pair order", () => {
    const broadphase = CreateBroadphase2D();
    const pipeline = CreateContactPipeline2D();
    const circleCollider = MakeCollider(1, "dynamic", 0);
    const capsuleCollider = MakeCollider(2, "static", 0.5, {
        geometry: {
            type: "capsule",
            center1: { x: -0.5, y: 0 },
            center2: { x: 0.5, y: 0 },
            radius: 0.25,
        },
    });

    broadphase.AddCollider(circleCollider);
    broadphase.AddCollider(capsuleCollider);
    pipeline.UpdatePairs(broadphase);

    assert.equal(pipeline.GetContacts().length, 1);
    assert.equal(pipeline.GetContacts()[0].colliderA, capsuleCollider);
    assert.equal(pipeline.GetContacts()[0].colliderB, circleCollider);
});

test("ends a touching contact after a refreshed circle moves away from a box", () => {
    const broadphase = CreateBroadphase2D();
    const pipeline = CreateContactPipeline2D();
    const circle = MakeCollider(1, "dynamic", 0);
    const box = MakeCollider(2, "static", 0.9, {
        geometry: MakeBox2D(0.5, 0.5, { x: 0, y: 0 }, 0, 0),
    });

    broadphase.AddCollider(circle);
    broadphase.AddCollider(box);
    pipeline.UpdatePairs(broadphase);
    pipeline.Collide();

    const [contact] = pipeline.GetContacts();
    assert.equal(contact.touching, true);

    circle.body.transform.p.x = -10;
    circle.body.center.x = -10;
    broadphase.RefreshCollider(circle);
    pipeline.UpdatePairs(broadphase);
    pipeline.Collide();

    assert.deepEqual(pipeline.GetContacts(), []);
    const ended = pipeline.DrainEndedContacts();
    assert.equal(ended.length, 1);
    assert.equal(ended[0], contact);
    assert.equal(ended[0].stoppedTouching, true);
    assert.deepEqual(pipeline.DrainEndedContacts(), []);
});
