// Shared helpers for viewport input classes.

export { GetCanvasWindow } from "../shared/canvas-window.js";

// Each entry is [target, type, handler, options?].
export function SetEventListeners(eventListeners, shouldAdd) {
    for (const [target, type, handler, options] of eventListeners) {
        if (shouldAdd) {
            target.addEventListener(type, handler, options);
        } else {
            target.removeEventListener(type, handler, options);
        }
    }
}
