export class Matrix2 {
    static Identity(out = new Array(4)) {
        out[0] = 1;
        out[1] = 0;
        out[2] = 0;
        out[3] = 1;
        return out;
    }

    static Multiply(left, right, out = new Array(4)) {
        const result = out === left || out === right ? new Array(4) : out;
        for (let column = 0; column < 2; column += 1) {
            for (let row = 0; row < 2; row += 1) {
                const index = column * 2 + row;
                result[index] =
                    left[row] * right[column * 2] +
                    left[2 + row] * right[column * 2 + 1];
            }
        }

        if (result !== out) {
            for (let index = 0; index < 4; index += 1) {
                out[index] = result[index];
            }
        }
        return out;
    }

    static TransformVector(matrix, vector, out = new Array(2)) {
        const x = vector[0];
        const y = vector[1];
        out[0] = matrix[0] * x + matrix[2] * y;
        out[1] = matrix[1] * x + matrix[3] * y;
        return out;
    }

    static Determinant(matrix) {
        return matrix[0] * matrix[3] - matrix[1] * matrix[2];
    }

    static Invert(matrix, out = new Array(4)) {
        const determinant = this.Determinant(matrix);
        if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) {
            out.fill(0);
            return out;
        }

        const inverseDeterminant = 1 / determinant;
        const a = matrix[0];
        const b = matrix[1];
        const c = matrix[2];
        const d = matrix[3];
        out[0] = d * inverseDeterminant;
        out[1] = -b * inverseDeterminant;
        out[2] = -c * inverseDeterminant;
        out[3] = a * inverseDeterminant;
        return out;
    }
}
