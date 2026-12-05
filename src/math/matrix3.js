export class Matrix3 {
    static Multiply(left, right, out = new Array(9)) {
        const result = out === left || out === right ? new Array(9) : out;
        for (let column = 0; column < 3; column += 1) {
            for (let row = 0; row < 3; row += 1) {
                const index = column * 3 + row;
                result[index] =
                    left[row] * right[column * 3] +
                    left[3 + row] * right[column * 3 + 1] +
                    left[6 + row] * right[column * 3 + 2];
            }
        }

        if (result !== out) {
            for (let index = 0; index < 9; index += 1) {
                out[index] = result[index];
            }
        }
        return out;
    }

    static TransformVector(matrix, vector, out = new Array(3)) {
        const x = vector[0];
        const y = vector[1];
        const z = vector[2];
        out[0] = matrix[0] * x + matrix[3] * y + matrix[6] * z;
        out[1] = matrix[1] * x + matrix[4] * y + matrix[7] * z;
        out[2] = matrix[2] * x + matrix[5] * y + matrix[8] * z;
        return out;
    }

    static FromQuaternion(quaternion, out = new Array(9)) {
        const length = Math.hypot(...quaternion);
        if (!Number.isFinite(length) || length <= 1e-12) {
            out.fill(0);
            out[0] = 1;
            out[4] = 1;
            out[8] = 1;
            return out;
        }

        const x = quaternion[0] / length;
        const y = quaternion[1] / length;
        const z = quaternion[2] / length;
        const w = quaternion[3] / length;
        const r00 = 1 - 2 * (y * y + z * z);
        const r01 = 2 * (x * y - z * w);
        const r02 = 2 * (x * z + y * w);
        const r10 = 2 * (x * y + z * w);
        const r11 = 1 - 2 * (x * x + z * z);
        const r12 = 2 * (y * z - x * w);
        const r20 = 2 * (x * z - y * w);
        const r21 = 2 * (y * z + x * w);
        const r22 = 1 - 2 * (x * x + y * y);

        out[0] = r00;
        out[1] = r10;
        out[2] = r20;
        out[3] = r01;
        out[4] = r11;
        out[5] = r21;
        out[6] = r02;
        out[7] = r12;
        out[8] = r22;
        return out;
    }

    static Transpose(matrix, out = new Array(9)) {
        const result = out === matrix ? [...matrix] : out;
        for (let column = 0; column < 3; column += 1) {
            for (let row = 0; row < 3; row += 1) {
                result[column * 3 + row] = matrix[row * 3 + column];
            }
        }

        if (result !== out) {
            for (let index = 0; index < 9; index += 1) {
                out[index] = result[index];
            }
        }
        return out;
    }

    static RotateInertiaTensor(tensor, quaternion, out = new Array(9)) {
        const rotation = this.FromQuaternion(quaternion);
        const rotated = this.Multiply(rotation, tensor);
        const transposedRotation = this.Transpose(rotation);
        return this.Multiply(rotated, transposedRotation, out);
    }

    static Invert(matrix, out = new Array(9)) {
        const a00 = matrix[0];
        const a01 = matrix[1];
        const a02 = matrix[2];
        const a10 = matrix[3];
        const a11 = matrix[4];
        const a12 = matrix[5];
        const a20 = matrix[6];
        const a21 = matrix[7];
        const a22 = matrix[8];

        const b01 = a22 * a11 - a12 * a21;
        const b11 = -a22 * a10 + a12 * a20;
        const b21 = a21 * a10 - a11 * a20;
        const determinant = a00 * b01 + a01 * b11 + a02 * b21;
        if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) {
            out.fill(0);
            return out;
        }

        const inverseDeterminant = 1 / determinant;
        out[0] = b01 * inverseDeterminant;
        out[1] = (-a22 * a01 + a02 * a21) * inverseDeterminant;
        out[2] = (a12 * a01 - a02 * a11) * inverseDeterminant;
        out[3] = b11 * inverseDeterminant;
        out[4] = (a22 * a00 - a02 * a20) * inverseDeterminant;
        out[5] = (-a12 * a00 + a02 * a10) * inverseDeterminant;
        out[6] = b21 * inverseDeterminant;
        out[7] = (-a21 * a00 + a01 * a20) * inverseDeterminant;
        out[8] = (a11 * a00 - a01 * a10) * inverseDeterminant;
        return out;
    }
}
