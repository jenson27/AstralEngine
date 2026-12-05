import { Matrix3 } from "./matrix3.js";
import { Quaternion } from "./quaternion.js";

export class Matrix4 {
    static Identity(out = new Float32Array(16)) {
        out.fill(0);
        out[0] = 1;
        out[5] = 1;
        out[10] = 1;
        out[15] = 1;
        return out;
    }

    static FromTRS(position, rotation, scale, out = new Float32Array(16)) {
        return this.FromQuaternionTRS(
            position,
            Quaternion.FromEuler(rotation),
            scale,
            out,
        );
    }

    static FromQuaternionTRS(
        position,
        quaternion,
        scale,
        out = new Float32Array(16),
    ) {
        const rotation = Matrix3.FromQuaternion(quaternion);
        out[0] = rotation[0] * scale[0];
        out[1] = rotation[1] * scale[0];
        out[2] = rotation[2] * scale[0];
        out[3] = 0;
        out[4] = rotation[3] * scale[1];
        out[5] = rotation[4] * scale[1];
        out[6] = rotation[5] * scale[1];
        out[7] = 0;
        out[8] = rotation[6] * scale[2];
        out[9] = rotation[7] * scale[2];
        out[10] = rotation[8] * scale[2];
        out[11] = 0;
        out[12] = position[0];
        out[13] = position[1];
        out[14] = position[2];
        out[15] = 1;
        return out;
    }

    static ViewFromTransform(
        position,
        rotation,
        out = new Float32Array(16),
    ) {
        const matrix = Matrix3.FromQuaternion(Quaternion.FromEuler(rotation));
        out.fill(0);
        out[0] = matrix[0];
        out[1] = matrix[3];
        out[2] = matrix[6];
        out[4] = matrix[1];
        out[5] = matrix[4];
        out[6] = matrix[7];
        out[8] = matrix[2];
        out[9] = matrix[5];
        out[10] = matrix[8];
        out[12] = -(matrix[0] * position[0] + matrix[1] * position[1] + matrix[2] * position[2]);
        out[13] = -(matrix[3] * position[0] + matrix[4] * position[1] + matrix[5] * position[2]);
        out[14] = -(matrix[6] * position[0] + matrix[7] * position[1] + matrix[8] * position[2]);
        out[15] = 1;
        return out;
    }

    static Perspective(
        fieldOfView,
        aspectRatio,
        nearPlane,
        farPlane,
        out = new Float32Array(16),
    ) {
        if (
            !Number.isFinite(fieldOfView) ||
            !Number.isFinite(aspectRatio) ||
            !Number.isFinite(nearPlane) ||
            !Number.isFinite(farPlane) ||
            fieldOfView <= 0 ||
            fieldOfView >= Math.PI ||
            aspectRatio <= 0 ||
            nearPlane <= 0 ||
            farPlane <= nearPlane
        ) {
            throw new RangeError("Perspective matrix parameters are invalid.");
        }

        const scale = 1 / Math.tan(fieldOfView / 2);
        const depthRange = nearPlane - farPlane;
        out.fill(0);
        out[0] = scale / aspectRatio;
        out[5] = scale;
        out[10] = farPlane / depthRange;
        out[11] = -1;
        out[14] = (farPlane * nearPlane) / depthRange;
        return out;
    }

    static Orthographic(
        verticalSize,
        aspectRatio,
        nearPlane,
        farPlane,
        out = new Float32Array(16),
    ) {
        if (
            !Number.isFinite(verticalSize) ||
            !Number.isFinite(aspectRatio) ||
            !Number.isFinite(nearPlane) ||
            !Number.isFinite(farPlane) ||
            verticalSize <= 0 ||
            aspectRatio <= 0 ||
            nearPlane <= 0 ||
            farPlane <= nearPlane
        ) {
            throw new RangeError("Orthographic matrix parameters are invalid.");
        }

        out.fill(0);
        out[0] = 1 / (verticalSize * aspectRatio);
        out[5] = 1 / verticalSize;
        out[10] = 1 / (nearPlane - farPlane);
        out[14] = nearPlane / (nearPlane - farPlane);
        out[15] = 1;
        return out;
    }

    static Multiply(left, right, out = new Float32Array(16)) {
        const result = out === left || out === right
            ? new Float32Array(16)
            : out;
        for (let column = 0; column < 4; column += 1) {
            for (let row = 0; row < 4; row += 1) {
                const index = column * 4 + row;
                result[index] =
                    left[row] * right[column * 4] +
                    left[4 + row] * right[column * 4 + 1] +
                    left[8 + row] * right[column * 4 + 2] +
                    left[12 + row] * right[column * 4 + 3];
            }
        }

        if (result !== out) {
            for (let index = 0; index < 16; index += 1) {
                out[index] = result[index];
            }
        }
        return out;
    }

