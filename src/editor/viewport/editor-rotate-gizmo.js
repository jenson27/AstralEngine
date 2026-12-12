import { Vector2 } from "../../math/vector2.js";
import { Vector3 } from "../../math/vector3.js";
import { SnapToStep } from "../../math/snap.js";
import {
    GIZMO_SIZE_PIXELS,
    HOVER_TOLERANCE_PIXELS,
    IDENTITY_ORIENTATION,
    WORLD_AXES,
    GetDistanceToSegment,
    RequireGizmoAxis,
    ResolveHighlight,
} from "./gizmo-shared.js";

const RING_SAMPLES = 64;
const FRONT_EPSILON = 0.02;
const RING_COSINES = new Float64Array(RING_SAMPLES);
const RING_SINES = new Float64Array(RING_SAMPLES);

for (let sample = 0; sample < RING_SAMPLES; sample += 1) {
    const angle = (2 * Math.PI * sample) / RING_SAMPLES;
    RING_COSINES[sample] = Math.cos(angle);
    RING_SINES[sample] = Math.sin(angle);
}

// Increasing sample angle follows a positive rotation.
const RING_BASES = Object.freeze([
    Object.freeze({ u: Vector3.UnitY, v: Vector3.UnitZ }),
    Object.freeze({ u: Vector3.UnitZ, v: Vector3.UnitX }),
    Object.freeze({ u: Vector3.UnitX, v: Vector3.UnitY }),
]);

function CreateScreenRing() {
    return Array.from(
        { length: RING_SAMPLES },
        () => new Vector2(),
    );
}

export class EditorRotateGizmo {
    constructor({ target, getSnapStepDegrees }) {
        if (!target || typeof target.Resolve !== "function") {
            throw new TypeError(
                "EditorRotateGizmo requires a target with Resolve().",
            );
        }
        if (typeof getSnapStepDegrees !== "function") {
            throw new TypeError(
                "EditorRotateGizmo requires a snap step function.",
            );
        }

        this._target = target;
        this._getSnapStepDegrees = getSnapStepDegrees;
        this._drawState = {
            origin: new Vector3(),
            orientation: IDENTITY_ORIENTATION,
            axisLength: 0,
            visibleAxes: [true, true, true],
            highlightedAxis: null,
            shape: "ring",
        };
        this._screenRings = [
            CreateScreenRing(),
            CreateScreenRing(),
            CreateScreenRing(),
        ];
        this._frontFlags = [
            new Uint8Array(RING_SAMPLES),
            new Uint8Array(RING_SAMPLES),
            new Uint8Array(RING_SAMPLES),
        ];
        this._cameraPosition = new Vector3();
        this._point = new Vector3();
        this._hoveredAxis = null;
        this._activeAxis = null;
        this._nearestSegment = -1;
        this._dragStartX = null;
        this._dragStartY = null;
        this._dragTangentX = null;
        this._dragTangentY = null;
    }

    get EditLabel() {
        return "Rotate Transform";
    }

    _Resolve() {
        const result = this._target.Resolve();
        if (!result) {
            return null;
        }

        this._drawState.origin.CopyFrom(result.origin);
        this._drawState.axisLength =
            GIZMO_SIZE_PIXELS * result.worldUnitsPerPixel;
        this._drawState.highlightedAxis = ResolveHighlight(
            this._activeAxis,
            this._hoveredAxis,
            this._drawState.visibleAxes,
        );
        return result;
    }

    _UpdateRingSamples(result) {
        const origin = this._drawState.origin;
        result.camera.CopyPositionInto(this._cameraPosition);

        const cameraX = this._cameraPosition.x - origin.x;
        const cameraY = this._cameraPosition.y - origin.y;
        const cameraZ = this._cameraPosition.z - origin.z;
        const cameraDistance = Math.hypot(cameraX, cameraY, cameraZ);
        if (cameraDistance === 0) {
            for (const frontFlags of this._frontFlags) {
                frontFlags.fill(0);
            }
            return;
        }

        const toCameraX = cameraX / cameraDistance;
        const toCameraY = cameraY / cameraDistance;
        const toCameraZ = cameraZ / cameraDistance;
        const threshold = -FRONT_EPSILON * this._drawState.axisLength;

        for (let axis = 0; axis < WORLD_AXES.length; axis += 1) {
            const { u, v } = RING_BASES[axis];
            const screenPoints = this._screenRings[axis];
            const frontFlags = this._frontFlags[axis];

            for (let sample = 0; sample < RING_SAMPLES; sample += 1) {
                const cosine = RING_COSINES[sample];
                const sine = RING_SINES[sample];
                const offsetX =
                    this._drawState.axisLength *
                    (u.x * cosine + v.x * sine);
                const offsetY =
                    this._drawState.axisLength *
                    (u.y * cosine + v.y * sine);
                const offsetZ =
                    this._drawState.axisLength *
                    (u.z * cosine + v.z * sine);

                this._point.Set(
                    origin.x + offsetX,
                    origin.y + offsetY,
                    origin.z + offsetZ,
                );

                const isFront =
                    offsetX * toCameraX +
                        offsetY * toCameraY +
                        offsetZ * toCameraZ >=
                    threshold;
                frontFlags[sample] =
                    isFront &&
                    result.camera.WorldToScreenInto(
                        this._point,
                        result.width,
                        result.height,
                        screenPoints[sample],
                    )
                        ? 1
                        : 0;
            }
        }
    }

