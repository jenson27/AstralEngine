import { AngularVelocity } from "./angular-velocity.js";
import { Camera } from "./graphics/camera.js";
import { CameraController } from "./graphics/camera-controller.js";
import { DirectionalLight } from "./graphics/directional-light.js";
import { MeshRenderer } from "./graphics/mesh-renderer.js";
import { ModelRenderer } from "./graphics/model-renderer.js";
import { SpriteAnimator } from "./graphics/sprite-animator.js";
import { SpriteRenderer } from "./graphics/sprite-renderer.js";
import { Parent } from "./parent.js";
import { Transform } from "./transform.js";
import { CreateComponentTypeMetadata } from "../core/ecs/component-type-metadata.js";

export const SceneComponentMetadata = Object.freeze({
    Transform: CreateComponentTypeMetadata("transform", Transform),
    Parent: CreateComponentTypeMetadata("parent", Parent),
    AngularVelocity: CreateComponentTypeMetadata(
        "angularVelocity",
        AngularVelocity,
        [Transform],
    ),
    Camera: CreateComponentTypeMetadata("camera", Camera, [Transform]),
    CameraController: CreateComponentTypeMetadata(
        "cameraController",
        CameraController,
        [Transform, Camera],
    ),
    DirectionalLight: CreateComponentTypeMetadata(
        "directionalLight",
        DirectionalLight,
    ),
    MeshRenderer: CreateComponentTypeMetadata(
        "meshRenderer",
        MeshRenderer,
        [Transform],
    ),
    ModelRenderer: CreateComponentTypeMetadata(
        "modelRenderer",
        ModelRenderer,
        [Transform],
    ),
    SpriteRenderer: CreateComponentTypeMetadata(
        "spriteRenderer",
        SpriteRenderer,
        [Transform],
    ),
    SpriteAnimator: CreateComponentTypeMetadata(
        "spriteAnimator",
        SpriteAnimator,
        [Transform, SpriteRenderer],
    ),
});
