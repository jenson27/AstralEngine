// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import { Pi2D } from "./physics-constants-2d.js";

function UnwindAngle2D(radians) {
    const x = Math.max(-1e6, Math.min(radians, 1e6));
    const twoPi = 2 * Pi2D;
    const roundToNearest = 6755399441055744;
    const k = (x / twoPi + roundToNearest) - roundToNearest;
    return x - k * twoPi;
}

function Atan2Deterministic2D(y, x) {
    if (x === 0 && y === 0) {
        return 0;
    }

    const ax = Math.abs(x);
    const ay = Math.abs(y);
    const maximum = Math.max(ay, ax);
    const minimum = Math.min(ay, ax);
    const a = minimum / maximum;
    const square = a * a;
    const cube = square * a;
    const fourthPower = square * square;
    let result = 0.024840285 * fourthPower + 0.18681418;
    const t = -0.094097948 * fourthPower - 0.33213072;
    result = (result * square + t) * cube + a;

    if (ay > ax) {
        result = 1.57079637 - result;
    }
    if (x < 0) {
        result = 3.14159274 - result;
    }
    if (y < 0) {
        result = -result;
    }
    return result;
}

function ComputeCosSin2D(radians, out) {
    const x = UnwindAngle2D(radians);
    const piSquared = Pi2D * Pi2D;
    let cosine;
    if (x < -0.5 * Pi2D) {
        const y = x + Pi2D;
        const ySquared = y * y;
        cosine = -(piSquared - 4 * ySquared) / (piSquared + ySquared);
    } else if (x > 0.5 * Pi2D) {
        const y = x - Pi2D;
        const ySquared = y * y;
        cosine = -(piSquared - 4 * ySquared) / (piSquared + ySquared);
    } else {
        const ySquared = x * x;
        cosine = (piSquared - 4 * ySquared) / (piSquared + ySquared);
    }

    let sine;
    if (x < 0) {
        const y = x + Pi2D;
        sine = -16 * y * (Pi2D - y) /
            (5 * piSquared - 4 * y * (Pi2D - y));
    } else {
        sine = 16 * x * (Pi2D - x) /
            (5 * piSquared - 4 * x * (Pi2D - x));
    }

    const magnitude = Math.sqrt(sine * sine + cosine * cosine);
    const inverseMagnitude = magnitude > 0 ? 1 / magnitude : 0;
    out.c = cosine * inverseMagnitude;
    out.s = sine * inverseMagnitude;
}

/** Makes a rotation from an angle in radians. */
export function MakeRot2D(angle, out) {
    ComputeCosSin2D(angle, out);
    return out;
}

/** Returns the angle in radians in the range [-pi, pi]. */
export function GetRotAngle2D(q) {
    return Atan2Deterministic2D(q.s, q.c);
}

/** Integrates a rotation by an angular displacement and normalizes the result. */
export function IntegrateRotation2D(q, deltaAngle, out) {
    const c = q.c - deltaAngle * q.s;
    const s = q.s + deltaAngle * q.c;
    const magnitude = Math.sqrt(c * c + s * s);
    const inverseMagnitude = magnitude > 0 ? 1 / magnitude : 0;
    out.c = c * inverseMagnitude;
    out.s = s * inverseMagnitude;
    return out;
}

/** Returns the angle of b relative to a in radians. */
export function RelativeAngle2D(a, b) {
    const s = a.c * b.s - a.s * b.c;
    const c = a.c * b.c + a.s * b.s;
    return Atan2Deterministic2D(s, c);
}

/** Multiplies two rotations: a * b. */
export function MulRot2D(a, b, out) {
    const c = a.c * b.c - a.s * b.s;
    const s = a.s * b.c + a.c * b.s;
    out.c = c;
    out.s = s;
    return out;
}

/** Multiplies the inverse of a by b. */
export function InvMulRot2D(a, b, out) {
    const c = a.c * b.c + a.s * b.s;
    const s = a.c * b.s - a.s * b.c;
    out.c = c;
    out.s = s;
    return out;
}

/** Rotates a vector. */
export function RotateVector2D(q, v, out) {
    const x = q.c * v.x - q.s * v.y;
    const y = q.s * v.x + q.c * v.y;
    out.x = x;
    out.y = y;
    return out;
}

