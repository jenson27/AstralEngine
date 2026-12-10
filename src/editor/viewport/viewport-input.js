// Shared helpers for viewport input classes.

export function GetCanvasWindow(canvas, ownerName) {
    const window = canvas.ownerDocument?.defaultView;
    if (
        !window ||
        typeof window.addEventListener !== "function" ||
        typeof window.removeEventListener !== "function"
    ) {
        throw new TypeError(`${ownerName} requires a canvas window.`);
    }
    return window;
}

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
