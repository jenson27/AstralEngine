export function SanitizeProjectFileName(name, fallback) {
    return name
        .trim()
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
        .replace(/[. ]+$/g, "") || fallback;
}
