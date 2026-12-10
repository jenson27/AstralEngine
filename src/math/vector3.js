export class Vector3 {
    // Shared frozen unit axes. Never write into them.
    static UnitX = Object.freeze(new Vector3(1, 0, 0));
    static UnitY = Object.freeze(new Vector3(0, 1, 0));
    static UnitZ = Object.freeze(new Vector3(0, 0, 1));

    constructor(x = 0, y = 0, z = 0) {
        this.x = x;
        this.y = y;
        this.z = z;
    }

    static FromArray(values, offset = 0) {
        return new Vector3(
            values[offset],
            values[offset + 1],
            values[offset + 2],
        );
    }

    Set(x, y, z) {
        this.x = x;
        this.y = y;
        this.z = z;
        return this;
    }

    CopyFrom(vector) {
        return this.Set(vector.x, vector.y, vector.z);
    }

    Clone() {
        return new Vector3(this.x, this.y, this.z);
    }

    GetAxis(axis) {
        if (axis === 0) {
            return this.x;
        }
        if (axis === 1) {
            return this.y;
        }
        if (axis === 2) {
            return this.z;
        }
        throw new RangeError("Vector3 axis must be 0, 1, or 2.");
    }

    SetAxis(axis, value) {
        if (axis === 0) {
            this.x = value;
        } else if (axis === 1) {
            this.y = value;
        } else if (axis === 2) {
            this.z = value;
        } else {
            throw new RangeError("Vector3 axis must be 0, 1, or 2.");
        }
        return this;
    }

    Add(vector) {
        return this.AddInto(vector, new Vector3());
    }

    AddInto(vector, out) {
        return out.Set(
            this.x + vector.x,
            this.y + vector.y,
            this.z + vector.z,
        );
    }

    Subtract(vector) {
        return this.SubtractInto(vector, new Vector3());
    }

    SubtractInto(vector, out) {
        return out.Set(
            this.x - vector.x,
            this.y - vector.y,
            this.z - vector.z,
        );
    }

    Scale(amount) {
        return this.ScaleInto(amount, new Vector3());
    }

    ScaleInto(amount, out) {
        return out.Set(this.x * amount, this.y * amount, this.z * amount);
    }

    Lerp(end, alpha) {
        return this.LerpInto(end, alpha, new Vector3());
    }

    LerpInto(end, alpha, out) {
        return out.Set(
            this.x + (end.x - this.x) * alpha,
            this.y + (end.y - this.y) * alpha,
            this.z + (end.z - this.z) * alpha,
        );
    }

    Dot(vector) {
        return this.x * vector.x + this.y * vector.y + this.z * vector.z;
    }

    Cross(vector) {
        return this.CrossInto(vector, new Vector3());
    }

    CrossInto(vector, out) {
        return out.Set(
            this.y * vector.z - this.z * vector.y,
            this.z * vector.x - this.x * vector.z,
            this.x * vector.y - this.y * vector.x,
        );
    }

    LengthSquared() {
        return this.Dot(this);
    }

    Length() {
        return Math.sqrt(this.LengthSquared());
    }

    Normalize(fallback = Vector3.UnitX) {
        return this.NormalizeInto(new Vector3(), fallback);
    }

    NormalizeInto(out, fallback = Vector3.UnitX) {
        const length = this.Length();
        if (length > 1e-12) {
            return out.Set(
                this.x / length,
                this.y / length,
                this.z / length,
            );
        }

        return out.Set(fallback.x, fallback.y, fallback.z);
    }

    ToArray() {
        return [this.x, this.y, this.z];
    }

    // JSON.stringify() calls toJSON() by this exact name.
    toJSON() {
        return this.ToArray();
    }

    WriteTo(target, offset = 0) {
        target[offset] = this.x;
        target[offset + 1] = this.y;
        target[offset + 2] = this.z;
        return target;
    }
}
