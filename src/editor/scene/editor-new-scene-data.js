export function CreateNewSceneData(name, cameraId) {
    return {
        format: "astral-scene",
        version: 1,
        name: name.trim(),
        assets: [],
        activeCameraEntityId: cameraId,
        entities: [
            {
                name: "Main Camera",
                id: cameraId,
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
    };
}
