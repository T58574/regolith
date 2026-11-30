import { loadGameData } from "../packages/server/src/dataLoader.js";
import { SimEngine } from "../packages/server/src/sim/engine.js";

const TICKS = 3000;
const data = loadGameData();
const sim = new SimEngine(data, 2049, "standard_lan");

// Seed sample structures across equatorial faces
for (let i = 0; i < 8; i++) {
  sim.applyIntent("bench", true, {
    type: "build",
    seq: i + 1,
    buildingId: "solar_panel",
    face: 0,
    x: 4 + i * 2,
    y: 4,
  });
}

const durations: number[] = [];
for (let t = 0; t < TICKS; t++) {
  const start = performance.now();
  sim.step();
  durations.push(performance.now() - start);
}

durations.sort((a, b) => a - b);
const avg = durations.reduce((acc, v) => acc + v, 0) / durations.length;
const p95 = durations[Math.floor(durations.length * 0.95)] ?? 0;

console.log(`Soak benchmark (${TICKS} ticks):`);
console.log(`  avg tick: ${avg.toFixed(4)} ms`);
console.log(`  p95 tick: ${p95.toFixed(4)} ms (budget < 25 ms)`);
console.log(`  state sha256: ${sim.hashState().slice(0, 16)}...`);

if (p95 > 25) {
  console.error("Soak benchmark exceeded p95 tick budget.");
  process.exit(1);
}
