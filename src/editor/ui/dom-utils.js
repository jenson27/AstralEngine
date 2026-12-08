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

export function ShowDialogForResult(dialog) {
    return new Promise((resolve) => {
        dialog.addEventListener(
            "close",
            () => resolve(dialog.returnValue || "cancel"),
            { once: true },
        );
        dialog.showModal();
    });
}

export function MountProjectMenuAutoClose(root) {
    const menus = [
        ...root.querySelectorAll(".editor-project-menus > .editor-menu"),
    ];
    const onPointerLeave = (event) => {
        if (event.pointerType !== "touch") {
            event.currentTarget.open = false;
        }
    };
    for (const menu of menus) {
        menu.addEventListener("pointerleave", onPointerLeave);
    }
    return () => {
        for (const menu of menus) {
            menu.removeEventListener("pointerleave", onPointerLeave);
        }
    };
}
