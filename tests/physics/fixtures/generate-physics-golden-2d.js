import { writeFileSync } from "node:fs";

import { RunGoldenScenario } from "../2d/physics-golden-scenario-2d.js";

const fixture = JSON.stringify(RunGoldenScenario(), null, 2)
    .replace(/\n/g, "\r\n") + "\r\n";

writeFileSync(new URL("./physics-golden-2d.json", import.meta.url), fixture);
