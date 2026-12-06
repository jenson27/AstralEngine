export class Vector2 {
    static Add(left, right, out = new Array(2)) {
        out[0] = left[0] + right[0];
        out[1] = left[1] + right[1];
        return out;
    }

    static Subtract(left, right, out = new Array(2)) {
        out[0] = left[0] - right[0];
        out[1] = left[1] - right[1];
        return out;
    }

    static Scale(vector, amount, out = new Array(2)) {
        out[0] = vector[0] * amount;
        out[1] = vector[1] * amount;
        return out;
    }

    static Lerp(start, end, alpha, out = new Array(2)) {
        for (let axis = 0; axis < 2; axis += 1) {
            out[axis] = start[axis] + (end[axis] - start[axis]) * alpha;
        }
        return out;
    }

    static Dot(left, right) {
        return left[0] * right[0] + left[1] * right[1];
    }

    static Cross(left, right) {
        return left[0] * right[1] - left[1] * right[0];
    }

    static LengthSquared(vector) {
        return this.Dot(vector, vector);
    }

    static Length(vector) {
        return Math.sqrt(this.LengthSquared(vector));
    }

    static Normalize(vector, fallback = [1, 0], out = new Array(2)) {
        const length = this.Length(vector);
        if (length > 1e-12) {
            out[0] = vector[0] / length;
            out[1] = vector[1] / length;
            return out;
        }

        out[0] = fallback[0];
        out[1] = fallback[1];
        return out;
    }
}
