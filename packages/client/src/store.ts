import { create } from "zustand";
import type { PlayerColor, SimSnapshotSummary, SpeedMultiplier } from "@marscolony/shared";
import type { LocaleCode } from "./i18n.js";

export interface HudPlayer {
  id: string;
  name: string;
  color: PlayerColor;
  isHost: boolean;
}

interface ColonyStore {
  connected: boolean;
  playerId: string | null;
  isHost: boolean;
  lanUrls: string[];
  players: HudPlayer[];
  snapshot: SimSnapshotSummary | null;
  serverTickMs: number;
  clientFps: number;
  showTelemetry: boolean;
  locale: LocaleCode;
  setConnected: (connected: boolean) => void;
  setWelcome: (payload: {
    playerId: string;
    isHost: boolean;
    lanUrls: string[];
    snapshot: SimSnapshotSummary;
  }) => void;
  setSnapshot: (snapshot: SimSnapshotSummary, players: HudPlayer[], serverTickMs: number) => void;
  setClientFps: (fps: number) => void;
  toggleTelemetry: () => void;
  setLocale: (locale: LocaleCode) => void;
  sendSpeed: ((multiplier: SpeedMultiplier) => void) | null;
  setSendSpeed: (fn: ((multiplier: SpeedMultiplier) => void) | null) => void;
}

const initialLocale: LocaleCode =
  typeof window !== "undefined" && window.localStorage.getItem("mc_locale") === "en" ? "en" : "ru";

export const useColonyStore = create<ColonyStore>((set) => ({
  connected: false,
  playerId: null,
  isHost: false,
  lanUrls: [],
  players: [],
  snapshot: null,
  serverTickMs: 0,
  clientFps: 0,
  showTelemetry: true,
  locale: initialLocale,
  setConnected: (connected) => set({ connected }),
  setWelcome: ({ playerId, isHost, lanUrls, snapshot }) =>
    set({ connected: true, playerId, isHost, lanUrls, snapshot }),
  setSnapshot: (snapshot, players, serverTickMs) => set({ snapshot, players, serverTickMs }),
  setClientFps: (clientFps) => set({ clientFps }),
  toggleTelemetry: () => set((s) => ({ showTelemetry: !s.showTelemetry })),
  setLocale: (locale) => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem("mc_locale", locale);
    }
    set({ locale });
  },
  sendSpeed: null,
  setSendSpeed: (sendSpeed) => set({ sendSpeed }),
}));
