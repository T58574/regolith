# Regolith

Multiplayer co-op 3D Mars colony survival sandbox for 1 to 4 players over LAN, built as a TypeScript monorepo with an authoritative simulation server and a browser-based voxel client.

## Features

- **Spherical Buildable Mars**: Voxel terrain with greedy meshing worker, ambient occlusion, ground power cables, and 0.25m high-resolution building models.
- **Colony Simulation**: Colonist survival needs, power grid management, A* courier rovers, automated crafting/priorities, dust storms, and repair mechanics.
- **Progression**: 62-node tech tree, Earth alignment shuttle trade cycles, Mars artifacts, and 32 achievements.
- **Zero-Install LAN Co-op**: Single-port host server; players join from any modern browser on the local network with atomic saves and reconnect support.

## Documentation

- [Game Data & Balance Spec](docs/GAME_DATA_SPEC.md)
- [Technical Architecture](docs/ARCHITECTURE.md)
- [Network Protocol & Saves](docs/PROTOCOL_AND_SAVES.md)
- [Project Journal](docs/JOURNAL.md)

## Requirements

- Node.js `>= 22`
- pnpm (via `corepack enable`)

## Quick Start

```bash
git clone https://github.com/T58574/regolith.git
cd regolith

corepack enable
pnpm install

# Development mode (server + Vite client with HMR)
pnpm dev

# Production build & LAN host (default 0.0.0.0:3000)
pnpm build
pnpm host
```

## Scripts

| Command | Purpose |
|---|---|
| `pnpm dev` | Run simulation server and Vite client concurrently |
| `pnpm build` | Build shared, server, and client packages |
| `pnpm host` | Start single-port LAN host server |
| `pnpm test` | Run Vitest suite |
| `pnpm typecheck` | Run TypeScript type checking across workspaces |
| `pnpm lint` | Run ESLint across packages |

## License

MIT. See [LICENSE](LICENSE).
