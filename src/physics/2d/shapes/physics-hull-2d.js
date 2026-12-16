// Portions ported from Box2D v3.2.0 (https://github.com/erincatto/box2d).
// Copyright (c) Erin Catto. MIT License. See THIRD_PARTY_NOTICES.md.

import { LinearSlop2D, MaxPolygonVertices2D } from "../physics-constants-2d.js";

function DistanceSquared(a, b) {
    const x = a.x - b.x;
    const y = a.y - b.y;
    return x * x + y * y;
}

function CrossFromPoint(point, origin, direction) {
    return (point.x - origin.x) * direction.y -
        (point.y - origin.y) * direction.x;
}

function RecurseHull(point1, point2, points) {
    if (points.length === 0) {
        return [];
    }

    const edgeX = point2.x - point1.x;
    const edgeY = point2.y - point1.y;
    const edgeLength = Math.sqrt(edgeX * edgeX + edgeY * edgeY);
    const direction = { x: edgeX / edgeLength, y: edgeY / edgeLength };
    let bestIndex = 0;
    let bestDistance = CrossFromPoint(points[0], point1, direction);
    const rightPoints = [];
    if (bestDistance > 0) {
        rightPoints.push(points[0]);
    }

    for (let i = 1; i < points.length; i += 1) {
        const distance = CrossFromPoint(points[i], point1, direction);
        if (distance > bestDistance) {
            bestIndex = i;
            bestDistance = distance;
        }
        if (distance > 0) {
            rightPoints.push(points[i]);
        }
    }

    if (bestDistance < 2 * LinearSlop2D) {
        return [];
    }

    const bestPoint = points[bestIndex];
    return [
        ...RecurseHull(point1, bestPoint, rightPoints),
        bestPoint,
        ...RecurseHull(bestPoint, point2, rightPoints),
    ];
}

function CollectUniqueHullPoints(points) {
    let lowerX = Number.POSITIVE_INFINITY;
    let lowerY = Number.POSITIVE_INFINITY;
    let upperX = Number.NEGATIVE_INFINITY;
    let upperY = Number.NEGATIVE_INFINITY;
    const uniquePoints = [];
    const weldDistanceSquared = 0.25 * LinearSlop2D * LinearSlop2D;

    for (const point of points) {
        lowerX = Math.min(lowerX, point.x);
        lowerY = Math.min(lowerY, point.y);
        upperX = Math.max(upperX, point.x);
        upperY = Math.max(upperY, point.y);

        let unique = true;
        for (const existing of uniquePoints) {
            if (DistanceSquared(point, existing) < weldDistanceSquared) {
                unique = false;
                break;
            }
        }
        if (unique) {
            uniquePoints.push({ x: point.x, y: point.y });
        }
    }

    return { uniquePoints, lowerX, lowerY, upperX, upperY };
}

function FindFarthestPointIndex(points, origin) {
    let farthestIndex = 0;
    let farthestDistanceSquared = DistanceSquared(origin, points[0]);
    for (let i = 1; i < points.length; i += 1) {
        const distanceSquared = DistanceSquared(origin, points[i]);
        if (distanceSquared > farthestDistanceSquared) {
            farthestIndex = i;
            farthestDistanceSquared = distanceSquared;
        }
    }
    return farthestIndex;
}

function RemoveCollinearHullPoints(hullPoints) {
    let searching = true;
    while (searching && hullPoints.length > 2) {
        searching = false;
        for (let i = 0; i < hullPoints.length; i += 1) {
            const first = hullPoints[i];
            const middleIndex = (i + 1) % hullPoints.length;
            const last = hullPoints[(i + 2) % hullPoints.length];
            const dx = last.x - first.x;
            const dy = last.y - first.y;
            const length = Math.sqrt(dx * dx + dy * dy);
            const distance = CrossFromPoint(hullPoints[middleIndex], first, {
                x: dx / length,
                y: dy / length,
            });
            if (distance <= 2 * LinearSlop2D) {
                hullPoints.splice(middleIndex, 1);
                searching = true;
                break;
            }
        }
    }
}

