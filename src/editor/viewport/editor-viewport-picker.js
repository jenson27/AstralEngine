// Picks the same active meshes, models, and sprites that RenderSystem draws. Hit parameters compare directly because local rays keep the world ray's parameter.
import { MeshRenderer } from "../../components/graphics/mesh-renderer.js";
import { ModelRenderer } from "../../components/graphics/model-renderer.js";
import { SpriteAnimator } from "../../components/graphics/sprite-animator.js";
import { SpriteRenderer } from "../../components/graphics/sprite-renderer.js";
import { Transform } from "../../components/transform.js";
import {
    ComputeSpriteBillboard,
    GetBillboardCameraAxes,
    WriteSpriteBillboardCornerInto,
} from "../../graphics/sprite-billboard.js";
import { Matrix4 } from "../../math/matrix4.js";
import { Ray3 } from "../../math/ray3.js";
import { Vector3 } from "../../math/vector3.js";
import { PlayModeState } from "../scene/editor-play-mode-controller.js";

function ValidateDependencies({ canvas, cameras, sceneManager, playMode }) {
    if (
        !canvas ||
        typeof canvas !== "object" ||
        !("clientWidth" in canvas) ||
        !("clientHeight" in canvas)
    ) {
        throw new TypeError(
            "EditorViewportPicker requires a canvas with clientWidth and clientHeight.",
        );
    }
    if (!cameras || typeof cameras.Find !== "function") {
        throw new TypeError("EditorViewportPicker requires cameras with Find().");
    }
    if (
        !sceneManager ||
        typeof sceneManager !== "object" ||
        !("ActiveScene" in sceneManager)
    ) {
        throw new TypeError(
            "EditorViewportPicker requires a scene manager with ActiveScene.",
        );
    }
    if (
        !playMode ||
        typeof playMode !== "object" ||
        !("State" in playMode)
    ) {
        throw new TypeError("EditorViewportPicker requires play mode with State.");
    }
}

export class EditorViewportPicker {
    constructor({ canvas, cameras, sceneManager, playMode }) {
        ValidateDependencies({ canvas, cameras, sceneManager, playMode });

        this._canvas = canvas;
        this._cameras = cameras;
        this._sceneManager = sceneManager;
        this._playMode = playMode;
        this._worldRay = new Ray3();
        this._localRay = new Ray3();
        this._combinedMatrix = new Matrix4();
        this._inverseMatrix = new Matrix4();
        this._corner00 = new Vector3();
        this._corner10 = new Vector3();
        this._corner11 = new Vector3();
        this._corner01 = new Vector3();
        this._nearestEntityId = null;
        this._nearestParameter = Infinity;
    }

    Pick(screenX, screenY) {
        this._nearestEntityId = null;
        this._nearestParameter = Infinity;
        if (this._playMode.State !== PlayModeState.Edit) return null;

        const scene = this._sceneManager.ActiveScene;
        if (!scene) return null;

        const camera = this._cameras.Find(scene);
        if (!camera) return null;

        const width = this._canvas.clientWidth;
        const height = this._canvas.clientHeight;
        if (!(width > 0) || !(height > 0)) return null;

        camera.ScreenPointToRayInto(
            screenX,
            screenY,
            width,
            height,
            this._worldRay,
        );

        this._PickMeshes(scene);
        this._PickModels(scene);
        this._PickSprites(scene, camera);
        return this._nearestEntityId;
    }

    _Consider(entityId, parameter) {
        if (parameter !== null && parameter < this._nearestParameter) {
            this._nearestEntityId = entityId;
            this._nearestParameter = parameter;
        }
    }

    _PickMeshes(scene) {
        const entityManager = scene.EntityManager;
        for (const entityId of scene.QueryActive(Transform, MeshRenderer)) {
            const transform = entityManager.GetComponent(entityId, Transform);
            const renderer = entityManager.GetComponent(entityId, MeshRenderer);
            const parameter = this._IntersectLocal(
                renderer.mesh,
                transform.WorldMatrix,
            );
            this._Consider(entityId, parameter);
        }
    }

    _PickModels(scene) {
        const entityManager = scene.EntityManager;
        for (const entityId of scene.QueryActive(Transform, ModelRenderer)) {
            const transform = entityManager.GetComponent(entityId, Transform);
            const renderer = entityManager.GetComponent(entityId, ModelRenderer);

            for (const primitive of renderer.Model.Primitives) {
                transform.WorldMatrix.MultiplyInto(
                    primitive.transform,
                    this._combinedMatrix,
                );
                const parameter = this._IntersectLocal(
                    primitive.mesh,
                    this._combinedMatrix,
                );
                this._Consider(entityId, parameter);
            }
        }
    }

    _PickSprites(scene, camera) {
        const entityManager = scene.EntityManager;
        const cameraAxes = GetBillboardCameraAxes(
            camera.GetView().worldMatrix,
        );
        for (const entityId of scene.QueryActive(
            Transform,
            SpriteRenderer,
            SpriteAnimator,
        )) {
            const transform = entityManager.GetComponent(entityId, Transform);
            const renderer = entityManager.GetComponent(
                entityId,
                SpriteRenderer,
            );
            const animator = entityManager.GetComponent(entityId, SpriteAnimator);
            const billboard = ComputeSpriteBillboard(
                cameraAxes,
                renderer,
                animator.AnimationHandle.Current,
                transform.WorldMatrix,
            );
            this._Consider(entityId, this._IntersectBillboard(billboard));
        }
    }

    _IntersectBillboard(billboard) {
        WriteSpriteBillboardCornerInto(billboard, 0, 0, this._corner00);
        WriteSpriteBillboardCornerInto(billboard, 1, 0, this._corner10);
        WriteSpriteBillboardCornerInto(billboard, 1, 1, this._corner11);
        WriteSpriteBillboardCornerInto(billboard, 0, 1, this._corner01);

        const firstParameter = this._worldRay.IntersectTriangle(
            this._corner00,
            this._corner10,
            this._corner11,
        );
        const secondParameter = this._worldRay.IntersectTriangle(
            this._corner00,
            this._corner11,
            this._corner01,
        );
        if (firstParameter === null) {
            return secondParameter;
        }
        if (secondParameter === null) {
            return firstParameter;
        }
        return Math.min(firstParameter, secondParameter);
    }

    _IntersectLocal(mesh, matrix) {
        if (Matrix4.InvertAffineInto(matrix, this._inverseMatrix) === null) {
            return null;
        }

        this._inverseMatrix.TransformPointInto(
            this._worldRay.origin,
            this._localRay.origin,
        );
        this._inverseMatrix.TransformDirectionInto(
            this._worldRay.direction,
            this._localRay.direction,
        );
        return mesh.IntersectRay(this._localRay);
    }
}
