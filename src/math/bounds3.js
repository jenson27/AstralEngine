import { Vector3 } from "./vector3.js";

// Bounds are plain objects: { minimum: Vector3, maximum: Vector3 }.
export class Bounds3 {
    static FromPoints(points) {
        const minimum = new Vector3(Infinity, Infinity, Infinity);
        const maximum = new Vector3(-Infinity, -Infinity, -Infinity);

        for (const point of points) {
            minimum.Set(
                Math.min(minimum.x, point.x),
                Math.min(minimum.y, point.y),
                Math.min(minimum.z, point.z),
            );
            maximum.Set(
                Math.max(maximum.x, point.x),
                Math.max(maximum.y, point.y),
                Math.max(maximum.z, point.z),
            );
        }

        return { minimum, maximum };
    }

    static Union(left, right) {
        return {
            minimum: new Vector3(
                Math.min(left.minimum.x, right.minimum.x),
                Math.min(left.minimum.y, right.minimum.y),
                Math.min(left.minimum.z, right.minimum.z),
            ),
            maximum: new Vector3(
                Math.max(left.maximum.x, right.maximum.x),
                Math.max(left.maximum.y, right.maximum.y),
                Math.max(left.maximum.z, right.maximum.z),
            ),
        };
    }

    // Touching bounds count as overlapping.
    static Overlaps(left, right) {
        return !(
            left.maximum.x < right.minimum.x ||
            right.maximum.x < left.minimum.x ||
            left.maximum.y < right.minimum.y ||
            right.maximum.y < left.minimum.y ||
            left.maximum.z < right.minimum.z ||
            right.maximum.z < left.minimum.z
        );
    }

    static GetCorners(bounds) {
        const corners = [];
        for (const x of [bounds.minimum.x, bounds.maximum.x]) {
            for (const y of [bounds.minimum.y, bounds.maximum.y]) {
                for (const z of [bounds.minimum.z, bounds.maximum.z]) {
                    corners.push(new Vector3(x, y, z));
                }
            }
        }
        return corners;
    }

    static Transform(bounds, matrix) {
        const corners = Bounds3.GetCorners(bounds);
        for (let index = 0; index < corners.length; index += 1) {
            corners[index] = matrix.TransformPoint(corners[index]);
        }
        return Bounds3.FromPoints(corners);
    }
}
