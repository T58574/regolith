# Mars Colony — Technical Architecture

## 1. System Overview

Mars Colony is a **server-authoritative, deterministic, multiplayer voxel survival sandbox** structured as a TypeScript monorepo (`pnpm workspaces`).

```text
packages/shared   -> Types, Zod schemas, coordinate math, PRNG, data loader, protocol codecs
packages/server   -> 10 Hz deterministic simulation engine, A*, power grid, saves, HTTP + WS server
packages/client   -> Vite + Three.js WebGL2 renderer, Web Worker greedy mesher, React + Zustand HUD
data/             -> Data-driven JSON definitions (resources, buildings, tech, weather, artifacts, locales)
tools/            -> No-emoji linter, soak benchmark, visual catalog verification scripts
```

Single-player and LAN multiplayer run the **exact same architecture**: a local Node.js server hosts both the static client bundle and the WebSocket endpoint on a single TCP port (default `3000`, bound to `0.0.0.0`). LAN friends join by opening `http://<host-lan-ip>:3000` in any modern browser.

---

## 2. Coordinate System & Voxel Geometry (Single Source of Truth)

Resolving the grid/chunk dimensions cleanly up front:

| Unit | Size | Relationship |
|---|---|---|
| **Voxel** | `0.5 × 0.5 × 0.5 m` | Fundamental visual unit |
| **Game Cell** | `3.0 × 3.0 m` | `6 × 6` horizontal voxels (`1 cell = 6 voxels`) |
| **World Grid** | `64 × 64` cells | `192 × 192 m` (`384 × 384` voxels), max height `32` voxels (`16 m`) |
| **Render Chunk** | `8 × 8` cells | `48 × 48 × 32` voxels (`8 × 8 = 64` chunks cover the entire map) |
| **Building Footprint** | `1 × 1` or `2 × 2` cells | `6 × 6` or `12 × 12` voxels |

Why `8 × 8` cells per chunk (`48 × 48 × 32` voxels):
- `73,728` bytes per chunk as a `Uint8Array` (~4.7 MB for all 64 chunks in RAM).
- Fast incremental greedy meshing inside a Web Worker (< 3 ms per dirty chunk).
- Supports clean frustum culling and distance LOD (> 40 cells renders at half sampling density).

---

## 3. Rendering Pipeline (Client)

- **Engine wrapper:** Three.js used strictly as a thin WebGL2 abstraction (camera, frustum culling, `BufferGeometry`, `ShaderMaterial`, `InstancedMesh`, directional shadow map).
- **Static voxel chunks (Terrain + Buildings):**
  - Stored as `Uint8Array` palette indices (`0 = air`, `1..255 = global Mars & colony palette`).
  - Remeshed asynchronously in a **Web Worker** using greedy meshing (merged surface quads), split into opaque and transparent (`alpha`) geometry passes.
  - Material attributes (albedo, emissive glow at night, roughness) read via a 256×1 palette texture uniform.
- **Dynamic entities:** Rovers, colonists, and markers use `InstancedMesh` with 60 FPS interpolation between the latest two 10 Hz server snapshots.
- **Shadows:** Single directional sun shadow map with `shadowMap.autoUpdate = false`; re-rendered once per in-game hour (50 ticks) for crisp, low-cost Mars shadows.
- **Persistent Footprints:** Single-channel `1024 × 1024` `R8` offscreen texture (`1 MB`, ~18.7 cm/px). Rovers and colonists stamp tracks; dust and sand storms decay the map back toward 0. Synced compactly via RLE on join/save.
- **Sky & Atmosphere:** Custom fragment-shader skydome (Mars gradient, sun disk, Earth billboard, Phobos/Deimos, procedural dithered stars) + fullscreen color-grading LUT pass (butterscotch day / deep blue night / dusty yellow storm).
- **UI Isolation:** Game state snapshots live in a non-React store (`Zustand` with vanilla subscriptions). The 60 FPS render loop never triggers React renders; HUD panels subscribe selectively at ≤ 10 Hz.

---

## 4. Authoritative Simulation Loop (10 Hz Server)

Every tick (`100 ms` at `1x`, skipped while paused) executes in strict deterministic order:

1. **Drain & validate intents** queued for `currentTick` (sorted by arrival sequence, conflict resolution = last-write-wins within tick; demolish checked against owner/host permission).
2. **Advance world clock** (`tick++`, sol/day/night phase, Earth-Mars alignment window).
3. **Weather & hazard step** (storm timers, advance warnings, meteor impacts, radiation levels).
4. **Energy grid solver** (graph connectivity from producers/batteries, A* cable losses, brownout scaling ratio).
5. **Production & processors** (extractors fill output buffers; processors pull inputs and push outputs; stalled if full/empty/offline).
6. **Logistics & robots** (assign queued courier/repair/mining jobs by priority + proximity; advance A* paths with budgeted pathfinding per tick; stamp footprints).
7. **Colonists** (pressurization/helmet check, food/water/O2 consumption, HP/MH updates, storm shelter fleeing, role work, reproduction timers).
8. **Research, shuttles & achievements** (science accumulation, shuttle transit timers, predicate evaluation).
9. **Broadcast delta snapshot** to connected WebSocket clients + record replay log entry.

### Determinism Guarantees
- All randomness flows through seeded `mulberry32` PRNG stored in simulation state.
- No `Math.random()`, `Date.now()`, or `performance.now()` inside `packages/server/src/sim` or `packages/shared`.
- Entity collections iterate in ascending deterministic ID order.
- Automated SHA-256 state hashing verifies identical replay outcomes in CI.

---

## 5. Performance Budgets

| Metric | Target |
|---|---|
| Client FPS (1080p, GTX 1050 / Iris Xe) | `>= 60 FPS` |
| Server tick execution time (100 buildings, 40 robots) | `p95 < 25 ms` (budget `100 ms`) |
| Client RAM | `< 400 MB` |
| Server RAM | `< 150 MB` |
| LAN network bandwidth per client | `< 20 KB/s` |
| Save / Load (100 buildings) | `< 150 ms` |
| Initial page load (LAN) | `< 1.5 s` |
