import { Matrix4 } from "../../math/matrix4.js";
import { Quaternion } from "../../math/quaternion.js";
import { Vector3 } from "../../math/vector3.js";

export class ModelPose {
    constructor(nodes, rootTransform, skins = []) {
        this._nodes = nodes;
        this._rootTransform = rootTransform;
        this._skins = skins;
        this.Translations = new Float64Array(nodes.length * 3);
        this.Rotations = new Float64Array(nodes.length * 4);
        this.Scales = new Float64Array(nodes.length * 3);
        this._matrices = nodes.map(() => new Matrix4());
        this._jointMatrices = skins.map(({ jointNodeIndices }) =>
            new Float32Array(jointNodeIndices.length * 16),
        );
        this._inverseBindMatrices = skins.map(({ inverseBindMatrices, jointNodeIndices }) => {
            const matrices = [];
            for (let index = 0; index < jointNodeIndices.length; index += 1) {
                matrices.push(Matrix4.FromArray(inverseBindMatrices, index * 16));
            }
            return matrices;
        });
        this._jointMatrixScratch = skins.length > 0 ? new Matrix4() : null;
        this._local = new Matrix4();
        this._translation = new Vector3();
        this._rotation = new Quaternion();
        this._blendRotation = new Quaternion();
        this._scale = new Vector3();
        this.ResetToRest();
        this.UpdateMatrices();
    }

    ResetToRest() {
        for (let index = 0; index < this._nodes.length; index += 1) {
            const node = this._nodes[index];
            if (node.matrix !== null) continue;
            this.Translations.set(node.translation, index * 3);
            this.Rotations.set(node.rotation, index * 4);
            this.Scales.set(node.scale, index * 3);
        }
    }

    CopyFrom(pose) {
        this._AssertSameModel(pose);
        this.Translations.set(pose.Translations);
        this.Rotations.set(pose.Rotations);
        this.Scales.set(pose.Scales);
        return this;
    }

    Blend(fromPose, toPose, weight) {
        this._AssertSameModel(fromPose);
        this._AssertSameModel(toPose);
        if (typeof weight !== "number") {
            throw new TypeError("Model pose blend weight must be a number.");
        }
        if (!Number.isFinite(weight) || weight < 0 || weight > 1) {
            throw new RangeError("Model pose blend weight must be between 0 and 1.");
        }

        for (let index = 0; index < this._nodes.length; index += 1) {
            if (this._nodes[index].matrix !== null) continue;
            const offset = index * 3;
            for (let component = 0; component < 3; component += 1) {
                this.Translations[offset + component] =
                    fromPose.Translations[offset + component] +
                    (toPose.Translations[offset + component] -
                        fromPose.Translations[offset + component]) * weight;
                this.Scales[offset + component] =
                    fromPose.Scales[offset + component] +
                    (toPose.Scales[offset + component] -
                        fromPose.Scales[offset + component]) * weight;
            }

            const rotationOffset = index * 4;
            this._rotation
                .Set(
                    fromPose.Rotations[rotationOffset],
                    fromPose.Rotations[rotationOffset + 1],
                    fromPose.Rotations[rotationOffset + 2],
                    fromPose.Rotations[rotationOffset + 3],
                )
                .SlerpInto(
                    this._blendRotation.Set(
                        toPose.Rotations[rotationOffset],
                        toPose.Rotations[rotationOffset + 1],
                        toPose.Rotations[rotationOffset + 2],
                        toPose.Rotations[rotationOffset + 3],
                    ),
                    weight,
                    this._rotation,
                )
                .WriteTo(this.Rotations, rotationOffset);
        }
        return this;
    }

    _AssertSameModel(pose) {
        if (
            !(pose instanceof ModelPose) ||
            pose._nodes !== this._nodes ||
            pose._rootTransform !== this._rootTransform
        ) {
            throw new TypeError("Model poses must come from the same model.");
        }
    }

    UpdateMatrices() {
        for (let index = 0; index < this._nodes.length; index += 1) {
            const node = this._nodes[index];
            let local = node.matrix;
            if (local === null) {
                const offset = index * 3;
                const rotationOffset = index * 4;
                this._translation.Set(this.Translations[offset], this.Translations[offset + 1], this.Translations[offset + 2]);
                this._rotation.Set(this.Rotations[rotationOffset], this.Rotations[rotationOffset + 1],
                    this.Rotations[rotationOffset + 2], this.Rotations[rotationOffset + 3]);
                this._scale.Set(this.Scales[offset], this.Scales[offset + 1], this.Scales[offset + 2]);
                local = Matrix4.FromQuaternionTRSInto(this._translation, this._rotation, this._scale, this._local);
            }
            const parent = node.parentIndex === -1 ? this._rootTransform : this._matrices[node.parentIndex];
            parent.MultiplyInto(local, this._matrices[index]);
        }

        for (let skinIndex = 0; skinIndex < this._skins.length; skinIndex += 1) {
            const skin = this._skins[skinIndex];
            const inverseBindMatrices = this._inverseBindMatrices[skinIndex];
            const jointMatrices = this._jointMatrices[skinIndex];
            for (let jointIndex = 0; jointIndex < skin.jointNodeIndices.length; jointIndex += 1) {
                this._matrices[skin.jointNodeIndices[jointIndex]].MultiplyInto(
                    inverseBindMatrices[jointIndex],
                    this._jointMatrixScratch,
                );
                jointMatrices.set(this._jointMatrixScratch.elements, jointIndex * 16);
            }
        }
    }

    GetNodeMatrix(nodeIndex) {
        if (!Number.isSafeInteger(nodeIndex) || nodeIndex < 0 || nodeIndex >= this._matrices.length) {
            throw new RangeError("Model pose node index must be in range.");
        }
        return this._matrices[nodeIndex];
    }

    GetJointMatrices(skinIndex) {
        if (!Number.isSafeInteger(skinIndex) || skinIndex < 0 || skinIndex >= this._jointMatrices.length) {
            throw new RangeError("Model pose skin index must be in range.");
        }
        return this._jointMatrices[skinIndex];
    }
}
