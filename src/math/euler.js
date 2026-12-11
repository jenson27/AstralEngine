import { Vector3 } from "./vector3.js";

const TWO_PI = 2 * Math.PI;
const CANDIDATE_A = new Vector3();
const CANDIDATE_B = new Vector3();
const NEAR_A = new Vector3();
const NEAR_B = new Vector3();

function MoveNear(value, reference) {
    return value + TWO_PI * Math.round((reference - value) / TWO_PI);
}

function MoveCandidateNear(candidate, reference, out) {
    return out.Set(
        MoveNear(candidate.x, reference.x),
        MoveNear(candidate.y, reference.y),
        MoveNear(candidate.z, reference.z),
    );
}

function DistanceSquared(left, right) {
    const x = left.x - right.x;
    const y = left.y - right.y;
    const z = left.z - right.z;
    return x * x + y * y + z * z;
}

export function ToEulerNearInto(quaternion, reference, out) {
    quaternion.ToEulerInto(CANDIDATE_A);

    // Both forms describe the same rotation for R = Rz·Ry·Rx.
    CANDIDATE_B.Set(
        CANDIDATE_A.x + Math.PI,
        Math.PI - CANDIDATE_A.y,
        CANDIDATE_A.z + Math.PI,
    );

    MoveCandidateNear(CANDIDATE_A, reference, NEAR_A);
    MoveCandidateNear(CANDIDATE_B, reference, NEAR_B);

    const distanceA = DistanceSquared(NEAR_A, reference);
    const distanceB = DistanceSquared(NEAR_B, reference);
    return out.CopyFrom(distanceA <= distanceB ? NEAR_A : NEAR_B);
}
