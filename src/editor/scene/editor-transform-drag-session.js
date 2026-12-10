import { Transform } from "../../components/transform.js";
import { Vector3 } from "../../math/vector3.js";

export class EditorTransformDragSession {
    constructor({
        scene,
        entityId,
        transform,
        startWorldPosition,
        inverseParentWorld,
        onEnd,
        onCommit,
    }) {
        this._scene = scene;
        this._entityId = entityId;
        this._startState = {
            position: transform.position.Clone(),
            rotation: transform.rotation.Clone(),
            scale: transform.scale.Clone(),
        };
        this._startWorldPosition = startWorldPosition.Clone();
        this._inverseParentWorld = inverseParentWorld;
        this._onEnd = onEnd;
        this._onCommit = onCommit;
        this._worldDelta = new Vector3();
        this._localDelta = new Vector3();
        this._position = new Vector3();
        this._finished = false;
    }

    Update(worldPosition) {
        if (this._finished) {
            throw new Error("Transform drag has ended.");
        }

        if (this._inverseParentWorld === null) {
            // Without a parent, the world and local positions are the same value.
            this._position.CopyFrom(worldPosition);
        } else {
            worldPosition.SubtractInto(this._startWorldPosition, this._worldDelta);
            this._inverseParentWorld.TransformDirectionInto(
                this._worldDelta,
                this._localDelta,
            );
            this._startState.position.AddInto(this._localDelta, this._position);
        }
        this._scene.SetTransform(this._entityId, {
            position: this._position,
            rotation: this._startState.rotation,
            scale: this._startState.scale,
        });
    }

    Commit() {
        if (this._finished) {
            return;
        }

        this._finished = true;
        const transform = this._scene.EntityManager.GetComponent(
            this._entityId,
            Transform,
        );
        const endPosition = transform.position.Clone();
        // Release the busy count before recording, so history listeners see an idle editor.
        this._onEnd();
        if (
            endPosition.x !== this._startState.position.x ||
            endPosition.y !== this._startState.position.y ||
            endPosition.z !== this._startState.position.z
        ) {
            this._onCommit(this._startState, endPosition);
        }
    }

    Cancel() {
        if (this._finished) {
            return;
        }

        this._finished = true;
        try {
            this._scene.SetTransform(this._entityId, this._startState);
        } finally {
            this._onEnd();
        }
    }
}
