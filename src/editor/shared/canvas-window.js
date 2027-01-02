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
