import { Parent } from "../../components/parent.js";

// An unparented entity's 64-bit local position is its world position.
// A parented entity uses the 32-bit world matrix translation.
export function ReadEntityWorldPositionInto(entityManager, entityId, transform, out) {
    if (!entityManager.GetComponent(entityId, Parent)) {
        return out.CopyFrom(transform.position);
    }
    const elements = transform.WorldMatrix.elements;
    return out.Set(elements[12], elements[13], elements[14]);
}
