export function CreateElement(tagName, className = "", text = "") {
    const element = document.createElement(tagName);

    if (className) {
        element.className = className;
    }

    if (text) {
        element.textContent = text;
    }

    return element;
}

export function CloseOpenMenus(rootElement) {
    for (const menu of rootElement.querySelectorAll(".editor-menu[open]")) {
        menu.open = false;
    }
}
