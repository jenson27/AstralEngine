export function CreateElement(tagName, className = "") {
    const element = document.createElement(tagName);

    if (className) {
        element.className = className;
    }

    return element;
}

export function CloseOpenMenus(rootElement) {
    for (const menu of rootElement.querySelectorAll(".editor-menu[open]")) {
        menu.open = false;
    }
}
