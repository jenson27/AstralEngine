export function GetAssetFileUrl(relativePath) {
    const encodedPath = relativePath
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/");
    return `/assets/${encodedPath}`;
}
