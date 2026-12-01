import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactElement,
  type WheelEvent,
} from "react";
import {
  CHUNKS_PER_AXIS,
  PLANET_FACES,
  ServerMessageSchema,
  type ColonistRole,
  type ResourceId,
  type SaveSlotId,
  type SpeedMultiplier,
} from "@marscolony/shared";
import { WorldViewport } from "./components/WorldViewport.js";
import { TechTreeModal } from "./components/TechTreeModal.js";
import { MissionOpsModal } from "./components/MissionOpsModal.js";
import {
  IconArrowUp,
  IconBolt,
  IconChevronDown,
  IconChevronUp,
  IconClose,
  IconGlobe,
  IconHammer,
  IconHome,
  IconMoon,
  IconNetwork,
  IconPulse,
  IconRobot,
  IconSave,
  IconSun,
  IconTrash,
  IconUndo,
  IconUsers,
  ResourceIcon,
} from "./components/Icons.js";
import { BUILDINGS, BUILDINGS_BY_ID, ROBOTS, TECH_NODES } from "./gameData.js";
import { translate } from "./i18n.js";
import { useColonyStore } from "./store.js";
import { renderAllBuildingThumbnails } from "./voxel/previewRenderer.js";

const TOTAL_PLANET_CHUNKS = PLANET_FACES * CHUNKS_PER_AXIS * CHUNKS_PER_AXIS;
const SPEEDS: SpeedMultiplier[] = [0, 1, 2, 4];
const HUD_RESOURCES: ResourceId[] = [
  "oxygen",
  "water",
  "food",
  "regolith",
  "ice",
  "iron",
  "silicon",
  "aluminum",
  "electronics",
  "fuel",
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

function formatLatLon(latDeg: number, lonDeg: number): string {
  const latStr = `${Math.abs(latDeg).toFixed(1)}${latDeg >= 0 ? "N" : "S"}`;
  const lonStr = `${Math.abs(lonDeg).toFixed(1)}${lonDeg >= 0 ? "E" : "W"}`;
  return `${latStr} · ${lonStr}`;
}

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
  const showBuildDock = useColonyStore((s) => s.showBuildDock);
  const sidePanel = useColonyStore((s) => s.sidePanel);
  const showSavesModal = useColonyStore((s) => s.showSavesModal);
  const showTechTree = useColonyStore((s) => s.showTechTree);
  const showMissionOps = useColonyStore((s) => s.showMissionOps);
  const locale = useColonyStore((s) => s.locale);
  const buildModeDefId = useColonyStore((s) => s.buildModeDefId);
  const selectedBuildingId = useColonyStore((s) => s.selectedBuildingId);
  const cameraGeo = useColonyStore((s) => s.cameraGeo);
  const chatMessages = useColonyStore((s) => s.chatMessages);
  const toasts = useColonyStore((s) => s.toasts);
  const sendIntent = useColonyStore((s) => s.sendIntent);
  const captureThumbnail = useColonyStore((s) => s.captureThumbnail);
  const jumpToLanding = useColonyStore((s) => s.jumpToLanding);

  const setLocale = useColonyStore((s) => s.setLocale);
  const toggleTelemetry = useColonyStore((s) => s.toggleTelemetry);
  const toggleGridOverlay = useColonyStore((s) => s.toggleGridOverlay);
  const toggleBuildDock = useColonyStore((s) => s.toggleBuildDock);
  const toggleSidePanel = useColonyStore((s) => s.toggleSidePanel);
  const setSidePanel = useColonyStore((s) => s.setSidePanel);
  const setShowSavesModal = useColonyStore((s) => s.setShowSavesModal);
  const setShowTechTree = useColonyStore((s) => s.setShowTechTree);
  const setShowMissionOps = useColonyStore((s) => s.setShowMissionOps);
  const setBuildModeDefId = useColonyStore((s) => s.setBuildModeDefId);

  const unlockedTechSet = new Set(snapshot?.unlockedTech ?? []);
  const unlockedRobotSet = new Set<string>(["rover_mk1"]);
  for (const tn of TECH_NODES) {
    if (tn.effect.unlockRobot && unlockedTechSet.has(tn.id)) {
      unlockedRobotSet.add(tn.effect.unlockRobot);
    }
  }

  const [tierFilter, setTierFilter] = useState<number>(1);
  const [chatInput, setChatInput] = useState("");
  const [thumbnails, setThumbnails] = useState<Map<string, string>>(() => new Map());
  const dockScrollRef = useRef<HTMLDivElement | null>(null);
  const seenAchRef = useRef<Set<string> | null>(null);

  const t = (key: string) => translate(locale, key);

  useEffect(() => {
    const list = snapshot?.unlockedAchievements;
    if (!list) return;
    if (!seenAchRef.current) {
      seenAchRef.current = new Set(list);
      return;
    }
    for (const id of list) {
      if (!seenAchRef.current.has(id)) {
        seenAchRef.current.add(id);
        useColonyStore.getState().pushToast("info", `${t("ui.achievements")}: ${t(`ach.${id}`)}`);
      }
    }
  }, [snapshot?.unlockedAchievements, locale]);

  // Batch-render isometric 3D previews for every building model once after mount
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const rendered = renderAllBuildingThumbnails(BUILDINGS);
      setThumbnails(new Map(rendered));
    }, 60);
    return () => window.clearTimeout(timer);
  }, []);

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
            st.pushPing({ color: msg.color, face: msg.face, x: msg.x, y: msg.y });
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
        st.toggleBuildDock();
      } else if (e.code === "KeyC") {
        st.toggleSidePanel("crew");
      } else if (e.code === "KeyR") {
        st.toggleSidePanel("robots");
      } else if (e.key === "Home") {
        st.jumpToLanding?.();
      } else if (e.key === "Escape") {
        st.setBuildModeDefId(null);
        st.setSelectedBuildingId(null);
        st.setShowSavesModal(false);
        st.setSidePanel(null);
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

  let upgradeCostMult = 1;
  if (snapshot) {
    const unlockedSet = new Set(snapshot.unlockedTech);
    for (const node of TECH_NODES) {
      if (unlockedSet.has(node.id) && node.effect.stat === "upgrade_cost") {
        upgradeCostMult += node.effect.delta ?? 0;
      }
    }
    upgradeCostMult = Math.max(0.25, upgradeCostMult);
  }

  const upgradeCostEntries: Array<[ResourceId, number]> = [];
  if (selectedBuilding && selectedDef && selectedBuilding.defId !== "hope_shuttle" && selectedBuilding.level < 3) {
    const mult = (selectedBuilding.level === 1 ? 0.35 : 0.45) * upgradeCostMult;
    for (const [rk, baseAmt] of Object.entries(selectedDef.cost)) {
      upgradeCostEntries.push([rk as ResourceId, Math.max(1, Math.ceil((baseAmt ?? 0) * mult))]);
    }
  }
  const canAffordUpgrade = upgradeCostEntries.every(
    ([rk, req]) => (snapshot?.resources[rk] ?? 0) >= req,
  );

  const repairCostEntries: Array<[ResourceId, number]> = [];
  if (selectedBuilding && selectedDef && (selectedBuilding.hp < selectedBuilding.maxHp || selectedBuilding.faulted)) {
    const repairMap: Partial<Record<ResourceId, number>> = {};
    const missingRatio = Math.max(0, 1 - selectedBuilding.hp / selectedBuilding.maxHp);
    if (missingRatio > 0.01) {
      for (const [rk, baseAmt] of Object.entries(selectedDef.cost)) {
        const req = Math.ceil((baseAmt ?? 0) * missingRatio * 0.35);
        if (req > 0) repairMap[rk as ResourceId] = req;
      }
    }
    if (selectedBuilding.faulted) {
      repairMap.electronics = (repairMap.electronics ?? 0) + 1;
    }
    for (const [rk, req] of Object.entries(repairMap)) {
      if ((req ?? 0) > 0) repairCostEntries.push([rk as ResourceId, req!]);
    }
  }
  const canAffordRepair = repairCostEntries.every(
    ([rk, req]) => (snapshot?.resources[rk] ?? 0) >= req,
  );

  const buildableList = BUILDINGS.filter(
    (b) => b.buildable && (tierFilter === 0 || b.tier === tierFilter),
  );

  const onDockWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (dockScrollRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      dockScrollRef.current.scrollLeft += e.deltaY;
    }
  };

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
            <IconNetwork size={13} />
            {connected ? t("hud.connected") : t("hud.disconnected")}
          </span>
          {snapshot && (
            <span className="pill">
              {snapshot.isDay ? <IconSun size={13} /> : <IconMoon size={13} />}
              {t("hud.sol")} {snapshot.sol} · {snapshot.isDay ? t("hud.day") : t("hud.night")}
            </span>
          )}
          {snapshot && (
            <span className={`pill ${snapshot.power.brownoutRatio < 1 ? "warn" : ""}`}>
              <IconBolt size={13} />
              {snapshot.power.supplyKw}/{snapshot.power.demandKw} kW ·{" "}
              {Math.round((snapshot.power.batteryKwh / Math.max(1, snapshot.power.batteryMaxKwh)) * 100)}%
            </span>
          )}
          {snapshot && (
            <span className={`pill ${snapshot.colonistCount > snapshot.housingCapacity ? "warn" : ""}`}>
              <IconUsers size={13} />
              {snapshot.colonistCount}/{snapshot.housingCapacity}
            </span>
          )}
          {snapshot && (
            <span
              className={`pill ${snapshot.weather.phase === "active" ? "danger" : snapshot.weather.phase === "warning" ? "warn" : ""}`}
              title={t("ui.weather")}
            >
              {snapshot.weather.phase === "clear"
                ? t("ui.clearSky")
                : `${snapshot.weather.phase === "warning" ? t("ui.stormWarning") : t("ui.stormActive")}: ${t(`weather.${snapshot.weather.type}`)} (${snapshot.weather.remainingSols.toFixed(1)}s)`}
            </span>
          )}
        </div>

        <div className="hud-resources">
          {snapshot &&
            HUD_RESOURCES.map((resId) => {
              const amount = Math.floor(snapshot.resources[resId] ?? 0);
              const rate = snapshot.resourceRates?.[resId] ?? 0;
              const rateStr =
                Math.abs(rate) >= 0.05 ? `${rate > 0 ? "+" : ""}${rate.toFixed(1)}` : "";
              const rateClass = rate > 0.05 ? "pos" : rate < -0.05 ? "neg" : "";
              return (
                <span
                  key={resId}
                  className={`res-chip ${rateClass}`}
                  title={`${t(`res.${resId}`)}: ${amount}${rateStr ? ` (${rateStr}/sol)` : ""}`}
                >
                  <ResourceIcon id={resId} size={14} />
                  <span className="res-val">{amount}</span>
                  {rateStr && <span className={`res-rate ${rateClass}`}>{rateStr}</span>}
                </span>
              );
            })}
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
            <IconUndo size={13} />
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
            className={`hud-btn ${sidePanel === "crew" ? "active" : ""}`}
            onClick={() => toggleSidePanel("crew")}
          >
            <IconUsers size={13} /> {t("tab.crew")}
          </button>
          <button
            type="button"
            className={`hud-btn ${sidePanel === "robots" ? "active" : ""}`}
            onClick={() => toggleSidePanel("robots")}
          >
            <IconRobot size={13} /> {t("tab.robots")}
          </button>
          <button
            type="button"
            className={`hud-btn ${showTechTree ? "active" : ""}`}
            onClick={() => setShowTechTree(!showTechTree)}
          >
            {t("ui.techTree")} ({snapshot ? snapshot.science.toFixed(0) : 0})
          </button>
          <button
            type="button"
            className={`hud-btn ${showMissionOps ? "active" : ""}`}
            onClick={() => setShowMissionOps(!showMissionOps)}
          >
            {t("ui.missionOps")} ({snapshot ? snapshot.unlockedAchievements.length : 0}/32)
          </button>
          <button
            type="button"
            className={`hud-btn ${showSavesModal ? "active" : ""}`}
            onClick={() => setShowSavesModal(!showSavesModal)}
          >
            <IconSave size={13} /> {t("hud.saves")}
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
            <IconPulse size={13} /> F9
          </button>
        </div>
      </header>

      {snapshot?.colonyFailed && (
        <div className="colony-failed-banner">{t("hud.colony_failed")}</div>
      )}

      <div className="workspace-row">
        <main className="viewport">
          <WorldViewport />

          {/* Planetary Orbital Telemetry + Controls Strip */}
          <div className="top-left-stack">
            <div className="planet-nav-bar">
              <span className="planet-coord">
                <IconGlobe size={13} />
                {cameraGeo ? (
                  <>
                    <span>{formatLatLon(cameraGeo.latDeg, cameraGeo.lonDeg)}</span>
                    <span className="coord-sep">·</span>
                    <span className="coord-face">{t(`face.${cameraGeo.face}`)}</span>
                    <span className="coord-sep">·</span>
                    <span className={cameraGeo.altitudeM >= 130 ? "coord-orbit" : ""}>
                      {cameraGeo.altitudeM >= 130
                        ? `${t("hud.orbit")} ${Math.round(cameraGeo.altitudeM)}m`
                        : `${t("hud.altitude")} ${Math.round(cameraGeo.altitudeM)}m`}
                    </span>
                  </>
                ) : (
                  <span>MARS ORBITAL LINK</span>
                )}
              </span>
              <button
                type="button"
                className="hud-btn nav-home-btn"
                title={t("hud.home_base")}
                onClick={() => jumpToLanding?.()}
              >
                <IconHome size={12} /> {t("hud.home_base")}
              </button>
            </div>
            <div className="controls-hint">{t("hud.controls_hint")}</div>
          </div>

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
                  {meshedChunks}/{TOTAL_PLANET_CHUNKS} · {(triangles / 1000).toFixed(1)}k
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

          {/* Comms Log (bottom-left, automatically sits above the bottom build dock) */}
          <section className={`chat-box ${showBuildDock ? "dock-open" : ""}`}>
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

          {/* Selected Building Floating Inspector */}
          {selectedBuilding && selectedDef && (
            <div className={`inspector-float ${showBuildDock ? "dock-open" : ""}`}>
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
                {selectedDef.crewSlots > 0 && (() => {
                  const assignedCrew =
                    snapshot?.colonists.filter(
                      (c) => c.alive && c.assignedBuildingId === selectedBuilding.id,
                    ).length ?? 0;
                  return (
                    <span
                      className={`pill ${assignedCrew >= selectedDef.crewSlots ? "ok" : "warn"}`}
                    >
                      {t("ui.crew")}: {assignedCrew}/{selectedDef.crewSlots}
                    </span>
                  );
                })()}
                {selectedBuilding.deconstructing ? (
                  <span className="pill warn">
                    {t("ui.deconstructing")}{" "}
                    {Math.round((selectedBuilding.constructionProgress ?? 0) * 100)}%
                  </span>
                ) : (
                  (selectedBuilding.constructionProgress ?? 1) < 1 && (
                    <span className="pill warn">
                      {t("ui.constructing")}{" "}
                      {Math.round((selectedBuilding.constructionProgress ?? 0) * 100)}%
                    </span>
                  )
                )}
                {Object.entries(selectedBuilding.outputBuffer).map(([rk, amt]) =>
                  (amt ?? 0) > 0.05 ? (
                    <span key={`out-${rk}`} className="cost-pill">
                      OUT <ResourceIcon id={rk as ResourceId} size={11} /> {(amt ?? 0).toFixed(1)}
                    </span>
                  ) : null,
                )}
                {Object.entries(selectedBuilding.inputBuffer).map(([rk, amt]) =>
                  (amt ?? 0) > 0.05 ? (
                    <span key={`in-${rk}`} className="cost-pill">
                      IN <ResourceIcon id={rk as ResourceId} size={11} /> {(amt ?? 0).toFixed(1)}
                    </span>
                  ) : null,
                )}
              </div>
              <div className="hud-group">
                {!selectedBuilding.deconstructing &&
                  (selectedBuilding.hp < selectedBuilding.maxHp || selectedBuilding.faulted) && (
                    <button
                      type="button"
                      className="hud-btn"
                      disabled={!canAffordRepair}
                      title={t("ui.repairCost")}
                      onClick={() =>
                        sendIntent?.({ type: "repair_building", entityId: selectedBuilding.id })
                      }
                    >
                      <span>{t("ui.repair")}</span>
                      {repairCostEntries.map(([rk, req]) => {
                        const short = (snapshot?.resources[rk] ?? 0) < req;
                        return (
                          <span key={rk} className={`btn-cost-pill ${short ? "short" : ""}`}>
                            <ResourceIcon id={rk} size={11} />
                            <span>{req}</span>
                          </span>
                        );
                      })}
                    </button>
                  )}
                {!selectedBuilding.deconstructing &&
                  selectedBuilding.defId !== "hope_shuttle" &&
                  selectedBuilding.level < 3 && (
                    <button
                      type="button"
                      className="hud-btn"
                      disabled={!canAffordUpgrade}
                      title={`${t("ui.upgradeCost")} · ${selectedBuilding.level === 1 ? t("ui.upgradeEffectL2") : t("ui.upgradeEffectL3")}`}
                      onClick={() => sendIntent?.({ type: "upgrade", entityId: selectedBuilding.id })}
                    >
                      <IconArrowUp size={13} />
                      <span>
                        {t("hud.upgrade")} L{selectedBuilding.level + 1} (
                        {selectedBuilding.level === 1 ? "+50%" : "+40%"})
                      </span>
                      {upgradeCostEntries.map(([rk, req]) => {
                        const short = (snapshot?.resources[rk] ?? 0) < req;
                        return (
                          <span key={rk} className={`btn-cost-pill ${short ? "short" : ""}`}>
                            <ResourceIcon id={rk} size={11} />
                            <span>{req}</span>
                          </span>
                        );
                      })}
                    </button>
                  )}
                {selectedBuilding.defId !== "hope_shuttle" && !selectedBuilding.deconstructing && (
                  <button
                    type="button"
                    className="hud-btn danger"
                    onClick={() => {
                      sendIntent?.({ type: "demolish", entityId: selectedBuilding.id });
                    }}
                  >
                    <IconTrash size={13} /> {t("hud.demolish")}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Centered Bottom Build Dock with 3D Isometric Model Previews */}
          <section className={`build-dock ${showBuildDock ? "open" : "collapsed"}`}>
            <div className="build-dock-bar">
              <div className="hud-group">
                <span className="dock-title">
                  <IconHammer size={13} /> {t("hud.build_dock")}
                </span>
                <div className="tier-tabs">
                  <button
                    type="button"
                    className={`tier-btn ${tierFilter === 0 ? "active" : ""}`}
                    onClick={() => setTierFilter(0)}
                  >
                    {t("hud.tier_all")}
                  </button>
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
                {buildModeDefId && (
                  <button
                    type="button"
                    className="hud-btn active"
                    onClick={() => setBuildModeDefId(null)}
                  >
                    {t("hud.placing")}: {t(`building.${buildModeDefId}`)} <IconClose size={12} />
                  </button>
                )}
              </div>

              <button
                type="button"
                className="hud-btn"
                onClick={toggleBuildDock}
                title="Toggle Build Deck [B]"
              >
                {showBuildDock ? <IconChevronDown size={13} /> : <IconChevronUp size={13} />} B
              </button>
            </div>

            {showBuildDock && (
              <div className="build-dock-strip" ref={dockScrollRef} onWheel={onDockWheel}>
                {buildableList.map((b) => {
                  const active = buildModeDefId === b.id;
                  const techLocked = Boolean(b.requiredTech && !unlockedTechSet.has(b.requiredTech));
                  const thumb = thumbnails.get(b.id);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      disabled={techLocked}
                      title={techLocked && b.requiredTech ? `${t("ui.prereqs")}: ${t(`tech.${b.requiredTech}`)}` : undefined}
                      className={`dock-card ${active ? "active" : ""} ${techLocked ? "locked" : ""}`}
                      onClick={() => !techLocked && setBuildModeDefId(active ? null : b.id)}
                    >
                      <div className="dock-preview">
                        {thumb ? (
                          <img src={thumb} alt={t(`building.${b.id}`)} draggable={false} />
                        ) : (
                          <span className="dock-preview-placeholder">3D</span>
                        )}
                        <span className="dock-badge-tl">
                          {b.footprint[0]}x{b.footprint[1]}
                        </span>
                        <span
                          className={`dock-badge-tr ${
                            b.powerKw > 0 ? "pos" : b.powerKw < 0 ? "neg" : ""
                          }`}
                        >
                          {b.powerKw >= 0 ? `+${b.powerKw}` : b.powerKw}kW
                        </span>
                      </div>
                      <div className="dock-card-name" title={t(`bdesc.${b.id}`)}>
                        {t(`building.${b.id}`)}
                      </div>
                      <div className="dock-card-desc" title={t(`bdesc.${b.id}`)}>
                        {t(`bdesc.${b.id}`)}
                      </div>
                      <div className="dock-card-io">
                        {Object.entries(b.inputsPerSol).map(([rk, amt]) => (
                          <span key={`in-${rk}`} className="io-pill in" title={t(`res.${rk}`)}>
                            -<ResourceIcon id={rk as ResourceId} size={10} />
                            <span>{amt}</span>
                          </span>
                        ))}
                        {Object.keys(b.inputsPerSol).length > 0 &&
                          Object.keys(b.outputsPerSol).length > 0 && (
                            <span className="io-arrow">-&gt;</span>
                          )}
                        {Object.entries(b.outputsPerSol).map(([rk, amt]) => (
                          <span key={`out-${rk}`} className="io-pill out" title={t(`res.${rk}`)}>
                            +<ResourceIcon id={rk as ResourceId} size={10} />
                            <span>{amt}</span>
                          </span>
                        ))}
                        {(b.housingCapacity ?? 0) > 0 && (
                          <span className="io-pill util">
                            +{b.housingCapacity} {t("ui.housing")}
                          </span>
                        )}
                        {(b.batteryKwh ?? 0) > 0 && (
                          <span className="io-pill util">+{b.batteryKwh} kWh</span>
                        )}
                        {(b.sciencePerSol ?? 0) > 0 && (
                          <span className="io-pill util">+{b.sciencePerSol} SCI</span>
                        )}
                        {b.crewSlots > 0 && (
                          <span className="io-pill util">
                            {b.crewSlots} {t("ui.crew")}
                          </span>
                        )}
                      </div>
                      <div className="dock-card-costs">
                        {Object.entries(b.cost).map(([rk, amt]) => {
                          const have = snapshot?.resources[rk as ResourceId] ?? 0;
                          const short = have < amt;
                          return (
                            <span
                              key={rk}
                              className={`cost-pill ${short ? "short" : ""}`}
                              title={t(`res.${rk}`)}
                            >
                              <ResourceIcon id={rk as ResourceId} size={11} />
                              <span>{amt}</span>
                            </span>
                          );
                        })}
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
            )}
          </section>
        </main>

        {/* Collapsible Right Operations Drawer (Crew / Robots) */}
        {sidePanel !== null && (
          <aside className="right-drawer">
            <div className="drawer-tabs">
              <button
                type="button"
                className={`drawer-tab ${sidePanel === "crew" ? "active" : ""}`}
                onClick={() => setSidePanel("crew")}
              >
                <IconUsers size={13} /> {t("tab.crew")}
              </button>
              <button
                type="button"
                className={`drawer-tab ${sidePanel === "robots" ? "active" : ""}`}
                onClick={() => setSidePanel("robots")}
              >
                <IconRobot size={13} /> {t("tab.robots")}
              </button>
              <button
                type="button"
                className="drawer-close-btn"
                onClick={() => setSidePanel(null)}
                title={t("saves.close")}
              >
                <IconClose size={14} />
              </button>
            </div>

            {sidePanel === "crew" && snapshot && (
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

            {sidePanel === "robots" && snapshot && (
              <div className="build-list">
                <div className="section-label">{t("robots.priorities")}</div>
                <div className="priority-grid">
                  {PRIORITY_RESOURCES.map((resId) => {
                    const val = snapshot.logisticsPriorities[resId] ?? 2;
                    return (
                      <div key={resId} className="priority-row">
                        <span className="priority-res-label">
                          <ResourceIcon id={resId} size={13} />
                          <span>{t(`res.${resId}`)}</span>
                        </span>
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
                        <span key={rk} className="cost-pill" title={t(`res.${rk}`)}>
                          <ResourceIcon id={rk as ResourceId} size={11} />
                          <span>{amt}</span>
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="hud-btn"
                      disabled={!unlockedRobotSet.has(r.id)}
                      onClick={() => sendIntent?.({ type: "craft_robot", robotType: r.id })}
                    >
                      {unlockedRobotSet.has(r.id) ? t("robots.craft") : t("ui.locked")}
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
                      <div className="build-size cargo-line">
                        <ResourceIcon id={r.cargoResource} size={11} />
                        <span>
                          {t(`res.${r.cargoResource}`)}: {r.cargoAmount.toFixed(1)}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>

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
      <TechTreeModal />
      <MissionOpsModal />
    </div>
  );
}
