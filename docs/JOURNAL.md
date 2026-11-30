# Project Journal — Mars Colony

- `last_updated`: 2026-11-30T20:58:00Z
- `scope`: Mars Colony multiplayer voxel survival sandbox (monorepo, docs, data, sim, renderer, LAN hosting)
- `owner`: Project maintainers

---

## Current State

- **2026-11-30** — Milestone M2 (Survival Loop, Colonists, Robot Crafting/Priorities, Undo, Save/Load & Reconnect) complete and verified locally. Deterministic colonist survival (HP/MH, O2/water/food drain, instant depressurization without helmet, role-aware building staffing, colony failure), priority-weighted courier routing, robot crafting with facility gating, 1-level per-player undo, atomic 4-slot JSON saves with thumbnails + LAN export/import, `reconnectToken` session recovery, and 3D EVA colonists + mission-control Crew/Robots/Saves UI all verified. — `verified-this-turn` — Next milestone: M3 Tech Tree (62-node PoE canvas) & Weather/Storms/Repair.

## Active Decisions

- **2026-11-30** — **Stack: TypeScript monorepo (`pnpm workspaces`) with Node.js server + Vite / Three.js / React / Zustand client.** Reason: Zero-install LAN join via browser URL, shared types/Zod schemas/protocol between client and server, fast iteration to vertical slice. Source: `verified-this-turn`. Verification: User approved stack; M0 build & tests pending. Next review: M1 vertical slice.
- **2026-11-30** — **Chunk size fixed to `8x8` cells (`48x48x32` voxels, `0.5m` per voxel, `3m` per cell).** Reason: `Task.txt` contained a math contradiction (`16x16` cells = `96x96` voxels, not `32x32`). `8x8` cells yields 64 chunks across the `64x64` map with fast Web Worker greedy meshing. Source: `verified-this-turn`. Verification: Shared coordinate unit tests in M0. Next review: M1 profiling.
- **2026-11-30** — **Rendering split: greedy meshing for static chunk geometry + `InstancedMesh` for dynamic units; 255-color global palette.** Reason: Greedy-meshed variable quads cannot be drawn as identical instanced cubes; 255-entry palette fits `Uint8Array` at zero extra RAM cost over 16 colors. Source: `verified-this-turn`. Verification: M1 renderer milestone. Next review: M1.
- **2026-11-30** — **Footprint map reduced from `4096x4096 RGBA` (64 MB) to `1024x1024 R8` (1 MB).** Reason: Keeps client well under 400 MB budget and makes LAN join sync + save RLE practical. Source: `verified-this-turn`. Verification: M2 footprint implementation. Next review: M2.
- **2026-11-30** — **Cable Junction uses transformer model (5% fixed overhead + boosted 10-cell trunk) instead of free 0% loss reset.** Reason: Free loss reset incentivizes 1-tile junction spam. Source: `verified-this-turn`. Verification: M2 power grid unit tests. Next review: M2 balance pass.
- **2026-11-30** — **Single-port HTTP + WebSocket server (`0.0.0.0:PORT`) and file-based LAN save export/import.** Reason: Simplifies Windows Firewall configuration to one rule and avoids Chrome/Edge blocking `navigator.clipboard` on non-HTTPS LAN origins. Source: `verified-this-turn`. Verification: M0 LAN smoke test. Next review: M1.

## Risks and Mitigations

- **2026-11-30** — **Determinism drift in JS simulation** (accidental `Math.random()`, `Date.now()`, or unsorted map iteration). Mitigation: Dedicated `mulberry32` PRNG in sim state + CI determinism SHA-256 test running identical replays. Source: `verified-this-turn`.
- **2026-11-30** — **Pathfinding spikes with 40+ rovers on 64x64 grid at 10 Hz.** Mitigation: Budgeted A* requests per tick, path caching, and soft lane-offset passing inside 3m cells to prevent corridor deadlocks. Source: `verified-this-turn`.
- **2026-11-30** — **Windows LAN bridge authentication offline.** Observed `veron-bridge veron-status` reported `online: true, authorized: false` during M0 check. Mitigation: Report cleanly to user; keep repo fully cross-platform and ready for `git pull && pnpm host` once bridge auth is refreshed. Source: `verified-this-turn`.

## Config and Environment

- Runtime: Node.js `>= 22` (verified locally on `v24.22.1`), `pnpm` via `corepack` (`12.23.0`). Source: `verified-this-turn`.
- Server env vars: `PORT` (default `3000`), `HOST` (default `0.0.0.0`), `SAVES_DIR` (default `./saves`). No secrets required for LAN play. Source: `verified-this-turn`.
- Line endings: Enforced `LF` via `.gitattributes` for Linux/Windows sync via GitHub. Source: `verified-this-turn`.

## Open Questions

- **2026-11-30** — Fine-tune `standard_lan` vs `hardcore_realism` reproduction and sol duration presets after first M2 playtest.

## Hygiene Debt

- **2026-11-30** — `Task.txt` remains in repo root as original draft brief; once M1 ships, consider archiving it into `docs/archive/Task.v0.txt` to avoid duplicate sources of truth.

## Verification Log

- **2026-11-30** — Checked local Node `v24.22.1`, npm `11.19.1`, `corepack pnpm` `12.23.0`, and `veron-bridge veron-status` (online, unauthorized). Source: `verified-this-turn`.
- **2026-11-30** — Verified full M0 gate: `typecheck` (3 packages), `lint` (ESLint + no-emoji check), `test` (3 files, 9 tests passing), `build`, `bench`, and HTTP+WS smoke test. Source: `verified-this-turn`.
- **2026-11-30** — Verified full M1 gate on Windows PC (Node `v24.19.0`, `pnpm 12.23.0`): `typecheck`, `lint` (ESLint + no-emoji), `test` (6 files, 15/15 passing), `build`, live server startup on port `3000` (`/api/health`, `/api/lan`), and browser WebSocket client connection. Source: `verified-this-turn`.
- **2026-11-30** — Verified full M2 gate locally: `typecheck` (3 packages), `lint` (ESLint + no-emoji), `test` (8 files, 22/22 passing), `build`, `bench` (3000 ticks, p95 `0.1012 ms`), and live HTTP+WS smoke test (`save_game`, `/api/saves`, export/import, `reconnectToken` restore, `undo`, `load_game`). Source: `verified-this-turn`.
