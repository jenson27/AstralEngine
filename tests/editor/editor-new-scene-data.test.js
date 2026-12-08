import assert from "node:assert/strict";
import test from "node:test";
import { CreateNewSceneData } from "../../src/editor/scene/editor-new-scene-data.js";

test("CreateNewSceneData builds a scene with its camera entity", () => {
    const data = CreateNewSceneData("  Sample Scene  ", "camera-1");

    assert.deepEqual(data, {
        format: "astral-scene",
        version: 1,
        name: "Sample Scene",
        assets: [],
        activeCameraEntityId: "camera-1",
        entities: [
            {
                name: "Main Camera",
                id: "camera-1",
                components: [
                    {
                        typeId: "transform",
                        version: 1,
                        data: {
                            position: [0, 0, 3],
                            rotation: [0, 0, 0],
                            scale: [1, 1, 1],
                        },
                    },
                    {
                        typeId: "camera",
                        version: 1,
                        data: {
                            fieldOfView: Math.PI / 3,
                            nearPlane: 0.1,
                            farPlane: 100,
                        },
                    },
                ],
            },
        ],
    });
});
