import React, { useMemo, useRef, useState } from "react";
import type { TechBranch, TechNode } from "@marscolony/shared";
import { TECH_BY_ID, TECH_NODES } from "../gameData.js";
import { translate, type LocaleCode } from "../i18n.js";
import { useColonyStore } from "../store.js";

const BRANCH_COLORS: Record<TechBranch, string> = {
  ENERGY: "#f59e0b",
  LIFE: "#34d399",
  CONSTRUCTION: "#e06c3a",
  ROBOTICS: "#38bdf8",
  CHEMISTRY: "#a78bfa",
  COLONIZATION: "#f472b6",
};

const BRANCH_ORDER: TechBranch[] = [
  "ENERGY",
  "LIFE",
  "CONSTRUCTION",
  "ROBOTICS",
  "CHEMISTRY",
  "COLONIZATION",
];

type NodeStatus = "unlocked" | "available" | "mutex_locked" | "locked";

function getNodeStatus(
  node: TechNode,
  unlocked: Set<string>,
  science: number,
): { status: NodeStatus; affordable: boolean } {
  if (unlocked.has(node.id)) {
    return { status: "unlocked", affordable: true };
  }
  if (node.keystoneGroup) {
    for (const other of TECH_NODES) {
      if (other.id !== node.id && other.keystoneGroup === node.keystoneGroup && unlocked.has(other.id)) {
        return { status: "mutex_locked", affordable: false };
      }
    }
  }
  const prereqsMet = node.prereqs.every((p) => unlocked.has(p));
  if (!prereqsMet) {
    return { status: "locked", affordable: false };
  }
  return { status: "available", affordable: science >= node.cost };
}

function formatEffect(node: TechNode, t: (key: string) => string): string {
  if (node.effect.unlockBuilding) {
    return `+ ${t(`building.${node.effect.unlockBuilding}`)}`;
  }
  if (node.effect.unlockRobot) {
    return `+ ${t(`robot.${node.effect.unlockRobot}`)}`;
  }
  if (node.effect.stat && node.effect.delta !== undefined) {
    const pct = Math.round(node.effect.delta * 100);
    const sign = pct > 0 ? "+" : "";
    const label = t(`stat.${node.effect.stat}`);
    return `${sign}${pct}% ${label === `stat.${node.effect.stat}` ? node.effect.stat.replace(/_/g, " ") : label}`;
  }
  return "";
}

