export async function SavePhysicsBenchmarkResult(benchmarkId, report) {
    const response = await fetch("/api/benchmark-results", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ benchmarkId, report }),
    });
    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error("The server returned an invalid benchmark save response.");
    }

    if (!response.ok) {
        throw new Error(
            result?.error?.message ?? "The server could not save the benchmark result.",
        );
    }

    return result;
}
