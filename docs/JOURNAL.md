# Project Journal — Mars Colony

- `last_updated`: 2026-12-01T20:47:00Z
- `scope`: Mars Colony multiplayer voxel survival sandbox (monorepo, docs, data, sim, renderer, LAN hosting)
- `owner`: Project maintainers

---

## Current State

- **2026-12-01** — **M4 Shuttle System, Mars Artifacts & 32 Achievements complete and verified locally.** Implemented Earth alignment window (26-sol cycle, 4-sol open window), shuttle construction & 20-sol round trips (`build_shuttle`, `launch_shuttle` with exports, reward bundles, and 0–6 return crew), irreversible *Hope* dismantling (`scrap_hope`), 8 Mars artifacts (`artifacts.ts` + `scan_artifacts`), Martian family growth (`co_children`), 32 deterministic achievements (`achievements.ts`), and tabbed Mission Ops UI (`MissionOpsModal.tsx`) with gold-bordered SVG laurel/trophy badges and toast notifications. — `verified-this-turn` — All M0–M4 roadmap milestones complete.
- **2026-12-01** — **M3 Tech Tree & Weather/Storms/Repair complete and verified locally.** Implemented 62-node Tech Tree simulation (`packages/server/src/sim/tech.ts`, science accumulation, prerequisite & 5-keystone mutual exclusion validation, building/robot unlocks, and numeric modifiers across power/colonists/production/robots), 4-type deterministic weather & storm cycle (`packages/server/src/sim/weather.ts`, `comm_tower` warning multiplier, solar attenuation, building HP erosion, electronics faults, radiation & storm shelter AI, manual `repair_building` + autonomous `engineer_bot`/`humanoid_ai` field repair), interactive PoE-style pan/zoom Tech Tree canvas (`TechTreeModal.tsx`), HUD storm indicator, 3D storm lighting FX in `WorldViewport.tsx`, and full EN/RU localization. — `verified-earlier`
- **2026-11-30** — Planetary Scale & High-Detail Visual/UI Overhaul complete and verified locally. Replaced the flat `64x64` map with a full buildable cubed-sphere Mars planet (`6 faces x 48x48 = 13,824` cells, `216` terrain chunks, seamless 3D spherical noise, North/South polar ice caps, Valles Marineris canyon, 28 impact craters, cross-face A*/power/colonist simulation, `SAVE_SCHEMA_VERSION = 2`). — `verified-earlier`

## Active Decisions

- **2026-11-30** — **Stack: TypeScript monorepo (`pnpm workspaces`) with Node.js server + Vite / Three.js / React / Zustand client.** Reason: Zero-install LAN join via browser URL, shared types/Zod schemas/protocol between client and server, fast iteration. Source: `verified-earlier`. Verification: Running on Linux and Windows hosts. Next review: M3.
- **2026-11-30** — **World topology: Cubed-Sphere Mars Planet (`6 faces x 48x48 = 13,824` cells, `216` `8x8` chunks, `PLANET_RADIUS_METERS = 92`, `0.25m` building micro-voxels, `SAVE_SCHEMA_VERSION = 2`).** Supersedes the earlier `64x64` flat-grid decision (`2026-11-30`). Reason: User requested a full buildable spherical planet Mars with higher visual fidelity (`12x12` micro-voxels per cell) and smooth ground-to-orbit camera. Source: `verified-this-turn`. Verification: Exhaustive 55,296-edge symmetry and 13,824-cell BFS connectivity tests in `planet.test.ts`; bench p95 `0.1137 ms`. Next review: M3.
- **2026-11-30** — **Rendering split: Web Worker curved planetary chunk mesher + cached `0.25m` solid/emissive building meshes + `InstancedMesh` ground cables + articulated 3D rigs for colonists/robots; 255-color global palette.** Emissive building layers use `MeshBasicMaterial({ vertexColors: true, toneMapped: false })` because Three.js `MeshStandardMaterial` does not multiply `emissive` by `vertexColors`. Source: `verified-this-turn`. Verification: Local build, unit tests, and offscreen 3D thumbnail preview renderer. Next review: M3.
- **2026-11-30** — **Cable Junction uses transformer model (5% fixed overhead + boosted 10-cell trunk) over geodesic spherical distances.** Reason: Prevents 1-tile junction spam while supporting inter-base cabling across cube-face seams. Source: `verified-this-turn`. Verification: `power.test.ts` cross-face link test. Next review: M3 balance pass.
- **2026-11-30** — **Single-port HTTP + WebSocket server (`0.0.0.0:PORT`) and file-based LAN save export/import.** Reason: Simplifies Windows Firewall configuration to one rule and avoids Chrome/Edge blocking `navigator.clipboard` on non-HTTPS LAN origins. Source: `verified-earlier`. Verification: Verified live on Linux and Windows LAN hosts. Next review: M4.

