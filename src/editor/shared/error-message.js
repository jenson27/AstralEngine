export function GetErrorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
