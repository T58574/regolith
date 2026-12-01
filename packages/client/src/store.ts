import { create } from "zustand";
import type {
  ClientIntent,
  PlanetFace,
  PlayerColor,
  PlayerHudInfo,
  SaveSlotMeta,
  SimSnapshotSummary,
} from "@marscolony/shared";
import type { LocaleCode } from "./i18n.js";

export type SidePanelTab = "crew" | "robots" | null;

export interface ChatEntry {
  id: number;
  playerId: string;
  name: string;
  color: PlayerColor;
  text: string;
  tick: number;
}

export interface WorldPing {
  id: number;
  color: PlayerColor;
  face: PlanetFace;
  x: number;
  y: number;
  createdAt: number;
}

export interface ToastEntry {
  id: number;
  severity: "info" | "warn";
  text: string;
}

export type ClientIntentPayload = ClientIntent extends infer T
  ? T extends ClientIntent
    ? Omit<T, "seq">
    : never
  : never;

export interface HoverPlanetCell {
  face: PlanetFace;
  x: number;
  y: number;
}

export interface CameraGeoInfo {
  latDeg: number;
  lonDeg: number;
  face: PlanetFace;
  altitudeM: number;
}

interface ColonyStore {
  connected: boolean;
  playerId: string | null;
  isHost: boolean;
  lanUrls: string[];
  players: PlayerHudInfo[];
  saves: SaveSlotMeta[];
  snapshot: SimSnapshotSummary | null;
  serverTickMs: number;
  clientFps: number;
  meshedChunks: number;
  triangles: number;
  showTelemetry: boolean;
  showGridOverlay: boolean;
  showBuildDock: boolean;
  sidePanel: SidePanelTab;
  showSavesModal: boolean;
  showTechTree: boolean;
  showMissionOps: boolean;
  locale: LocaleCode;
  buildModeDefId: string | null;
  selectedBuildingId: number | null;
  hoverCell: HoverPlanetCell | null;
  cameraGeo: CameraGeoInfo | null;
  chatMessages: ChatEntry[];
  worldPings: WorldPing[];
  toasts: ToastEntry[];
  sendIntent: ((intent: ClientIntentPayload) => void) | null;
  captureThumbnail: (() => string | null) | null;
  jumpToLanding: (() => void) | null;

  setConnected: (connected: boolean) => void;
  setWelcome: (payload: {
    playerId: string;
    isHost: boolean;
    lanUrls: string[];
    snapshot: SimSnapshotSummary;
    saves: SaveSlotMeta[];
  }) => void;
  setSnapshot: (snapshot: SimSnapshotSummary, players: PlayerHudInfo[], serverTickMs: number) => void;
  setSaves: (saves: SaveSlotMeta[]) => void;
  setClientFps: (fps: number) => void;
  setRenderStats: (meshedChunks: number, triangles: number) => void;
  toggleTelemetry: () => void;
  toggleGridOverlay: () => void;
  toggleBuildDock: () => void;
  toggleSidePanel: (tab: "crew" | "robots") => void;
  setSidePanel: (tab: SidePanelTab) => void;
  setShowSavesModal: (open: boolean) => void;
  setShowTechTree: (open: boolean) => void;
  setShowMissionOps: (open: boolean) => void;
  setLocale: (locale: LocaleCode) => void;
  setBuildModeDefId: (defId: string | null) => void;
  setSelectedBuildingId: (id: number | null) => void;
  setHoverCell: (cell: HoverPlanetCell | null) => void;
  setCameraGeo: (geo: CameraGeoInfo | null) => void;
  pushChat: (entry: Omit<ChatEntry, "id">) => void;
  pushPing: (ping: Omit<WorldPing, "id" | "createdAt">) => void;
  pushToast: (severity: "info" | "warn", text: string) => void;
  setSendIntent: (fn: ((intent: ClientIntentPayload) => void) | null) => void;
  setCaptureThumbnail: (fn: (() => string | null) | null) => void;
  setJumpToLanding: (fn: (() => void) | null) => void;
}

const initialLocale: LocaleCode =
  typeof window !== "undefined" && window.localStorage.getItem("mc_locale") === "en" ? "en" : "ru";

let nextToastId = 1;
let nextChatId = 1;
let nextPingId = 1;

export const useColonyStore = create<ColonyStore>((set) => ({
  connected: false,
  playerId: null,
  isHost: false,
  lanUrls: [],
  players: [],
  saves: [],
  snapshot: null,
  serverTickMs: 0,
  clientFps: 0,
  meshedChunks: 0,
  triangles: 0,
  showTelemetry: true,
  showGridOverlay: true,
  showBuildDock: true,
  sidePanel: null,
  showSavesModal: false,
  showTechTree: false,
  showMissionOps: false,
  locale: initialLocale,
  buildModeDefId: null,
  selectedBuildingId: null,
  hoverCell: null,
  cameraGeo: null,
  chatMessages: [],
  worldPings: [],
  toasts: [],
  sendIntent: null,
  captureThumbnail: null,
  jumpToLanding: null,

  setConnected: (connected) => set({ connected }),
  setWelcome: ({ playerId, isHost, lanUrls, snapshot, saves }) =>
    set({ connected: true, playerId, isHost, lanUrls, snapshot, saves }),
  setSnapshot: (snapshot, players, serverTickMs) => set({ snapshot, players, serverTickMs }),
  setSaves: (saves) => set({ saves }),
  setClientFps: (clientFps) => set({ clientFps }),
  setRenderStats: (meshedChunks, triangles) => set({ meshedChunks, triangles }),
  toggleTelemetry: () => set((s) => ({ showTelemetry: !s.showTelemetry })),
  toggleGridOverlay: () => set((s) => ({ showGridOverlay: !s.showGridOverlay })),
  toggleBuildDock: () => set((s) => ({ showBuildDock: !s.showBuildDock })),
  toggleSidePanel: (tab) =>
    set((s) => ({ sidePanel: s.sidePanel === tab ? null : tab })),
  setSidePanel: (sidePanel) => set({ sidePanel }),
  setShowSavesModal: (showSavesModal) => set({ showSavesModal }),
  setShowTechTree: (showTechTree) => set({ showTechTree }),
  setShowMissionOps: (showMissionOps) => set({ showMissionOps }),
  setLocale: (locale) => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem("mc_locale", locale);
    }
    set({ locale });
  },
  setBuildModeDefId: (buildModeDefId) =>
    set({ buildModeDefId, selectedBuildingId: buildModeDefId ? null : undefined }),
  setSelectedBuildingId: (selectedBuildingId) =>
    set({ selectedBuildingId, buildModeDefId: selectedBuildingId ? null : undefined }),
  setHoverCell: (hoverCell) => set({ hoverCell }),
  setCameraGeo: (cameraGeo) => set({ cameraGeo }),
  pushChat: (entry) =>
    set((s) => ({
      chatMessages: [...s.chatMessages.slice(-24), { ...entry, id: nextChatId++ }],
    })),
  pushPing: (ping) =>
    set((s) => ({
      worldPings: [
        ...s.worldPings.filter((p) => performance.now() - p.createdAt < 4000),
        { ...ping, id: nextPingId++, createdAt: performance.now() },
      ],
    })),
  pushToast: (severity, text) => {
    const id = nextToastId++;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { id, severity, text }] }));
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, 3600);
    }
  },
  setSendIntent: (sendIntent) => set({ sendIntent }),
  setCaptureThumbnail: (captureThumbnail) => set({ captureThumbnail }),
  setJumpToLanding: (jumpToLanding) => set({ jumpToLanding }),
}));