    _FindNearestArc(axis, x, y) {
        const screenPoints = this._screenRings[axis];
        const frontFlags = this._frontFlags[axis];

        let nearestDistance = Infinity;
        this._nearestSegment = -1;

        for (let sample = 0; sample < RING_SAMPLES; sample += 1) {
            const nextSample = (sample + 1) % RING_SAMPLES;
            if (!frontFlags[sample] || !frontFlags[nextSample]) {
                continue;
            }

            const distance = GetDistanceToSegment(
                x,
                y,
                screenPoints[sample],
                screenPoints[nextSample],
            );
            if (distance < nearestDistance) {
                nearestDistance = distance;
                this._nearestSegment = sample;
            }
        }

        return nearestDistance;
    }

    HitTest(x, y) {
        const result = this._Resolve();
        if (!result) {
            return null;
        }

        this._UpdateRingSamples(result);

        let closestAxis = null;
        let bestDistance = Infinity;
        for (let axis = 0; axis < WORLD_AXES.length; axis += 1) {
            const distance = this._FindNearestArc(axis, x, y);
            // Later axes win exact overlaps, including the shared +X point.
            if (distance <= bestDistance) {
                closestAxis = axis;
                bestDistance = distance;
            }
        }

        return bestDistance <= HOVER_TOLERANCE_PIXELS
            ? closestAxis
            : null;
    }

    SetHoveredAxis(axis) {
        RequireGizmoAxis(axis, "Editor rotate gizmo");
        this._hoveredAxis = axis;
    }

    BeginDrag(axis, x, y) {
        const result = this._Resolve();
        if (!result || !this._drawState.visibleAxes[axis]) {
            return false;
        }

        this._UpdateRingSamples(result);
        const distance = this._FindNearestArc(axis, x, y);
        if (!Number.isFinite(distance) || this._nearestSegment < 0) {
            return false;
        }

        const screenPoints = this._screenRings[axis];
        const start = screenPoints[this._nearestSegment];
        const end = screenPoints[(this._nearestSegment + 1) % RING_SAMPLES];
        const tangentX = end.x - start.x;
        const tangentY = end.y - start.y;
        const tangentLength = Math.hypot(tangentX, tangentY);
        if (tangentLength < 1e-6) {
            return false;
        }

        this._dragStartX = x;
        this._dragStartY = y;
        this._dragTangentX = tangentX / tangentLength;
        this._dragTangentY = tangentY / tangentLength;
        this._activeAxis = axis;
        return true;
    }

    DragAngle(x, y, isSnapping) {
        if (this._activeAxis === null) {
            return null;
        }

        const angle =
            ((x - this._dragStartX) * this._dragTangentX +
                (y - this._dragStartY) * this._dragTangentY) /
            GIZMO_SIZE_PIXELS;
        if (!isSnapping) {
            return angle;
        }

        const degrees = SnapToStep(
            (angle * 180) / Math.PI,
            this._getSnapStepDegrees(),
        );
        return (degrees * Math.PI) / 180;
    }

    UpdateDrag(session, x, y, isSnapping) {
        if (this._activeAxis === null) {
            return;
        }

        session.UpdateRotation(
            WORLD_AXES[this._activeAxis],
            this.DragAngle(x, y, isSnapping),
        );
    }

    EndDrag() {
        this._dragStartX = null;
        this._dragStartY = null;
        this._dragTangentX = null;
        this._dragTangentY = null;
        this._activeAxis = null;
    }

    GetDrawState() {
        return this._Resolve() ? this._drawState : null;
    }
}
