import assert from "node:assert/strict";
import test from "node:test";
import {
    CreateComponentTypeMetadata,
    ValidateComponentTypeRequirements,
} from "../../src/core/ecs/component-type-metadata.js";

class Transform {}
class Renderer {}

test("component type metadata freezes its requirements", () => {
    const metadata = CreateComponentTypeMetadata(
        "renderer",
        Renderer,
        [Transform],
    );

    assert.equal(metadata.typeId, "renderer");
    assert.strictEqual(metadata.componentType, Renderer);
    assert.deepEqual(metadata.requiredComponentTypes, [Transform]);
    assert.equal(Object.isFrozen(metadata), true);
    assert.equal(Object.isFrozen(metadata.requiredComponentTypes), true);
});

test("component requirements validate complete entity type sets", () => {
    const metadata = CreateComponentTypeMetadata(
        "renderer",
        Renderer,
        [Transform],
    );

    assert.throws(
        () => ValidateComponentTypeRequirements([metadata], [Renderer]),
        /Component "renderer" requires "Transform"/,
    );
    assert.doesNotThrow(() =>
        ValidateComponentTypeRequirements([metadata], [Transform, Renderer]),
    );
});