export const TechTreeModal: React.FC = () => {
  const show = useColonyStore((s) => s.showTechTree);
  const setShow = useColonyStore((s) => s.setShowTechTree);
  const snapshot = useColonyStore((s) => s.snapshot);
  const sendIntent = useColonyStore((s) => s.sendIntent);
  const locale = useColonyStore((s) => s.locale);

  const t = (key: string) => translate(locale as LocaleCode, key);

  const [pan, setPan] = useState({ x: 40, y: 20 });
  const [zoom, setZoom] = useState(0.88);
  const [selectedId, setSelectedId] = useState<string>("e_solar_eff");
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; px: number; py: number; moved: boolean }>({
    active: false,
    sx: 0,
    sy: 0,
    px: 0,
    py: 0,
    moved: false,
  });

  const unlockedSet = useMemo(
    () => new Set(snapshot?.unlockedTech ?? []),
    [snapshot?.unlockedTech],
  );

  const keystonePairs = useMemo(() => {
    const map = new Map<string, TechNode[]>();
    for (const n of TECH_NODES) {
      if (n.keystoneGroup) {
        const list = map.get(n.keystoneGroup) ?? [];
        list.push(n);
        map.set(n.keystoneGroup, list);
      }
    }
    return [...map.values()].filter((g) => g.length === 2);
  }, []);

  if (!show || !snapshot) return null;

  const selectedNode = TECH_BY_ID.get(selectedId) ?? TECH_NODES[0]!;
  const selectedInfo = getNodeStatus(selectedNode, unlockedSet, snapshot.science);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    setZoom((z) => Number(Math.max(0.45, Math.min(1.6, z * factor)).toFixed(3)));
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    dragRef.current = {
      active: true,
      sx: e.clientX,
      sy: e.clientY,
      px: pan.x,
      py: pan.y,
      moved: false,
    };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.sx;
    const dy = e.clientY - dragRef.current.sy;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      dragRef.current.moved = true;
    }
    setPan({ x: dragRef.current.px + dx, y: dragRef.current.py + dy });
  };

  const handleMouseUp = () => {
    dragRef.current.active = false;
  };

  const jumpToBranch = (branch: TechBranch) => {
    const idx = BRANCH_ORDER.indexOf(branch);
    setZoom(0.95);
    setPan({ x: 50, y: 40 - idx * 170 });
  };

  const resetView = () => {
    setPan({ x: 40, y: 20 });
    setZoom(0.88);
  };

  return (
    <div className="modal-backdrop" onClick={() => setShow(false)}>
      <div className="modal-panel tech-modal" onClick={(e) => e.stopPropagation()}>
        <div className="tech-header">
          <div className="tech-title-row">
            <span className="tech-title">{t("ui.techTree")}</span>
            <span className="tech-science-badge">
              {t("ui.science")}: <strong>{snapshot.science.toFixed(1)}</strong>{" "}
              <span className="tech-science-rate">(+{snapshot.sciencePerSol.toFixed(1)}/sol)</span>
            </span>
            <span className="tech-count-badge">
              {unlockedSet.size} / {TECH_NODES.length}
            </span>
          </div>
          <div className="tech-branch-pills">
            {BRANCH_ORDER.map((br) => (
              <button
                key={br}
                type="button"
                className="tech-branch-pill"
                style={{ borderColor: BRANCH_COLORS[br], color: BRANCH_COLORS[br] }}
                onClick={() => jumpToBranch(br)}
              >
                {t(`branch.${br}`)}
              </button>
            ))}
            <button type="button" className="tech-branch-pill" onClick={resetView}>
              {t("ui.zoomReset")}
            </button>
            <button type="button" className="btn-close" onClick={() => setShow(false)}>
              X
            </button>
          </div>
        </div>

        <div
          className="tech-canvas-wrap"
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
        >
          <div
            className="tech-canvas-stage"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            }}
          >
            <svg className="tech-edges-svg" width={1100} height={1160}>
              {TECH_NODES.map((node) =>
                node.prereqs.map((pid) => {
                  const parent = TECH_BY_ID.get(pid);
                  if (!parent) return null;
                  const bothUnlocked = unlockedSet.has(node.id) && unlockedSet.has(pid);
                  const parentUnlocked = unlockedSet.has(pid);
                  const stroke = bothUnlocked
                    ? BRANCH_COLORS[node.branch]
                    : parentUnlocked
                      ? "#64748b"
                      : "#1e293b";
                  return (
                    <line
                      key={`${pid}-${node.id}`}
                      x1={parent.x + 68}
                      y1={parent.y + 26}
                      x2={node.x + 68}
                      y2={node.y + 26}
                      stroke={stroke}
                      strokeWidth={bothUnlocked ? 2.4 : 1.5}
                      strokeDasharray={parentUnlocked ? undefined : "4 3"}
                    />
                  );
                }),
              )}
              {keystonePairs.map(([a, b]) => (
                <line
                  key={`mutex-${a!.id}-${b!.id}`}
                  x1={a!.x + 68}
                  y1={a!.y + 24}
                  x2={b!.x + 68}
                  y2={b!.y + 24}
                  stroke="#ef4444"
                  strokeWidth={1.2}
                  strokeDasharray="3 4"
                  opacity={0.55}
                />
              ))}
            </svg>

            {TECH_NODES.map((node) => {
              const { status, affordable } = getNodeStatus(node, unlockedSet, snapshot.science);
              const color = BRANCH_COLORS[node.branch];
              const isSelected = selectedId === node.id;
              return (
                <button
                  key={node.id}
                  type="button"
                  className={`tech-node status-${status}${affordable && status === "available" ? " affordable" : ""}${node.keystoneGroup ? " keystone" : ""}${isSelected ? " selected" : ""}`}
                  style={{
                    left: `${node.x}px`,
                    top: `${node.y}px`,
                    borderColor: status === "unlocked" ? color : undefined,
                  }}
                  onClick={() => {
                    if (!dragRef.current.moved) {
                      setSelectedId(node.id);
                    }
                  }}
                >
                  <span className="tech-node-bar" style={{ backgroundColor: color }} />
                  <span className="tech-node-name">{t(`tech.${node.id}`)}</span>
                  <span className="tech-node-cost">
                    {status === "unlocked" ? "OK" : `${node.cost} SCI`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="tech-inspector">
          <div className="tech-inspector-info">
            <div className="tech-inspector-title">
              <span
                className="tech-inspector-dot"
                style={{ backgroundColor: BRANCH_COLORS[selectedNode.branch] }}
              />
              <span>{t(`tech.${selectedNode.id}`)}</span>
              <span className="tech-inspector-branch">{t(`branch.${selectedNode.branch}`)}</span>
              {selectedNode.keystoneGroup && (
                <span className="tech-keystone-tag">{t("ui.keystone")}</span>
              )}
            </div>
            <div className="tech-inspector-meta">
              <span>{formatEffect(selectedNode, t)}</span>
              {selectedNode.prereqs.length > 0 && (
                <span className="tech-inspector-prereqs">
                  {t("ui.prereqs")}:{" "}
                  {selectedNode.prereqs.map((p) => t(`tech.${p}`)).join(", ")}
                </span>
              )}
            </div>
          </div>

          <div className="tech-inspector-actions">
            {selectedInfo.status === "unlocked" && (
              <span className="tech-status-pill unlocked">{t("ui.unlocked")}</span>
            )}
            {selectedInfo.status === "mutex_locked" && (
              <span className="tech-status-pill mutex">{t("ui.mutexLocked")}</span>
            )}
            {selectedInfo.status === "locked" && (
              <span className="tech-status-pill locked">{t("ui.locked")}</span>
            )}
            {selectedInfo.status === "available" && (
              <button
                type="button"
                className="btn-primary"
                disabled={!selectedInfo.affordable}
                onClick={() => sendIntent?.({ type: "unlock_tech", techId: selectedNode.id })}
              >
                {t("ui.research")} ({selectedNode.cost})
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
