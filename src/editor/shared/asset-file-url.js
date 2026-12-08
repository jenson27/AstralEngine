export function GetAssetFileUrl(relativePath) {
    const encodedPath = relativePath
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/");
    return `/assets/${encodedPath}`;
}

export function GetAssetRelativePath(url) {
    if (typeof url !== "string" || !url.startsWith("/assets/")) {
        return null;
    }

    try {
        return url
            .slice("/assets/".length)
            .split("/")
            .map((segment) => decodeURIComponent(segment))
            .join("/");
    } catch {
        return url.slice("/assets/".length);
    }
}

export function GetFileName(path, fallback = "Scene") {
    return path.split("/").filter(Boolean).at(-1) ?? fallback;
}
