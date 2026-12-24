/**
 * sielmi · 应用退出保护状态（未保存表单 / 脏状态聚合）
 */

import { create } from "zustand";

interface GuardState {
  dirtySources: Record<string, string>;
  setDirty: (key: string, reason: string | null) => void;
  clearAll: () => void;
}

export const useGuardStore = create<GuardState>()((set) => ({
  dirtySources: {},
  setDirty: (key, reason) =>
    set((state) => {
      const next = { ...state.dirtySources };
      if (reason && reason.trim()) {
        next[key] = reason.trim();
      } else {
        delete next[key];
      }
      return { dirtySources: next };
    }),
  clearAll: () => set({ dirtySources: {} }),
}));