## Risks and Mitigations

- **2026-11-30** — **Determinism drift in JS simulation** (accidental `Math.random()`, `Date.now()`, or unsorted map iteration). Mitigation: Dedicated `mulberry32` PRNG in sim state + CI determinism SHA-256 test running identical replays across spherical world. Source: `verified-this-turn`.
- **2026-11-30** — **Legacy `schemaVersion: 1` saves from pre-planet builds.** Mitigation: `SAVE_SCHEMA_VERSION` bumped to `2`; `SaveManager.listSlots()` validates schema and safely ignores incompatible v1 files without crashing. Source: `verified-this-turn`.
- **2026-11-30** — **Pathfinding spikes with 40+ rovers across 13,824 spherical cells at 10 Hz.** Mitigation: Cross-face A* with great-circle heuristic, budgeted requests per tick, and cached paths. Source: `verified-this-turn`.

## Config and Environment

- Runtime: Node.js `>= 22` (verified locally on `v24.22.1`, Windows host `v24.19.0`), `pnpm` via `corepack` (`12.23.0`). Source: `verified-earlier`.
- Server env vars: `PORT` (default `3000`), `HOST` (default `0.0.0.0`), `SAVE_DIR` (default `./saves`). No secrets required for LAN play. Source: `verified-this-turn`.
- Line endings: Enforced `LF` via `.gitattributes` for Linux/Windows sync via GitHub. Source: `verified-earlier`.

## Open Questions

- **2026-11-30** — Fine-tune `standard_lan` vs `hardcore_realism` reproduction and sol duration presets after playtesting on the spherical Mars planet.

## Hygiene Debt

- None open; `Task.txt` archived to `docs/archive/Task.v0.txt` and Vite `manualChunks` vendor splitting applied (`index` 135.85 kB, `react` 223.83 kB, `three` 482.42 kB, `zod` 55.66 kB).

## Verification Log

- **2026-12-01** — Verified full M4 gate locally: `typecheck` (3 packages), `lint` (ESLint + no-emoji), `test` (11 files, 33/33 passing including `m4.test.ts`), and `build` (shared + server + Vite client). Source: `verified-this-turn`.
- **2026-12-01** — Verified full M3 gate locally: `typecheck` (3 packages), `lint` (ESLint + no-emoji), `test` (10 files, 30/30 passing including `m3.test.ts`), and `build` (shared + server + Vite client with `manualChunks`). Source: `verified-earlier`.
- **2026-11-30** — Verified full M0, M1, and M2 gates locally and on Windows LAN host (M2 commit `8317c7c`). Source: `verified-earlier`.
- **2026-11-30** — Verified full Spherical Mars Planet + Visual/UI Overhaul gate locally: `typecheck` (3 packages), `lint` (ESLint + no-emoji), `test` (9 files, 27/27 passing including 55,296-edge cubed-sphere symmetry & 13,824-cell connectivity), `build` (shared + server + Vite client), `bench` (3000 ticks, avg `0.0608 ms`, p95 `0.1137 ms`), and live HTTP+WS smoke test (equatorial + North Polar Cap Face 4 builds, ground cable generation, polar ping, `schemaVersion: 2` save/export, undo, reload). Source: `verified-this-turn`.
