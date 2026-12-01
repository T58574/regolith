import React, { useState } from "react";
import type { ShuttleRewardBundle } from "@marscolony/shared";
import { ACHIEVEMENTS, ARTIFACTS } from "../gameData.js";
import { translate, type LocaleCode } from "../i18n.js";
import { useColonyStore } from "../store.js";

const BadgeSvg: React.FC<{ badge: "laurel" | "trophy"; size?: number }> = ({
  badge,
  size = 16,
}) =>
  badge === "trophy" ? (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M8 21h8M12 17v4M7 4h10v6a5 5 0 0 1-10 0V4z" />
      <path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3" />
    </svg>
  ) : (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M6 19c-2-3-2-9 2-13M18 19c2-3 2-9-2-13" />
      <path d="M7 15c-1.5-2-1.5-5 1-7M17 15c1.5-2 1.5-5-1-7" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );

export const MissionOpsModal: React.FC = () => {
  const show = useColonyStore((s) => s.showMissionOps);
  const setShow = useColonyStore((s) => s.setShowMissionOps);
  const snapshot = useColonyStore((s) => s.snapshot);
  const sendIntent = useColonyStore((s) => s.sendIntent);
  const locale = useColonyStore((s) => s.locale);

  const t = (key: string) => translate(locale as LocaleCode, key);

  const [tab, setTab] = useState<"shuttle" | "archive" | "achievements">("shuttle");
  const [rewardBundle, setRewardBundle] = useState<ShuttleRewardBundle>("supplies");
  const [exportRare, setExportRare] = useState(10);
  const [exportElec, setExportElec] = useState(10);
  const [returnIds, setReturnIds] = useState<number[]>([]);
  const [confirmScrap, setConfirmScrap] = useState(false);

  if (!show || !snapshot) return null;

  const discoveredSet = new Set(snapshot.discoveredArtifacts);
  const unlockedAchSet = new Set(snapshot.unlockedAchievements);
  const aliveColonists = snapshot.colonists.filter((c) => c.alive);
  const hasHope = snapshot.buildings.some((b) => b.defId === "hope_shuttle");
  const hasDome = snapshot.buildings.some(
    (b) => b.defId === "habitat_dome" || b.defId === "pressurized_dome",
  );
  const hasLab = snapshot.buildings.some((b) => b.defId === "science_lab");

  const toggleReturnId = (id: number) => {
    setReturnIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 6 || prev.length >= aliveColonists.length - 1) return prev;
      return [...prev, id];
    });
  };

  return (
    <div className="modal-backdrop" onClick={() => setShow(false)}>
      <div className="modal-panel ops-modal" onClick={(e) => e.stopPropagation()}>
        <div className="tech-header">
          <div className="tech-title-row">
            <span className="tech-title">{t("ui.missionOps")}</span>
            <button
              type="button"
              className={`tech-branch-pill ${tab === "shuttle" ? "active-tab" : ""}`}
              onClick={() => setTab("shuttle")}
            >
              {t("ui.shuttle")}
            </button>
            <button
              type="button"
              className={`tech-branch-pill ${tab === "archive" ? "active-tab" : ""}`}
              onClick={() => setTab("archive")}
            >
              {t("ui.archive")} ({discoveredSet.size}/{ARTIFACTS.length})
            </button>
            <button
              type="button"
              className={`tech-branch-pill ${tab === "achievements" ? "active-tab" : ""}`}
              onClick={() => setTab("achievements")}
            >
              {t("ui.achievements")} ({unlockedAchSet.size}/{ACHIEVEMENTS.length})
            </button>
          </div>
          <button type="button" className="btn-close" onClick={() => setShow(false)}>
            X
          </button>
        </div>

        <div className="ops-body">
          {tab === "shuttle" && (
            <div className="ops-grid">
              <div className="ops-card">
                <div className="ops-card-title">{t("ui.shuttle")}</div>
                <div className="ops-row">
                  <span className={`pill ${snapshot.shuttle.alignmentOpen ? "ok" : ""}`}>
                    {snapshot.shuttle.alignmentOpen
                      ? `${t("ui.alignmentOpen")} (${snapshot.shuttle.windowRemainingSols.toFixed(1)}s)`
                      : `${t("ui.alignmentClosed")}: ${snapshot.shuttle.nextWindowInSols.toFixed(1)}s`}
                  </span>
                  <span className="muted">
                    Trips: {snapshot.shuttle.roundTripsCompleted} · Returned: {snapshot.shuttle.returnedCrewCount}
                  </span>
                </div>

                {!snapshot.shuttle.built ? (
                  <div className="ops-section">
                    <div className="muted">80 Iron, 60 Alu, 35 Elec, 20 Rare Metals</div>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => sendIntent?.({ type: "build_shuttle" })}
                    >
                      {t("ui.buildShuttle")}
                    </button>
                  </div>
                ) : snapshot.shuttle.phase !== "idle" ? (
                  <div className="ops-section">
                    <span className="pill warn">
                      {snapshot.shuttle.phase.toUpperCase()} ({snapshot.shuttle.remainingSols.toFixed(1)} sols)
                    </span>
                  </div>
                ) : (
                  <div className="ops-section">
                    <label className="ops-label">
                      {t("ui.rewardBundle")}
                      <select
                        value={rewardBundle}
                        onChange={(e) => setRewardBundle(e.target.value as ShuttleRewardBundle)}
                      >
                        <option value="supplies">{t("ui.rewardSupplies")}</option>
                        <option value="colonists">{t("ui.rewardColonists")}</option>
                        <option value="science_data">{t("ui.rewardScience")}</option>
                      </select>
                    </label>
                    <div className="ops-row">
                      <label className="ops-label">
                        {t("res.rare_metals")}
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={exportRare}
                          onChange={(e) => setExportRare(Math.max(0, Number(e.target.value) || 0))}
                        />
                      </label>
                      <label className="ops-label">
                        {t("res.electronics")}
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={exportElec}
                          onChange={(e) => setExportElec(Math.max(0, Number(e.target.value) || 0))}
                        />
                      </label>
                    </div>
                    <div className="ops-label">{t("ui.returnCrew")}</div>
                    <div className="ops-crew-list">
                      {aliveColonists.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className={`hud-btn ${returnIds.includes(c.id) ? "active" : ""}`}
                          onClick={() => toggleReturnId(c.id)}
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={!snapshot.shuttle.alignmentOpen}
                      onClick={() =>
                        sendIntent?.({
                          type: "launch_shuttle",
                          exportManifest: { rare_metals: exportRare, electronics: exportElec },
                          rewardBundle,
                          returnColonistIds: returnIds,
                        })
                      }
                    >
                      {t("ui.launchShuttle")} (120 Fuel)
                    </button>
                  </div>
                )}
              </div>

              <div className="ops-card">
                <div className="ops-card-title">{t("building.hope_shuttle")}</div>
                {snapshot.hopeScrapped || !hasHope ? (
                  <div className="muted">{t("ach.hope_farewell")}</div>
                ) : !confirmScrap ? (
                  <button
                    type="button"
                    className="hud-btn danger"
                    disabled={!hasDome || !hasLab}
                    onClick={() => setConfirmScrap(true)}
                  >
                    {t("ui.scrapHope")}
                  </button>
                ) : (
                  <div className="ops-section">
                    <div className="muted">{t("ui.scrapHopeConfirm")}</div>
                    <div className="ops-row">
                      <button
                        type="button"
                        className="hud-btn danger"
                        onClick={() => {
                          sendIntent?.({ type: "scrap_hope" });
                          setConfirmScrap(false);
                        }}
                      >
                        {t("ui.scrapHope")}
                      </button>
                      <button
                        type="button"
                        className="hud-btn"
                        onClick={() => setConfirmScrap(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "archive" && (
            <div>
              <div className="ops-toolbar">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => sendIntent?.({ type: "scan_artifacts" })}
                >
                  {t("ui.scanArtifacts")}
                </button>
              </div>
              <div className="ops-cards-grid">
                {ARTIFACTS.map((art) => {
                  const found = discoveredSet.has(art.id);
                  return (
                    <div key={art.id} className={`ops-card ${found ? "found" : "dim"}`}>
                      <div className="ops-card-title">{t(`artifact.${art.id}`)}</div>
                      <div className="muted">
                        {found ? t("ui.discovered") : t("ui.undiscovered")} · +{art.scienceReward} SCI
                      </div>
                      {art.passiveBonus && (
                        <div className="ops-bonus">
                          +{Math.round(art.passiveBonus.delta * 100)}% {art.passiveBonus.stat.replace(/_/g, " ")}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === "achievements" && (
            <div className="ops-cards-grid">
              {ACHIEVEMENTS.map((ach) => {
                const unlocked = unlockedAchSet.has(ach.id);
                return (
                  <div
                    key={ach.id}
                    className={`ops-card ach-card ${unlocked ? "ach-unlocked" : "dim"}`}
                  >
                    <div className="ach-row">
                      <span className="ach-icon">
                        <BadgeSvg badge={ach.badge} size={18} />
                      </span>
                      <span className="ops-card-title">{t(`ach.${ach.id}`)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
