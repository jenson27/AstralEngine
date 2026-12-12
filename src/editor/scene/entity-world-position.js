import { Parent } from "../../components/parent.js";
import { Transform } from "../../components/transform.js";
import { Matrix3 } from "../../math/matrix3.js";
import { Quaternion } from "../../math/quaternion.js";
import { Vector3 } from "../../math/vector3.js";

export function CreateParentWorld() {
    return {
        rotation: new Quaternion(),
        linear: new Matrix3(),
        inverseLinear: new Matrix3(),
        translation: new Vector3(),
    };
}

// Built from 64-bit Transform values, not the 32-bit world matrices.
export function ComputeParentWorldInto(entityManager, entityId, out) {
    const parent = entityManager.GetComponent(entityId, Parent);
    if (!parent) {
        return false;
    }

    const ancestorIds = PARENT_CHAIN_SCRATCH;
    ancestorIds.length = 0;
    let ancestorId = parent.ParentEntityId;
    while (ancestorId !== null) {
        ancestorIds.push(ancestorId);
        const ancestorParent = entityManager.GetComponent(ancestorId, Parent);
        if (!ancestorParent) {
            break;
        }
        ancestorId = ancestorParent.ParentEntityId;
    }

    out.rotation.Set(0, 0, 0, 1);
    out.linear.elements[0] = 1;
    out.linear.elements[1] = 0;
    out.linear.elements[2] = 0;
    out.linear.elements[3] = 0;
    out.linear.elements[4] = 1;
    out.linear.elements[5] = 0;
    out.linear.elements[6] = 0;
    out.linear.elements[7] = 0;
    out.linear.elements[8] = 1;
    out.translation.Set(0, 0, 0);

    for (let index = ancestorIds.length - 1; index >= 0; index -= 1) {
        const transform = entityManager.GetComponent(
            ancestorIds[index],
            Transform,
        );
        Quaternion.FromEulerInto(transform.rotation, ROTATION_SCRATCH);
        Matrix3.FromQuaternionInto(ROTATION_SCRATCH, LOCAL_LINEAR_SCRATCH);

        const elements = LOCAL_LINEAR_SCRATCH.elements;
        elements[0] *= transform.scale.x;
        elements[1] *= transform.scale.x;
        elements[2] *= transform.scale.x;
        elements[3] *= transform.scale.y;
        elements[4] *= transform.scale.y;
        elements[5] *= transform.scale.y;
        elements[6] *= transform.scale.z;
        elements[7] *= transform.scale.z;
        elements[8] *= transform.scale.z;

        out.linear.TransformVectorInto(
            transform.position,
            TRANSLATION_SCRATCH,
        );
        out.translation.AddInto(TRANSLATION_SCRATCH, out.translation);
        out.linear.MultiplyInto(LOCAL_LINEAR_SCRATCH, out.linear);
        out.rotation.MultiplyInto(ROTATION_SCRATCH, out.rotation);
    }

    return true;
}

export function ReadEntityWorldPoseInto(
    entityManager,
    entityId,
    transform,
    outPosition,
    outRotation,
) {
    if (!ComputeParentWorldInto(entityManager, entityId, READ_PARENT_WORLD)) {
        outPosition.CopyFrom(transform.position);
        Quaternion.FromEulerInto(transform.rotation, outRotation);
        return outPosition;
    }

    READ_PARENT_WORLD.linear.TransformVectorInto(
        transform.position,
        outPosition,
    );
    outPosition.AddInto(READ_PARENT_WORLD.translation, outPosition);

    Quaternion.FromEulerInto(transform.rotation, READ_LOCAL_ROTATION);
    READ_PARENT_WORLD.rotation.MultiplyInto(
        READ_LOCAL_ROTATION,
        outRotation,
    );
    return outPosition;
}

const PARENT_CHAIN_SCRATCH = [];
const ROTATION_SCRATCH = new Quaternion();
const LOCAL_LINEAR_SCRATCH = new Matrix3();
const TRANSLATION_SCRATCH = new Vector3();
const READ_PARENT_WORLD = CreateParentWorld();
const READ_LOCAL_ROTATION = new Quaternion();