/** Builds a counterclockwise convex hull, or an empty hull when it fails. */
export function ComputeHull2D(points) {
    if (points.length < 3 || points.length > MaxPolygonVertices2D) {
        return { points: [], count: 0 };
    }

    const hullData = CollectUniqueHullPoints(points);
    const {
        uniquePoints,
        lowerX,
        lowerY,
        upperX,
        upperY,
    } = hullData;
    if (uniquePoints.length < 3) {
        return { points: [], count: 0 };
    }

    const center = { x: 0.5 * (lowerX + upperX), y: 0.5 * (lowerY + upperY) };
    const firstIndex = FindFarthestPointIndex(uniquePoints, center);
    const point1 = uniquePoints[firstIndex];
    uniquePoints[firstIndex] = uniquePoints[uniquePoints.length - 1];
    uniquePoints.pop();

    const secondIndex = FindFarthestPointIndex(uniquePoints, point1);
    const point2 = uniquePoints[secondIndex];
    uniquePoints[secondIndex] = uniquePoints[uniquePoints.length - 1];
    uniquePoints.pop();

    const edgeX = point2.x - point1.x;
    const edgeY = point2.y - point1.y;
    const edgeLength = Math.sqrt(edgeX * edgeX + edgeY * edgeY);
    const direction = { x: edgeX / edgeLength, y: edgeY / edgeLength };
    const rightPoints = [];
    const leftPoints = [];
    for (const point of uniquePoints) {
        const distance = CrossFromPoint(point, point1, direction);
        if (distance >= 2 * LinearSlop2D) {
            rightPoints.push(point);
        } else if (distance <= -2 * LinearSlop2D) {
            leftPoints.push(point);
        }
    }

    const firstChain = RecurseHull(point1, point2, rightPoints);
    const secondChain = RecurseHull(point2, point1, leftPoints);
    if (firstChain.length === 0 && secondChain.length === 0) {
        return { points: [], count: 0 };
    }

    const hullPoints = [point1, ...firstChain, point2, ...secondChain];
    RemoveCollinearHullPoints(hullPoints);

    if (hullPoints.length < 3) {
        return { points: [], count: 0 };
    }
    return {
        points: hullPoints.map((point) => ({ x: point.x, y: point.y })),
        count: hullPoints.length,
    };
}

/** Returns whether a hull has valid counterclockwise convex geometry. */
export function ValidateHull2D(hull) {
    if (hull.count < 3 || hull.count > MaxPolygonVertices2D) {
        return false;
    }

    for (let i = 0; i < hull.count; i += 1) {
        const first = hull.points[i];
        const second = hull.points[(i + 1) % hull.count];
        const edgeX = second.x - first.x;
        const edgeY = second.y - first.y;
        const edgeLength = Math.sqrt(edgeX * edgeX + edgeY * edgeY);
        if (edgeLength === 0) {
            return false;
        }
        const direction = { x: edgeX / edgeLength, y: edgeY / edgeLength };
        for (let j = 0; j < hull.count; j += 1) {
            if (j === i || j === (i + 1) % hull.count) {
                continue;
            }
            if (CrossFromPoint(hull.points[j], first, direction) >= 0) {
                return false;
            }
        }
    }

    for (let i = 0; i < hull.count; i += 1) {
        const first = hull.points[i];
        const middle = hull.points[(i + 1) % hull.count];
        const last = hull.points[(i + 2) % hull.count];
        const dx = last.x - first.x;
        const dy = last.y - first.y;
        const length = Math.sqrt(dx * dx + dy * dy);
        const distance = CrossFromPoint(middle, first, {
            x: dx / length,
            y: dy / length,
        });
        if (distance <= LinearSlop2D) {
            return false;
        }
    }

    return true;
}
