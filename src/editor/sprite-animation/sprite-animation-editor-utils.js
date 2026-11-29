export function GetClipNames(definition) {
    const clips = definition?.clips;
    return clips && typeof clips === "object" && !Array.isArray(clips)
        ? Object.keys(clips)
        : [];
}

export function GetFrameTriggers(frame) {
    return Array.isArray(frame?.triggers) ? frame.triggers : [];
}
