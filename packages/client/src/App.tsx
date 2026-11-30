import { useEffect, useState, type ChangeEvent, type FormEvent, type ReactElement } from "react";
import {
  ServerMessageSchema,
  type ColonistRole,
  type ResourceId,
  type SaveSlotId,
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
  IconRobot,
  IconSave,
  IconSun,
  IconTrash,
  IconUndo,
  IconUsers,
} from "./components/Icons.js";
import { BUILDINGS, BUILDINGS_BY_ID, ROBOTS } from "./gameData.js";
import { translate } from "./i18n.js";
import { useColonyStore } from "./store.js";

const SPEEDS: SpeedMultiplier[] = [0, 1, 2, 4];
const HUD_RESOURCES: ResourceId[] = [
  "oxygen",
  "water",
  "food",
  "regolith",
  "ice",
  "iron",
  "silicon",
  "electronics",
];
const PRIORITY_RESOURCES: ResourceId[] = [
  "oxygen",
  "water",
  "food",
  "ice",
  "regolith",
  "iron",
  "silicon",
  "electronics",
  "fuel",
];
const ROLES: ColonistRole[] = ["botanist", "engineer", "scientist", "medic", "pilot", "worker"];

export function App(): ReactElement {
  const connected = useColonyStore((s) => s.connected);
  const isHost = useColonyStore((s) => s.isHost);
  const lanUrls = useColonyStore((s) => s.lanUrls);
  const players = useColonyStore((s) => s.players);
  const saves = useColonyStore((s) => s.saves);
  const snapshot = useColonyStore((s) => s.snapshot);
  const serverTickMs = useColonyStore((s) => s.serverTickMs);
  const clientFps = useColonyStore((s) => s.clientFps);
  const meshedChunks = useColonyStore((s) => s.meshedChunks);
  const triangles = useColonyStore((s) => s.triangles);
  const showTelemetry = useColonyStore((s) => s.showTelemetry);
  const showGridOverlay = useColonyStore((s) => s.showGridOverlay);
  const showBuildDrawer = useColonyStore((s) => s.showBuildDrawer);
  const drawerTab = useColonyStore((s) => s.drawerTab);
  const showSavesModal = useColonyStore((s) => s.showSavesModal);
  const locale = useColonyStore((s) => s.locale);
  const buildModeDefId = useColonyStore((s) => s.buildModeDefId);
  const selectedBuildingId = useColonyStore((s) => s.selectedBuildingId);
  const chatMessages = useColonyStore((s) => s.chatMessages);
  const toasts = useColonyStore((s) => s.toasts);
  const sendIntent = useColonyStore((s) => s.sendIntent);
  const captureThumbnail = useColonyStore((s) => s.captureThumbnail);

  const setLocale = useColonyStore((s) => s.setLocale);
  const toggleTelemetry = useColonyStore((s) => s.toggleTelemetry);
  const toggleGridOverlay = useColonyStore((s) => s.toggleGridOverlay);
  const setDrawerTab = useColonyStore((s) => s.setDrawerTab);
  const setShowSavesModal = useColonyStore((s) => s.setShowSavesModal);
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

        const storedToken = window.sessionStorage.getItem("mc_reconnect_token");
        const storedName = window.localStorage.getItem("mc_player_name") || "Commander";
        if (storedToken) {
          ws?.send(
            JSON.stringify({
              type: "hello",
              seq: seq++,
              playerName: storedName,
              reconnectToken: storedToken,
            }),
          );
        }
      };
      ws.onmessage = (evt) => {
        try {
          const msg = ServerMessageSchema.parse(JSON.parse(String(evt.data)));
          const st = useColonyStore.getState();
          if (msg.type === "welcome") {
            window.sessionStorage.setItem("mc_reconnect_token", msg.reconnectToken);
            st.setWelcome({
              playerId: msg.playerId,
              isHost: msg.isHost,
              lanUrls: msg.lanUrls,
              snapshot: msg.snapshot,
              saves: msg.saves,
            });
          } else if (msg.type === "snapshot") {
            st.setSnapshot(msg.snapshot, msg.players, msg.serverTickMs);
          } else if (msg.type === "saves_updated") {
            st.setSaves(msg.saves);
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
      if (document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "SELECT") {
        return;
      }
      const st = useColonyStore.getState();
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
        e.preventDefault();
        st.sendIntent?.({ type: "undo" });
      } else if (e.key === "F9") {
        e.preventDefault();
        st.toggleTelemetry();
      } else if (e.key === "F1") {
        e.preventDefault();
        st.toggleGridOverlay();
      } else if (e.code === "KeyB") {
        st.setDrawerTab("build");
      } else if (e.code === "KeyC") {
        st.setDrawerTab("crew");
      } else if (e.code === "KeyR") {
        st.setDrawerTab("robots");
      } else if (e.key === "Escape") {
        st.setBuildModeDefId(null);
        st.setSelectedBuildingId(null);
        st.setShowSavesModal(false);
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

  const handleSaveSlot = (slot: SaveSlotId) => {
    const thumb = captureThumbnail?.() ?? undefined;
    sendIntent?.({
      type: "save_game",
      slot,
      name: `Sol ${snapshot?.sol ?? 1}`,
      thumbnailBase64: thumb,
    });
    useColonyStore.getState().pushToast("info", `Saved ${slot}`);
  };

  const handleImportFile = async (slot: SaveSlotId, evt: ChangeEvent<HTMLInputElement>) => {
    const file = evt.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await fetch(`/api/saves/import?slot=${slot}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: text,
      });
      if (res.ok) {
        useColonyStore.getState().pushToast("info", `Imported into ${slot}`);
      } else {
        useColonyStore.getState().pushToast("warn", "Invalid save JSON");
      }
    } catch {
      useColonyStore.getState().pushToast("warn", "Import failed");
    } finally {
      evt.target.value = "";
    }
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
          {snapshot && (
            <span className={`pill ${snapshot.colonistCount > snapshot.housingCapacity ? "warn" : ""}`}>
              <IconUsers size={14} />
              {snapshot.colonistCount}/{snapshot.housingCapacity}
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
            className="hud-btn"
            title={t("hud.undo")}
            onClick={() => sendIntent?.({ type: "undo" })}
          >
            <IconUndo size={14} />
          </button>
          <button
            type="button"
            className={`hud-btn ${showGridOverlay ? "active" : ""}`}
            onClick={toggleGridOverlay}
          >
            {t("hud.grid_overlay")}
          </button>
          <button
            type="button"
            className={`hud-btn ${showSavesModal ? "active" : ""}`}
            onClick={() => setShowSavesModal(!showSavesModal)}
          >
            <IconSave size={14} /> {t("hud.saves")}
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

      {snapshot?.colonyFailed && (
        <div className="colony-failed-banner">{t("hud.colony_failed")}</div>
      )}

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
            <div className="drawer-tabs">
              <button
                type="button"
                className={`drawer-tab ${drawerTab === "build" ? "active" : ""}`}
                onClick={() => setDrawerTab("build")}
              >
                <IconHammer size={13} /> {t("tab.build")}
              </button>
              <button
                type="button"
                className={`drawer-tab ${drawerTab === "crew" ? "active" : ""}`}
                onClick={() => setDrawerTab("crew")}
              >
                <IconUsers size={13} /> {t("tab.crew")}
              </button>
              <button
                type="button"
                className={`drawer-tab ${drawerTab === "robots" ? "active" : ""}`}
                onClick={() => setDrawerTab("robots")}
              >
                <IconRobot size={13} /> {t("tab.robots")}
              </button>
            </div>

            {drawerTab === "build" && (
              <>
                <div className="drawer-subheader">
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
                            {b.footprint[0]}x{b.footprint[1]} ·{" "}
                            {b.powerKw >= 0 ? `+${b.powerKw}` : b.powerKw}kW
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
              </>
            )}

            {drawerTab === "crew" && snapshot && (
              <div className="build-list">
                {snapshot.colonists.map((c) => (
                  <div key={c.id} className={`entity-card ${!c.alive ? "dead" : ""}`}>
                    <div className="build-card-top">
                      <span className="build-name">
                        {c.name} ({c.sex})
                      </span>
                      <span className="build-size">
                        {c.alive ? `${Math.round(c.efficiency * 100)}%` : t("colonist.dead")}
                      </span>
                    </div>
                    <div className="stat-bars">
                      <div className="stat-bar">
                        <span>HP {Math.round(c.hp)}</span>
                        <div className="bar-track">
                          <div className="bar-fill hp" style={{ width: `${c.hp}%` }} />
                        </div>
                      </div>
                      <div className="stat-bar">
                        <span>MH {Math.round(c.mh)}</span>
                        <div className="bar-track">
                          <div className="bar-fill mh" style={{ width: `${c.mh}%` }} />
                        </div>
                      </div>
                    </div>
                    <div className="entity-controls">
                      <span className="cost-pill">{t(`colonist.${c.state}`)}</span>
                      {c.alive ? (
                        <select
                          className="role-select"
                          value={c.role}
                          onChange={(e) =>
                            sendIntent?.({
                              type: "assign_role",
                              colonistId: c.id,
                              role: e.target.value as ColonistRole,
                            })
                          }
                        >
                          {ROLES.map((role) => (
                            <option key={role} value={role}>
                              {t(`role.${role}`)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="cost-pill">{c.causeOfDeath ?? "deceased"}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {drawerTab === "robots" && snapshot && (
              <div className="build-list">
                <div className="section-label">{t("robots.priorities")}</div>
                <div className="priority-grid">
                  {PRIORITY_RESOURCES.map((resId) => {
                    const val = snapshot.logisticsPriorities[resId] ?? 2;
                    return (
                      <div key={resId} className="priority-row">
                        <span>{t(`res.${resId}`)}</span>
                        <div className="tier-tabs">
                          {[1, 2, 3, 4, 5].map((lvl) => (
                            <button
                              key={lvl}
                              type="button"
                              className={`tier-btn ${val === lvl ? "active" : ""}`}
                              onClick={() =>
                                sendIntent?.({
                                  type: "set_priorities",
                                  logisticsPriorities: { [resId]: lvl },
                                })
                              }
                            >
                              {lvl}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="section-label">{t("robots.craft")}</div>
                {ROBOTS.map((r) => (
                  <div key={r.id} className="entity-card">
                    <div className="build-card-top">
                      <span className="build-name">{t(`robot.${r.id}`)}</span>
                      <span className="build-size">
                        T{r.tier} · {r.cargoCapacity}u · {r.speedCellsPerSec}c/s
                      </span>
                    </div>
                    <div className="build-costs">
                      {Object.entries(r.cost).map(([rk, amt]) => (
                        <span key={rk} className="cost-pill">
                          {t(`res.${rk}`)}: {amt}
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="hud-btn"
                      onClick={() => sendIntent?.({ type: "craft_robot", robotType: r.id })}
                    >
                      {t("robots.craft")}
                    </button>
                  </div>
                ))}

                <div className="section-label">
                  {t("robots.active")} ({snapshot.robots.length})
                </div>
                {snapshot.robots.map((r) => (
                  <div key={r.id} className="entity-card">
                    <div className="build-card-top">
                      <span className="build-name">
                        #{r.id} {t(`robot.${r.defId}`)}
                      </span>
                      <span className="cost-pill">{t(`robots.${r.state}`)}</span>
                    </div>
                    {r.cargoResource && r.cargoAmount > 0 && (
                      <div className="build-size">
                        {t(`res.${r.cargoResource}`)}: {r.cargoAmount.toFixed(1)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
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

      {showSavesModal && (
        <div className="modal-backdrop" onClick={() => setShowSavesModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header">
              <span>{t("saves.title")}</span>
              <button type="button" className="hud-btn" onClick={() => setShowSavesModal(false)}>
                {t("saves.close")}
              </button>
            </div>
            <div className="saves-grid">
              {saves.map((s) => (
                <div key={s.slot} className="save-slot">
                  <div className="save-thumb">
                    {s.thumbnailBase64 ? (
                      <img src={s.thumbnailBase64} alt={s.slot} />
                    ) : (
                      <span>{s.exists ? t(`saves.${s.slot}`) : t("saves.empty")}</span>
                    )}
                  </div>
                  <div className="save-info">
                    <strong>{t(`saves.${s.slot}`)}</strong>
                    {s.exists ? (
                      <div className="muted">
                        {t("hud.sol")} {s.sol} · {s.colonists} crew · {s.buildings} bld
                      </div>
                    ) : (
                      <div className="muted">{t("saves.empty")}</div>
                    )}
                    <div className="save-actions">
                      {s.slot !== "autosave" && (
                        <button
                          type="button"
                          className="hud-btn"
                          onClick={() => handleSaveSlot(s.slot)}
                        >
                          {t("saves.save")}
                        </button>
                      )}
                      <button
                        type="button"
                        className="hud-btn"
                        disabled={!isHost || !s.exists}
                        onClick={() => {
                          sendIntent?.({ type: "load_game", slot: s.slot });
                          setShowSavesModal(false);
                        }}
                      >
                        {t("saves.load")}
                      </button>
                      {s.exists && (
                        <a className="hud-btn" href={`/api/saves/${s.slot}/export`} download>
                          {t("saves.export")}
                        </a>
                      )}
                      {s.slot !== "autosave" && (
                        <label className="hud-btn">
                          {t("saves.import")}
                          <input
                            type="file"
                            accept="application/json,.json"
                            hidden
                            onChange={(evt) => void handleImportFile(s.slot, evt)}
                          />
                        </label>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
