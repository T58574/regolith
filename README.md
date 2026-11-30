# Mars Colony

Multiplayer co-op voxel survival sandbox for 1–4 players over LAN.

## Architecture & Docs

- [Game Data & Balance Spec](docs/GAME_DATA_SPEC.md)
- [Technical Architecture](docs/ARCHITECTURE.md)
- [Network Protocol & Saves](docs/PROTOCOL_AND_SAVES.md)
- [Project Journal (ADR Log)](docs/JOURNAL.md)
- [Repository Rules](AGENTS.md)

## Requirements

- **Node.js** `>= 22`
- **pnpm** (bundled via `corepack enable` or `corepack pnpm`)

## Quick Start

```bash
# Enable pnpm via Node's built-in Corepack (once per machine)
corepack enable

# Install dependencies
pnpm install

# Development mode (server + Vite client with HMR)
pnpm dev

# Production build & single-port LAN host (default 0.0.0.0:3000)
pnpm build
pnpm host
```

## Hosting on Windows LAN

1. Pull latest changes: `git pull`
2. Build and start the host server:
   ```powershell
   pnpm install
   pnpm build
   pnpm host
   ```
3. The server prints your LAN URLs (for example `http://192.168.x.x:3000`). Share that link with friends on the same network; they join directly in a browser with no install.
4. **Windows Firewall (one-time):** Allow incoming TCP connections on port `3000` (or your custom `PORT` env var) on Private networks:
   ```powershell
   New-NetFirewallRule -DisplayName "Mars Colony LAN" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
   ```

## Scripts

| Command | Purpose |
|---|---|
| `pnpm dev` | Run server and client dev servers concurrently |
| `pnpm build` | Build `shared`, `server`, and `client` bundles |
| `pnpm host` | Start production server serving both client & WebSocket on `HOST:PORT` |
| `pnpm test` | Run unit, determinism, and data-integrity test suites (Vitest) |
| `pnpm typecheck` | Strict TypeScript type checking across all packages |
| `pnpm lint` | Run ESLint + custom no-emoji repository check |
| `pnpm bench` | Run headless 10 Hz simulation soak benchmark |
