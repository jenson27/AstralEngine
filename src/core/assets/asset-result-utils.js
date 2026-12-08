export function CollectRejectedReasons(results) {
    return results
        .filter((result) => result.status === "rejected")
        .map((result) => result.reason);
}