    static NormalFromWorld(worldMatrix, out = new Float32Array(16)) {
        if (out === worldMatrix) {
            throw new TypeError("Normal matrix must not alias the world matrix.");
        }

        const a00 = worldMatrix[0];
        const a01 = worldMatrix[4];
        const a02 = worldMatrix[8];
        const a10 = worldMatrix[1];
        const a11 = worldMatrix[5];
        const a12 = worldMatrix[9];
        const a20 = worldMatrix[2];
        const a21 = worldMatrix[6];
        const a22 = worldMatrix[10];
        const determinant =
            a00 * (a11 * a22 - a12 * a21) -
            a01 * (a10 * a22 - a12 * a20) +
            a02 * (a10 * a21 - a11 * a20);

        out.fill(0);
        out[15] = 1;
        if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) {
            out[0] = 1;
            out[5] = 1;
            out[10] = 1;
            return out;
        }

        const inverseDeterminant = 1 / determinant;
        out[0] = (a11 * a22 - a12 * a21) * inverseDeterminant;
        out[1] = (a02 * a21 - a01 * a22) * inverseDeterminant;
        out[2] = (a01 * a12 - a02 * a11) * inverseDeterminant;
        out[4] = (a12 * a20 - a10 * a22) * inverseDeterminant;
        out[5] = (a00 * a22 - a02 * a20) * inverseDeterminant;
        out[6] = (a02 * a10 - a00 * a12) * inverseDeterminant;
        out[8] = (a10 * a21 - a11 * a20) * inverseDeterminant;
        out[9] = (a01 * a20 - a00 * a21) * inverseDeterminant;
        out[10] = (a00 * a11 - a01 * a10) * inverseDeterminant;
        return out;
    }

    static ViewFromWorld(worldMatrix, out = new Float32Array(16)) {
        if (out === worldMatrix) {
            throw new TypeError("View matrix must not alias the camera world matrix.");
        }

        const m00 = worldMatrix[0];
        const m01 = worldMatrix[4];
        const m02 = worldMatrix[8];
        const m10 = worldMatrix[1];
        const m11 = worldMatrix[5];
        const m12 = worldMatrix[9];
        const m20 = worldMatrix[2];
        const m21 = worldMatrix[6];
        const m22 = worldMatrix[10];
        const determinant =
            m00 * (m11 * m22 - m12 * m21) -
            m01 * (m10 * m22 - m12 * m20) +
            m02 * (m10 * m21 - m11 * m20);

        if (!Number.isFinite(determinant) || determinant === 0) {
            throw new RangeError("Camera world matrix must be invertible.");
        }

        const inverseDeterminant = 1 / determinant;
        const inverse00 = (m11 * m22 - m12 * m21) * inverseDeterminant;
        const inverse01 = (m02 * m21 - m01 * m22) * inverseDeterminant;
        const inverse02 = (m01 * m12 - m02 * m11) * inverseDeterminant;
        const inverse10 = (m12 * m20 - m10 * m22) * inverseDeterminant;
        const inverse11 = (m00 * m22 - m02 * m20) * inverseDeterminant;
        const inverse12 = (m02 * m10 - m00 * m12) * inverseDeterminant;
        const inverse20 = (m10 * m21 - m11 * m20) * inverseDeterminant;
        const inverse21 = (m01 * m20 - m00 * m21) * inverseDeterminant;
        const inverse22 = (m00 * m11 - m01 * m10) * inverseDeterminant;
        const positionX = worldMatrix[12];
        const positionY = worldMatrix[13];
        const positionZ = worldMatrix[14];

        out[0] = inverse00;
        out[1] = inverse10;
        out[2] = inverse20;
        out[3] = 0;
        out[4] = inverse01;
        out[5] = inverse11;
        out[6] = inverse21;
        out[7] = 0;
        out[8] = inverse02;
        out[9] = inverse12;
        out[10] = inverse22;
        out[11] = 0;
        out[12] = -(inverse00 * positionX + inverse01 * positionY + inverse02 * positionZ);
        out[13] = -(inverse10 * positionX + inverse11 * positionY + inverse12 * positionZ);
        out[14] = -(inverse20 * positionX + inverse21 * positionY + inverse22 * positionZ);
        out[15] = 1;
        return out;
    }
}
