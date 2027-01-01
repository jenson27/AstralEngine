import { AngularVelocity } from "./angular-velocity.js";
import { ColliderSet2D } from "./collider-set-2d.js";
import { ColliderSet3D } from "./collider-set-3d.js";
import { CharacterController3D } from "./character-controller-3d.js";
import { Camera } from "./graphics/camera.js";
import { CameraController } from "./graphics/camera-controller.js";
import { DirectionalLight } from "./graphics/directional-light.js";
import { MeshRenderer } from "./graphics/mesh-renderer.js";
import { ModelAnimator } from "./graphics/model-animator.js";
import { ModelRenderer } from "./graphics/model-renderer.js";
import { SpriteAnimator } from "./graphics/sprite-animator.js";
import { SpriteRenderer } from "./graphics/sprite-renderer.js";
import { AudioSource } from "./audio/audio-source.js";
import { Parent } from "./parent.js";
import { PhysicsBody2D } from "./physics-body-2d.js";
import { PhysicsBody3D } from "./physics-body-3d.js";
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
    PhysicsBody3D: CreateComponentTypeMetadata(
        "physicsBody3D",
        PhysicsBody3D,
        [Transform],
    ),
    ColliderSet3D: CreateComponentTypeMetadata(
        "colliderSet3D",
        ColliderSet3D,
        [Transform],
    ),
    PhysicsBody2D: CreateComponentTypeMetadata(
        "physicsBody2D",
        PhysicsBody2D,
        [Transform],
    ),
    ColliderSet2D: CreateComponentTypeMetadata(
        "colliderSet2D",
        ColliderSet2D,
        [Transform],
    ),
    CharacterController3D: CreateComponentTypeMetadata(
        "characterController3D",
        CharacterController3D,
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
    ModelAnimator: CreateComponentTypeMetadata(
        "modelAnimator",
        ModelAnimator,
        [Transform, ModelRenderer],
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
    AudioSource: CreateComponentTypeMetadata(
        "audioSource",
        AudioSource,
        [Transform],
    ),
});
