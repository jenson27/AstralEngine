export class Bounds3 {
    static FromPoints(points) {
        const minimum = [Infinity, Infinity, Infinity];
        const maximum = [-Infinity, -Infinity, -Infinity];

        for (const point of points) {
            for (let axis = 0; axis < 3; axis += 1) {
                minimum[axis] = Math.min(minimum[axis], point[axis]);
                maximum[axis] = Math.max(maximum[axis], point[axis]);
            }
        }

        return { minimum, maximum };
    }

    static Union(left, right) {
        return {
            minimum: left.minimum.map((value, axis) =>
                Math.min(value, right.minimum[axis]),
            ),
            maximum: left.maximum.map((value, axis) =>
                Math.max(value, right.maximum[axis]),
            ),
        };
    }

    static Overlaps(left, right) {
        for (let axis = 0; axis < 3; axis += 1) {
            if (
                left.maximum[axis] < right.minimum[axis] ||
                right.maximum[axis] < left.minimum[axis]
            ) {
                return false;
            }
        }
        return true;
    }

    static GetCorners(bounds) {
        const corners = [];
        for (const x of [bounds.minimum[0], bounds.maximum[0]]) {
            for (const y of [bounds.minimum[1], bounds.maximum[1]]) {
                for (const z of [bounds.minimum[2], bounds.maximum[2]]) {
                    corners.push([x, y, z]);
                }
            }
        }
        return corners;
    }
}
