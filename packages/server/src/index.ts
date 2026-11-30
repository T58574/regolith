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
  type PlayerColor,
  type ServerMessage,
} from "@marscolony/shared";
import { loadGameData, resolveRepoRoot } from "./dataLoader.js";
import { getLanUrls } from "./net/lan.js";
import { SimEngine } from "./sim/engine.js";

interface ConnectedPlayer {
  id: string;
  name: string;
  color: PlayerColor;
  isHost: boolean;
  reconnectToken: string;
  cursorX: number | null;
  cursorY: number | null;
  chatTimestamps: number[];
  socket: WebSocket;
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

const gameData = loadGameData();
const sim = new SimEngine(gameData, Number(process.env.WORLD_SEED ?? 2049));
const players = new Map<string, ConnectedPlayer>();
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

const server = http.createServer((req, res) => {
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
  const isHost = players.size === 0;
  const player: ConnectedPlayer = {
    id: playerId,
    name: isHost ? "Host" : `Commander-${players.size + 1}`,
    color: pickAvailableColor(),
    isHost,
    reconnectToken,
    cursorX: null,
    cursorY: null,
    chatTimestamps: [],
    socket: ws,
  };
  players.set(playerId, player);

  sendJson(ws, {
    type: "welcome",
    playerId: player.id,
    reconnectToken: player.reconnectToken,
    isHost: player.isHost,
    color: player.color,
    lanUrls: getLanUrls(PORT),
    snapshot: sim.getSummary(),
  });

  ws.on("message", (raw) => {
    try {
      const parsed = ClientIntentSchema.parse(JSON.parse(raw.toString("utf8")));
      if (parsed.type === "hello") {
        player.name = parsed.playerName;
        player.color = pickAvailableColor(parsed.preferredColor);
        sendJson(ws, { type: "intent_ack", seq: parsed.seq, ok: true });
        return;
      }
      if (parsed.type === "cursor") {
        player.cursorX = parsed.x;
        player.cursorY = parsed.y;
        return;
      }
      if (parsed.type === "ping_world") {
        broadcast({
          type: "world_ping",
          playerId: player.id,
          color: player.color,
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

      const result = sim.applyIntent(player.id, player.isHost, parsed);
      sendJson(ws, { type: "intent_ack", seq: parsed.seq, ok: result.ok, reason: result.reason });
    } catch {
      sendJson(ws, { type: "intent_ack", seq: 0, ok: false, reason: "invalid_intent" });
    }
  });

  ws.on("close", () => {
    players.delete(playerId);
  });
});

let lastTickMs = 0;

setInterval(() => {
  const start = performance.now();
  const speed = sim.getSpeed();
  for (let i = 0; i < speed; i++) {
    sim.step();
  }
  lastTickMs = Number((performance.now() - start).toFixed(3));

  if (players.size === 0) return;

  const summary = sim.getSummary();
  const playerList = [...players.values()].map((p) => ({
    id: p.id,
    name: p.name,
    color: p.color,
    isHost: p.isHost,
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
