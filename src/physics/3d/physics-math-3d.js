export function Add3(left, right) {
    return [left[0] + right[0], left[1] + right[1], left[2] + right[2]];
}

export function Subtract3(left, right) {
    return [left[0] - right[0], left[1] - right[1], left[2] - right[2]];
}

export function Scale3(vector, amount) {
    return [vector[0] * amount, vector[1] * amount, vector[2] * amount];
}

export function Dot3(left, right) {
    return left[0] * right[0] + left[1] * right[1] + left[2] * right[2];
}

export function Cross3(left, right) {
    return [
        left[1] * right[2] - left[2] * right[1],
        left[2] * right[0] - left[0] * right[2],
        left[0] * right[1] - left[1] * right[0],
    ];
}

export function LengthSquared3(vector) {
    return Dot3(vector, vector);
}

export function Length3(vector) {
    return Math.sqrt(LengthSquared3(vector));
}

export function Normalize3(vector, fallback = [1, 0, 0]) {
    const length = Length3(vector);
    return length > 1e-12 ? Scale3(vector, 1 / length) : [...fallback];
}

export function QuaternionFromEuler(rotation) {
    const halfX = rotation[0] * 0.5;
    const halfY = rotation[1] * 0.5;
    const halfZ = rotation[2] * 0.5;
    const sineX = Math.sin(halfX);
    const cosineX = Math.cos(halfX);
    const sineY = Math.sin(halfY);
    const cosineY = Math.cos(halfY);
    const sineZ = Math.sin(halfZ);
    const cosineZ = Math.cos(halfZ);

    return NormalizeQuaternion([
        sineX * cosineY * cosineZ - cosineX * sineY * sineZ,
        cosineX * sineY * cosineZ + sineX * cosineY * sineZ,
        cosineX * cosineY * sineZ - sineX * sineY * cosineZ,
        cosineX * cosineY * cosineZ + sineX * sineY * sineZ,
    ]);
}

export function EulerFromQuaternion(quaternion) {
    const [x, y, z, w] = NormalizeQuaternion(quaternion);
    const pitchInput = 2 * (w * y - z * x);
    return [
        Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)),
        Math.asin(Math.max(-1, Math.min(1, pitchInput))),
        Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)),
    ];
}

export function NormalizeQuaternion(quaternion) {
    const length = Math.hypot(...quaternion);
    if (!Number.isFinite(length) || length <= 1e-12) {
        return [0, 0, 0, 1];
    }
    return quaternion.map((value) => value / length);
}

export function MultiplyQuaternions(left, right) {
    return NormalizeQuaternion([
        left[3] * right[0] + left[0] * right[3] +
            left[1] * right[2] - left[2] * right[1],
        left[3] * right[1] - left[0] * right[2] +
            left[1] * right[3] + left[2] * right[0],
        left[3] * right[2] + left[0] * right[1] -
            left[1] * right[0] + left[2] * right[3],
        left[3] * right[3] - left[0] * right[0] -
            left[1] * right[1] - left[2] * right[2],
    ]);
}

export function ConjugateQuaternion(quaternion) {
    return [-quaternion[0], -quaternion[1], -quaternion[2], quaternion[3]];
}

export function Rotate3(quaternion, vector) {
    const q = NormalizeQuaternion(quaternion);
    const axis = [q[0], q[1], q[2]];
    const twiceCross = Scale3(Cross3(axis, vector), 2);
    return Add3(vector, Add3(Scale3(twiceCross, q[3]), Cross3(axis, twiceCross)));
}

export function InverseRotate3(quaternion, vector) {
    return Rotate3(ConjugateQuaternion(quaternion), vector);
}

export function IntegrateQuaternion(quaternion, angularVelocity, deltaTime) {
    const angular = [
        angularVelocity[0],
        angularVelocity[1],
        angularVelocity[2],
        0,
    ];
    const derivative = MultiplyQuaternionRaw(angular, quaternion);
    return NormalizeQuaternion(
        quaternion.map(
            (value, index) =>
                value + 0.5 * derivative[index] * deltaTime,
        ),
    );
}

