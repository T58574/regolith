import { useEffect, type ReactElement } from "react";
import { ServerMessageSchema, type SpeedMultiplier } from "@marscolony/shared";
import { VoxelCanvas } from "./components/VoxelCanvas.js";
import { IconMoon, IconNetwork, IconPulse, IconSun } from "./components/Icons.js";
import { translate } from "./i18n.js";
import { useColonyStore } from "./store.js";

const SPEEDS: SpeedMultiplier[] = [0, 1, 2, 4];

export function App(): ReactElement {
  const connected = useColonyStore((s) => s.connected);
  const isHost = useColonyStore((s) => s.isHost);
  const lanUrls = useColonyStore((s) => s.lanUrls);
  const players = useColonyStore((s) => s.players);
  const snapshot = useColonyStore((s) => s.snapshot);
  const serverTickMs = useColonyStore((s) => s.serverTickMs);
  const clientFps = useColonyStore((s) => s.clientFps);
  const showTelemetry = useColonyStore((s) => s.showTelemetry);
  const locale = useColonyStore((s) => s.locale);
  const setLocale = useColonyStore((s) => s.setLocale);
  const toggleTelemetry = useColonyStore((s) => s.toggleTelemetry);
  const sendSpeed = useColonyStore((s) => s.sendSpeed);

  const t = (key: string) => translate(locale, key);

  useEffect(() => {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    let ws: WebSocket | null = null;
    let seq = 1;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      ws = new WebSocket(wsUrl);
      ws.onopen = () => {
        useColonyStore.getState().setConnected(true);
        useColonyStore.getState().setSendSpeed((multiplier) => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "speed", seq: seq++, multiplier }));
          }
        });
      };
      ws.onmessage = (evt) => {
        try {
          const msg = ServerMessageSchema.parse(JSON.parse(String(evt.data)));
          if (msg.type === "welcome") {
            useColonyStore.getState().setWelcome({
              playerId: msg.playerId,
              isHost: msg.isHost,
              lanUrls: msg.lanUrls,
              snapshot: msg.snapshot,
            });
          } else if (msg.type === "snapshot") {
            useColonyStore.getState().setSnapshot(msg.snapshot, msg.players, msg.serverTickMs);
          }
        } catch {
          // Ignore malformed debug packets
        }
      };
      ws.onclose = () => {
        useColonyStore.getState().setConnected(false);
        useColonyStore.getState().setSendSpeed(null);
        if (!disposed) {
          window.setTimeout(connect, 1500);
        }
      };
    };

    connect();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F9") {
        e.preventDefault();
        useColonyStore.getState().toggleTelemetry();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      disposed = true;
      window.removeEventListener("keydown", onKeyDown);
      ws?.close();
    };
  }, []);

  return (
    <div className="app-shell">
      <header className="top-hud">
        <div className="hud-group">
          <span className="brand">{t("app.title")}</span>
          <span className={`pill ${connected ? "ok" : "warn"}`}>
            <IconNetwork size={14} />
            {connected ? t("hud.connected") : t("hud.disconnected")}
          </span>
          {snapshot && (
            <span className="pill">
              {snapshot.isDay ? <IconSun size={14} /> : <IconMoon size={14} />}
              {t("hud.sol")} {snapshot.sol} · {snapshot.isDay ? t("hud.day") : t("hud.night")}
            </span>
          )}
        </div>

        <div className="hud-group">
          {SPEEDS.map((sp) => (
            <button
              key={sp}
              type="button"
              disabled={!isHost || !sendSpeed}
              className={`hud-btn ${snapshot?.speed === sp ? "active" : ""}`}
              onClick={() => sendSpeed?.(sp)}
            >
              {sp === 0 ? "0x" : `${sp}x`}
            </button>
          ))}
          <button
            type="button"
            className="hud-btn"
            onClick={() => setLocale(locale === "ru" ? "en" : "ru")}
          >
            {locale.toUpperCase()}
          </button>
          <button type="button" className="hud-btn" onClick={toggleTelemetry}>
            <IconPulse size={14} /> F9
          </button>
        </div>
      </header>

      <main className="viewport">
        <VoxelCanvas />

        {showTelemetry && (
          <aside className="telemetry-card">
            <div className="telemetry-title">{t("hud.telemetry")}</div>
            <div className="telemetry-row">
              <span>{t("hud.fps")}</span>
              <span>{clientFps}</span>
            </div>
            <div className="telemetry-row">
              <span>{t("hud.tick")}</span>
              <span>{snapshot?.tick ?? 0}</span>
            </div>
            <div className="telemetry-row">
              <span>Server tick</span>
              <span>{serverTickMs.toFixed(2)} ms</span>
            </div>
            <div className="telemetry-row">
              <span>{t("hud.players")}</span>
              <span>{players.length}</span>
            </div>
            {lanUrls.length > 0 && (
              <div className="telemetry-lan">
                <div className="telemetry-label">{t("hud.lan_join")}</div>
                {lanUrls.map((url) => (
                  <code key={url}>{url}</code>
                ))}
              </div>
            )}
          </aside>
        )}
      </main>
    </div>
  );
}
