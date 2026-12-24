/**
 * sielmi · 全局 ⌘S 保存注册表
 *
 * 允许当前激活页面/编辑器注册自己的保存回调，最近注册的处理器优先响应。
 */

import { create } from "zustand";

export type SaveHandler = () => void | Promise<void>;

interface SaveEntry {
  id: symbol;
  handler: SaveHandler;
}

interface SaveRegistryState {
  entries: SaveEntry[];
  register: (handler: SaveHandler) => () => void;
  triggerSave: () => Promise<boolean>;
}

export const useSaveRegistry = create<SaveRegistryState>()((set, get) => ({
  entries: [],
  register: (handler) => {
    const id = Symbol("save-handler");
    set((state) => ({
      entries: [...state.entries, { id, handler }],
    }));
    return () => {
      set((state) => ({
        entries: state.entries.filter((entry) => entry.id !== id),
      }));
    };
  },
  triggerSave: async () => {
    const { entries } = get();
    const latest = entries[entries.length - 1];
    if (!latest) return false;
    await latest.handler();
    return true;
  },
}));