export function GetAngularVelocityBetweenQuaternions(
    previous,
    current,
    deltaTime,
) {
    if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
        throw new RangeError("Angular velocity delta time must be positive.");
    }

    let delta = MultiplyQuaternions(current, ConjugateQuaternion(previous));
    if (delta[3] < 0) {
        delta = delta.map((value) => -value);
    }

    const scalar = Math.max(-1, Math.min(1, delta[3]));
    const angle = 2 * Math.acos(scalar);
    const sine = Math.sqrt(Math.max(1 - scalar * scalar, 0));
    if (sine < 1e-8 || angle < 1e-8) {
        return [0, 0, 0];
    }

    const scale = angle / (sine * deltaTime);
    return [delta[0] * scale, delta[1] * scale, delta[2] * scale];
}

function MultiplyQuaternionRaw(left, right) {
    return [
        left[3] * right[0] + left[0] * right[3] +
            left[1] * right[2] - left[2] * right[1],
        left[3] * right[1] - left[0] * right[2] +
            left[1] * right[3] + left[2] * right[0],
        left[3] * right[2] + left[0] * right[1] -
            left[1] * right[0] + left[2] * right[3],
        left[3] * right[3] - left[0] * right[0] -
            left[1] * right[1] - left[2] * right[2],
    ];
}

export function QuaternionAxes(quaternion) {
    return [
        Rotate3(quaternion, [1, 0, 0]),
        Rotate3(quaternion, [0, 1, 0]),
        Rotate3(quaternion, [0, 0, 1]),
    ];
}

export function MultiplyMatrix3Vector3(matrix, vector) {
    return [
        matrix[0] * vector[0] + matrix[1] * vector[1] + matrix[2] * vector[2],
        matrix[3] * vector[0] + matrix[4] * vector[1] + matrix[5] * vector[2],
        matrix[6] * vector[0] + matrix[7] * vector[1] + matrix[8] * vector[2],
    ];
}

function MultiplyMatrix3(left, right) {
    const result = new Array(9).fill(0);
    for (let row = 0; row < 3; row += 1) {
        for (let column = 0; column < 3; column += 1) {
            for (let inner = 0; inner < 3; inner += 1) {
                result[row * 3 + column] +=
                    left[row * 3 + inner] * right[inner * 3 + column];
            }
        }
    }
    return result;
}

function TransposeMatrix3(matrix) {
    return [
        matrix[0], matrix[3], matrix[6],
        matrix[1], matrix[4], matrix[7],
        matrix[2], matrix[5], matrix[8],
    ];
}

function QuaternionMatrix3(quaternion) {
    const [x, y, z, w] = NormalizeQuaternion(quaternion);
    return [
        1 - 2 * (y * y + z * z),
        2 * (x * y - z * w),
        2 * (x * z + y * w),
        2 * (x * y + z * w),
        1 - 2 * (x * x + z * z),
        2 * (y * z - x * w),
        2 * (x * z - y * w),
        2 * (y * z + x * w),
        1 - 2 * (x * x + y * y),
    ];
}

export function RotateInertiaTensor(tensor, quaternion) {
    const rotation = QuaternionMatrix3(quaternion);
    return MultiplyMatrix3(
        MultiplyMatrix3(rotation, tensor),
        TransposeMatrix3(rotation),
    );
}

export function InvertMatrix3(matrix) {
    const [a, b, c, d, e, f, g, h, i] = matrix;
    const cofactors = [
        e * i - f * h,
        c * h - b * i,
        b * f - c * e,
        f * g - d * i,
        a * i - c * g,
        c * d - a * f,
        d * h - e * g,
        b * g - a * h,
        a * e - b * d,
    ];
    const determinant = a * cofactors[0] + b * cofactors[3] + c * cofactors[6];
    if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) {
        return new Array(9).fill(0);
    }
    return cofactors.map((value) => value / determinant);
}