/** Inverse rotates a vector. */
export function InvRotateVector2D(q, v, out) {
    const x = q.c * v.x + q.s * v.y;
    const y = -q.s * v.x + q.c * v.y;
    out.x = x;
    out.y = y;
    return out;
}

/** Transforms a point from local space to world space. */
export function TransformPoint2D(t, point, out) {
    const x = t.q.c * point.x - t.q.s * point.y + t.p.x;
    const y = t.q.s * point.x + t.q.c * point.y + t.p.y;
    out.x = x;
    out.y = y;
    return out;
}

/** Transforms a point from world space to local space. */
export function InvTransformPoint2D(t, point, out) {
    const x = point.x - t.p.x;
    const y = point.y - t.p.y;
    const localX = t.q.c * x + t.q.s * y;
    const localY = -t.q.s * x + t.q.c * y;
    out.x = localX;
    out.y = localY;
    return out;
}

/** Multiplies transforms: a * b. */
export function MulTransforms2D(a, b, out) {
    const px = a.q.c * b.p.x - a.q.s * b.p.y + a.p.x;
    const py = a.q.s * b.p.x + a.q.c * b.p.y + a.p.y;
    const c = a.q.c * b.q.c - a.q.s * b.q.s;
    const s = a.q.s * b.q.c + a.q.c * b.q.s;
    out.p.x = px;
    out.p.y = py;
    out.q.c = c;
    out.q.s = s;
    return out;
}

/** Multiplies the inverse of transform a by transform b. */
export function InvMulTransforms2D(a, b, out) {
    const x = b.p.x - a.p.x;
    const y = b.p.y - a.p.y;
    const px = a.q.c * x + a.q.s * y;
    const py = -a.q.s * x + a.q.c * y;
    const c = a.q.c * b.q.c + a.q.s * b.q.s;
    const s = a.q.c * b.q.s - a.q.s * b.q.c;
    out.p.x = px;
    out.p.y = py;
    out.q.c = c;
    out.q.s = s;
    return out;
}

/** Vector cross product. In 2D this yields a scalar. */
export function Cross2D(a, b) {
    return a.x * b.y - a.y * b.x;
}

/** Cross product of a scalar and a vector. */
export function CrossSV2D(scalar, vector, out) {
    const { x, y } = vector;
    out.x = -scalar * y;
    out.y = scalar * x;
    return out;
}

/** Cross product of a vector and a scalar. */
export function CrossVS2D(vector, scalar, out) {
    const { x, y } = vector;
    out.x = scalar * y;
    out.y = -scalar * x;
    return out;
}

/** Returns the left pointing perpendicular vector. */
export function LeftPerp2D(vector, out) {
    const { x, y } = vector;
    out.x = -y;
    out.y = x;
    return out;
}

/** Returns the right pointing perpendicular vector. */
export function RightPerp2D(vector, out) {
    const { x, y } = vector;
    out.x = y;
    out.y = -x;
    return out;
}

/** Returns whether two AABBs overlap, including touching bounds. */
export function AabbOverlaps2D(a, b) {
    return !(
        b.lowerBound.x > a.upperBound.x ||
        b.lowerBound.y > a.upperBound.y ||
        a.lowerBound.x > b.upperBound.x ||
        a.lowerBound.y > b.upperBound.y
    );
}

/** Returns whether AABB a fully contains AABB b. */
export function AabbContains2D(a, b) {
    return (
        a.lowerBound.x <= b.lowerBound.x &&
        a.lowerBound.y <= b.lowerBound.y &&
        b.upperBound.x <= a.upperBound.x &&
        b.upperBound.y <= a.upperBound.y
    );
}

/** Writes the union of two AABBs. */
export function AabbUnion2D(a, b, out) {
    const lowerX = Math.min(a.lowerBound.x, b.lowerBound.x);
    const lowerY = Math.min(a.lowerBound.y, b.lowerBound.y);
    const upperX = Math.max(a.upperBound.x, b.upperBound.x);
    const upperY = Math.max(a.upperBound.y, b.upperBound.y);
    out.lowerBound.x = lowerX;
    out.lowerBound.y = lowerY;
    out.upperBound.x = upperX;
    out.upperBound.y = upperY;
    return out;
}

/** Returns the perimeter of an AABB. */
export function AabbPerimeter2D(aabb) {
    return 2 * (
        aabb.upperBound.x - aabb.lowerBound.x +
        aabb.upperBound.y - aabb.lowerBound.y
    );
}
