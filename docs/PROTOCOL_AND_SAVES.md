# Mars Colony — Network Protocol, Multiplayer & Save Specification

## 1. Transport & Framing

- **Endpoint:** WebSocket `/ws` served on the same HTTP server and port as the static client (`PORT` env var, default `3000`, host `0.0.0.0`).
- **Encoding:** Compact binary payloads (`MessagePack` or `Uint8Array` typed frames; JSON fallback allowed only for debug inspection).
- **Tick Rate:** Server broadcasts delta snapshots at `10 Hz` (`100 ms`). Clients send intent messages immediately on user action.
- **Rate Limiting:** Chat messages capped at `5 msg/s` per client; invalid or oversized frames are rejected with a structured error toast.

---

## 2. Client -> Server Messages (Intents)

Every message carries `{ type, seq, ...payload }` and is validated with Zod at the server boundary:

- `hello`: `{ playerName, preferredColor, reconnectToken? }`
- `lobby_ready`: `{ ready: boolean }`
- `host_start`: `{ seed?, preset }` (host only)
- `build`: `{ buildingId, x, y, blueprint?: boolean }`
- `upgrade`: `{ entityId }`
- `demolish`: `{ entityId }` (requires `entity.ownerId === playerId || isHost` when permission guard enabled)
- `undo`: `{}` (1-level server-side undo for last own `build` or `upgrade`, never `demolish`)
- `assign_role`: `{ colonistId, role }`
- `set_priorities`: `{ rolePriorities, robotPriorities }`
- `speed`: `{ multiplier: 0 | 1 | 2 | 4 }` (host only)
- `research`: `{ techId }`
- `craft_robot`: `{ bayId, robotType }`
- `shuttle_order`: `{ action: "launch" | "return_crew" | "scrap_hope", manifest?, colonistIds? }`
- `cursor`: `{ x, y }` (throttled 10 Hz for co-op ghost indicator)
- `ping_world`: `{ x, y }` (`Alt+Click` co-op marker)
- `chat`: `{ text }`
- `save_game`: `{ slot, thumbnailBase64? }`
- `load_game`: `{ slot }` (host only)

---

## 3. Server -> Client Messages

- `welcome`: `{ playerId, reconnectToken, isHost, lobbyState, lanUrls }`
- `snapshot_full`: Full serialized world state + RLE footprint buffer (sent on join, reconnect, or save load).
- `snapshot_delta`: `{ tick, baseTick, changes }` — only mutated entities, resources, weather, and stats compared to the client's last ACKed tick.
- `intent_ack`: `{ seq, ok, reason? }` — allows client to resolve optimistic ghost placement or snap back with a toast.
- `event_toast`: `{ severity, key, params }` (localized client-side via `t(key, params)`).
- `chat_broadcast`: `{ playerId, name, color, text, tick }`.
- `host_ended`: `{ reason, savedSlot? }` — broadcast when host exits cleanly or disconnects.

---

## 4. Permissions & Edge Cases

- **Shared pool:** Resources, colonists, and buildings belong to the colony.
- **Ownership tags:** Each building and robot records `ownerId` (displayed as a small player-colored tag in 3D).
- **Demolition:** Only `ownerId` or `host` may demolish (configurable toggle in lobby). If an owner leaves permanently, ownership transfers to host.
- **Reconnection:** Clients store `reconnectToken` in `sessionStorage`. On reconnect, the server restores player color, permissions, and sends `snapshot_full`.
- **Host disconnect:** Server triggers an emergency autosave and closes the session cleanly (`host_ended`). No host migration in V1.

---

## 5. Save File Format & LAN Export

- **Location:** `saves/` directory on the server (gitignored): `autosave.json`, `slot1.json`, `slot2.json`, `slot3.json`.
- **Schema:**
  ```json
  {
    "schemaVersion": 1,
    "savedAt": "2026-11-30T19:30:00.000Z",
    "meta": { "name": "Colony Alpha", "sol": 14, "colonists": 6, "thumbnailBase64": "" },
    "world": {
      "seed": 123456,
      "preset": "standard_lan",
      "tick": 16800,
      "prngState": 987654321,
      "resources": {},
      "buildings": [],
      "colonists": [],
      "robots": [],
      "tech": { "unlocked": [], "active": null, "progress": 0 },
      "weather": {},
      "footprintsRle": ""
    },
    "replay": []
  }
  ```
- **Migrations:** Any breaking save change increments `schemaVersion` and adds a pure migration function `migrateV1ToV2()` covered by unit tests.
- **LAN Export / Import:** Primary path is `.json` file download/upload via HTTP endpoints (`/api/saves/:slot/export`, `/api/saves/import`) because `navigator.clipboard` is restricted on non-HTTPS LAN origins (`http://192.168.x.x`). Clipboard copy is offered as a secondary convenience with textarea fallback.
