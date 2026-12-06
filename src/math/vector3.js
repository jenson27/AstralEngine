export class Vector3 {
    static Add(left, right, out = new Array(3)) {
        out[0] = left[0] + right[0];
        out[1] = left[1] + right[1];
        out[2] = left[2] + right[2];
        return out;
    }

    static Subtract(left, right, out = new Array(3)) {
        out[0] = left[0] - right[0];
        out[1] = left[1] - right[1];
        out[2] = left[2] - right[2];
        return out;
    }

    static Scale(vector, amount, out = new Array(3)) {
        out[0] = vector[0] * amount;
        out[1] = vector[1] * amount;
        out[2] = vector[2] * amount;
        return out;
    }

    static Lerp(start, end, alpha, out = new Array(3)) {
        for (let axis = 0; axis < 3; axis += 1) {
            out[axis] = start[axis] + (end[axis] - start[axis]) * alpha;
        }
        return out;
    }

    static Dot(left, right) {
        return left[0] * right[0] + left[1] * right[1] + left[2] * right[2];
    }

    static Cross(left, right, out = new Array(3)) {
        out[0] = left[1] * right[2] - left[2] * right[1];
        out[1] = left[2] * right[0] - left[0] * right[2];
        out[2] = left[0] * right[1] - left[1] * right[0];
        return out;
    }

    static LengthSquared(vector) {
        return this.Dot(vector, vector);
    }

    static Length(vector) {
        return Math.sqrt(this.LengthSquared(vector));
    }

    static Normalize(vector, fallback = [1, 0, 0], out = new Array(3)) {
        const length = this.Length(vector);
        if (length > 1e-12) {
            out[0] = vector[0] / length;
            out[1] = vector[1] / length;
            out[2] = vector[2] / length;
            return out;
        }

        out[0] = fallback[0];
        out[1] = fallback[1];
        out[2] = fallback[2];
        return out;
    }
}
