import { Vector3 } from "./vector3.js";

export class Quaternion {
    constructor(x = 0, y = 0, z = 0, w = 1) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.w = w;
    }

    static FromArray(values, offset = 0) {
        return new Quaternion(
            values[offset],
            values[offset + 1],
            values[offset + 2],
            values[offset + 3],
        );
    }

    static FromAxisAngle(axis, angle) {
        return Quaternion.FromAxisAngleInto(axis, angle, new Quaternion());
    }

    // Expects a unit axis. Positive angles follow the right-hand rule.
    static FromAxisAngleInto(axis, angle, out) {
        const sine = Math.sin(angle * 0.5);
        return out.Set(
            axis.x * sine,
            axis.y * sine,
            axis.z * sine,
            Math.cos(angle * 0.5),
        );
    }

    static FromEuler(rotation) {
        return Quaternion.FromEulerInto(rotation, new Quaternion());
    }

    static FromEulerInto(rotation, out) {
        const halfX = rotation.x * 0.5;
        const halfY = rotation.y * 0.5;
        const halfZ = rotation.z * 0.5;
        const sineX = Math.sin(halfX);
        const cosineX = Math.cos(halfX);
        const sineY = Math.sin(halfY);
        const cosineY = Math.cos(halfY);
        const sineZ = Math.sin(halfZ);
        const cosineZ = Math.cos(halfZ);

        out.Set(
            sineX * cosineY * cosineZ -
                cosineX * sineY * sineZ,
            cosineX * sineY * cosineZ +
                sineX * cosineY * sineZ,
            cosineX * cosineY * sineZ -
                sineX * sineY * cosineZ,
            cosineX * cosineY * cosineZ +
                sineX * sineY * sineZ,
        );
        return out.NormalizeInto(out);
    }

    static AngularVelocity(previous, current, deltaTime) {
        return Quaternion.AngularVelocityInto(
            previous,
            current,
            deltaTime,
            new Vector3(),
        );
    }

    static AngularVelocityInto(previous, current, deltaTime, out) {
        if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
            throw new RangeError("Angular velocity delta time must be positive.");
        }

        const delta = current.MultiplyInto(
            previous.ConjugateInto(DELTA_SCRATCH),
            DELTA_SCRATCH,
        );
        if (delta.w < 0) {
            delta.Set(-delta.x, -delta.y, -delta.z, -delta.w);
        }

        const scalar = Math.max(-1, Math.min(1, delta.w));
        const angle = 2 * Math.acos(scalar);
        const sine = Math.sqrt(Math.max(1 - scalar * scalar, 0));
        if (sine < 1e-8 || angle < 1e-8) {
            return out.Set(0, 0, 0);
        }

        const scale = angle / (sine * deltaTime);
        return out.Set(delta.x * scale, delta.y * scale, delta.z * scale);
    }

    Set(x, y, z, w) {
        this.x = x;
        this.y = y;
        this.z = z;
        this.w = w;
        return this;
    }

    CopyFrom(quaternion) {
        return this.Set(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    }

    Clone() {
        return new Quaternion(this.x, this.y, this.z, this.w);
    }

    Normalize() {
        return this.NormalizeInto(new Quaternion());
    }

    NormalizeInto(out) {
        const length = Math.hypot(this.x, this.y, this.z, this.w);
        if (!Number.isFinite(length) || length <= 1e-12) {
            return out.Set(0, 0, 0, 1);
        }

        return out.Set(
            this.x / length,
            this.y / length,
            this.z / length,
            this.w / length,
        );
    }

    ToEuler() {
        return this.ToEulerInto(new Vector3());
    }

    ToEulerInto(out) {
        const normalized = this.NormalizeInto(EULER_SCRATCH);
        const x = normalized.x;
        const y = normalized.y;
        const z = normalized.z;
        const w = normalized.w;
        const pitchInput = 2 * (w * y - z * x);

        return out.Set(
            Math.atan2(
                2 * (w * x + y * z),
                1 - 2 * (x * x + y * y),
            ),
            Math.asin(Math.max(-1, Math.min(1, pitchInput))),
            Math.atan2(
                2 * (w * z + x * y),
                1 - 2 * (y * y + z * z),
            ),
        );
    }

    Multiply(right) {
        return this.MultiplyInto(right, new Quaternion());
    }

    MultiplyInto(right, out) {
        const x =
            this.w * right.x + this.x * right.w +
            this.y * right.z - this.z * right.y;
        const y =
            this.w * right.y - this.x * right.z +
            this.y * right.w + this.z * right.x;
        const z =
            this.w * right.z + this.x * right.y -
            this.y * right.x + this.z * right.w;
        const w =
            this.w * right.w - this.x * right.x -
            this.y * right.y - this.z * right.z;
        return out.Set(x, y, z, w).NormalizeInto(out);
    }

    Conjugate() {
        return this.ConjugateInto(new Quaternion());
    }

    ConjugateInto(out) {
        return out.Set(-this.x, -this.y, -this.z, this.w);
    }

    Rotate(vector) {
        return this.RotateInto(vector, new Vector3());
    }

    RotateInto(vector, out) {
        const rotation = this.NormalizeInto(ROTATE_SCRATCH);
        const x = rotation.x;
        const y = rotation.y;
        const z = rotation.z;
        const w = rotation.w;
        const vectorX = vector.x;
        const vectorY = vector.y;
        const vectorZ = vector.z;
        const tx = 2 * (y * vectorZ - z * vectorY);
        const ty = 2 * (z * vectorX - x * vectorZ);
        const tz = 2 * (x * vectorY - y * vectorX);

        return out.Set(
            vectorX + w * tx + y * tz - z * ty,
            vectorY + w * ty + z * tx - x * tz,
            vectorZ + w * tz + x * ty - y * tx,
        );
    }

    InverseRotate(vector) {
        return this.InverseRotateInto(vector, new Vector3());
    }

    InverseRotateInto(vector, out) {
        return this.NormalizeInto(INVERSE_SCRATCH)
            .ConjugateInto(INVERSE_SCRATCH)
            .RotateInto(vector, out);
    }

    Integrate(angularVelocity, deltaTime) {
        return this.IntegrateInto(angularVelocity, deltaTime, new Quaternion());
    }

    IntegrateInto(angularVelocity, deltaTime, out) {
        const x = this.x;
        const y = this.y;
        const z = this.z;
        const w = this.w;
        const angularX = angularVelocity.x;
        const angularY = angularVelocity.y;
        const angularZ = angularVelocity.z;
        const derivativeX =
            w * angularX + angularY * z - angularZ * y;
        const derivativeY =
            w * angularY - angularX * z + angularZ * x;
        const derivativeZ =
            w * angularZ + angularX * y - angularY * x;
        const derivativeW =
            -angularX * x - angularY * y - angularZ * z;

        return out.Set(
            x + 0.5 * derivativeX * deltaTime,
            y + 0.5 * derivativeY * deltaTime,
            z + 0.5 * derivativeZ * deltaTime,
            w + 0.5 * derivativeW * deltaTime,
        ).NormalizeInto(out);
    }

    Axes() {
        return [
            this.Rotate(new Vector3(1, 0, 0)),
            this.Rotate(new Vector3(0, 1, 0)),
            this.Rotate(new Vector3(0, 0, 1)),
        ];
    }

    Slerp(end, alpha) {
        return this.SlerpInto(end, alpha, new Quaternion());
    }

    SlerpInto(end, alpha, out) {
        if (!Number.isFinite(alpha) || alpha < 0 || alpha > 1) {
            throw new RangeError(
                "Quaternion interpolation alpha must be between 0 and 1.",
            );
        }

        const startX = this.x;
        const startY = this.y;
        const startZ = this.z;
        const startW = this.w;
        let endX = end.x;
        let endY = end.y;
        let endZ = end.z;
        let endW = end.w;
        let dot =
            startX * endX + startY * endY + startZ * endZ + startW * endW;

        if (dot < 0) {
            dot = -dot;
            endX = -endX;
            endY = -endY;
            endZ = -endZ;
            endW = -endW;
        }

        if (dot > 0.9995) {
            return out.Set(
                startX + (endX - startX) * alpha,
                startY + (endY - startY) * alpha,
                startZ + (endZ - startZ) * alpha,
                startW + (endW - startW) * alpha,
            ).NormalizeInto(out);
        }

        const angle = Math.acos(Math.min(1, dot));
        const sineAngle = Math.sin(angle);
        const startWeight = Math.sin((1 - alpha) * angle) / sineAngle;
        const endWeight = Math.sin(alpha * angle) / sineAngle;
        return out.Set(
            startX * startWeight + endX * endWeight,
            startY * startWeight + endY * endWeight,
            startZ * startWeight + endZ * endWeight,
            startW * startWeight + endW * endWeight,
        );
    }

    ToArray() {
        return [this.x, this.y, this.z, this.w];
    }

    // JSON.stringify() calls toJSON() by this exact name.
    toJSON() {
        return this.ToArray();
    }

    WriteTo(target, offset = 0) {
        target[offset] = this.x;
        target[offset + 1] = this.y;
        target[offset + 2] = this.z;
        target[offset + 3] = this.w;
        return target;
    }
}

// Work buffers for single method calls. They are never returned.
const DELTA_SCRATCH = new Quaternion();
const EULER_SCRATCH = new Quaternion();
const ROTATE_SCRATCH = new Quaternion();
const INVERSE_SCRATCH = new Quaternion();
