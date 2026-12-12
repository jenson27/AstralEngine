import { Matrix3 } from "./matrix3.js";
import { Quaternion } from "./quaternion.js";
import { Vector3 } from "./vector3.js";

// Stores sixteen values in column-major order. The Float32Array matches the
// GPU format, so WriteTo() is one typed-array copy.
export class Matrix4 {
    constructor() {
        this.elements = new Float32Array(16);
        this.elements[0] = 1;
        this.elements[5] = 1;
        this.elements[10] = 1;
        this.elements[15] = 1;
    }

    static Identity() {
        return new Matrix4();
    }

    static IdentityInto(out) {
        const elements = out.elements;
        elements.fill(0);
        elements[0] = 1;
        elements[5] = 1;
        elements[10] = 1;
        elements[15] = 1;
        return out;
    }

    static FromArray(values, offset = 0) {
        const matrix = new Matrix4();
        for (let index = 0; index < 16; index += 1) {
            matrix.elements[index] = values[offset + index];
        }
        return matrix;
    }

    static FromTRS(position, rotation, scale) {
        return Matrix4.FromTRSInto(position, rotation, scale, new Matrix4());
    }

    // Takes an Euler rotation in radians.
    static FromTRSInto(position, rotation, scale, out) {
        return Matrix4.FromQuaternionTRSInto(
            position,
            Quaternion.FromEulerInto(rotation, TRS_QUATERNION_SCRATCH),
            scale,
            out,
        );
    }

    static FromQuaternionTRS(position, quaternion, scale) {
        return Matrix4.FromQuaternionTRSInto(
            position,
            quaternion,
            scale,
            new Matrix4(),
        );
    }

    static FromQuaternionTRSInto(position, quaternion, scale, out) {
        const rotation = Matrix3.FromQuaternionInto(
            quaternion,
            ROTATION_SCRATCH,
        ).elements;
        const elements = out.elements;
        elements[0] = rotation[0] * scale.x;
        elements[1] = rotation[1] * scale.x;
        elements[2] = rotation[2] * scale.x;
        elements[3] = 0;
        elements[4] = rotation[3] * scale.y;
        elements[5] = rotation[4] * scale.y;
        elements[6] = rotation[5] * scale.y;
        elements[7] = 0;
        elements[8] = rotation[6] * scale.z;
        elements[9] = rotation[7] * scale.z;
        elements[10] = rotation[8] * scale.z;
        elements[11] = 0;
        elements[12] = position.x;
        elements[13] = position.y;
        elements[14] = position.z;
        elements[15] = 1;
        return out;
    }

    static ViewFromTransform(position, rotation) {
        return Matrix4.ViewFromTransformInto(position, rotation, new Matrix4());
    }

    // Takes an Euler rotation in radians.
    static ViewFromTransformInto(position, rotation, out) {
        const matrix = Matrix3.FromQuaternionInto(
            Quaternion.FromEulerInto(rotation, VIEW_QUATERNION_SCRATCH),
            ROTATION_SCRATCH,
        ).elements;
        const elements = out.elements;
        const x = position.x;
        const y = position.y;
        const z = position.z;
        elements.fill(0);
        elements[0] = matrix[0];
        elements[1] = matrix[3];
        elements[2] = matrix[6];
        elements[4] = matrix[1];
        elements[5] = matrix[4];
        elements[6] = matrix[7];
        elements[8] = matrix[2];
        elements[9] = matrix[5];
        elements[10] = matrix[8];
        elements[12] = -(matrix[0] * x + matrix[1] * y + matrix[2] * z);
        elements[13] = -(matrix[3] * x + matrix[4] * y + matrix[5] * z);
        elements[14] = -(matrix[6] * x + matrix[7] * y + matrix[8] * z);
        elements[15] = 1;
        return out;
    }

    static Perspective(fieldOfView, aspectRatio, nearPlane, farPlane) {
        return Matrix4.PerspectiveInto(
            fieldOfView,
            aspectRatio,
            nearPlane,
            farPlane,
            new Matrix4(),
        );
    }

