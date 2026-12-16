import { Vector3 } from "./vector3.js";

const PARALLEL_EPSILON = 1e-8;

function IsOutsideParallelBoundsAxis(bounds, axis, origin, direction) {
    return (
        direction === 0 &&
        (origin < bounds.minimum[axis] || origin > bounds.maximum[axis])
    );
}

export class Ray3 {
    constructor(origin = new Vector3(), direction = new Vector3(0, 0, -1)) {
        this.origin = origin;
        this.direction = direction;
    }

    // Returns t for the point lineOrigin + lineDirection * t that is closest
    // to this ray, or null when the ray and the line are nearly parallel.
    ClosestParameterToLine(lineOrigin, lineDirection) {
        const ux = lineDirection.x;
        const uy = lineDirection.y;
        const uz = lineDirection.z;
        const vx = this.direction.x;
        const vy = this.direction.y;
        const vz = this.direction.z;
        const wx = lineOrigin.x - this.origin.x;
        const wy = lineOrigin.y - this.origin.y;
        const wz = lineOrigin.z - this.origin.z;

        const a = ux * ux + uy * uy + uz * uz;
        const b = ux * vx + uy * vy + uz * vz;
        const c = vx * vx + vy * vy + vz * vz;
        const d = ux * wx + uy * wy + uz * wz;
        const e = vx * wx + vy * wy + vz * wz;
        const denominator = a * c - b * b;

        if (denominator <= PARALLEL_EPSILON * a * c) {
            return null;
        }

        return (b * e - c * d) / denominator;
    }

    // t is measured in units of the ray direction, so it stays the same when the ray is moved into another space with the same matrix.
    IntersectBounds(bounds) {
        const originX = this.origin.x;
        const originY = this.origin.y;
        const originZ = this.origin.z;
        const directionX = this.direction.x;
        const directionY = this.direction.y;
        const directionZ = this.direction.z;
        let entry = -Infinity;
        let exit = Infinity;

        if (IsOutsideParallelBoundsAxis(bounds, "x", originX, directionX)) {
            return null;
        }
        if (directionX !== 0) {
            let near = (bounds.minimum.x - originX) / directionX;
            let far = (bounds.maximum.x - originX) / directionX;
            if (near > far) {
                const temporary = near;
                near = far;
                far = temporary;
            }
            entry = Math.max(entry, near);
            exit = Math.min(exit, far);
            if (entry > exit) {
                return null;
            }
        }

        if (IsOutsideParallelBoundsAxis(bounds, "y", originY, directionY)) {
            return null;
        }
        if (directionY !== 0) {
            let near = (bounds.minimum.y - originY) / directionY;
            let far = (bounds.maximum.y - originY) / directionY;
            if (near > far) {
                const temporary = near;
                near = far;
                far = temporary;
            }
            entry = Math.max(entry, near);
            exit = Math.min(exit, far);
            if (entry > exit) {
                return null;
            }
        }

        if (IsOutsideParallelBoundsAxis(bounds, "z", originZ, directionZ)) {
            return null;
        }
        if (directionZ !== 0) {
            let near = (bounds.minimum.z - originZ) / directionZ;
            let far = (bounds.maximum.z - originZ) / directionZ;
            if (near > far) {
                const temporary = near;
                near = far;
                far = temporary;
            }
            entry = Math.max(entry, near);
            exit = Math.min(exit, far);
            if (entry > exit) {
                return null;
            }
        }

        return exit < 0 ? null : Math.max(entry, 0);
    }

    IntersectTriangle(a, b, c) {
        const edge1X = b.x - a.x;
        const edge1Y = b.y - a.y;
        const edge1Z = b.z - a.z;
        const edge2X = c.x - a.x;
        const edge2Y = c.y - a.y;
        const edge2Z = c.z - a.z;
        const directionX = this.direction.x;
        const directionY = this.direction.y;
        const directionZ = this.direction.z;
        const crossX = directionY * edge2Z - directionZ * edge2Y;
        const crossY = directionZ * edge2X - directionX * edge2Z;
        const crossZ = directionX * edge2Y - directionY * edge2X;
        const determinant =
            edge1X * crossX + edge1Y * crossY + edge1Z * crossZ;

        if (Math.abs(determinant) < 1e-12) {
            return null;
        }

        const inverseDeterminant = 1 / determinant;
        const offsetX = this.origin.x - a.x;
        const offsetY = this.origin.y - a.y;
        const offsetZ = this.origin.z - a.z;
        const u =
            (offsetX * crossX + offsetY * crossY + offsetZ * crossZ) *
            inverseDeterminant;
        if (u < 0 || u > 1) {
            return null;
        }

        const cross2X = offsetY * edge1Z - offsetZ * edge1Y;
        const cross2Y = offsetZ * edge1X - offsetX * edge1Z;
        const cross2Z = offsetX * edge1Y - offsetY * edge1X;
        const v =
            (directionX * cross2X +
                directionY * cross2Y +
                directionZ * cross2Z) *
            inverseDeterminant;
        if (v < 0 || u + v > 1) {
            return null;
        }

        const t =
            (edge2X * cross2X +
                edge2Y * cross2Y +
                edge2Z * cross2Z) *
            inverseDeterminant;
        return t >= 0 ? t : null;
    }
}
