import { InstallArrayAccessGuards } from "./array-access-guards.js";
import { Vector3 } from "./vector3.js";

// Stores nine values in column-major order with 64-bit precision.
export class Matrix3 {
    constructor() {
        this.elements = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    }

    static Identity() {
        return new Matrix3();
    }

    static Zero() {
        return Matrix3.FromArray(ZERO_VALUES);
    }

    static FromArray(values, offset = 0) {
        const matrix = new Matrix3();
        for (let index = 0; index < 9; index += 1) {
            matrix.elements[index] = values[offset + index];
        }
        return matrix;
    }

    static FromQuaternion(quaternion) {
        return Matrix3.FromQuaternionInto(quaternion, new Matrix3());
    }

    // Writes an identity matrix when the quaternion is zero or non-finite.
    static FromQuaternionInto(quaternion, out) {
        const elements = out.elements;
        const length = Math.hypot(
            quaternion.x,
            quaternion.y,
            quaternion.z,
            quaternion.w,
        );
        if (!Number.isFinite(length) || length <= 1e-12) {
            elements.fill(0);
            elements[0] = 1;
            elements[4] = 1;
            elements[8] = 1;
            return out;
        }

        const x = quaternion.x / length;
        const y = quaternion.y / length;
        const z = quaternion.z / length;
        const w = quaternion.w / length;
        elements[0] = 1 - 2 * (y * y + z * z);
        elements[1] = 2 * (x * y + z * w);
        elements[2] = 2 * (x * z - y * w);
        elements[3] = 2 * (x * y - z * w);
        elements[4] = 1 - 2 * (x * x + z * z);
        elements[5] = 2 * (y * z + x * w);
        elements[6] = 2 * (x * z + y * w);
        elements[7] = 2 * (y * z - x * w);
        elements[8] = 1 - 2 * (x * x + y * y);
        return out;
    }

    CopyFrom(matrix) {
        for (let index = 0; index < 9; index += 1) {
            this.elements[index] = matrix.elements[index];
        }
        return this;
    }

    Clone() {
        return new Matrix3().CopyFrom(this);
    }

    ToArray() {
        return [...this.elements];
    }

    Multiply(right) {
        return this.MultiplyInto(right, new Matrix3());
    }

    MultiplyInto(right, out) {
        const left = this.elements;
        const other = right.elements;
        const isAliased = out === this || out === right;
        const result = isAliased ? MULTIPLY_SCRATCH : out.elements;
        for (let column = 0; column < 3; column += 1) {
            for (let row = 0; row < 3; row += 1) {
                result[column * 3 + row] =
                    left[row] * other[column * 3] +
                    left[3 + row] * other[column * 3 + 1] +
                    left[6 + row] * other[column * 3 + 2];
            }
        }

        if (isAliased) {
            for (let index = 0; index < 9; index += 1) {
                out.elements[index] = result[index];
            }
        }
        return out;
    }

    TransformVector(vector) {
        return this.TransformVectorInto(vector, new Vector3());
    }

    TransformVectorInto(vector, out) {
        const elements = this.elements;
        const x = vector.x;
        const y = vector.y;
        const z = vector.z;
        return out.Set(
            elements[0] * x + elements[3] * y + elements[6] * z,
            elements[1] * x + elements[4] * y + elements[7] * z,
            elements[2] * x + elements[5] * y + elements[8] * z,
        );
    }

    Transpose() {
        return this.TransposeInto(new Matrix3());
    }

    TransposeInto(out) {
        const source = this.elements;
        const result = out === this ? TRANSPOSE_SCRATCH : out.elements;
        for (let column = 0; column < 3; column += 1) {
            for (let row = 0; row < 3; row += 1) {
                result[column * 3 + row] = source[row * 3 + column];
            }
        }

        if (out === this) {
            for (let index = 0; index < 9; index += 1) {
                out.elements[index] = result[index];
            }
        }
        return out;
    }

    // Calculates R * tensor * transpose(R) for the quaternion rotation R.
    RotateInertiaTensor(quaternion) {
        return this.RotateInertiaTensorInto(quaternion, new Matrix3());
    }

    RotateInertiaTensorInto(quaternion, out) {
        const rotation = Matrix3.FromQuaternionInto(quaternion, ROTATION_SCRATCH);
        const rotated = rotation.MultiplyInto(this, ROTATED_SCRATCH);
        const transposed = rotation.TransposeInto(TRANSPOSED_SCRATCH);
        return rotated.MultiplyInto(transposed, out);
    }

    Invert() {
        return this.InvertInto(new Matrix3());
    }

    // Writes zeros when the matrix is singular or non-finite.
    InvertInto(out) {
        const source = this.elements;
        const elements = out.elements;
        const a00 = source[0];
        const a01 = source[1];
        const a02 = source[2];
        const a10 = source[3];
        const a11 = source[4];
        const a12 = source[5];
        const a20 = source[6];
        const a21 = source[7];
        const a22 = source[8];

        const b01 = a22 * a11 - a12 * a21;
        const b11 = -a22 * a10 + a12 * a20;
        const b21 = a21 * a10 - a11 * a20;
        const determinant = a00 * b01 + a01 * b11 + a02 * b21;
        if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) {
            elements.fill(0);
            return out;
        }

        const inverseDeterminant = 1 / determinant;
        elements[0] = b01 * inverseDeterminant;
        elements[1] = (-a22 * a01 + a02 * a21) * inverseDeterminant;
        elements[2] = (a12 * a01 - a02 * a11) * inverseDeterminant;
        elements[3] = b11 * inverseDeterminant;
        elements[4] = (a22 * a00 - a02 * a20) * inverseDeterminant;
        elements[5] = (-a12 * a00 + a02 * a10) * inverseDeterminant;
        elements[6] = b21 * inverseDeterminant;
        elements[7] = (-a21 * a00 + a01 * a20) * inverseDeterminant;
        elements[8] = (a11 * a00 - a01 * a10) * inverseDeterminant;
        return out;
    }
}

const ZERO_VALUES = Object.freeze([0, 0, 0, 0, 0, 0, 0, 0, 0]);

// Work buffers for single method calls. They are never returned.
const MULTIPLY_SCRATCH = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const TRANSPOSE_SCRATCH = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const ROTATION_SCRATCH = new Matrix3();
const ROTATED_SCRATCH = new Matrix3();
const TRANSPOSED_SCRATCH = new Matrix3();

InstallArrayAccessGuards(Matrix3.prototype, 9, "Matrix3");