    static PerspectiveInto(fieldOfView, aspectRatio, nearPlane, farPlane, out) {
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
        const elements = out.elements;
        elements.fill(0);
        elements[0] = scale / aspectRatio;
        elements[5] = scale;
        elements[10] = farPlane / depthRange;
        elements[11] = -1;
        elements[14] = (farPlane * nearPlane) / depthRange;
        return out;
    }

    static Orthographic(verticalSize, aspectRatio, nearPlane, farPlane) {
        return Matrix4.OrthographicInto(
            verticalSize,
            aspectRatio,
            nearPlane,
            farPlane,
            new Matrix4(),
        );
    }

    static OrthographicInto(verticalSize, aspectRatio, nearPlane, farPlane, out) {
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

        const elements = out.elements;
        elements.fill(0);
        elements[0] = 1 / (verticalSize * aspectRatio);
        elements[5] = 1 / verticalSize;
        elements[10] = 1 / (nearPlane - farPlane);
        elements[14] = nearPlane / (nearPlane - farPlane);
        elements[15] = 1;
        return out;
    }

    static NormalFromWorld(worldMatrix) {
        return Matrix4.NormalFromWorldInto(worldMatrix, new Matrix4());
    }

    // Writes an identity normal matrix for a singular or non-finite input.
    static NormalFromWorldInto(worldMatrix, out) {
        if (out === worldMatrix) {
            throw new TypeError("Normal matrix must not alias the world matrix.");
        }

        const world = worldMatrix.elements;
        const elements = out.elements;
        const a00 = world[0];
        const a01 = world[4];
        const a02 = world[8];
        const a10 = world[1];
        const a11 = world[5];
        const a12 = world[9];
        const a20 = world[2];
        const a21 = world[6];
        const a22 = world[10];
        const determinant =
            a00 * (a11 * a22 - a12 * a21) -
            a01 * (a10 * a22 - a12 * a20) +
            a02 * (a10 * a21 - a11 * a20);

        elements.fill(0);
        elements[15] = 1;
        if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) {
            elements[0] = 1;
            elements[5] = 1;
            elements[10] = 1;
            return out;
        }

