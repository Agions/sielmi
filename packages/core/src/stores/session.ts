/**
 * sielmi · 会话恢复状态 (lastPath / lastProjectPath)
 *
 * 记住上次访问的路由与打开的工程路径，在桌面端重新启动时恢复。
 */

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export const RESTORABLE_PATHS = [
  "/prod",
  "/assets",
  "/settings",
  "/help",
] as const;

export type RestorablePath = (typeof RESTORABLE_PATHS)[number];

export function isRestorablePath(path: string): path is RestorablePath {
  return (RESTORABLE_PATHS as readonly string[]).includes(path);
}

const STORAGE_KEY = "sielmi.session";

const safeStorage = {
  getItem: (name: string) => {
    try {
      if (
        typeof localStorage !== "undefined" &&
        typeof localStorage.getItem === "function"
      ) {
        return localStorage.getItem(name);
      }
      return null;
    } catch {
      return null;
    }
  },
  setItem: (name: string, value: string) => {
    try {
      if (
        typeof localStorage !== "undefined" &&
        typeof localStorage.setItem === "function"
      ) {
        localStorage.setItem(name, value);
      }
    } catch {
      // ignore storage quota / privacy errors
    }
  },
  removeItem: (name: string) => {
    try {
      if (
        typeof localStorage !== "undefined" &&
        typeof localStorage.removeItem === "function"
      ) {
        localStorage.removeItem(name);
      }
    } catch {
      // ignore
    }
  },
};

interface SessionState {
  lastPath: string | null;
  lastProjectPath: string | null;
  setLastPath: (path: string | null) => void;
  setLastProjectPath: (path: string | null) => void;
  clearSession: () => void;
}

export const useSessionStore = create<SessionState>()(
  persist(
    (set) => ({
      lastPath: null,
      lastProjectPath: null,
      setLastPath: (lastPath) => set({ lastPath }),
      setLastProjectPath: (lastProjectPath) => set({ lastProjectPath }),
      clearSession: () => set({ lastPath: null, lastProjectPath: null }),
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({
        lastPath: state.lastPath,
        lastProjectPath: state.lastProjectPath,
      }),
    },
  ),
);
