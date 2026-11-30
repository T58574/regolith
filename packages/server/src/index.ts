import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import {
  CHAT_RATE_LIMIT_PER_SEC,
  ClientIntentSchema,
  MAX_PLAYERS,
  PLAYER_COLORS,
  SIM_TICK_MS,
  SaveFileSchema,
  SaveSlotIdSchema,
  type PlanetFace,
  type PlayerColor,
  type ServerMessage,
} from "@marscolony/shared";
import { loadGameData, resolveRepoRoot } from "./dataLoader.js";
import { getLanUrls } from "./net/lan.js";
import { SaveManager } from "./saves.js";
import { SimEngine } from "./sim/engine.js";

interface ConnectedPlayer {
  id: string;
  name: string;
  color: PlayerColor;
  isHost: boolean;
  reconnectToken: string;
  cursorFace: PlanetFace | null;
  cursorX: number | null;
  cursorY: number | null;
  chatTimestamps: number[];
  socket: WebSocket;
}

interface StoredSession {
  id: string;
  name: string;
  color: PlayerColor;
  isHost: boolean;
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? "0.0.0.0";
const SAVES_DIR = process.env.SAVES_DIR ?? path.join(resolveRepoRoot(), "saves");
const AUTOSAVE_INTERVAL_TICKS = 2400; // Every 2 sols

const gameData = loadGameData();
const saveManager = new SaveManager(SAVES_DIR);
let sim = new SimEngine(gameData, Number(process.env.WORLD_SEED ?? 2049));
const players = new Map<string, ConnectedPlayer>();
const sessionsByToken = new Map<string, StoredSession>();
const clientDistDir = path.join(resolveRepoRoot(), "packages", "client", "dist");

function sendJson(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcast(msg: ServerMessage): void {
  const encoded = JSON.stringify(msg);
  for (const p of players.values()) {
    if (p.socket.readyState === p.socket.OPEN) {
      p.socket.send(encoded);
    }
  }
}

function pickAvailableColor(preferred?: PlayerColor): PlayerColor {
  const used = new Set([...players.values()].map((p) => p.color));
  if (preferred && !used.has(preferred)) return preferred;
  for (const color of PLAYER_COLORS) {
    if (!used.has(color)) return color;
  }
  return PLAYER_COLORS[0];
}

function readRequestBody(req: http.IncomingMessage, maxBytes = 2 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("payload_too_large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

  if (reqUrl.pathname === "/api/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        ok: true,
        tick: sim.getTick(),
        players: players.size,
      }),
    );
    return;
  }

