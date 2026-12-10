import { Vector3 } from "./vector3.js";

const PARALLEL_EPSILON = 1e-8;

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
}
