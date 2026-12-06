export async function RunAlternatingPhysicsBenchmarkCaptures({
    scenarios,
    strategies,
    captureCount,
    runCapture,
    onProgress = () => {},
    onCaptureGroup = () => {},
}) {
    const scenarioCaptures = [];
    const totalCaptures = scenarios.length * strategies.length * captureCount;
    let completedCaptures = 0;

    for (const scenario of scenarios) {
        const capturesByStrategy = new Map(
            strategies.map((strategy) => [strategy, []]),
        );

        for (let captureIndex = 0; captureIndex < captureCount; captureIndex += 1) {
            const capturesThisRun = new Map();
            const strategyOrder =
                captureIndex % 2 === 0
                    ? strategies
                    : [...strategies].reverse();

            for (const strategy of strategyOrder) {
                await onProgress({
                    completedCaptures,
                    totalCaptures,
                    scenario,
                    strategy,
                    captureIndex,
                });
                const capture = await runCapture(scenario, strategy);
                capturesThisRun.set(strategy, capture);
                capturesByStrategy.get(strategy).push(capture);
                completedCaptures += 1;
            }

            onCaptureGroup({
                scenario,
                captureIndex,
                capturesByStrategy: capturesThisRun,
            });
        }

        scenarioCaptures.push({ scenario, capturesByStrategy });
    }

    return scenarioCaptures;
}
