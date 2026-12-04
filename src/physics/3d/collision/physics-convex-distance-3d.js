import { Add3, Dot3, Length3, Normalize3, Scale3, Subtract3 } from "../physics-math-3d.js";

export const DISTANCE_EPSILON = 1e-7;
const DISTANCE_EPSILON_SQUARED = DISTANCE_EPSILON * DISTANCE_EPSILON;
export const OVERLAP_EPSILON = 1e-6;
export const MAX_CAST_ITERATIONS = 32;

function Support(proxy, direction) {
    const supportType = proxy.supportType ?? proxy.collider?.shape;
    if (supportType === "sphere") {
        return Add3(
            proxy.center,
            Scale3(Normalize3(direction, [1, 0, 0]), proxy.collider.radius),
        );
    }
    if (supportType === "point") {
        return [...proxy.center];
    }
    if (supportType === "capsule") {
        const end = Dot3(proxy.firstEnd, direction) >
            Dot3(proxy.secondEnd, direction)
            ? proxy.firstEnd
            : proxy.secondEnd;
        return Add3(
            end,
            Scale3(Normalize3(direction, [1, 0, 0]), proxy.radius),
        );
    }

    const vertices =
        supportType === "triangle"
            ? proxy.triangleVertices
            : proxy.polyVertices;
    let supportVertex = vertices[0];
    let supportDistance = Dot3(supportVertex, direction);
    for (let index = 1; index < vertices.length; index += 1) {
        const distance = Dot3(vertices[index], direction);
        if (distance > supportDistance) {
            supportVertex = vertices[index];
            supportDistance = distance;
        }
    }
    return [...supportVertex];
}

function GetMinkowskiSupport(left, right, direction) {
    const pointA = Support(left, direction);
    const pointB = Support(right, Scale3(direction, -1));
    return {
        difference: Subtract3(pointA, pointB),
        pointA,
        pointB,
    };
}

function SolveLinearSystem(matrix) {
    const size = matrix.length;
    const rows = matrix.map((row) => [...row]);
    for (let column = 0; column < size; column += 1) {
        let pivotRow = column;
        for (let row = column + 1; row < size; row += 1) {
            if (Math.abs(rows[row][column]) > Math.abs(rows[pivotRow][column])) {
                pivotRow = row;
            }
        }
        if (Math.abs(rows[pivotRow][column]) < 1e-12) {
            return null;
        }
        [rows[column], rows[pivotRow]] = [rows[pivotRow], rows[column]];
        const pivot = rows[column][column];
        for (let entry = column; entry <= size; entry += 1) {
            rows[column][entry] /= pivot;
        }
        for (let row = 0; row < size; row += 1) {
            if (row === column) {
                continue;
            }
            const factor = rows[row][column];
            for (let entry = column; entry <= size; entry += 1) {
                rows[row][entry] -= factor * rows[column][entry];
            }
        }
    }
    return rows.map((row) => row[size]);
}

function GetSubsetWeights(points) {
    if (points.length === 1) {
        return [1];
    }
    const size = points.length;
    const matrix = Array.from({ length: size + 1 }, () =>
        new Array(size + 2).fill(0),
    );
    for (let row = 0; row < size; row += 1) {
        for (let column = 0; column < size; column += 1) {
            matrix[row][column] = Dot3(
                points[row].difference,
                points[column].difference,
            );
        }
        matrix[row][size] = 1;
        matrix[size][row] = 1;
    }
    matrix[size][size + 1] = 1;
    const solution = SolveLinearSystem(matrix);
    return solution?.slice(0, size) ?? null;
}

function GetClosestSimplex(simplex) {
    let best = null;
    const subsetLimit = 1 << simplex.length;
    for (let bitset = 1; bitset < subsetLimit; bitset += 1) {
        const points = simplex.filter((_, index) => bitset & (1 << index));
        const weights = GetSubsetWeights(points);
        if (!weights || weights.some((weight) => weight < -1e-8)) {
            continue;
        }
        const positiveWeights = weights.map((weight) => Math.max(0, weight));
        const weightTotal = positiveWeights.reduce(
            (total, weight) => total + weight,
            0,
        );
        if (weightTotal <= 1e-12) {
            continue;
        }
        const normalizedWeights = positiveWeights.map(
            (weight) => weight / weightTotal,
        );
        const difference = points.reduce(
            (sum, point, index) =>
                Add3(
                    sum,
                    Scale3(point.difference, normalizedWeights[index]),
                ),
            [0, 0, 0],
        );
        const distanceSquared = Dot3(difference, difference);
        if (best && distanceSquared >= best.distanceSquared - 1e-14) {
            continue;
        }
        best = {
            simplex: points.filter(
                (_, index) => normalizedWeights[index] > 1e-9,
            ),
            weights: normalizedWeights.filter((weight) => weight > 1e-9),
            difference,
            distanceSquared,
            pointA: points.reduce(
                (sum, point, index) =>
                    Add3(sum, Scale3(point.pointA, normalizedWeights[index])),
                [0, 0, 0],
            ),
            pointB: points.reduce(
                (sum, point, index) =>
                    Add3(sum, Scale3(point.pointB, normalizedWeights[index])),
                [0, 0, 0],
            ),
        };
    }
    return best;
}

export function GetConvexDistance(left, right) {
    let simplex = [GetMinkowskiSupport(left, right, [1, 0, 0])];
    let closest = GetClosestSimplex(simplex);
    for (let iteration = 0; iteration < MAX_CAST_ITERATIONS; iteration += 1) {
        if (!closest || closest.distanceSquared <= DISTANCE_EPSILON_SQUARED) {
            return {
                intersects: true,
                distance: 0,
                normal: Normalize3(closest?.difference ?? [1, 0, 0]),
                point: closest
                    ? Scale3(Add3(closest.pointA, closest.pointB), 0.5)
                    : [...left.center],
            };
        }

        const direction = Scale3(closest.difference, -1);
        const support = GetMinkowskiSupport(left, right, direction);
        if (
            simplex.some(
                (point) =>
                    Length3(Subtract3(point.difference, support.difference)) <=
                    DISTANCE_EPSILON,
            )
        ) {
            break;
        }
        const next = GetClosestSimplex([...simplex, support]);
        if (
            !next ||
            next.distanceSquared >= closest.distanceSquared - 1e-14
        ) {
            break;
        }
        simplex = next.simplex;
        closest = next;
    }

    const distance = Math.sqrt(closest.distanceSquared);
    return {
        intersects: distance <= OVERLAP_EPSILON,
        distance,
        normal: Normalize3(closest.difference, [1, 0, 0]),
        point: Scale3(Add3(closest.pointA, closest.pointB), 0.5),
    };
}
