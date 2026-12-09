import { InstallArrayAccessGuards } from "./array-access-guards.js";
import { Vector2 } from "./vector2.js";

// Stores four values in column-major order.
export class Matrix2 {
    constructor() {
        this.elements = [1, 0, 0, 1];
    }

    static Identity() {
        return new Matrix2();
    }

    static IdentityInto(out) {
        const elements = out.elements;
        elements[0] = 1;
        elements[1] = 0;
        elements[2] = 0;
        elements[3] = 1;
        return out;
    }

    static FromArray(values, offset = 0) {
        const matrix = new Matrix2();
        for (let index = 0; index < 4; index += 1) {
            matrix.elements[index] = values[offset + index];
        }
        return matrix;
    }

    CopyFrom(matrix) {
        for (let index = 0; index < 4; index += 1) {
            this.elements[index] = matrix.elements[index];
        }
        return this;
    }

    Clone() {
        return new Matrix2().CopyFrom(this);
    }

    Multiply(right) {
        return this.MultiplyInto(right, new Matrix2());
    }

    MultiplyInto(right, out) {
        const left = this.elements;
        const other = right.elements;
        const isAliased = out === this || out === right;
        const result = isAliased ? MULTIPLY_SCRATCH : out.elements;
        for (let column = 0; column < 2; column += 1) {
            for (let row = 0; row < 2; row += 1) {
                result[column * 2 + row] =
                    left[row] * other[column * 2] +
                    left[2 + row] * other[column * 2 + 1];
            }
        }

        if (isAliased) {
            for (let index = 0; index < 4; index += 1) {
                out.elements[index] = result[index];
            }
        }
        return out;
    }

    TransformVector(vector) {
        return this.TransformVectorInto(vector, new Vector2());
    }

    TransformVectorInto(vector, out) {
        const elements = this.elements;
        const x = vector.x;
        const y = vector.y;
        return out.Set(
            elements[0] * x + elements[2] * y,
            elements[1] * x + elements[3] * y,
        );
    }

    Determinant() {
        const elements = this.elements;
        return elements[0] * elements[3] - elements[1] * elements[2];
    }

    Invert() {
        return this.InvertInto(new Matrix2());
    }

    // Writes zeros when the matrix is singular or non-finite.
    InvertInto(out) {
        const determinant = this.Determinant();
        const elements = out.elements;
        if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) {
            elements.fill(0);
            return out;
        }

        const inverseDeterminant = 1 / determinant;
        const a = this.elements[0];
        const b = this.elements[1];
        const c = this.elements[2];
        const d = this.elements[3];
        elements[0] = d * inverseDeterminant;
        elements[1] = -b * inverseDeterminant;
        elements[2] = -c * inverseDeterminant;
        elements[3] = a * inverseDeterminant;
        return out;
    }
}

// Work buffer for aliased multiplication. It is never returned.
const MULTIPLY_SCRATCH = [0, 0, 0, 0];

InstallArrayAccessGuards(Matrix2.prototype, 4, "Matrix2");