        const inverseDeterminant = 1 / determinant;
        elements[0] = (a11 * a22 - a12 * a21) * inverseDeterminant;
        elements[1] = (a02 * a21 - a01 * a22) * inverseDeterminant;
        elements[2] = (a01 * a12 - a02 * a11) * inverseDeterminant;
        elements[4] = (a12 * a20 - a10 * a22) * inverseDeterminant;
        elements[5] = (a00 * a22 - a02 * a20) * inverseDeterminant;
        elements[6] = (a02 * a10 - a00 * a12) * inverseDeterminant;
        elements[8] = (a10 * a21 - a11 * a20) * inverseDeterminant;
        elements[9] = (a01 * a20 - a00 * a21) * inverseDeterminant;
        elements[10] = (a00 * a11 - a01 * a10) * inverseDeterminant;
        return out;
    }

    static ViewFromWorld(worldMatrix) {
        return Matrix4.ViewFromWorldInto(worldMatrix, new Matrix4());
    }

    // Inverts a rotation, scale, and translation matrix. Returns null when it cannot be inverted.
    static InvertAffineInto(matrix, out) {
        if (out === matrix) {
            throw new TypeError("Affine inverse must not alias the input matrix.");
        }

        const world = matrix.elements;
        const elements = out.elements;
        const m00 = world[0];
        const m01 = world[4];
        const m02 = world[8];
        const m10 = world[1];
        const m11 = world[5];
        const m12 = world[9];
        const m20 = world[2];
        const m21 = world[6];
        const m22 = world[10];
        const determinant =
            m00 * (m11 * m22 - m12 * m21) -
            m01 * (m10 * m22 - m12 * m20) +
            m02 * (m10 * m21 - m11 * m20);

        if (!Number.isFinite(determinant) || determinant === 0) {
            return null;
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
        const positionX = world[12];
        const positionY = world[13];
        const positionZ = world[14];

        elements[0] = inverse00;
        elements[1] = inverse10;
        elements[2] = inverse20;
        elements[3] = 0;
        elements[4] = inverse01;
        elements[5] = inverse11;
        elements[6] = inverse21;
        elements[7] = 0;
        elements[8] = inverse02;
        elements[9] = inverse12;
        elements[10] = inverse22;
        elements[11] = 0;
        elements[12] = -(inverse00 * positionX + inverse01 * positionY + inverse02 * positionZ);
        elements[13] = -(inverse10 * positionX + inverse11 * positionY + inverse12 * positionZ);
        elements[14] = -(inverse20 * positionX + inverse21 * positionY + inverse22 * positionZ);
        elements[15] = 1;
        return out;
    }

    // Throws when the world matrix is singular or non-finite.
    static ViewFromWorldInto(worldMatrix, out) {
        if (out === worldMatrix) {
            throw new TypeError("View matrix must not alias the camera world matrix.");
        }

        if (Matrix4.InvertAffineInto(worldMatrix, out) === null) {
            throw new RangeError("Camera world matrix must be invertible.");
        }
        return out;
    }

    CopyFrom(matrix) {
        this.elements.set(matrix.elements);
        return this;
    }

    Clone() {
        return new Matrix4().CopyFrom(this);
    }

    ToArray() {
        return Array.from(this.elements);
    }

    WriteTo(target, offset = 0) {
        target.set(this.elements, offset);
        return target;
    }

    // Transforms a point with an affine matrix; does not divide by w.
    TransformPoint(point) {
        return this.TransformPointInto(point, new Vector3());
    }

    // Writes an affine point transform; does not divide by w.
    TransformPointInto(point, out) {
        const x = point.x;
        const y = point.y;
        const z = point.z;
        const elements = this.elements;
        return out.Set(
            elements[0] * x + elements[4] * y + elements[8] * z + elements[12],
            elements[1] * x + elements[5] * y + elements[9] * z + elements[13],
            elements[2] * x + elements[6] * y + elements[10] * z + elements[14],
        );
    }

    // Multiplies the upper 3 by 3 part; translation is ignored.
    TransformDirection(direction) {
        return this.TransformDirectionInto(direction, new Vector3());
    }

    TransformDirectionInto(direction, out) {
        const x = direction.x;
        const y = direction.y;
        const z = direction.z;
        const elements = this.elements;
        return out.Set(
            elements[0] * x + elements[4] * y + elements[8] * z,
            elements[1] * x + elements[5] * y + elements[9] * z,
            elements[2] * x + elements[6] * y + elements[10] * z,
        );
    }

    Multiply(right) {
        return this.MultiplyInto(right, new Matrix4());
    }

    // Supports out === this or out === right.
    MultiplyInto(right, out) {
        const left = this.elements;
        const other = right.elements;
        const isAliased = out === this || out === right;
        const result = isAliased ? MULTIPLY_SCRATCH : out.elements;
        for (let column = 0; column < 4; column += 1) {
            for (let row = 0; row < 4; row += 1) {
                result[column * 4 + row] =
                    left[row] * other[column * 4] +
                    left[4 + row] * other[column * 4 + 1] +
                    left[8 + row] * other[column * 4 + 2] +
                    left[12 + row] * other[column * 4 + 3];
            }
        }

        if (isAliased) {
            out.elements.set(result);
        }
        return out;
    }
}

// Work buffers for single method calls. They are never returned.
const MULTIPLY_SCRATCH = new Float32Array(16);
const ROTATION_SCRATCH = new Matrix3();
const TRS_QUATERNION_SCRATCH = new Quaternion();
const VIEW_QUATERNION_SCRATCH = new Quaternion();
