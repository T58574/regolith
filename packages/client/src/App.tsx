import { useEffect, useState, type FormEvent, type ReactElement } from "react";
import {
  ServerMessageSchema,
  type ResourceId,
  type SpeedMultiplier,
} from "@marscolony/shared";
import { WorldViewport } from "./components/WorldViewport.js";
import {
  IconArrowUp,
  IconBolt,
  IconHammer,
  IconMoon,
  IconNetwork,
  IconPulse,
  IconSun,
  IconTrash,
} from "./components/Icons.js";
import { BUILDINGS, BUILDINGS_BY_ID } from "./gameData.js";
import { translate } from "./i18n.js";
import { useColonyStore } from "./store.js";

const SPEEDS: SpeedMultiplier[] = [0, 1, 2, 4];
const HUD_RESOURCES: ResourceId[] = [
  "regolith",
  "ice",
  "water",
  "oxygen",
  "iron",
  "silicon",
  "electronics",
];

export function App(): ReactElement {
  const connected = useColonyStore((s) => s.connected);
  const isHost = useColonyStore((s) => s.isHost);
  const lanUrls = useColonyStore((s) => s.lanUrls);
  const players = useColonyStore((s) => s.players);
  const snapshot = useColonyStore((s) => s.snapshot);
  const serverTickMs = useColonyStore((s) => s.serverTickMs);
  const clientFps = useColonyStore((s) => s.clientFps);
  const meshedChunks = useColonyStore((s) => s.meshedChunks);
  const triangles = useColonyStore((s) => s.triangles);
  const showTelemetry = useColonyStore((s) => s.showTelemetry);
  const showGridOverlay = useColonyStore((s) => s.showGridOverlay);
  const showBuildDrawer = useColonyStore((s) => s.showBuildDrawer);
  const locale = useColonyStore((s) => s.locale);
  const buildModeDefId = useColonyStore((s) => s.buildModeDefId);
  const selectedBuildingId = useColonyStore((s) => s.selectedBuildingId);
  const chatMessages = useColonyStore((s) => s.chatMessages);
  const toasts = useColonyStore((s) => s.toasts);
  const sendIntent = useColonyStore((s) => s.sendIntent);

  const setLocale = useColonyStore((s) => s.setLocale);
  const toggleTelemetry = useColonyStore((s) => s.toggleTelemetry);
  const toggleGridOverlay = useColonyStore((s) => s.toggleGridOverlay);
  const toggleBuildDrawer = useColonyStore((s) => s.toggleBuildDrawer);
  const setBuildModeDefId = useColonyStore((s) => s.setBuildModeDefId);

  const [tierFilter, setTierFilter] = useState<number>(1);
  const [chatInput, setChatInput] = useState("");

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
        useColonyStore.getState().setSendIntent((intent) => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ ...intent, seq: seq++ }));
          }
        });
      };
      ws.onmessage = (evt) => {
        try {
          const msg = ServerMessageSchema.parse(JSON.parse(String(evt.data)));
          const st = useColonyStore.getState();
          if (msg.type === "welcome") {
            st.setWelcome({
              playerId: msg.playerId,
              isHost: msg.isHost,
              lanUrls: msg.lanUrls,
              snapshot: msg.snapshot,
            });
          } else if (msg.type === "snapshot") {
            st.setSnapshot(msg.snapshot, msg.players, msg.serverTickMs);
          } else if (msg.type === "intent_ack" && !msg.ok && msg.reason) {
            st.pushToast("warn", msg.reason.replaceAll("_", " "));
          } else if (msg.type === "chat_broadcast") {
            st.pushChat({
              playerId: msg.playerId,
              name: msg.name,
              color: msg.color,
              text: msg.text,
              tick: msg.tick,
            });
          } else if (msg.type === "world_ping") {
            st.pushPing({ color: msg.color, x: msg.x, y: msg.y });
          }
        } catch {
          // Ignore invalid messages
        }
      };
      ws.onclose = () => {
        useColonyStore.getState().setConnected(false);
        useColonyStore.getState().setSendIntent(null);
        if (!disposed) {
          window.setTimeout(connect, 1500);
        }
      };
    };

    connect();

    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === "INPUT") return;
      const st = useColonyStore.getState();
      if (e.key === "F9") {
        e.preventDefault();
        st.toggleTelemetry();
      } else if (e.key === "F1") {
        e.preventDefault();
        st.toggleGridOverlay();
      } else if (e.code === "KeyB") {
        st.toggleBuildDrawer();
      } else if (e.key === "Escape") {
        st.setBuildModeDefId(null);
        st.setSelectedBuildingId(null);
      } else if (e.code === "Space" && st.isHost && st.snapshot) {
        e.preventDefault();
        st.sendIntent?.({ type: "speed", multiplier: st.snapshot.speed === 0 ? 1 : 0 });
      } else if (e.key === "Delete" && st.selectedBuildingId) {
        st.sendIntent?.({ type: "demolish", entityId: st.selectedBuildingId });
        st.setSelectedBuildingId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      disposed = true;
      window.removeEventListener("keydown", onKeyDown);
      ws?.close();
    };
  }, []);

  const selectedBuilding = snapshot?.buildings.find((b) => b.id === selectedBuildingId) ?? null;
  const selectedDef = selectedBuilding ? BUILDINGS_BY_ID.get(selectedBuilding.defId) ?? null : null;

  const buildableList = BUILDINGS.filter((b) => b.buildable && (tierFilter === 0 || b.tier === tierFilter));

  const onChatSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    sendIntent?.({ type: "chat", text: trimmed });
    setChatInput("");
  };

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
          {snapshot && (
            <span className={`pill ${snapshot.power.brownoutRatio < 1 ? "warn" : ""}`}>
              <IconBolt size={14} />
              {snapshot.power.supplyKw}/{snapshot.power.demandKw} kW ·{" "}
              {Math.round((snapshot.power.batteryKwh / Math.max(1, snapshot.power.batteryMaxKwh)) * 100)}%
            </span>
          )}
        </div>

        <div className="hud-resources">
          {snapshot &&
            HUD_RESOURCES.map((resId) => (
              <span key={resId} className="res-chip" title={t(`res.${resId}`)}>
                <span className="res-name">{t(`res.${resId}`)}</span>
                <span className="res-val">{Math.floor(snapshot.resources[resId] ?? 0)}</span>
              </span>
            ))}
        </div>

        <div className="hud-group">
          {SPEEDS.map((sp) => (
            <button
              key={sp}
              type="button"
              disabled={!isHost || !sendIntent}
              className={`hud-btn ${snapshot?.speed === sp ? "active" : ""}`}
              onClick={() => sendIntent?.({ type: "speed", multiplier: sp })}
            >
              {sp === 0 ? "0x" : `${sp}x`}
            </button>
          ))}
          <button
            type="button"
            className={`hud-btn ${showGridOverlay ? "active" : ""}`}
            onClick={toggleGridOverlay}
          >
            {t("hud.grid_overlay")}
          </button>
          <button
            type="button"
            className={`hud-btn ${showBuildDrawer ? "active" : ""}`}
            onClick={toggleBuildDrawer}
          >
            <IconHammer size={14} /> {t("tab.build")}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => setLocale(locale === "ru" ? "en" : "ru")}
          >
            {locale.toUpperCase()}
          </button>
          <button
            type="button"
            className={`hud-btn ${showTelemetry ? "active" : ""}`}
            onClick={toggleTelemetry}
          >
            <IconPulse size={14} /> F9
          </button>
        </div>
      </header>

      <div className="workspace-row">
        <main className="viewport">
          <WorldViewport />

          <div className="controls-hint">{t("hud.controls_hint")}</div>

          {toasts.length > 0 && (
            <div className="toast-stack">
              {toasts.map((toast) => (
                <div key={toast.id} className={`toast ${toast.severity}`}>
                  {toast.text}
                </div>
              ))}
            </div>
          )}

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
                <span>Chunks / Tris</span>
                <span>
                  {meshedChunks}/64 · {(triangles / 1000).toFixed(1)}k
                </span>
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

          <section className="chat-box">
            <div className="chat-log">
              {chatMessages.map((m) => (
                <div key={m.id} className="chat-line">
                  <span className={`chat-author c-${m.color}`}>{m.name}:</span> {m.text}
                </div>
              ))}
            </div>
            <form onSubmit={onChatSubmit} className="chat-form">
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={t("hud.chat_placeholder")}
                maxLength={240}
              />
              <button type="submit" className="hud-btn">
                {t("hud.send")}
              </button>
            </form>
          </section>
        </main>

        {showBuildDrawer && (
          <aside className="right-drawer">
            <div className="drawer-header">
              <span>{t("tab.build")}</span>
              <div className="tier-tabs">
                {[1, 2, 3, 4, 5].map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    className={`tier-btn ${tierFilter === tier ? "active" : ""}`}
                    onClick={() => setTierFilter(tier)}
                  >
                    T{tier}
                  </button>
                ))}
              </div>
            </div>
            <div className="build-list">
              {buildableList.map((b) => {
                const active = buildModeDefId === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    className={`build-card ${active ? "active" : ""}`}
                    onClick={() => setBuildModeDefId(active ? null : b.id)}
                  >
                    <div className="build-card-top">
                      <span className="build-name">{t(`building.${b.id}`)}</span>
                      <span className="build-size">
                        {b.footprint[0]}x{b.footprint[1]} · {b.powerKw >= 0 ? `+${b.powerKw}` : b.powerKw}kW
                      </span>
                    </div>
                    <div className="build-costs">
                      {Object.entries(b.cost).map(([rk, amt]) => (
                        <span key={rk} className="cost-pill">
                          {t(`res.${rk}`)}: {amt}
                        </span>
                      ))}
                    </div>
                    {b.requiredBiomes && (
                      <div className="build-biome">
                        {b.requiredBiomes.map((bm) => t(`biome.${bm}`)).join(" / ")}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </aside>
        )}
      </div>

      {selectedBuilding && selectedDef && (
        <footer className="bottom-bar">
          <div className="inspector-meta">
            <strong>
              {t(`building.${selectedBuilding.defId}`)} · L{selectedBuilding.level}
            </strong>
            <span className={`pill ${selectedBuilding.statusReason === "ok" ? "ok" : "warn"}`}>
              {t(`status.${selectedBuilding.statusReason}`)}
            </span>
            <span className="muted">
              HP {Math.round(selectedBuilding.hp)}/{selectedBuilding.maxHp} · Eff{" "}
              {Math.round(selectedBuilding.efficiency * 100)}%
            </span>
            {Object.entries(selectedBuilding.outputBuffer).map(([rk, amt]) =>
              (amt ?? 0) > 0.05 ? (
                <span key={`out-${rk}`} className="cost-pill">
                  OUT {t(`res.${rk}`)}: {(amt ?? 0).toFixed(1)}
                </span>
              ) : null,
            )}
            {Object.entries(selectedBuilding.inputBuffer).map(([rk, amt]) =>
              (amt ?? 0) > 0.05 ? (
                <span key={`in-${rk}`} className="cost-pill">
                  IN {t(`res.${rk}`)}: {(amt ?? 0).toFixed(1)}
                </span>
              ) : null,
            )}
          </div>
          <div className="hud-group">
            {selectedBuilding.defId !== "hope_shuttle" && selectedBuilding.level < 3 && (
              <button
                type="button"
                className="hud-btn"
                onClick={() => sendIntent?.({ type: "upgrade", entityId: selectedBuilding.id })}
              >
                <IconArrowUp size={14} /> {t("hud.upgrade")} L{selectedBuilding.level + 1}
              </button>
            )}
            {selectedBuilding.defId !== "hope_shuttle" && (
              <button
                type="button"
                className="hud-btn danger"
                onClick={() => {
                  sendIntent?.({ type: "demolish", entityId: selectedBuilding.id });
                  useColonyStore.getState().setSelectedBuildingId(null);
                }}
              >
                <IconTrash size={14} /> {t("hud.demolish")}
              </button>
            )}
          </div>
        </footer>
      )}
    </div>
  );
}
