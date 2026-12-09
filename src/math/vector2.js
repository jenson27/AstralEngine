import { InstallArrayAccessGuards } from "./array-access-guards.js";

export class Vector2 {
    constructor(x = 0, y = 0) {
        this.x = x;
        this.y = y;
    }

    static FromArray(values, offset = 0) {
        return new Vector2(values[offset], values[offset + 1]);
    }

    Set(x, y) {
        this.x = x;
        this.y = y;
        return this;
    }

    CopyFrom(vector) {
        return this.Set(vector.x, vector.y);
    }

    Clone() {
        return new Vector2(this.x, this.y);
    }

    GetAxis(axis) {
        if (axis === 0) {
            return this.x;
        }
        if (axis === 1) {
            return this.y;
        }
        throw new RangeError("Vector2 axis must be 0 or 1.");
    }

    SetAxis(axis, value) {
        if (axis === 0) {
            this.x = value;
        } else if (axis === 1) {
            this.y = value;
        } else {
            throw new RangeError("Vector2 axis must be 0 or 1.");
        }
        return this;
    }

    Add(vector) {
        return this.AddInto(vector, new Vector2());
    }

    AddInto(vector, out) {
        return out.Set(this.x + vector.x, this.y + vector.y);
    }

    Subtract(vector) {
        return this.SubtractInto(vector, new Vector2());
    }

    SubtractInto(vector, out) {
        return out.Set(this.x - vector.x, this.y - vector.y);
    }

    Scale(amount) {
        return this.ScaleInto(amount, new Vector2());
    }

    ScaleInto(amount, out) {
        return out.Set(this.x * amount, this.y * amount);
    }

    Lerp(end, alpha) {
        return this.LerpInto(end, alpha, new Vector2());
    }

    LerpInto(end, alpha, out) {
        return out.Set(
            this.x + (end.x - this.x) * alpha,
            this.y + (end.y - this.y) * alpha,
        );
    }

    Dot(vector) {
        return this.x * vector.x + this.y * vector.y;
    }

    // Returns the scalar z component of the 3D cross product.
    Cross(vector) {
        return this.x * vector.y - this.y * vector.x;
    }

    LengthSquared() {
        return this.Dot(this);
    }

    Length() {
        return Math.sqrt(this.LengthSquared());
    }

    Normalize(fallback = DEFAULT_NORMALIZE_FALLBACK) {
        return this.NormalizeInto(fallback, new Vector2());
    }

    NormalizeInto(fallback, out) {
        const length = this.Length();
        if (length > 1e-12) {
            return out.Set(this.x / length, this.y / length);
        }

        return out.Set(fallback.x, fallback.y);
    }

    ToArray() {
        return [this.x, this.y];
    }

    // JSON.stringify() calls toJSON() by this exact name.
    toJSON() {
        return this.ToArray();
    }

    WriteTo(target, offset = 0) {
        target[offset] = this.x;
        target[offset + 1] = this.y;
        return target;
    }
}

const DEFAULT_NORMALIZE_FALLBACK = Object.freeze(new Vector2(1, 0));

InstallArrayAccessGuards(Vector2.prototype, 2, "Vector2");