  if (reqUrl.pathname === "/api/lan") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ port: PORT, urls: getLanUrls(PORT) }));
    return;
  }

  if (reqUrl.pathname === "/api/saves" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ saves: saveManager.listSlots() }));
    return;
  }

  const exportMatch = /^\/api\/saves\/(autosave|slot1|slot2|slot3)\/export$/.exec(reqUrl.pathname);
  if (exportMatch && req.method === "GET") {
    const slot = SaveSlotIdSchema.parse(exportMatch[1]);
    const save = saveManager.readSlot(slot);
    if (!save) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, reason: "save_not_found" }));
      return;
    }
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="marscolony-${slot}.json"`,
    });
    res.end(JSON.stringify(save, null, 2));
    return;
  }

  if (reqUrl.pathname === "/api/saves/import" && req.method === "POST") {
    try {
      const slotParam = reqUrl.searchParams.get("slot") ?? "slot1";
      const slot = SaveSlotIdSchema.parse(slotParam);
      const body = await readRequestBody(req);
      const parsed = SaveFileSchema.parse(JSON.parse(body));
      saveManager.writeSlot(slot, parsed);
      broadcast({ type: "saves_updated", saves: saveManager.listSlots() });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, slot, saves: saveManager.listSlots() }));
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, reason: "invalid_save_file" }));
    }
    return;
  }

  if (!fs.existsSync(clientDistDir)) {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Mars Colony server running. Build client with `pnpm build` or use Vite dev server.");
    return;
  }

  const safeRel = path
    .normalize(reqUrl.pathname === "/" ? "/index.html" : reqUrl.pathname)
    .replace(/^(\.\.[/\\])+/, "");
  let filePath = path.join(clientDistDir, safeRel);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(clientDistDir, "index.html");
  }

  const ext = path.extname(filePath);
  res.writeHead(200, { "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
});

const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws) => {
  if (players.size >= MAX_PLAYERS) {
    ws.close(1013, "Lobby full");
    return;
  }

  const playerId = crypto.randomUUID().slice(0, 8);
  const reconnectToken = crypto.randomUUID();
  const hasActiveHost = [...players.values()].some((p) => p.isHost);
  const isHost = !hasActiveHost;
  const player: ConnectedPlayer = {
    id: playerId,
    name: isHost ? "Host" : `Commander-${players.size + 1}`,
    color: pickAvailableColor(),
    isHost,
    reconnectToken,
    cursorFace: null,
    cursorX: null,
    cursorY: null,
    chatTimestamps: [],
    socket: ws,
  };
  players.set(playerId, player);
  sessionsByToken.set(reconnectToken, {
    id: player.id,
    name: player.name,
    color: player.color,
    isHost: player.isHost,
  });

  sendJson(ws, {
    type: "welcome",
    playerId: player.id,
    reconnectToken: player.reconnectToken,
    isHost: player.isHost,
    color: player.color,
    lanUrls: getLanUrls(PORT),
    snapshot: sim.getSummary(),
    saves: saveManager.listSlots(),
  });

  ws.on("message", (raw) => {
    try {
      const parsed = ClientIntentSchema.parse(JSON.parse(raw.toString("utf8")));
      if (parsed.type === "hello") {
        // Restore prior session identity if reconnectToken matches and isn't currently active
        if (parsed.reconnectToken) {
          const prior = sessionsByToken.get(parsed.reconnectToken);
          if (prior && !players.has(prior.id)) {
            players.delete(player.id);
            sessionsByToken.delete(player.reconnectToken);
            player.id = prior.id;
            player.name = parsed.playerName || prior.name;
            player.color = prior.color;
            player.isHost = prior.isHost || ![...players.values()].some((p) => p.isHost);
            player.reconnectToken = parsed.reconnectToken;
            players.set(player.id, player);
            sendJson(ws, {
              type: "welcome",
              playerId: player.id,
              reconnectToken: player.reconnectToken,
              isHost: player.isHost,
              color: player.color,
              lanUrls: getLanUrls(PORT),
              snapshot: sim.getSummary(),
              saves: saveManager.listSlots(),
            });
            sendJson(ws, { type: "intent_ack", seq: parsed.seq, ok: true });
            return;
          }
        }
        player.name = parsed.playerName;
        if (parsed.preferredColor) {
          player.color = pickAvailableColor(parsed.preferredColor);
        }
        sessionsByToken.set(player.reconnectToken, {
          id: player.id,
          name: player.name,
          color: player.color,
          isHost: player.isHost,
        });
        sendJson(ws, { type: "intent_ack", seq: parsed.seq, ok: true });
        return;
      }

      if (parsed.type === "cursor") {
        player.cursorFace = parsed.face;
        player.cursorX = parsed.x;
        player.cursorY = parsed.y;
        return;
      }

      if (parsed.type === "ping_world") {
        broadcast({
          type: "world_ping",
          playerId: player.id,
          color: player.color,
          face: parsed.face,
          x: parsed.x,
          y: parsed.y,
          tick: sim.getTick(),
        });
        sendJson(ws, { type: "intent_ack", seq: parsed.seq, ok: true });
        return;
      }

      if (parsed.type === "chat") {
        const now = Date.now();
        player.chatTimestamps = player.chatTimestamps.filter((ts) => now - ts < 1000);
        if (player.chatTimestamps.length >= CHAT_RATE_LIMIT_PER_SEC) {
          sendJson(ws, { type: "intent_ack", seq: parsed.seq, ok: false, reason: "chat_rate_limit" });
          return;
        }
        player.chatTimestamps.push(now);
        broadcast({
          type: "chat_broadcast",
          playerId: player.id,
          name: player.name,
          color: player.color,
          text: parsed.text.trim(),
          tick: sim.getTick(),
        });
        sendJson(ws, { type: "intent_ack", seq: parsed.seq, ok: true });
        return;
      }

      if (parsed.type === "save_game") {
        const save = sim.toSave(
          new Date().toISOString(),
          parsed.name,
          parsed.thumbnailBase64 ?? null,
        );
        saveManager.writeSlot(parsed.slot, save);
        broadcast({ type: "saves_updated", saves: saveManager.listSlots() });
        sendJson(ws, { type: "intent_ack", seq: parsed.seq, ok: true });
        return;
      }

      if (parsed.type === "load_game") {
        if (!player.isHost) {
          sendJson(ws, {
            type: "intent_ack",
            seq: parsed.seq,
            ok: false,
            reason: "only_host_can_load",
          });
          return;
        }
        const save = saveManager.readSlot(parsed.slot);
        if (!save) {
          sendJson(ws, { type: "intent_ack", seq: parsed.seq, ok: false, reason: "save_not_found" });
          return;
        }
        sim = SimEngine.fromSave(gameData, save);
        sendJson(ws, { type: "intent_ack", seq: parsed.seq, ok: true });
        return;
      }

      const result = sim.applyIntent(player.id, player.isHost, parsed);
      sendJson(ws, { type: "intent_ack", seq: parsed.seq, ok: result.ok, reason: result.reason });
    } catch {
      sendJson(ws, { type: "intent_ack", seq: 0, ok: false, reason: "invalid_intent" });
    }
  });

  ws.on("close", () => {
    players.delete(player.id);
  });
});

let lastTickMs = 0;

setInterval(() => {
  const start = performance.now();
  const speed = sim.getSpeed();
  for (let i = 0; i < speed; i++) {
    sim.step();
    if (sim.getTick() > 0 && sim.getTick() % AUTOSAVE_INTERVAL_TICKS === 0) {
      saveManager.writeSlot("autosave", sim.toSave(new Date().toISOString(), "Autosave"));
      broadcast({ type: "saves_updated", saves: saveManager.listSlots() });
    }
  }
  lastTickMs = Number((performance.now() - start).toFixed(3));

  if (players.size === 0) return;

  const summary = sim.getSummary();
  const playerList = [...players.values()].map((p) => ({
    id: p.id,
    name: p.name,
    color: p.color,
    isHost: p.isHost,
    cursorFace: p.cursorFace,
    cursorX: p.cursorX,
    cursorY: p.cursorY,
  }));

  broadcast({
    type: "snapshot",
    snapshot: summary,
    players: playerList,
    serverTickMs: lastTickMs,
  });
}, SIM_TICK_MS);

server.listen(PORT, HOST, () => {
  const lanUrls = getLanUrls(PORT);
  console.log(`Mars Colony server listening on http://${HOST}:${PORT}`);
  console.log(`Local URL: http://localhost:${PORT}`);
  for (const url of lanUrls) {
    console.log(`LAN Join URL: ${url}`);
  }
});
