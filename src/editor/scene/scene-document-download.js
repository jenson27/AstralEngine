import { JsonFormat } from "../../serialization/json-format.js";

export function DownloadSceneJson(documentData, fileName) {
    const json = JsonFormat.Stringify(documentData);
    const blob = new Blob([json], { type: "application/json" });
    const objectUrl = URL.createObjectURL(blob);
    const downloadLink = document.createElement("a");
    downloadLink.href = objectUrl;
    downloadLink.download =
        typeof fileName === "function" ? fileName() : fileName;
    downloadLink.hidden = true;
    document.body.append(downloadLink);
    downloadLink.click();
    downloadLink.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}
