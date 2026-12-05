export class Quaternion {
    static FromEuler(rotation, out = new Array(4)) {
        const halfX = rotation[0] * 0.5;
        const halfY = rotation[1] * 0.5;
        const halfZ = rotation[2] * 0.5;
        const sineX = Math.sin(halfX);
        const cosineX = Math.cos(halfX);
        const sineY = Math.sin(halfY);
        const cosineY = Math.cos(halfY);
        const sineZ = Math.sin(halfZ);
        const cosineZ = Math.cos(halfZ);

        out[0] =
            sineX * cosineY * cosineZ -
            cosineX * sineY * sineZ;
        out[1] =
            cosineX * sineY * cosineZ +
            sineX * cosineY * sineZ;
        out[2] =
            cosineX * cosineY * sineZ -
            sineX * sineY * cosineZ;
        out[3] =
            cosineX * cosineY * cosineZ +
            sineX * sineY * sineZ;
        return this.Normalize(out, out);
    }

    static Normalize(quaternion, out = new Array(4)) {
        const length = Math.hypot(...quaternion);
        if (!Number.isFinite(length) || length <= 1e-12) {
            out[0] = 0;
            out[1] = 0;
            out[2] = 0;
            out[3] = 1;
            return out;
        }

        const x = quaternion[0];
        const y = quaternion[1];
        const z = quaternion[2];
        const w = quaternion[3];
        out[0] = x / length;
        out[1] = y / length;
        out[2] = z / length;
        out[3] = w / length;
        return out;
    }

    static ToEuler(quaternion, out = new Array(3)) {
        const normalized = this.Normalize(quaternion);
        const x = normalized[0];
        const y = normalized[1];
        const z = normalized[2];
        const w = normalized[3];
        const pitchInput = 2 * (w * y - z * x);

        out[0] = Math.atan2(
            2 * (w * x + y * z),
            1 - 2 * (x * x + y * y),
        );
        out[1] = Math.asin(Math.max(-1, Math.min(1, pitchInput)));
        out[2] = Math.atan2(
            2 * (w * z + x * y),
            1 - 2 * (y * y + z * z),
        );
        return out;
    }

    static Multiply(left, right, out = new Array(4)) {
        const x =
            left[3] * right[0] + left[0] * right[3] +
            left[1] * right[2] - left[2] * right[1];
        const y =
            left[3] * right[1] - left[0] * right[2] +
            left[1] * right[3] + left[2] * right[0];
        const z =
            left[3] * right[2] + left[0] * right[1] -
            left[1] * right[0] + left[2] * right[3];
        const w =
            left[3] * right[3] - left[0] * right[0] -
            left[1] * right[1] - left[2] * right[2];
        out[0] = x;
        out[1] = y;
        out[2] = z;
        out[3] = w;
        return this.Normalize(out, out);
    }

    static Conjugate(quaternion, out = new Array(4)) {
        out[0] = -quaternion[0];
        out[1] = -quaternion[1];
        out[2] = -quaternion[2];
        out[3] = quaternion[3];
        return out;
    }

    static Rotate(quaternion, vector, out = new Array(3)) {
        const q = this.Normalize(quaternion);
        const x = q[0];
        const y = q[1];
        const z = q[2];
        const w = q[3];
        const vectorX = vector[0];
        const vectorY = vector[1];
        const vectorZ = vector[2];
        const tx = 2 * (y * vectorZ - z * vectorY);
        const ty = 2 * (z * vectorX - x * vectorZ);
        const tz = 2 * (x * vectorY - y * vectorX);

        out[0] = vectorX + w * tx + y * tz - z * ty;
        out[1] = vectorY + w * ty + z * tx - x * tz;
        out[2] = vectorZ + w * tz + x * ty - y * tx;
        return out;
    }

    static InverseRotate(quaternion, vector, out = new Array(3)) {
        const q = this.Normalize(quaternion);
        return this.Rotate([-q[0], -q[1], -q[2], q[3]], vector, out);
    }

    static Integrate(quaternion, angularVelocity, deltaTime, out = new Array(4)) {
        const x = quaternion[0];
        const y = quaternion[1];
        const z = quaternion[2];
        const w = quaternion[3];
        const angularX = angularVelocity[0];
        const angularY = angularVelocity[1];
        const angularZ = angularVelocity[2];
        const derivativeX =
            w * angularX + angularY * z - angularZ * y;
        const derivativeY =
            w * angularY - angularX * z + angularZ * x;
        const derivativeZ =
            w * angularZ + angularX * y - angularY * x;
        const derivativeW =
            -angularX * x - angularY * y - angularZ * z;

        out[0] = x + 0.5 * derivativeX * deltaTime;
        out[1] = y + 0.5 * derivativeY * deltaTime;
        out[2] = z + 0.5 * derivativeZ * deltaTime;
        out[3] = w + 0.5 * derivativeW * deltaTime;
        return this.Normalize(out, out);
    }

    static AngularVelocity(previous, current, deltaTime, out = new Array(3)) {
        if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
            throw new RangeError("Angular velocity delta time must be positive.");
        }

        const delta = this.Multiply(current, this.Conjugate(previous));
        if (delta[3] < 0) {
            for (let index = 0; index < 4; index += 1) {
                delta[index] = -delta[index];
            }
        }

        const scalar = Math.max(-1, Math.min(1, delta[3]));
        const angle = 2 * Math.acos(scalar);
        const sine = Math.sqrt(Math.max(1 - scalar * scalar, 0));
        if (sine < 1e-8 || angle < 1e-8) {
            out[0] = 0;
            out[1] = 0;
            out[2] = 0;
            return out;
        }

        const scale = angle / (sine * deltaTime);
        out[0] = delta[0] * scale;
        out[1] = delta[1] * scale;
        out[2] = delta[2] * scale;
        return out;
    }

    static Axes(quaternion) {
        return [
            this.Rotate(quaternion, [1, 0, 0]),
            this.Rotate(quaternion, [0, 1, 0]),
            this.Rotate(quaternion, [0, 0, 1]),
        ];
    }

    static Slerp(start, end, alpha, out = new Array(4)) {
        if (!Number.isFinite(alpha) || alpha < 0 || alpha > 1) {
            throw new RangeError(
                "Quaternion interpolation alpha must be between 0 and 1.",
            );
        }

        const startValues = [start[0], start[1], start[2], start[3]];
        let endValues = [end[0], end[1], end[2], end[3]];
        let dot = startValues.reduce(
            (sum, value, index) => sum + value * endValues[index],
            0,
        );

        if (dot < 0) {
            dot = -dot;
            endValues = endValues.map((value) => -value);
        }

        if (dot > 0.9995) {
            for (let index = 0; index < 4; index += 1) {
                out[index] =
                    startValues[index] +
                    (endValues[index] - startValues[index]) * alpha;
            }
            return this.Normalize(out, out);
        }

        const angle = Math.acos(Math.min(1, dot));
        const sineAngle = Math.sin(angle);
        const startWeight = Math.sin((1 - alpha) * angle) / sineAngle;
        const endWeight = Math.sin(alpha * angle) / sineAngle;
        for (let index = 0; index < 4; index += 1) {
            out[index] =
                startValues[index] * startWeight +
                endValues[index] * endWeight;
        }
        return out;
    }
}
